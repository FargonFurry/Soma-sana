// Home dashboard rendering
const Dashboard = (() => {
  let accuracyChart = null;

  function safeAvg(nums) {
      if (!nums || !nums.length) return null;
      const sum = nums.reduce((a, b) => a + b, 0);
      return sum / nums.length;
  }

  function loadLastErrorTypes() {
      try {
          return JSON.parse(localStorage.getItem('last10ErrorTypes') || '[]');
      } catch {
          return [];
      }
  }

  function mistakeMicroFeedback() {
      const errs = loadLastErrorTypes();
      if (!errs.length) return 'Complete a paper to unlock tailored mistake insights.';
      const counts = {};
      for (const t of errs) counts[t] = (counts[t] || 0) + 1;
      const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'unknown';
      const c = top.toLowerCase();
      if (c.includes('concept')) return 'You often miss key concepts—focus on the core rule before you calculate.';
      if (c.includes('arith') || c.includes('careless')) return 'You lose points on arithmetic—slow down and double-check steps.';
      if (c.includes('misread') || c.includes('strategy') || c.includes('time')) return 'You misapply the strategy—read the question twice and set up the plan.';
      return `Your recent pattern: ${top}. Use “Fix Action” after marking to target it.`;
  }

  function momentumText(perfRows) {
      // perfRows: newest first (we'll order desc)
      const accs = (perfRows || []).map((r) => scoreFromResults(r.results)).filter((n) => n != null);
      if (accs.length < 3) return 'Getting started—build momentum with 1 session.';
      const first = accs[0];
      const last = accs[accs.length - 1];
      if (first >= last + 5) return 'You are improving';
      return 'You are slipping';
  }

  function scoreFromResults(results) {
      if (!results || typeof results !== 'object') return null;
      if (typeof results.score === 'number') return Math.min(100, Math.max(0, results.score));
      if (Array.isArray(results.errors)) return Math.max(0, 100 - results.errors.length * 10);
      return null;
  }

  async function render() {
      const container = document.getElementById('viewport-content');
      if (!container) return;

      if (APP_CONFIG?.features?.skeletons) {
          UI.showSkeleton(container, 'dashboard');
      }

      if (typeof supabase === 'undefined' || typeof supabase.from !== 'function') {
          container.innerHTML =
              '<p class="p-4 text-red-600">Supabase is not configured; the dashboard needs a backend connection.</p>';
          return;
      }

      if (accuracyChart) {
          accuracyChart.destroy();
          accuracyChart = null;
      }

      const user = Auth.currentUser();
      if (!user) {
          container.innerHTML = `
              <div class="bg-[var(--bg-secondary)] rounded-lg p-6 shadow text-center">
                  <p class="text-[var(--text-secondary)]">Log in to see your dashboard, streak, and flashcards.</p>
              </div>`;
          return;
      }

      try {
          const weakTopics = await LearningIntel.getWeakTopics();
          const recommendations = await LearningIntel.getRecommendations();
          const dueFlashcards = await Flashcards.getDueFlashcards();

          const { data: statsRow } = await supabase
              .from('user_stats')
              .select('*')
              .eq('user_id', user.id)
              .maybeSingle();
          const streak = statsRow?.streak || 0;
          const totalXp = statsRow?.total_xp || 0;
          const weeklyXp = statsRow?.weekly_xp || 0;

          // Update status widget league label (weekly leagues)
          try {
              const leagueName = await Gamification.getCurrentLeagueForUser(user.id);
              UI.updateStatusWidget?.('leader', { rank: leagueName });
          } catch {
              // ignore
          }

          const { data: profileRow } = await supabase
              .from('profiles')
              .select('recommended_session_minutes')
              .eq('id', user.id)
              .maybeSingle();
          const recommendedMinutes = profileRow?.recommended_session_minutes || 15;

          const weakest = weakTopics?.[0]?.topic || 'Mathematics';

          const { data: lastPerfRows } = await supabase
              .from('performance')
              .select('created_at, results')
              .eq('user_id', user.id)
              .order('created_at', { ascending: false })
              .limit(3);

          const momentum = momentumText(lastPerfRows || []);

          // Progress bar across topics (topic_progress schema may differ; keep defensive)
          let masteryAvgPct = null;
          try {
              const { data: progressRows } = await supabase
                  .from('topic_progress')
                  .select('mastery_percentage')
                  .eq('user_id', user.id);
              const arr = progressRows || [];
              if (arr.length) {
                  const vals = arr
                      .map((r) => r?.mastery_percentage)
                      .filter((v) => typeof v === 'number' && !Number.isNaN(v));
                  const normalized = vals.map((v) => (v <= 1 ? v * 100 : v));
                  masteryAvgPct = safeAvg(normalized);
              }
          } catch (e) {
              masteryAvgPct = null;
          }

          const mode = localStorage.getItem('studyMode') || 'standard';
          const modeToQuestionCount = { quick: 5, standard: 10, deep: 15 };
          const modeToDifficulty = { quick: 'easy', standard: 'medium', deep: 'hard' };
          const selectedDifficulty = modeToDifficulty[mode] || 'medium';

          container.innerHTML = `
            <div class="space-y-6">
              <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div class="bg-[var(--bg-secondary)] rounded-lg p-4 shadow md:col-span-2">
                  <div class="flex items-start justify-between gap-4">
                    <div>
                      <div class="inline-flex items-center gap-2">
                        <span class="px-2 py-1 rounded text-white bg-red-500 text-xs font-semibold">High priority</span>
                        <div class="text-sm text-[var(--text-secondary)]">Weakness spotlight</div>
                      </div>
                      <h3 class="text-xl font-bold mt-2">${weakest}</h3>
                      <div class="text-sm text-[var(--text-secondary)] mt-1">
                        Start with ${recommendedMinutes} min • Difficulty: <span class="font-semibold">${selectedDifficulty}</span>
                      </div>
                    </div>
                    <div class="text-right">
                      <div class="text-sm text-[var(--text-secondary)]">Momentum</div>
                      <div class="font-semibold">${momentum}</div>
                    </div>
                  </div>

                  <button id="start-session-today" class="mt-4 w-full bg-[var(--accent)] text-white px-4 py-3 rounded-lg text-left hover:opacity-95">
                    Start today’s session
                  </button>

                  <div class="mt-3 flex items-center gap-2">
                    <input id="daily-target-checkbox" type="checkbox" class="w-4 h-4" ${
                      localStorage.getItem(`daily_target_done_${new Date().toISOString().slice(0,10)}`) === '1'
                        ? 'checked'
                        : ''
                    } />
                    <label for="daily-target-checkbox" class="text-sm text-[var(--text-secondary)]">
                      Complete 1 session today
                    </label>
                  </div>

                  ${
                    dueFlashcards.length
                      ? `<button id="review-flashcards-btn" class="mt-3 w-full border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded-lg text-left hover:bg-gray-50">
                           Review flashcards (${dueFlashcards.length})
                         </button>`
                      : ''
                  }

                  <div class="mt-4">
                    <div class="text-sm font-semibold mb-2">Time-based mode</div>
                    <div class="flex flex-col sm:flex-row gap-2">
                      ${['quick', 'standard', 'deep']
                          .map((m) => {
                              const label = m === 'quick' ? 'Quick (5 min)' : m === 'standard' ? 'Standard (15 min)' : 'Deep (30 min)';
                              const active = mode === m;
                              return `
                                <button
                                  type="button"
                                  data-mode="${m}"
                                  class="mode-btn flex-1 border ${active ? 'border-[var(--accent)] bg-[var(--accent)]/10' : 'border-[var(--border)]'} rounded px-3 py-2 text-sm hover:opacity-90"
                                >
                                  ${label}
                                </button>
                              `;
                          })
                          .join('')}
                    </div>
                    <div class="text-xs text-[var(--text-secondary)] mt-2">
                      Updates your Study tab question count: <span class="font-semibold">${modeToQuestionCount[mode] || 10}</span>
                    </div>
                  </div>
                </div>

                <div class="bg-[var(--bg-secondary)] rounded-lg p-4 shadow">
                  <div class="font-bold mb-2">Progress</div>
                  <div class="text-sm text-[var(--text-secondary)]">
                    Average mastery across topics
                  </div>
                  <div class="mt-3">
                    <div class="flex justify-between text-xs">
                      <span>0%</span>
                      <span>${masteryAvgPct == null ? '--' : `${Math.round(masteryAvgPct)}%`}</span>
                      <span>100%</span>
                    </div>
                    <div class="w-full bg-gray-200 rounded-full h-3 mt-2 overflow-hidden">
                      <div
                        class="h-3 bg-[var(--accent)] rounded-full transition-all duration-300"
                        style="width:${masteryAvgPct == null ? 0 : Math.max(0, Math.min(100, masteryAvgPct))}%;"
                      ></div>
                    </div>
                  </div>

                  <div class="mt-4 space-y-2 text-sm">
                    <div>🔥 Streak: <span class="font-semibold">${streak}</span> days</div>
                    <div>🏅 XP: <span class="font-semibold">${totalXp}</span></div>
                    <div>📚 Flashcards due: <span class="font-semibold">${dueFlashcards.length}</span></div>
                  </div>
                </div>
              </div>

              <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div class="bg-[var(--bg-secondary)] rounded-lg p-4 shadow">
                  <h3 class="font-bold mb-2">Micro-feedback</h3>
                  <div class="text-sm">${mistakeMicroFeedback()}</div>
                  <div class="text-xs text-[var(--text-secondary)] mt-2">
                    ${recommendations}
                  </div>
                </div>
                <div class="bg-[var(--bg-secondary)] rounded-lg p-4 shadow">
                  <h3 class="font-bold mb-2">Performance trend</h3>
                  <div class="relative h-48">
                    <canvas id="accuracy-chart"></canvas>
                  </div>
                </div>
              </div>
            </div>
          `;

          const startBtn = document.getElementById('start-session-today');
          startBtn?.addEventListener('click', () => {
              localStorage.setItem('studyPreset', JSON.stringify({ topic: weakest, difficulty: selectedDifficulty }));
              // Switch to study tab
              document.querySelector('.sidebar-item[data-tab="study"]')?.click();
          });

          const dailyCb = document.getElementById('daily-target-checkbox');
          dailyCb?.addEventListener('change', () => {
              const todayKey = new Date().toISOString().slice(0, 10);
              localStorage.setItem(`daily_target_done_${todayKey}`, dailyCb.checked ? '1' : '0');
              UI.showNotification(dailyCb.checked ? 'Daily target marked.' : 'Daily target unchecked.', 'info');
          });

          document.getElementById('review-flashcards-btn')?.addEventListener('click', async () => {
              try {
                  if (window.Flashcards?.renderReview) {
                      await window.Flashcards.renderReview();
                  } else {
                      UI.showNotification('Flashcard review UI not available.', 'error');
                  }
              } catch (e) {
                  console.error('Review flashcards error', e);
                  UI.showNotification(e.message || 'Could not open flashcards review', 'error');
              }
          });

          document.querySelectorAll('.mode-btn').forEach((btn) => {
              btn.addEventListener('click', () => {
                  const selected = btn.dataset.mode;
                  localStorage.setItem('studyMode', selected);
                  // Soft refresh dashboard to update labels
                  void render();
                  UI.showNotification('Mode updated. Study tab question count will follow.', 'success');
              });
          });

          const canvas = document.getElementById('accuracy-chart');
          if (localStorage.getItem('performanceMode') === '1' && canvas) {
              const parent = canvas.parentElement;
              if (parent) parent.innerHTML = '<p class="text-sm text-[var(--text-secondary)]">Performance mode: charts disabled.</p>';
              return;
          }
          if (!canvas || typeof Chart === 'undefined') {
              if (!canvas) return;
              const parent = canvas.parentElement;
              if (parent) {
                  parent.innerHTML =
                      '<p class="text-sm text-[var(--text-secondary)]">Chart.js did not load. Check your network connection.</p>';
              }
              return;
          }

          const { data: perfRows } = await supabase
              .from('performance')
              .select('created_at, results')
              .eq('user_id', user.id)
              .order('created_at', { ascending: true })
              .limit(12);

          const rows = perfRows || [];
          const labels = rows.map((r, i) => {
              if (r.created_at) {
                  const d = new Date(r.created_at);
                  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
              }
              return `S${i + 1}`;
          });
          const scores = rows.map((r) => {
              const s = scoreFromResults(r.results);
              return s != null ? s : 0;
          });

          const chartLabels = labels.length ? labels : ['No data yet'];
          const chartScores = scores.length ? scores : [0];

          const rootStyles = getComputedStyle(document.documentElement);
          const accent = rootStyles.getPropertyValue('--accent').trim() || '#3b82f6';

          accuracyChart = new Chart(canvas, {
              type: 'line',
              data: {
                  labels: chartLabels,
                  datasets: [
                      {
                          label: rows.length ? 'Estimated score' : 'Complete a paper to see trends',
                          data: chartScores,
                          borderColor: accent,
                          backgroundColor: `${accent}33`,
                          fill: true,
                          tension: 0.25,
                      },
                  ],
              },
              options: {
                  responsive: true,
                  maintainAspectRatio: false,
                  scales: {
                      y: { min: 0, max: 100, ticks: { stepSize: 20 } },
                  },
                  plugins: { legend: { display: rows.length > 0 } },
              },
          });
      } catch (err) {
          console.error('StudyHub: Dashboard.render', err);
          container.innerHTML = `
              <div class="bg-[var(--bg-secondary)] rounded-lg p-6 shadow text-center">
                  <p class="text-red-600">Could not load the dashboard. You can still use other tabs.</p>
              </div>`;
      }
  }

  return { render };
})();
