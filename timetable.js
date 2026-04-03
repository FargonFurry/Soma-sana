// Timetable builder and sync
const Timetable = (() => {
  let timetable = APP_CONFIG.defaultTimetable;

  async function loadTimetable() {
      const { data } = await supabase.from('timetable').select('*').eq('user_id', Auth.currentUser().id).single();
      if (data) timetable = data.schedule;
      renderTimetable();
  }

  function renderTimetable() {
      const container = document.getElementById('viewport-content');
      container.innerHTML = `
          <h2 class="text-xl font-bold mb-4">Weekly Timetable</h2>
          <div class="grid grid-cols-7 gap-2">
              ${Object.keys(timetable).map(day => `
                  <div class="border border-[var(--border)] rounded p-2">
                      <div class="font-bold mb-2">${day}</div>
                      <div id="day-${day}" class="space-y-1">
                          ${timetable[day].map((slot, idx) => `
                            <div class="text-sm flex items-center justify-between gap-2 border border-[var(--border)] rounded px-2 py-1 bg-[var(--bg-secondary)]"
                                 data-slot="1"
                                 data-day="${day}"
                                 data-idx="${idx}"
                                 title="Double-click to edit">
                              <div class="truncate">
                                <span class="font-semibold">${slot.subject}</span>
                                <span class="text-[var(--text-secondary)]">(${slot.start}-${slot.end})</span>
                              </div>
                              <button type="button"
                                      class="delete-slot text-xs px-2 py-0.5 rounded border border-[var(--border)] text-[var(--text-secondary)] hover:bg-black/5"
                                      data-day="${day}"
                                      data-idx="${idx}"
                                      aria-label="Delete slot">✕</button>
                            </div>
                          `).join('')}
                      </div>
                      <button class="add-slot text-xs mt-2 text-[var(--accent)]" data-day="${day}">+ Add</button>
                  </div>
              `).join('')}
          </div>
          <button id="optimize-timetable" class="mt-4 bg-[var(--accent)] text-white px-4 py-2 rounded">Optimize with AI</button>
      `;
      document.querySelectorAll('.add-slot').forEach(btn => {
          btn.addEventListener('click', () => addSlot(btn.dataset.day));
      });

      container.querySelectorAll('[data-slot="1"]').forEach((row) => {
        row.addEventListener('dblclick', () => {
          const day = row.dataset.day;
          const idx = Number(row.dataset.idx);
          void editSlot(day, idx);
        });
      });

      container.querySelectorAll('.delete-slot').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const day = btn.dataset.day;
          const idx = Number(btn.dataset.idx);
          void deleteSlot(day, idx);
        });
      });

      document.getElementById('optimize-timetable').addEventListener('click', () => {
        if (!confirm('Optimize your timetable with AI? This will overwrite your current schedule.')) return;
        void optimizeWithAI();
      });
  }

  async function addSlot(day) {
      const subject = prompt('Subject?');
      const start = prompt('Start time (e.g., 09:00)');
      const end = prompt('End time');
      if (subject && start && end) {
          timetable[day].push({ subject, start, end });
          await saveTimetable();
          renderTimetable();
      }
  }

  async function editSlot(day, idx) {
      if (!day || !Number.isFinite(idx)) return;
      const slots = timetable[day] || [];
      const existing = slots[idx];
      if (!existing) return;

      const subject = prompt('Subject?', existing.subject || '');
      if (subject == null) return;
      const start = prompt('Start time (e.g., 09:00)', existing.start || '');
      if (start == null) return;
      const end = prompt('End time', existing.end || '');
      if (end == null) return;

      const next = { ...existing, subject: String(subject).trim(), start: String(start).trim(), end: String(end).trim() };
      if (!next.subject || !next.start || !next.end) {
          UI.showNotification('Slot update cancelled (missing fields).', 'info');
          return;
      }

      slots[idx] = next;
      timetable[day] = slots;
      await saveTimetable();
      renderTimetable();
      UI.showNotification('Slot updated.', 'success');
  }

  async function deleteSlot(day, idx) {
      if (!day || !Number.isFinite(idx)) return;
      const slots = timetable[day] || [];
      const existing = slots[idx];
      if (!existing) return;
      const ok = confirm(`Delete this slot?\n\n${existing.subject} (${existing.start}-${existing.end})`);
      if (!ok) return;

      slots.splice(idx, 1);
      timetable[day] = slots;
      await saveTimetable();
      renderTimetable();
      UI.showNotification('Slot deleted.', 'info');
  }

  async function saveTimetable() {
      await supabase.from('timetable').upsert({ user_id: Auth.currentUser().id, schedule: timetable });
  }

  async function optimizeWithAI() {
      const weakTopics = await LearningIntel.getWeakTopics();
      if (localStorage.getItem('demoMode') === '1') {
          // Demo: create a simple schedule focused on weak topics (if available)
          const topic = weakTopics?.[0]?.topic || 'Mathematics';
          const next = {
              Monday: [{ subject: topic, start: '18:00', end: '19:00' }],
              Tuesday: [{ subject: topic, start: '18:00', end: '19:00' }],
              Wednesday: [{ subject: topic, start: '18:00', end: '19:00' }],
              Thursday: [{ subject: topic, start: '18:00', end: '19:00' }],
              Friday: [{ subject: topic, start: '18:00', end: '19:00' }],
              Saturday: [],
              Sunday: [],
          };
          timetable = next;
          await saveTimetable();
          renderTimetable();
          UI.showNotification('Demo mode: timetable generated.', 'success');
          return;
      }

      const provider = (() => {
          try {
              const profileStr = localStorage.getItem('userProfile');
              if (!profileStr) return 'openai';
              return JSON.parse(profileStr)?.preferred_ai_provider || 'openai';
          } catch {
              return 'openai';
          }
      })();
      let tokenPresent = false;
      try {
          const sessionRes = await supabase?.auth?.getSession?.();
          tokenPresent = !!sessionRes?.data?.session?.access_token;
      } catch {
          tokenPresent = false;
      }
      // #region agent log
      fetch('http://127.0.0.1:7884/ingest/aab067f7-8f83-4554-b3f5-3e9df2085127', {
          method: 'POST',
          headers: {
              'Content-Type': 'application/json',
              'X-Debug-Session-Id': 'f6a665',
          },
          body: JSON.stringify({
              sessionId: 'f6a665',
              runId: 'pre-fix',
              hypothesisId: 'H1',
              location: 'timetable.js:optimizeWithAI',
              message: 'edge_function_auth_token_presence',
              data: { tokenPresent, authorizationHeaderSet: false },
              timestamp: Date.now(),
          }),
      }).catch(() => {});
      // #endregion
      // Call AI to suggest optimized schedule
      const response = await fetch(APP_CONFIG.edgeFunctionUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
              userId: Auth.currentUser().id,
              prompt: `Given current timetable: ${JSON.stringify(timetable)} and weak topics: ${JSON.stringify(weakTopics)}, suggest a reorganized weekly schedule focusing weak topics in high-focus hours. Return JSON schedule.`,
              provider,
          })
      });
      const result = await response.json();
      timetable = result.schedule;
      await saveTimetable();
      renderTimetable();
      UI.showNotification('Timetable optimized with AI', 'success');
  }

  function getCurrentActivity() {
      const now = new Date();
      const day = now.toLocaleDateString('en-US', { weekday: 'long' });
      const hour = now.getHours();
      const minute = now.getMinutes();
      const currentTime = `${hour.toString().padStart(2,'0')}:${minute.toString().padStart(2,'0')}`;
      const slots = timetable[day] || [];
      return slots.find(slot => slot.start <= currentTime && slot.end >= currentTime);
  }

  return { loadTimetable, getCurrentActivity };
})();