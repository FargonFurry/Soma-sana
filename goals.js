// Goal tracking
const Goals = (() => {
  let goals = APP_CONFIG.defaultGoals;

  async function loadGoals() {
      const user = Auth.currentUser();
      if (!user) return;
      const { data } = await supabase.from('goals').select('*').eq('user_id', user.id);
      if (data) goals = data;
      renderGoals();
  }

  function normalizeStr(s) {
      return String(s || '').trim().toLowerCase();
  }

  function isTopicMatch(goal, paperTopic) {
      const t = normalizeStr(paperTopic);
      const target = normalizeStr(goal?.target);
      if (!t || !target) return false;
      // "compare paper topic with goal target" (best-effort fuzzy match)
      return target === t || target.includes(t) || t.includes(target);
  }

  function renderGoals() {
      const container = document.getElementById('viewport-content');
      container.innerHTML = `
          <h2 class="text-xl font-bold mb-4">Your Goals</h2>
          <div id="goals-list" class="space-y-4">
              ${goals.map(goal => `
                  <div class="border border-[var(--border)] rounded p-4">
                      <div class="flex justify-between">
                          <span class="font-bold">${goal.type}: ${goal.target}</span>
                          <div class="flex items-center gap-3">
                            <span>Progress: ${goal.progress || 0}%</span>
                            <button
                              type="button"
                              class="delete-goal text-xs px-3 py-1 rounded border border-[var(--border)] text-[var(--text-secondary)] hover:bg-black/5"
                              data-goal-id="${goal.id}"
                              aria-label="Delete goal"
                            >
                              Delete
                            </button>
                          </div>
                      </div>
                      <div class="w-full bg-gray-200 rounded-full h-2 mt-2">
                          <div class="bg-[var(--accent)] h-2 rounded-full" style="width: ${goal.progress || 0}%"></div>
                      </div>
                      ${goal.deadline ? `<div class="text-sm text-[var(--text-secondary)] mt-2">Deadline: ${new Date(goal.deadline).toLocaleDateString()}</div>` : ''}
                  </div>
              `).join('')}
          </div>
          <button id="add-goal" class="mt-4 bg-[var(--accent)] text-white px-4 py-2 rounded">Add New Goal</button>
      `;
      document.getElementById('add-goal').addEventListener('click', addGoal);
      document.querySelectorAll('.delete-goal').forEach((btn) => {
          btn.addEventListener('click', async () => {
              const id = btn.dataset.goalId;
              if (!id) return;
              if (!confirm('Delete this goal?')) return;
              await deleteGoal(id);
          });
      });
  }

  async function addGoal() {
      const user = Auth.currentUser();
      if (!user) return;
      const type = prompt('Goal type (score/time/topic):');
      const target = prompt('Target (e.g., 85%, 2 hours, "quadratic equations"):');
      const deadline = prompt('Deadline (YYYY-MM-DD) optional:');
      if (type && target) {
          const newGoal = { user_id: user.id, type, target, deadline, progress: 0 };
          await supabase.from('goals').insert([newGoal]);
          await loadGoals();
      }
  }

  async function deleteGoal(goalId) {
      try {
          await supabase.from('goals').delete().eq('id', goalId);
          UI.showNotification('Goal deleted.', 'info');
      } catch (e) {
          UI.showNotification(e.message || 'Could not delete goal', 'error');
      } finally {
          await loadGoals();
      }
  }

  async function updateProgress(goalId, newProgress) {
      await supabase.from('goals').update({ progress: newProgress }).eq('id', goalId);
  }

  async function updateProgressAfterPaper({ paperTopic, accuracy }) {
      const user = Auth.currentUser();
      if (!user) return;
      if (!paperTopic) return;
      // ensure goals are loaded
      if (!Array.isArray(goals) || goals.length === 0) {
          try {
              const { data } = await supabase.from('goals').select('*').eq('user_id', user.id);
              if (data) goals = data;
          } catch {
              // ignore
          }
      }

      const updates = [];
      (goals || []).forEach((g) => {
          if (!isTopicMatch(g, paperTopic)) return;
          const current = Number(g.progress || 0);
          const inc = Math.max(5, Math.min(25, Math.round((Number(accuracy) || 0) / 5))); // 5..25
          const next = Math.max(0, Math.min(100, current + inc));
          if (next === current) return;
          updates.push({ id: g.id, next });
      });

      if (!updates.length) return;

      for (const u of updates) {
          try {
              await supabase.from('goals').update({ progress: u.next }).eq('id', u.id);
          } catch {
              // ignore best-effort
          }
      }

      UI.showNotification('Goal progress updated from your paper.', 'success');
      await loadGoals();
  }

  return { loadGoals, updateProgress, updateProgressAfterPaper };
})();