// Paper repository: personal + public views
const Papers = (() => {
  function safeJson(str, fallback) {
    try {
      const v = JSON.parse(str || 'null');
      return v ?? fallback;
    } catch {
      return fallback;
    }
  }

  function computeAccuracyFromPerf(results, questionCount) {
    try {
      const errs = results?.errors;
      if (Array.isArray(errs) && questionCount) {
        const acc = ((questionCount - errs.length) / questionCount) * 100;
        return Math.max(0, Math.min(100, acc));
      }
    } catch {
      // ignore
    }
    return null;
  }

  async function fetchMyPapers(userId) {
    const { data: papers } = await supabase
      .from('papers')
      .select('id, topic, difficulty, content, created_at, is_public, public_id')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(200);

    const ids = (papers || []).map((p) => p.id);
    const { data: perf } = ids.length
      ? await supabase.from('performance').select('paper_id, results, created_at').eq('user_id', userId).in('paper_id', ids)
      : { data: [] };
    const perfByPaper = {};
    (perf || []).forEach((r) => (perfByPaper[r.paper_id] = r));

    return (papers || []).map((p) => {
      const qs = safeJson(p.content, []);
      const qCount = Array.isArray(qs) ? qs.length : 0;
      const acc = computeAccuracyFromPerf(perfByPaper[p.id]?.results, qCount);
      return { ...p, questionCount: qCount, accuracy: acc };
    });
  }

  async function reopenPaper(paperRow) {
    const qs = safeJson(paperRow?.content, []);
    const paper = {
      id: paperRow.id,
      userId: Auth.currentUser()?.id,
      topic: paperRow.topic,
      difficulty: paperRow.difficulty || 'medium',
      questions: Array.isArray(qs) ? qs : [],
      answers: [],
      createdAt: paperRow.created_at,
    };
    Study.renderPaper(paper);
  }

  async function deletePaper(paperId) {
    if (!confirm('Delete this paper?')) return;
    await supabase.from('papers').delete().eq('id', paperId);
    UI.showNotification('Paper deleted.', 'info');
    await renderMyPapers();
  }

  async function sharePaper(paperRow) {
    const user = Auth.currentUser();
    if (!user) return;
    const publicId = paperRow.public_id || (crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()));
    await supabase.from('papers').update({ is_public: true, public_id: publicId }).eq('id', paperRow.id);
    const link = `${location.origin}${location.pathname}?paper=${encodeURIComponent(publicId)}`;
    try {
      await navigator.clipboard.writeText(link);
      UI.showNotification('Public link copied to clipboard.', 'success');
    } catch {
      UI.showNotification(`Public link: ${link}`, 'info');
    }
    await renderMyPapers();
  }

  async function renderMyPapers() {
    const container = document.getElementById('viewport-content');
    const user = Auth.currentUser();
    if (!container) return;
    if (!user) {
      container.innerHTML = '<div class="p-4 text-[var(--text-secondary)]">Log in to view papers.</div>';
      return;
    }

    container.innerHTML = `
      <div class="space-y-4">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="text-xl font-bold">My Papers</h2>
            <div class="text-sm text-[var(--text-secondary)] mt-1">Your saved papers from the Study tab.</div>
          </div>
          <button id="back-to-study" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded">Back to Study</button>
        </div>
        <div id="my-papers-list" class="space-y-3"></div>
      </div>
    `;
    document.getElementById('back-to-study')?.addEventListener('click', () => {
      document.querySelector('.sidebar-item[data-tab="study"]')?.click();
    });

    const list = document.getElementById('my-papers-list');
    list.innerHTML = '<div class="text-sm text-[var(--text-secondary)]">Loading...</div>';

    let rows = [];
    try {
      rows = await fetchMyPapers(user.id);
    } catch (e) {
      list.innerHTML = '<div class="text-red-600 text-sm">Could not load papers.</div>';
      return;
    }

    list.innerHTML =
      rows
        .map((p) => {
          const acc = p.accuracy == null ? '--' : `${Math.round(p.accuracy)}%`;
          const date = p.created_at ? new Date(p.created_at).toLocaleString() : '';
          return `
            <div class="border border-[var(--border)] rounded p-3 bg-[var(--bg-secondary)]">
              <div class="flex items-start justify-between gap-3">
                <div>
                  <div class="font-semibold">${p.topic} <span class="text-xs text-[var(--text-secondary)]">(${p.difficulty || 'medium'})</span></div>
                  <div class="text-xs text-[var(--text-secondary)] mt-1">${date} • Accuracy: ${acc}</div>
                </div>
                <div class="flex flex-wrap gap-2">
                  <button class="paper-open border border-[var(--border)] text-[var(--text-secondary)] px-3 py-2 rounded text-sm" data-paper-id="${p.id}">Reopen</button>
                  <button class="paper-share border border-[var(--border)] text-[var(--text-secondary)] px-3 py-2 rounded text-sm" data-paper-id="${p.id}">${p.is_public ? 'Copy link' : 'Share'}</button>
                  <button class="paper-delete bg-red-600 text-white px-3 py-2 rounded text-sm" data-paper-id="${p.id}">Delete</button>
                </div>
              </div>
            </div>
          `;
        })
        .join('') || '<div class="text-sm text-[var(--text-secondary)]">No papers yet.</div>';

    list.querySelectorAll('.paper-open').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.paperId;
        const row = rows.find((r) => String(r.id) === String(id));
        if (!row) return;
        await reopenPaper(row);
      });
    });
    list.querySelectorAll('.paper-delete').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await deletePaper(btn.dataset.paperId);
      });
    });
    list.querySelectorAll('.paper-share').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.paperId;
        const row = rows.find((r) => String(r.id) === String(id));
        if (!row) return;
        await sharePaper(row);
      });
    });
  }

  async function fetchPublicPapers({ q = '', difficulty = '', sort = 'new' } = {}) {
    let query = supabase
      .from('papers')
      .select('id, topic, difficulty, created_at, public_id, times_used')
      .eq('is_public', true)
      .not('public_id', 'is', null)
      .limit(100);
    if (q) query = query.ilike('topic', `%${q}%`);
    if (difficulty) query = query.eq('difficulty', difficulty);
    if (sort === 'popular') query = query.order('times_used', { ascending: false });
    else query = query.order('created_at', { ascending: false });
    const { data } = await query;
    return data || [];
  }

  async function fetchRatingSummary(paperId) {
    try {
      const { data } = await supabase.from('paper_ratings').select('rating').eq('paper_id', paperId).limit(500);
      const rows = data || [];
      const avg = rows.length ? rows.reduce((a, b) => a + Number(b.rating || 0), 0) / rows.length : null;
      return { avg, count: rows.length };
    } catch {
      return { avg: null, count: 0 };
    }
  }

  async function renderPublicPapers(container) {
    container.innerHTML = `
      <div class="space-y-3">
        <div class="flex flex-col sm:flex-row gap-2">
          <input id="public-paper-q" class="flex-1 border border-[var(--border)] rounded p-2 bg-transparent" placeholder="Search topic..." />
          <select id="public-paper-difficulty" class="border border-[var(--border)] rounded p-2 bg-transparent">
            <option value="">All</option>
            <option value="easy">easy</option>
            <option value="medium">medium</option>
            <option value="hard">hard</option>
          </select>
          <select id="public-paper-sort" class="border border-[var(--border)] rounded p-2 bg-transparent">
            <option value="new">Newest</option>
            <option value="popular">Popular</option>
          </select>
          <button id="public-paper-search" class="bg-[var(--accent)] text-white px-4 py-2 rounded">Search</button>
        </div>
        <div id="public-paper-results" class="space-y-3"></div>
      </div>
    `;

    async function run() {
      const q = document.getElementById('public-paper-q')?.value || '';
      const difficulty = document.getElementById('public-paper-difficulty')?.value || '';
      const sort = document.getElementById('public-paper-sort')?.value || 'new';
      const resultsEl = document.getElementById('public-paper-results');
      resultsEl.innerHTML = '<div class="text-sm text-[var(--text-secondary)]">Loading...</div>';
      let rows = [];
      try {
        rows = await fetchPublicPapers({ q: q.trim(), difficulty, sort });
      } catch {
        resultsEl.innerHTML = '<div class="text-red-600 text-sm">Could not load public papers.</div>';
        return;
      }
      if (!rows.length) {
        resultsEl.innerHTML = '<div class="text-sm text-[var(--text-secondary)]">No public papers found.</div>';
        return;
      }

      const summaries = {};
      await Promise.all(
        rows.slice(0, 25).map(async (r) => {
          summaries[r.id] = await fetchRatingSummary(r.id);
        })
      );

      resultsEl.innerHTML = rows
        .map((p) => {
          const s = summaries[p.id] || { avg: null, count: 0 };
          const avg = s.avg == null ? '--' : s.avg.toFixed(1);
          return `
            <div class="border border-[var(--border)] rounded p-3 bg-[var(--bg-secondary)]">
              <div class="flex items-start justify-between gap-3">
                <div>
                  <div class="font-semibold">${p.topic} <span class="text-xs text-[var(--text-secondary)]">(${p.difficulty || ''})</span></div>
                  <div class="text-xs text-[var(--text-secondary)] mt-1">
                    ${p.created_at ? new Date(p.created_at).toLocaleDateString() : ''} • Rating: ${avg} (${s.count})
                  </div>
                </div>
                <div class="flex gap-2">
                  <button class="public-open border border-[var(--border)] text-[var(--text-secondary)] px-3 py-2 rounded text-sm" data-public-id="${p.public_id}">Open</button>
                </div>
              </div>
            </div>
          `;
        })
        .join('');

      resultsEl.querySelectorAll('.public-open').forEach((btn) => {
        btn.addEventListener('click', () => {
          const publicId = btn.dataset.publicId;
          if (!publicId) return;
          const link = `${location.origin}${location.pathname}?paper=${encodeURIComponent(publicId)}`;
          window.open(link, '_blank');
        });
      });
    }

    document.getElementById('public-paper-search')?.addEventListener('click', run);
    await run();
  }

  async function maybeOpenPublicPaperFromUrl() {
    const params = new URLSearchParams(location.search);
    const publicId = params.get('paper');
    if (!publicId) return false;
    try {
      const { data } = await supabase
        .from('papers')
        .select('id, topic, difficulty, content, created_at, times_used')
        .eq('public_id', publicId)
        .eq('is_public', true)
        .maybeSingle();
      if (!data) return false;
      // increase usage
      try {
        await supabase.from('papers').update({ times_used: (data.times_used || 0) + 1 }).eq('id', data.id);
      } catch {
        // ignore
      }
      await reopenPaper(data);
      UI.showNotification('Opened shared paper.', 'success');
      return true;
    } catch {
      return false;
    }
  }

  return { renderMyPapers, renderPublicPapers, maybeOpenPublicPaperFromUrl };
})();

window.Papers = Papers;

