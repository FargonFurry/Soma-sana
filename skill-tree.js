// Skill Tree: topic grid, mastery tiers, decay, fast-track + recovery integration.
// Assumes tables:
// - topics (id, title/name, prerequisites jsonb array)
// - topic_progress (user_id, topic_id, mastery_percentage, last_practiced, ...)
const SkillTree = (() => {
  const FEATURE_FLAG = APP_CONFIG?.features?.phase2_skillTree !== false;

  const STORAGE_KEYS = {
    decayBackup: (userId, topicKey) => `skillTree_decayBackup_${userId}_${topicKey}`,
    recoveryContext: (userId, topicKey) => `skillTree_recoveryContext_${userId}_${topicKey}`,
    decayDailyGuard: (userId, topicKey, yyyyMmDd) =>
      `skillTree_decayApplied_${userId}_${topicKey}_${yyyyMmDd}`,
  };

  function nowIso() {
    return new Date().toISOString();
  }

  function dayKey(d = new Date()) {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  function clampPct(n) {
    const x = Number(n);
    if (!Number.isFinite(x)) return 0;
    return Math.max(0, Math.min(100, x));
  }

  function masteryTier(masteryPct) {
    const m = clampPct(masteryPct);
    if (m >= 95) return { label: 'Gold', color: 'border-green-500/40 bg-green-500/5 text-green-700' };
    if (m >= 80) return { label: 'Silver', color: 'border-yellow-500/40 bg-yellow-500/5 text-yellow-700' };
    if (m >= 60) return { label: 'Bronze', color: 'border-yellow-500/40 bg-yellow-500/5 text-yellow-700' };
    return { label: 'Untrained', color: 'border-red-500/40 bg-red-500/5 text-red-700' };
  }

  function iconForTier(masteryPct) {
    const m = clampPct(masteryPct);
    if (m >= 95) return '🥇';
    if (m >= 80) return '🥈';
    if (m >= 60) return '🥉';
    return '🔒';
  }

  function parseJsonMaybe(v) {
    if (v == null) return null;
    if (Array.isArray(v)) return v;
    if (typeof v === 'object') return v;
    if (typeof v === 'string') {
      try {
        return JSON.parse(v);
      } catch {
        return null;
      }
    }
    return null;
  }

  function resolveTopicKey(topicRow) {
    return topicRow?.id ?? topicRow?.topic_id ?? topicRow?.topicId ?? topicRow?.title ?? topicRow?.name;
  }

  function getTopicIdColumn(progressRows) {
    const row = (progressRows || [])[0];
    if (!row) return 'topic_id';
    const keys = Object.keys(row);
    if (keys.includes('topic_id')) return 'topic_id';
    if (keys.includes('topicId')) return 'topicId';
    if (keys.includes('topic')) return 'topic';
    return 'topic_id';
  }

  function getLastPracticedColumn(progressRows) {
    const row = (progressRows || [])[0];
    if (!row) return 'last_practiced';
    const keys = Object.keys(row);
    if (keys.includes('last_practiced')) return 'last_practiced';
    if (keys.includes('lastPracticed')) return 'lastPracticed';
    if (keys.includes('last_practice')) return 'last_practice';
    return 'last_practiced';
  }

  function getMasteryColumn(progressRows) {
    const row = (progressRows || [])[0];
    if (!row) return 'mastery_percentage';
    const keys = Object.keys(row);
    if (keys.includes('mastery_percentage')) return 'mastery_percentage';
    if (keys.includes('masteryPercentage')) return 'masteryPercentage';
    if (keys.includes('mastery_pct')) return 'mastery_pct';
    return 'mastery_percentage';
  }

  async function fetchTopicsAndProgress() {
    const user = Auth.currentUser();
    if (!user) throw new Error('Not logged in');

    const { data: topics } = await supabase.from('topics').select('*');
    const { data: progressRows } = await supabase
      .from('topic_progress')
      .select('*')
      .eq('user_id', user.id);

    return { topics: topics || [], progressRows: progressRows || [], user };
  }

  function buildProgressMap(progressRows) {
    const topicIdCol = getTopicIdColumn(progressRows);
    const masteryCol = getMasteryColumn(progressRows);
    const map = {};
    for (const r of progressRows || []) {
      const key = r?.[topicIdCol] ?? r?.topic_id ?? r?.topicId;
      if (key == null) continue;
      map[key] = {
        mastery_percentage: clampPct(r?.[masteryCol]),
        raw: r,
      };
    }
    return map;
  }

  function isLockedByPrereqs(topicRow, topicsByKey, progressMap) {
    const prereqRaw = topicRow?.prerequisites;
    const prereqs = parseJsonMaybe(prereqRaw) || [];
    if (!Array.isArray(prereqs) || prereqs.length === 0) return { locked: false, message: null, prereqs: [] };

    // prereqs may be topic ids or titles
    const missing = [];
    for (const p of prereqs) {
      const pStr = typeof p === 'string' ? p : String(p);
      // Find best matching topic
      const prereqTopicRow =
        topicsByKey[pStr] ||
        Object.values(topicsByKey).find((tr) => String(resolveTopicKey(tr)) === pStr) ||
        Object.values(topicsByKey).find((tr) => String(tr?.title ?? tr?.name) === pStr);
      if (!prereqTopicRow) continue;
      const prereqKey = resolveTopicKey(prereqTopicRow);
      const prereqMastery = progressMap[prereqKey]?.mastery_percentage ?? 0;
      if (prereqMastery < 70) missing.push(prereqTopicRow?.title ?? prereqTopicRow?.name ?? pStr);
    }
    if (!missing.length) return { locked: false, message: null, prereqs };
    return {
      locked: true,
      message: 'Complete prerequisite topics first.',
      prereqs: missing,
    };
  }

  async function applyDecayOnLogin() {
    if (!FEATURE_FLAG) return;
    const user = Auth.currentUser();
    if (!user) return;

    const { data: progressRowsRaw } = await supabase.from('topic_progress').select('*').eq('user_id', user.id);
    const progressRows = progressRowsRaw || [];
    if (!progressRows.length) return;

    const lastPracticedCol = getLastPracticedColumn(progressRows);
    const masteryCol = getMasteryColumn(progressRows);

    const today = new Date();
    const cutoffMs = 14 * 24 * 60 * 60 * 1000;
    const yyyyMmDd = dayKey(today);
    const topicIdCol = getTopicIdColumn(progressRows);

    const updates = [];
    for (const row of progressRows) {
      const topicKey = row?.[topicIdCol];
      if (topicKey == null) continue;
      const lastPracticedVal = row?.[lastPracticedCol];
      const mastery = clampPct(row?.[masteryCol]);

      if (!lastPracticedVal) continue;
      const lastPracticedDate = new Date(lastPracticedVal);
      if (Number.isNaN(lastPracticedDate.getTime())) continue;

      const ageMs = today.getTime() - lastPracticedDate.getTime();
      if (ageMs <= cutoffMs) continue;

      const guardKey = STORAGE_KEYS.decayDailyGuard(user.id, topicKey, yyyyMmDd);
      if (localStorage.getItem(guardKey) === '1') continue;

      const prev = mastery;
      const next = clampPct(mastery * 0.9);
      if (next === prev) {
        localStorage.setItem(guardKey, '1');
        continue;
      }

      // backup for recovery
      localStorage.setItem(STORAGE_KEYS.decayBackup(user.id, topicKey), String(prev));
      updates.push(
        supabase
          .from('topic_progress')
          .update({ [masteryCol]: next, [lastPracticedCol]: nowIso() })
          .eq('user_id', user.id)
          .eq(topicIdCol, topicKey)
      );
      localStorage.setItem(guardKey, '1');
    }

    if (updates.length) await Promise.allSettled(updates);
  }

  async function resolveTopicRowByTitle(topicTitle) {
    // Try to match topics by title/name fields.
    const { data: topics } = await supabase.from('topics').select('*');
    const t = String(topicTitle || '').toLowerCase();
    const topicsArr = topics || [];
    const match =
      topicsArr.find((r) => String(r?.title ?? r?.name ?? '').toLowerCase() === t) ||
      topicsArr.find((r) => String(r?.topic ?? r?.topic_name ?? '').toLowerCase() === t) ||
      topicsArr.find((r) => {
        const rt = String(r?.title ?? r?.name ?? '').toLowerCase();
        return rt && (rt.includes(t) || t.includes(rt));
      });
    return match || null;
  }

  async function updateTopicProgressAfterPaper({ paper, accuracy, errors, firstTwoCorrect }) {
    if (!FEATURE_FLAG) return;
    const user = Auth.currentUser();
    if (!user) return;

    const topicRow = await resolveTopicRowByTitle(paper.topic);
    if (!topicRow) return;

    const topicKey = resolveTopicKey(topicRow);

    // Detect columns from topic_progress schema at runtime.
    const { data: progressRowsRaw } = await supabase
      .from('topic_progress')
      .select('*')
      .eq('user_id', user.id);
    const progressRows = progressRowsRaw || [];
    const topicIdCol = getTopicIdColumn(progressRows);
    const masteryCol = getMasteryColumn(progressRows);
    const lastPracticedCol = getLastPracticedColumn(progressRows);

    const existing = progressRows.find((r) => r?.[topicIdCol] === topicKey) || null;
    const currentMastery = existing ? clampPct(existing?.[masteryCol]) : 0;

    // Recovery override
    const recoveryPrevRaw = localStorage.getItem(STORAGE_KEYS.recoveryContext(user.id, topicKey));
    if (recoveryPrevRaw != null) {
      const prev = clampPct(recoveryPrevRaw);
      localStorage.removeItem(STORAGE_KEYS.recoveryContext(user.id, topicKey));
      const newMastery = Math.max(prev, currentMastery);
      if (existing) {
        await supabase
          .from('topic_progress')
          .update({ [masteryCol]: newMastery, [lastPracticedCol]: nowIso() })
          .eq('user_id', user.id)
          .eq(topicIdCol, topicKey);
      } else {
        await supabase.from('topic_progress').insert({
          user_id: user.id,
          [topicIdCol]: topicKey,
          [masteryCol]: newMastery,
          [lastPracticedCol]: nowIso(),
        });
      }
      // refresh after restore
      void refreshSkillTree();
      return;
    }

    // Base mastery update from accuracy
    const computed = clampPct(0.6 * currentMastery + 0.4 * clampPct(accuracy));
    let newMastery = computed;

    // Fast-track: first two questions correct => at least Bronze (60%)
    if (firstTwoCorrect) {
      newMastery = Math.max(newMastery, 60);
      // Mark prerequisites as satisfied: set prereqs >= 70%.
      const prereqRaw = topicRow?.prerequisites;
      const prereqs = parseJsonMaybe(prereqRaw) || [];
      if (Array.isArray(prereqs) && prereqs.length) {
        const { data: allTopics } = await supabase.from('topics').select('*');
        const topicsArr = allTopics || [];
        const topicsByKey = {};
        for (const tr of topicsArr) topicsByKey[String(resolveTopicKey(tr))] = tr;
        const prereqUpdates = [];
        for (const p of prereqs) {
          const pStr = typeof p === 'string' ? p : String(p);
          const prereqTopicRow =
            topicsByKey[pStr] ||
            topicsArr.find((r) => String(r?.title ?? r?.name) === pStr) ||
            topicsArr.find((r) => String(resolveTopicKey(r)) === pStr);
          if (!prereqTopicRow) continue;
          const prereqKey = resolveTopicKey(prereqTopicRow);
          const prereqExisting = progressRows.find((r) => r?.[topicIdCol] === prereqKey) || null;
          const prereqCurrent = prereqExisting ? clampPct(prereqExisting?.[masteryCol]) : 0;
          if (prereqCurrent >= 70) continue;

          const updates = prereqExisting
            ? supabase
                .from('topic_progress')
                .update({ [masteryCol]: 70, [lastPracticedCol]: nowIso() })
                .eq('user_id', user.id)
                .eq(topicIdCol, prereqKey)
            : supabase.from('topic_progress').insert({
                user_id: user.id,
                [topicIdCol]: prereqKey,
                [masteryCol]: 70,
                [lastPracticedCol]: nowIso(),
              });

          prereqUpdates.push(updates);
        }
        if (prereqUpdates.length) await Promise.allSettled(prereqUpdates);
      }
    }

    if (existing) {
      await supabase
        .from('topic_progress')
        .update({ [masteryCol]: newMastery, [lastPracticedCol]: nowIso() })
        .eq('user_id', user.id)
        .eq(topicIdCol, topicKey);
    } else {
      await supabase.from('topic_progress').insert({
        user_id: user.id,
        [topicIdCol]: topicKey,
        [masteryCol]: newMastery,
        [lastPracticedCol]: nowIso(),
      });
    }

    void refreshSkillTree();
  }

  async function startRecoveryMission(topicTitle) {
    if (!FEATURE_FLAG) return;
    const user = Auth.currentUser();
    if (!user) return;

    const topicRow = await resolveTopicRowByTitle(topicTitle);
    if (!topicRow) throw new Error('Topic not found');

    const topicKey = resolveTopicKey(topicRow);
    const prevRaw = localStorage.getItem(STORAGE_KEYS.decayBackup(user.id, topicKey));
    if (prevRaw == null) throw new Error('No recovery backup found for this topic');

    localStorage.setItem(STORAGE_KEYS.recoveryContext(user.id, topicKey), prevRaw);

    // generate a short paper for recovery
    const diff = 'medium';
    const num = 5;
    document.querySelector('.sidebar-item[data-tab="study"]')?.click();
    // Wait a tick for Study tab to render inputs.
    setTimeout(async () => {
      try {
        await Study.generatePaper(topicTitle, diff, num);
      } catch (e) {
        UI.showNotification(e.message || 'Could not start recovery', 'error');
      }
    }, 50);
  }

  async function refreshSkillTree() {
    if (!FEATURE_FLAG) return;
    const container = document.getElementById('viewport-content');
    if (!container) return;

    const user = Auth.currentUser();
    if (!user) {
      container.innerHTML =
        '<div class="bg-[var(--bg-secondary)] rounded-lg p-6 shadow text-center"><p class="text-[var(--text-secondary)]">Log in to view your Skill Tree.</p></div>';
      return;
    }

    if (APP_CONFIG?.features?.skeletons) UI.showSkeleton(container, 'skillTree');
    else container.innerHTML = '<div class="p-4 text-[var(--text-secondary)]">Loading Skill Tree...</div>';

    try {
      const { topics, progressRows } = await fetchTopicsAndProgress();
      const progressMap = buildProgressMap(progressRows);

      const topicsByKey = {};
      for (const tr of topics) topicsByKey[String(resolveTopicKey(tr))] = tr;

      // Priority 6: optional node graph view (vis-network). Fallback to grid.
      const canGraph = APP_CONFIG?.features?.skillTreeGraph && typeof window.vis?.Network === 'function';
      if (canGraph) {
        container.innerHTML = `
          <div class="space-y-4">
            <div class="flex items-start justify-between gap-4">
              <div>
                <h2 class="text-xl font-bold">Skill Tree</h2>
                <div class="text-sm text-[var(--text-secondary)] mt-1">Graph view (pan/zoom). Click a topic to practice.</div>
              </div>
              <button id="skilltree-grid-fallback" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded">Grid view</button>
            </div>
            <div id="skilltree-graph" class="border border-[var(--border)] rounded bg-[var(--bg-secondary)]" style="height:560px;"></div>
          </div>
        `;

        const nodes = [];
        const edges = [];
        const topicsByKey = {};
        for (const tr of topics) topicsByKey[String(resolveTopicKey(tr))] = tr;

        const colorFor = (m) => {
          const pct = clampPct(m);
          if (pct >= 80) return '#22c55e';
          if (pct >= 60) return '#eab308';
          return '#ef4444';
        };

        for (const t of topics) {
          const key = String(resolveTopicKey(t));
          const mastery = progressMap[key]?.mastery_percentage ?? 0;
          nodes.push({
            id: key,
            label: String(t?.title ?? t?.name ?? key),
            color: { background: `${colorFor(mastery)}22`, border: colorFor(mastery) },
            font: { color: '#111827' },
            shape: 'box',
          });
          const prereqs = parseJsonMaybe(t?.prerequisites) || [];
          if (Array.isArray(prereqs)) {
            prereqs.forEach((p) => {
              const pStr = typeof p === 'string' ? p : String(p);
              edges.push({ from: pStr, to: key, arrows: 'to' });
            });
          }
        }

        const graphEl = document.getElementById('skilltree-graph');
        const network = new window.vis.Network(
          graphEl,
          { nodes: new window.vis.DataSet(nodes), edges: new window.vis.DataSet(edges) },
          {
            physics: { enabled: true, stabilization: true },
            interaction: { hover: true },
            layout: { improvedLayout: true },
          }
        );

        network.on('click', async (params) => {
          const id = params?.nodes?.[0];
          if (!id) return;
          const t = topicsByKey[id] || Object.values(topicsByKey).find((x) => String(resolveTopicKey(x)) === String(id));
          const title = String(t?.title ?? t?.name ?? id);
          // start practice
          const diff = 'medium';
          const num = 5;
          localStorage.setItem('skillTreePracticeTopic', title);
          localStorage.setItem('skillTreePracticeNumOverride', String(num));
          document.querySelector('.sidebar-item[data-tab="study"]')?.click();
          setTimeout(async () => {
            try {
              await Study.generatePaper(title, diff, num);
            } catch (err) {
              UI.showNotification(err.message || 'Could not start practice', 'error');
            }
          }, 50);
        });

        document.getElementById('skilltree-grid-fallback')?.addEventListener('click', () => {
          // rerender using existing grid path
          APP_CONFIG.features.skillTreeGraph = false;
          void refreshSkillTree();
        });
        return;
      }

      const grid = topics
        .map((t) => {
          const key = resolveTopicKey(t);
          const mastery = progressMap[key]?.mastery_percentage ?? 0;
          const tier = masteryTier(mastery);
          const lockedInfo = isLockedByPrereqs(t, topicsByKey, progressMap);
          const isLocked = lockedInfo.locked;
          const showRecover = mastery < 50;
          const prereqMsg = lockedInfo.message || 'Locked';

          return `
            <div
              class="border rounded-lg p-4 shadow-sm ${
                isLocked
                  ? 'opacity-40 grayscale cursor-not-allowed bg-gray-100'
                  : `bg-[var(--bg-secondary)] ${tier.color}`
              }"
              role="button"
              tabindex="0"
              data-topic-title="${String(t?.title ?? t?.name ?? t?.topic ?? key)}"
              data-locked="${isLocked ? '1' : '0'}"
            >
              <div class="flex items-start justify-between gap-2">
                <div>
                  <div class="text-sm text-[var(--text-secondary)]">${t?.grade ? `Grade ${t.grade}` : ''}</div>
                  <div class="font-bold text-[var(--text-primary)] mt-1">${t?.title ?? t?.name ?? key}</div>
                </div>
                <div class="text-lg">${iconForTier(mastery)}</div>
              </div>
              <div class="mt-3">
                <div class="flex items-center justify-between text-xs mb-2">
                  <span class="font-semibold">${tier.label}</span>
                  <span>${Math.round(mastery)}%</span>
                </div>
                <div class="w-full bg-gray-200 rounded-full h-2 overflow-hidden">
                  <div class="h-2 rounded-full bg-[var(--accent)]" style="width:${Math.max(0, Math.min(100, mastery))}%"></div>
                </div>
              </div>
              <div class="mt-3 flex items-center justify-between gap-2">
                ${
                  showRecover
                    ? `<button type="button" class="recover-btn text-xs border border-red-500/40 text-red-700 px-3 py-1 rounded">Recover</button>`
                    : `<div class="text-xs text-[var(--text-secondary)]">${isLocked ? 'Locked' : 'Ready'}</div>`
                }
                <button type="button" class="topic-open-btn text-xs border border-[var(--border)] text-[var(--text-secondary)] px-3 py-1 rounded" ${
                  isLocked ? 'disabled' : ''
                }>
                  Practice
                </button>
              </div>
            </div>
          `;
        })
        .join('');

      container.innerHTML = `
        <div class="space-y-4">
          <div class="flex items-start justify-between gap-4">
            <div>
              <h2 class="text-xl font-bold">Skill Tree</h2>
              <div class="text-sm text-[var(--text-secondary)] mt-1">Mastery tiers update after each paper. Topics unlock by prerequisites.</div>
            </div>
            <div class="text-xs text-[var(--text-secondary)] text-right">
              <div>Green ≥ 80% • Yellow 60–79% • Red &lt; 60%</div>
              <div class="mt-1">Decay applies for topics not practiced in 14+ days.</div>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            ${grid}
          </div>
        </div>
      `;

      container.querySelectorAll('.topic-open-btn').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          const card = e.target.closest('[data-topic-title]');
          const title = card?.dataset?.topicTitle;
          const isLocked = card?.dataset?.locked === '1';
          if (isLocked) {
            UI.showNotification('Complete prerequisite topics first.', 'info');
            return;
          }
          // Start a small practice session for this topic.
          const diff = 'medium';
          const num = 5;
          localStorage.setItem('skillTreePracticeTopic', title || '');
          localStorage.setItem('skillTreePracticeNumOverride', String(num));
          document.querySelector('.sidebar-item[data-tab="study"]')?.click();
          setTimeout(async () => {
            try {
              await Study.generatePaper(title, diff, num);
            } catch (err) {
              UI.showNotification(err.message || 'Could not start practice', 'error');
            }
          }, 50);
        });
      });

      container.querySelectorAll('.recover-btn').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const card = e.target.closest('[data-topic-title]');
          const title = card?.dataset?.topicTitle;
          try {
            await startRecoveryMission(title);
          } catch (err) {
            UI.showNotification(err.message || 'Could not start recovery mission', 'error');
          }
        });
      });
    } catch (e) {
      console.error('SkillTree.refreshSkillTree', e);
      container.innerHTML =
        '<div class="bg-[var(--bg-secondary)] rounded-lg p-6 shadow text-center"><p class="text-red-600">Could not load Skill Tree.</p></div>';
    }
  }

  return { refreshSkillTree, applyDecayOnLogin, updateTopicProgressAfterPaper, startRecoveryMission };
})();

window.SkillTree = SkillTree;

