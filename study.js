// Core study logic: paper generation, marking, error analysis
const Study = (() => {
  let currentPaper = null;
  let currentPaperId = null;

  const AI_SERVICE_ERROR =
      'AI service error. Enable Demo Mode or check your API key.';

  async function safeJsonFromResponse(response) {
      try {
          const txt = await response.text();
          if (!txt) return null;
          try {
              return JSON.parse(txt);
          } catch {
              UI.showNotification(AI_SERVICE_ERROR, 'error');
              return null;
          }
      } catch {
          UI.showNotification(AI_SERVICE_ERROR, 'error');
          return null;
      }
  }

  // Phase 1 (stateful learning session UI)
  let focusModeEnabled = false;
  let focusTimerId = null;
  let focusRemainingSeconds = 0;
  let focusRecommendedMinutes = 15;

  let skippedQueue = []; // question indices skipped for retry
  let confidenceByIdx = [];
  let questionTimesMsByIdx = [];
  let questionStartedAtMsByIdx = [];
  let hintLevelByIdx = [];

  function getFocusTimerEl() {
      return document.getElementById('focus-timer');
  }

  function getConfidenceLabel(level) {
      if (level === 'low') return 'Low';
      if (level === 'high') return 'High';
      return 'Medium';
  }

  function detectAnswerType(finalValue) {
      const v = (finalValue || '').trim();
      if (!v) return null;
      // numeric: integer/decimal
      if (/^-?\d+(\.\d+)?$/.test(v)) return 'numeric';
      // algebraic: variable x or equation-like patterns
      if (/[a-zA-Z]/.test(v) && /(=|x|\b[a-zA-Z]\w*\b)/.test(v)) return 'algebraic';
      // equation using digits/operators without variable is still often numeric; treat as numeric
      if (/[\+\-\*\/]/.test(v)) return 'numeric';
      // word/reading
      if (/[a-zA-Z]/.test(v)) return 'word';
      return null;
  }

  function setAnswerTypeIcon(idx, answerType) {
      const iconEl = document.getElementById(`answer-type-icon-${idx}`);
      if (!iconEl) return;
      const map = { numeric: '#', algebraic: 'x', word: 'A' };
      iconEl.textContent = answerType ? map[answerType] || '' : '';
      iconEl.title = answerType ? `Detected: ${answerType}` : '';
  }

  async function applySkipPenalty() {
      if (!APP_CONFIG?.features?.phase1_skipPenalty) return;
      // small XP penalty on skip
      const { data: statsRow } = await supabase
          .from('user_stats')
          .select('total_xp')
          .eq('user_id', Auth.currentUser().id)
          .maybeSingle();
      const currentXp = statsRow?.total_xp || 0;
      const newXp = Math.max(0, currentXp - 5);
      await supabase.from('user_stats').update({ total_xp: newXp }).eq('user_id', Auth.currentUser().id);
      UI.showNotification('Skipped (-5 XP)', 'info');
  }

  function getHintCacheKey(paperId, idx, level) {
      return `studyhub_hint_${paperId}_${idx}_${level}`;
  }

  function normalizeHintText(maybePayload) {
      if (!maybePayload) return '';
      if (typeof maybePayload === 'string') return maybePayload;
      if (typeof maybePayload?.hint === 'string') return maybePayload.hint;
      if (typeof maybePayload?.data?.hint === 'string') return maybePayload.data.hint;
      if (typeof maybePayload?.result?.hint === 'string') return maybePayload.result.hint;
      return maybePayload?.analysis || '';
  }

  function getInstantRecommendedMinutes() {
      try {
          const d = JSON.parse(localStorage.getItem('instantDiagnosis') || 'null');
          const m = d?.recommendedSessionMinutes;
          const n = Number(m);
          return Number.isFinite(n) ? n : 15;
      } catch {
          return 15;
      }
  }

  function isDemoModeEnabled() {
      return localStorage.getItem('demoMode') === '1';
  }

  function getPreferredProvider() {
      try {
          const profileStr = localStorage.getItem('userProfile') || localStorage.getItem('user_profile');
          const fallback = (window.APP_CONFIG?.defaultAIProvider || 'deepseek');
          if (!profileStr) return fallback;
          const profile = JSON.parse(profileStr);
          return profile?.preferred_ai_provider || fallback;
      } catch {
          return (window.APP_CONFIG?.defaultAIProvider || 'deepseek');
      }
  }

  function getProfileRecommendedMinutesSync() {
      // We can't safely do DB reads synchronously; use onboarding suggestion first.
      // If onboarding isn't present, default to 15.
      return getInstantRecommendedMinutes();
  }

  function setFocusMode(enabled, recommendedMinutes = null) {
      focusModeEnabled = !!enabled;
      if (recommendedMinutes && Number.isFinite(Number(recommendedMinutes))) {
          focusRecommendedMinutes = Number(recommendedMinutes);
      } else {
          focusRecommendedMinutes = recommendedMinutes || getProfileRecommendedMinutesSync() || 15;
      }

      // Update hint UI in the current paper (if any)
      document.querySelectorAll('[data-hint-btn]').forEach((btn) => {
          btn.disabled = focusModeEnabled;
          btn.classList.toggle('hidden', focusModeEnabled);
      });
      document.querySelectorAll('[data-hint-text]').forEach((el) => {
          el.classList.toggle('hidden', focusModeEnabled);
      });

      const timerEl = getFocusTimerEl();
      if (timerEl) {
          timerEl.classList.toggle('hidden', !focusModeEnabled);
      }

      if (!focusModeEnabled) {
          if (focusTimerId) clearInterval(focusTimerId);
          focusTimerId = null;
          focusRemainingSeconds = 0;
          if (timerEl) timerEl.textContent = '';
          return;
      }

      // Start timer
      if (focusTimerId) clearInterval(focusTimerId);
      focusRemainingSeconds = Math.max(1, Math.round(focusRecommendedMinutes * 60));
      if (timerEl) {
          timerEl.textContent = `Focus time left: ${focusRemainingSeconds}s`;
      }
      focusTimerId = setInterval(() => {
          focusRemainingSeconds -= 1;
          if (!timerEl) return;
          timerEl.textContent = `Focus time left: ${focusRemainingSeconds}s`;
          if (focusRemainingSeconds <= 0) {
              clearInterval(focusTimerId);
              focusTimerId = null;
              UI.showNotification('Focus session ended. You can submit when ready.', 'success');
          }
      }, 1000);
  }

  function normalizeQuestions(payload) {
      // Accept multiple possible shapes from Edge Function.
      // Supported:
      // - { questions: [...] }
      // - { data: { questions: [...] } }
      // - [ ... ] (array of strings/objects)
      let questions = [];
      if (!payload) return questions;
      if (Array.isArray(payload)) questions = payload;
      else if (Array.isArray(payload.questions)) questions = payload.questions;
      else if (payload.data && Array.isArray(payload.data.questions)) questions = payload.data.questions;
      else if (payload.result && Array.isArray(payload.result.questions)) questions = payload.result.questions;

      // Coerce each item to a question string.
      return questions
          .map((q) => {
              if (typeof q === 'string') return q;
              return q?.question || q?.text || q?.prompt || null;
          })
          .filter(Boolean);
  }

  function normalizeMarkingErrors(payload, paperQuestions) {
      // Supported:
      // - { errors: [{ question, errorType, correction }] }
      // - { data: { errors: [...] } }
      // - [ ... ]
      let errors = [];
      if (!payload) return errors;
      if (Array.isArray(payload)) errors = payload;
      else if (Array.isArray(payload.errors)) errors = payload.errors;
      else if (payload.data && Array.isArray(payload.data.errors)) errors = payload.data.errors;
      else if (payload.result && Array.isArray(payload.result.errors)) errors = payload.result.errors;
      else if (payload.marking && Array.isArray(payload.marking.errors)) errors = payload.marking.errors;

      return (errors || [])
          .map((e) => {
              const questionIndex = typeof e?.questionIndex === 'number' ? e.questionIndex : e?.idx;
              const question =
                  e?.question ||
                  e?.question_text ||
                  (typeof questionIndex === 'number' ? paperQuestions?.[questionIndex] : undefined);

              return {
                  questionIndex: typeof questionIndex === 'number' ? questionIndex : null,
                  question: question || null,
                  errorType: e?.errorType || e?.type || e?.category || 'unknown',
                  correction: e?.correction || e?.fix || e?.recommendedCorrection || null,
              };
          })
          .filter((e) => e.question && e.correction);
  }

  function normalizeAnalysisText(payload) {
      if (!payload) return '';
      if (typeof payload === 'string') return payload;
      return (
          payload?.analysis ?? payload?.data?.analysis ?? payload?.result?.analysis ?? payload?.message ?? ''
      );
  }

  async function generatePaper(topic, difficulty, numQuestions) {
      const userId = Auth.currentUser()?.id;
      if (!userId) throw new Error('Not logged in');

      // Call Edge Function (OpenAI proxy)
      const prompt = `Generate ${numQuestions} ${difficulty} questions on ${topic} for grade 9 (KNEC style). Include 40% basic, 40% exam-level, 20% tricky. Return JSON like {"questions":[string,...]}.`;
      return generatePaperWithCustomPrompt({ userId, topic, difficulty, numQuestions, prompt });
  }

  async function generatePaperWithCustomPrompt({ userId, topic, difficulty, numQuestions, prompt }) {
      if (isDemoModeEnabled()) {
          const qs = Array.from({ length: Math.max(1, Number(numQuestions) || 5) }).map((_, i) => {
              return `${topic} (Demo) — Question ${i + 1} (${difficulty})`;
          });
          const paper = {
              id: Date.now().toString(),
              userId,
              topic,
              difficulty,
              questions: qs,
              answers: [],
              createdAt: new Date().toISOString(),
          };

          await OfflineDB.savePaper(paper);
          currentPaper = paper;
          currentPaperId = paper.id;

          // Best-effort save to Supabase (if available)
          try {
              await supabase.from('papers').insert([{
                  id: paper.id,
                  user_id: userId,
                  topic,
                  difficulty,
                  content: JSON.stringify(qs),
              }]);
          } catch (e) {
              // ignore in demo/offline
          }
          return paper;
      }

      // Centralized paper generation so other Phase 1 features can request specialized prompts.
      const response = await fetch(APP_CONFIG.edgeFunctionUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId, prompt, provider: getPreferredProvider() }),
      });

      const data = await safeJsonFromResponse(response);
      if (!data) {
          // safeJsonFromResponse already notified the user
          throw new Error(AI_SERVICE_ERROR);
      }
      const questions = normalizeQuestions(data);
      if (!questions.length) {
          UI.showNotification(
              'AI service error. Enable Demo Mode or check your API key.',
              'error'
          );
          throw new Error(AI_SERVICE_ERROR);
      }

      const paper = {
          id: Date.now().toString(),
          userId,
          topic,
          difficulty,
          questions,
          answers: [],
          createdAt: new Date().toISOString(),
      };

      // Priority 5: AI audit (best-effort). Non-blocking; attach warning if flagged.
      if (APP_CONFIG?.features?.paperAudit) {
          try {
              const auditPrompt = `Audit these questions for clarity/correctness and flag if unclear. Return JSON {"flagged":boolean,"notes":"..."}.\n\nQuestions: ${JSON.stringify(questions)}`;
              const auditRes = await fetch(APP_CONFIG.edgeFunctionUrl, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ userId, prompt: auditPrompt, provider: getPreferredProvider() }),
              });
              const auditPayload = await safeJsonFromResponse(auditRes);
              const flagged = !!(auditPayload?.flagged ?? auditPayload?.data?.flagged ?? auditPayload?.result?.flagged);
              const notes = auditPayload?.notes ?? auditPayload?.data?.notes ?? auditPayload?.result?.notes ?? '';
              if (flagged) {
                  paper.auditWarning = String(notes || 'Some questions may be unclear or incorrect.');
              }
              // store audit row (best-effort)
              try {
                  await supabase.from('paper_audits').upsert([{ paper_id: paper.id, flagged, notes }]);
              } catch {
                  // ignore
              }
          } catch {
              // ignore audit failures
          }
      }

      await OfflineDB.savePaper(paper);
      try {
          await OfflineDB.recordOfflineActivity?.({ type: 'paper_generated', minutes: 5 });
      } catch {
          // ignore
      }
      currentPaper = paper;
      currentPaperId = paper.id;
      // Also save to Supabase
      await supabase.from('papers').insert([{
          id: paper.id,
          user_id: userId,
          topic,
          difficulty,
          content: JSON.stringify(questions),
      }]);

      return paper;
  }

  async function generatePaperFromDocument({ file, topic, difficulty, num }) {
      const user = Auth.currentUser();
      if (!user) throw new Error('Not logged in');
      if (!file) throw new Error('No file provided');

      // Upload document to Supabase Storage. Bucket name may be configured in your Supabase project.
      const bucket = 'documents';
      const path = `${user.id}_${Date.now()}_${file.name}`;

      const uploadRes = await supabase.storage.from(bucket).upload(path, file);
      if (uploadRes?.error) throw uploadRes.error;

      const publicUrlRes = supabase.storage.from(bucket).getPublicUrl(path);
      const documentUrl = publicUrlRes?.data?.publicUrl || null;

      const prompt = `Extract key concepts from this document and then generate ${num} ${difficulty} questions on ${topic} for grade 9 (KNEC style). Use the document concepts as the basis. Return JSON like {"questions":[string,...]}. Document URL: ${documentUrl || path}`;

      return generatePaperWithCustomPrompt({
          userId: user.id,
          topic,
          difficulty,
          numQuestions: num,
          prompt,
      });
  }

  async function focusedDrill({ topic, difficulty, num }) {
      const user = Auth.currentUser();
      if (!user) throw new Error('Not logged in');

      const raw = (() => {
          try {
              return JSON.parse(localStorage.getItem('last10ErrorTypes') || '[]');
          } catch {
              return [];
          }
      })();

      const counts = {};
      raw.forEach((t) => (counts[t] = (counts[t] || 0) + 1));
      const topTypes = Object.entries(counts)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 2)
          .map(([t]) => t);

      if (!topTypes.length) {
          UI.showNotification('No error patterns yet. Submit a paper first to enable Focused Drill.', 'info');
          throw new Error('No error patterns available');
      }

      const prompt = `Generate ${num} ${difficulty} questions on ${topic} focusing on the following mistake types: ${topTypes.join(', ')}. Return JSON like {"questions":[string,...]}.`;

      return generatePaperWithCustomPrompt({
          userId: user.id,
          topic,
          difficulty,
          numQuestions: num,
          prompt,
      });
  }

  async function retrySkipped() {
      const user = Auth.currentUser();
      if (!user) throw new Error('Not logged in');
      if (!currentPaper || !skippedQueue.length) {
          UI.showNotification('No skipped questions to retry.', 'info');
          return;
      }

      const retryPaper = {
          id: Date.now().toString(),
          userId: user.id,
          topic: currentPaper.topic,
          difficulty: currentPaper.difficulty,
          questions: skippedQueue.map((idx) => currentPaper.questions[idx]).filter(Boolean),
          answers: [],
          createdAt: new Date().toISOString(),
      };

      skippedQueue = [];
      renderPaper(retryPaper);
  }

  function renderPaper(paper) {
      currentPaper = paper;
      currentPaperId = paper.id;

      skippedQueue = [];
      confidenceByIdx = new Array(paper.questions.length).fill(null);
      questionTimesMsByIdx = new Array(paper.questions.length).fill(null);
      questionStartedAtMsByIdx = new Array(paper.questions.length).fill(0).map(() => Date.now());
      hintLevelByIdx = new Array(paper.questions.length).fill(0);

      const container = document.getElementById('viewport-content');
      if (!container) return;

      container.innerHTML = `
        <div class="flex items-start justify-between gap-4 mb-4">
          <div>
            <h2 class="text-xl font-bold">${paper.topic} - ${paper.difficulty}</h2>
            <div class="text-sm text-[var(--text-secondary)] mt-1">
              Answer with Working + Final Answer. Use Skip to retry later.
            </div>
          </div>
          <div class="text-sm text-[var(--text-secondary)] text-right">
            ${focusModeEnabled ? `<div class="font-semibold text-red-500">Focus Mode ON</div>` : '<div class="font-semibold">Focus Mode OFF</div>'}
          </div>
        </div>

        ${paper.auditWarning ? `
          <div class="mb-4 border border-yellow-500/40 bg-yellow-500/10 rounded p-3 text-sm text-[var(--text-secondary)]">
            <div class="font-semibold text-yellow-700">AI audit warning</div>
            <div class="mt-1">${paper.auditWarning}</div>
          </div>
        ` : ''}

        ${paper.questions
            .map((q, idx) => {
                const hintHidden = focusModeEnabled ? 'hidden' : '';
                return `
                  <div class="mb-6 p-4 border border-[var(--border)] rounded-lg">
                    <div class="flex items-start justify-between gap-3">
                      <div class="pr-2">
                        <p class="font-medium mb-2">${idx + 1}. ${q}</p>
                        <div class="text-xs text-[var(--text-secondary)]">Optional: show your steps in Working.</div>
                      </div>
                      <div class="flex flex-col items-end gap-2">
                        <button type="button" id="skip-${idx}" class="skip-btn border border-[var(--border)] text-[var(--text-secondary)] px-3 py-1 rounded text-xs">
                          Skip
                        </button>
                        <button
                          type="button"
                          id="hint-${idx}"
                          data-hint-btn
                          class="hint-btn ${hintHidden} border border-[var(--border)] text-[var(--text-secondary)] px-3 py-1 rounded text-xs"
                        >
                          Hint
                        </button>
                      </div>
                    </div>

                    <div class="mt-3">
                      <label class="text-sm text-[var(--text-secondary)]">Working</label>
                      <textarea id="working-${idx}" rows="3" class="mt-1 w-full border border-[var(--border)] rounded p-2 bg-transparent" placeholder="Write workings..."></textarea>
                    </div>

                    <div class="mt-3">
                      <div class="flex items-center justify-between gap-3">
                        <label class="text-sm text-[var(--text-secondary)]">Final Answer</label>
                        <div class="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                          <span id="answer-type-icon-${idx}" class="inline-flex items-center justify-center w-6 h-6 rounded bg-[var(--accent)]/10 text-[var(--accent)] font-bold"></span>
                        </div>
                      </div>
                      <input id="final-${idx}" type="text" class="mt-1 w-full border border-[var(--border)] rounded p-2 bg-transparent" placeholder="Enter final answer" />
                      <div id="confidence-row-${idx}" class="mt-2 hidden">
                        <div class="text-xs text-[var(--text-secondary)] mb-1">How confident were you?</div>
                        <div class="flex gap-2">
                          <button type="button" id="conf-low-${idx}" class="conf-btn border border-[var(--border)] rounded px-3 py-1 text-xs text-[var(--text-secondary)]">Low</button>
                          <button type="button" id="conf-med-${idx}" class="conf-btn border border-[var(--border)] rounded px-3 py-1 text-xs text-[var(--text-secondary)]">Medium</button>
                          <button type="button" id="conf-high-${idx}" class="conf-btn border border-[var(--border)] rounded px-3 py-1 text-xs text-[var(--text-secondary)]">High</button>
                        </div>
                      </div>
                    </div>

                    <div id="hint-text-${idx}" data-hint-text class="mt-3 ${focusModeEnabled ? 'hidden' : ''} bg-[var(--accent)]/10 border border-[var(--border)] rounded p-3 text-sm text-[var(--text-secondary)]">
                      <span class="font-semibold text-[var(--accent)]">Hint</span>
                      <div class="mt-1" id="hint-text-inner-${idx}"></div>
                    </div>
                  </div>
                `;
            })
            .join('')}

        <div class="flex flex-col sm:flex-row gap-3">
          <button id="submit-paper" class="bg-[var(--accent)] text-white px-4 py-2 rounded flex-1">Submit for Marking</button>
          <button id="save-paper" class="border border-[var(--border)] px-4 py-2 rounded flex-1">Save Draft</button>
        </div>

        <div class="mt-6 border border-[var(--border)] rounded p-4 bg-[var(--bg-secondary)]">
          <div class="font-semibold">Rate this paper</div>
          <div class="text-xs text-[var(--text-secondary)] mt-1">Optional: help improve community papers.</div>
          <div class="mt-3 flex items-center gap-2" id="paper-rating-stars">
            ${[1,2,3,4,5].map((n) => `<button type="button" class="paper-star border border-[var(--border)] rounded px-3 py-2 text-sm" data-star="${n}" aria-label="Rate ${n} stars">⭐</button>`).join('')}
          </div>
          <textarea id="paper-rating-comment" rows="2" class="mt-3 w-full border border-[var(--border)] rounded p-2 bg-transparent" placeholder="Leave a short comment (optional)"></textarea>
          <div class="mt-3 flex gap-2">
            <button id="paper-rating-submit" class="bg-[var(--accent)] text-white px-4 py-2 rounded">Submit rating</button>
            <div id="paper-rating-summary" class="text-sm text-[var(--text-secondary)] flex items-center"></div>
          </div>
        </div>
      `;

      // Sync focus mode UI (disable/hide hint buttons if needed)
      setFocusMode(focusModeEnabled, focusRecommendedMinutes);

      paper.questions.forEach((_, idx) => {
          const skipBtn = document.getElementById(`skip-${idx}`);
          skipBtn?.addEventListener('click', async () => {
              if (skippedQueue.includes(idx)) return;
              skippedQueue.push(idx);
              // Disable inputs for skipped questions
              const workingEl = document.getElementById(`working-${idx}`);
              const finalEl = document.getElementById(`final-${idx}`);
              if (workingEl) workingEl.disabled = true;
              if (finalEl) finalEl.disabled = true;
              skipBtn.textContent = 'Skipped';
              skipBtn.disabled = true;
              await applySkipPenalty();
              document.getElementById('retry-skipped-btn')?.classList.toggle('hidden', skippedQueue.length === 0);
          });

          const finalEl = document.getElementById(`final-${idx}`);
          finalEl?.addEventListener('input', (e) => {
              const answerType = detectAnswerType(e.target.value);
              setAnswerTypeIcon(idx, answerType);
              // show confidence buttons once the user has entered something
              const confidenceRow = document.getElementById(`confidence-row-${idx}`);
              if (!confidenceRow) return;
              if (!confidenceByIdx[idx] && (e.target.value || '').trim().length) {
                  confidenceRow.classList.remove('hidden');
              }
          });
          finalEl?.addEventListener('blur', (e) => {
              const confidenceRow = document.getElementById(`confidence-row-${idx}`);
              if (!confidenceRow) return;
              if (!confidenceByIdx[idx] && (e.target.value || '').trim().length) {
                  confidenceRow.classList.remove('hidden');
              }
          });

          const confButtons = [
              { id: `conf-low-${idx}`, level: 'low' },
              { id: `conf-med-${idx}`, level: 'medium' },
              { id: `conf-high-${idx}`, level: 'high' },
          ];
          confButtons.forEach(({ id, level }) => {
              document.getElementById(id)?.addEventListener('click', () => {
                  confidenceByIdx[idx] = level;
                  // Time stops when user sets confidence
                  questionTimesMsByIdx[idx] = Math.max(0, Date.now() - questionStartedAtMsByIdx[idx]);

                  const confidenceRow = document.getElementById(`confidence-row-${idx}`);
                  if (confidenceRow) confidenceRow.classList.add('hidden');
                  UI.showNotification(`Confidence: ${getConfidenceLabel(level)}`, 'info');
              });
          });

          // progressive hints (levels 1..3)
          const hintBtn = document.getElementById(`hint-${idx}`);
          const hintTextInner = document.getElementById(`hint-text-inner-${idx}`);
          hintBtn?.addEventListener('click', async () => {
              if (focusModeEnabled) return;
              if (skippedQueue.includes(idx)) {
                  UI.showNotification('Skipped questions cannot request hints.', 'info');
                  return;
              }
              const nextLevel = (hintLevelByIdx[idx] % 3) + 1;
              hintLevelByIdx[idx] = nextLevel;

              const cacheKey = getHintCacheKey(currentPaperId, idx, nextLevel);
              const cached = localStorage.getItem(cacheKey);
              if (cached) {
                  if (hintTextInner) hintTextInner.textContent = cached;
                  return;
              }

              const q = paper.questions[idx];
              const prompt = `Give me a hint for this question: ${q}. Return JSON like {"hint":"..."} at level ${nextLevel}/3. Level 1 = direction, Level 2 = method, Level 3 = almost solution. Keep it short.`;

              if (isDemoModeEnabled()) {
                  const demoHints = {
                      1: 'Start by identifying the key rule/formula for this question.',
                      2: 'Set up the steps (or equation) using the given values, then simplify.',
                      3: 'Almost there: isolate the required part and finalize the computation.',
                  };
                  const hintText = demoHints[nextLevel] || demoHints[1];
                  localStorage.setItem(cacheKey, hintText);
                  if (hintTextInner) hintTextInner.textContent = hintText;
                  return;
              }

              const res = await fetch(APP_CONFIG.edgeFunctionUrl, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ userId: Auth.currentUser().id, prompt, provider: getPreferredProvider() }),
              });

              const payload = await safeJsonFromResponse(res);
              const hintText =
                  payload ? normalizeHintText(payload) || '(No hint returned)' : '(No hint returned)';
              localStorage.setItem(cacheKey, hintText);
              if (hintTextInner) hintTextInner.textContent = hintText;
          });
      });

      document
          .getElementById('submit-paper')
          ?.addEventListener('click', () => {
              void submitPaper(paper).catch((e) => {
                  console.error('StudyHub: submitPaper failed', e);
                  // safeJsonFromResponse already notified on AI parse issues
              });
          });
      document.getElementById('save-paper')?.addEventListener('click', () => saveDraft(paper));

      // Rating handlers (best-effort; only works if table exists)
      let selectedStars = 0;
      container.querySelectorAll('.paper-star').forEach((btn) => {
          btn.addEventListener('click', () => {
              selectedStars = Number(btn.dataset.star) || 0;
              container.querySelectorAll('.paper-star').forEach((b) => {
                  b.classList.toggle('bg-[var(--accent)]/10', Number(b.dataset.star) <= selectedStars);
                  b.classList.toggle('border-[var(--accent)]', Number(b.dataset.star) <= selectedStars);
              });
          });
      });

      async function refreshRatingSummary() {
          try {
              const { data } = await supabase.from('paper_ratings').select('rating').eq('paper_id', paper.id).limit(500);
              const rows = data || [];
              const avg = rows.length ? rows.reduce((a, r) => a + Number(r.rating || 0), 0) / rows.length : null;
              const el = document.getElementById('paper-rating-summary');
              if (el) el.textContent = avg == null ? 'No ratings yet.' : `Average: ${avg.toFixed(1)} (${rows.length})`;
          } catch {
              // ignore if table doesn't exist
          }
      }
      void refreshRatingSummary();

      document.getElementById('paper-rating-submit')?.addEventListener('click', async () => {
          try {
              const user = Auth.currentUser();
              if (!user) throw new Error('Log in first.');
              if (!selectedStars) throw new Error('Select a star rating first.');
              const comment = document.getElementById('paper-rating-comment')?.value || null;
              const payload = { paper_id: paper.id, user_id: user.id, rating: selectedStars, comment };
              const { error } = await supabase.from('paper_ratings').upsert([payload]);
              if (error) throw error;
              UI.showNotification('Thanks for your rating!', 'success');
              await refreshRatingSummary();
          } catch (e) {
              UI.showNotification(e.message || 'Could not submit rating', 'error');
          }
      });
  }

  async function submitPaper(paper) {
      const user = Auth.currentUser();
      if (!user) throw new Error('Not logged in');

      // finalize time for unanswered confidence
      for (let i = 0; i < paper.questions.length; i++) {
          if (questionTimesMsByIdx[i] == null) {
              questionTimesMsByIdx[i] = Math.max(0, Date.now() - questionStartedAtMsByIdx[i]);
          }
          if (!confidenceByIdx[i]) confidenceByIdx[i] = 'medium';
      }

      const answersPayload = [];
      for (let i = 0; i < paper.questions.length; i++) {
          const working = document.getElementById(`working-${i}`)?.value || '';
          const finalAnswer = document.getElementById(`final-${i}`)?.value || '';
          answersPayload.push({ working, finalAnswer });
      }
      // Keep edge-function compatibility: send an array of strings (like previous versions),
      // while still including Working and Final answer information.
      const answersForEdge = answersPayload.map((a) => {
          const w = (a.working || '').trim();
          const f = (a.finalAnswer || '').trim();
          return `${w ? `Working: ${w}\n` : ''}Final: ${f}`.trim();
      });

      let result = null;
      if (isDemoModeEnabled()) {
          const errors = [];
          const errorTypes = ['conceptual', 'arithmetic', 'misreading', 'careless', 'strategy'];
          for (let i = 0; i < paper.questions.length; i++) {
              const final = (answersPayload[i]?.finalAnswer || '').trim().toLowerCase();
              const has = !!final;
              const sum = final.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
              const isCorrect = final.includes('correct') || final.includes('right') || (has && sum % 2 === 0);
              if (!isCorrect) {
                  errors.push({
                      questionIndex: i,
                      errorType: errorTypes[i % errorTypes.length],
                      correction: 'Demo correction: revisit the key step and try again.',
                  });
              }
          }
          result = {
              analysis: 'Demo marking completed. (Demo Mode is ON.)',
              errors,
          };
      } else {
          const response = await fetch(APP_CONFIG.edgeFunctionUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                  userId: user.id,
                  prompt: `Mark these answers: ${JSON.stringify(
                      answersForEdge
                  )} for questions: ${JSON.stringify(
                      paper.questions
                  )}. For each question, classify errors (conceptual, arithmetic, misreading, time_pressure) and provide correction. Return JSON like {"analysis":"...","errors":[{"questionIndex":number,"errorType":string,"correction":string}]}.`,
                  provider: getPreferredProvider(),
              })
          });
          result = await safeJsonFromResponse(response);
          if (!result) {
              // safeJsonFromResponse already notified the user
              throw new Error(AI_SERVICE_ERROR);
          }
      }
      const analysisText = normalizeAnalysisText(result);
      const errors = normalizeMarkingErrors(result, paper.questions);
      // Priority 1 fix: if Edge Function returned an unexpected JSON shape,
      // normalize may produce empty questions/errors without triggering a crash.
      // We show a clear user notification in that case.
      if (
          (!analysisText || analysisText.trim().length === 0) &&
          (!errors || errors.length === 0)
      ) {
          const hasKnownKeys =
              Array.isArray(result?.errors) ||
              Array.isArray(result?.data?.errors) ||
              Array.isArray(result?.result?.errors) ||
              Array.isArray(result?.marking?.errors) ||
              !!result?.analysis ||
              !!result?.data?.analysis ||
              !!result?.result?.analysis;
          if (!hasKnownKeys) {
              UI.showNotification(
                  AI_SERVICE_ERROR,
                  'error'
              );
          }
      }

      const errorIdxs = Array.from(new Set(errors.map((e) => e.questionIndex).filter((n) => typeof n === 'number')));
      const accuracy = paper.questions.length ? ((paper.questions.length - errorIdxs.length) / paper.questions.length) * 100 : 0;
      const firstTwoCorrect = paper.questions.length >= 2 && !errorIdxs.includes(0) && !errorIdxs.includes(1);

      // Phase 3: gamification rewards + daily target checkbox
      const todayKey = new Date().toISOString().slice(0, 10);
      const dailyTargetKey = `daily_target_done_${todayKey}`;
      if (localStorage.getItem(dailyTargetKey) !== '1') {
          try {
              if (window.Gamification?.awardXP) await window.Gamification.awardXP(user.id, 10, 'daily_target_reward');
              if (window.Gamification?.awardStudyCoins) await window.Gamification.awardStudyCoins(user.id, 2, 'daily_target_reward');
              UI.showNotification('Daily target reward: +10 XP, +2 coins', 'success');
          } catch (e) {
              console.error('StudyHub: daily target reward failed', e);
          } finally {
              localStorage.setItem(dailyTargetKey, '1');
          }
      }

      try {
          if (window.Gamification?.updateStreak) await window.Gamification.updateStreak(user.id);
          if (window.Gamification?.awardXP) await window.Gamification.awardXP(user.id, 20, 'session_completion');
          if (window.Gamification?.awardStudyCoins) {
              // Completing a paper +5 coins, plus session completion reward +2 coins
              await window.Gamification.awardStudyCoins(user.id, 5, 'paper_completed');
              await window.Gamification.awardStudyCoins(user.id, 2, 'session_completion');
          }
      } catch (e) {
          console.error('StudyHub: gamification session completion failed', e);
      }

      // Priority 4: badge awarding after paper submit (best-effort)
      try {
          if (window.Gamification?.maybeAwardBadgesAfterPaper) {
              await window.Gamification.maybeAwardBadgesAfterPaper({ userId: user.id, paperTopic: paper.topic, accuracy });
          }
      } catch {
          // ignore
      }

      // Update local mistake pattern engine (last 10 errors)
      const newErrorTypes = (errors || []).map((e) => e.errorType).filter(Boolean);
      try {
          const existing = JSON.parse(localStorage.getItem('last10ErrorTypes') || '[]');
          const merged = [...existing, ...newErrorTypes].slice(-10);
          localStorage.setItem('last10ErrorTypes', JSON.stringify(merged));
      } catch {
          localStorage.setItem('last10ErrorTypes', JSON.stringify(newErrorTypes.slice(-10)));
      }

      // Display analysis in AI chat (with visual error tagging)
      const chatContainer = document.getElementById('chat-messages');
      const analysisMsg = document.createElement('div');
      analysisMsg.className = 'bg-[var(--accent)]/10 p-2 rounded';

      const colorFor = (type) => {
          const t = (type || '').toLowerCase();
          if (t.includes('concept')) return 'background:#fee2e2;color:#991b1b;padding:2px 6px;border-radius:6px;font-weight:600;';
          if (t.includes('arith') || t.includes('careless')) return 'background:#ffedd5;color:#9a3412;padding:2px 6px;border-radius:6px;font-weight:600;';
          return 'background:#dbeafe;color:#1d4ed8;padding:2px 6px;border-radius:6px;font-weight:600;';
      };

      const errorListHtml = (errors || []).slice(0, 10).map((e, i) => {
          const qIndex = e.questionIndex != null ? e.questionIndex + 1 : i + 1;
          const errTag = `<span style="${colorFor(e.errorType)}">${(e.errorType || 'unknown')}</span>`;
          const fixBtn1 = `<button type="button" class="redo-similar-btn bg-[var(--accent)]/10 hover:bg-[var(--accent)]/20 text-[var(--accent)] border border-[var(--accent)] px-2 py-1 rounded text-xs mr-2" data-err-idx="${i}" data-error-type="${e.errorType}" data-question-index="${e.questionIndex ?? ''}">Redo 3 similar questions</button>`;
          const fixBtn2 = `<button type="button" class="review-concept-btn bg-transparent hover:bg-gray-100 text-[var(--text-secondary)] border border-[var(--border)] px-2 py-1 rounded text-xs" data-err-idx="${i}" data-error-type="${e.errorType}">Review concept</button>`;

          return `
            <div class="mt-2">
              <div class="text-sm">
                Q${qIndex}: ${errTag}
              </div>
              <div class="text-xs text-[var(--text-secondary)] mt-1">Correction: ${e.correction || ''}</div>
              <div class="mt-2 flex flex-wrap gap-2">
                ${fixBtn1}
                ${fixBtn2}
              </div>
            </div>
          `;
      }).join('');

      analysisMsg.innerHTML = `
        <div><strong>Marking Results:</strong></div>
        <div class="text-sm mt-1">${analysisText || '(No analysis returned)'}</div>
        ${errorListHtml ? `<div class="mt-2">${errorListHtml}</div>` : '<div class="text-xs text-[var(--text-secondary)] mt-2">No errors found.</div>'}
      `;
      chatContainer.appendChild(analysisMsg);

      // Bind Fix Action buttons
      const redoButtons = analysisMsg.querySelectorAll('.redo-similar-btn');
      redoButtons.forEach((btn) => {
          btn.addEventListener('click', async () => {
              const errIdx = Number(btn.dataset.errIdx);
              const err = errors[errIdx];
              const types = err?.errorType || 'conceptual';
              await focusedDrillThroughFixAction({ topic: paper.topic, difficulty: paper.difficulty, errorType: types });
          });
      });
      const reviewButtons = analysisMsg.querySelectorAll('.review-concept-btn');
      reviewButtons.forEach((btn) => {
          btn.addEventListener('click', () => {
              const errIdx = Number(btn.dataset.errIdx);
              const err = errors[errIdx];
              UI.showNotification('Review concept is pending skill-tree wiring (Phase 2).', 'info');
              // Still show a lightweight modal to satisfy the UX
              showSimpleConceptModal(err?.errorType || 'concept', err?.correction || '');
          });
      });

      // Generate flashcards from mistakes
      if (errors && errors.length) {
          for (const err of errors) {
              await Flashcards.createFromError(err.question, err.errorType, err.correction);
          }
      }

      // Phase 2: update skill tree mastery + fast-track + recovery integration
      try {
          if (window.SkillTree?.updateTopicProgressAfterPaper) {
              await window.SkillTree.updateTopicProgressAfterPaper({
                  paper,
                  accuracy,
                  errors,
                  firstTwoCorrect,
              });
          }
      } catch (e) {
          console.error('StudyHub: SkillTree update failed', e);
      }

      // Stage 1: auto-update Goals progress when paper topic matches goal target
      try {
          if (window.Goals?.updateProgressAfterPaper) {
              await window.Goals.updateProgressAfterPaper({ paperTopic: paper.topic, accuracy });
          }
      } catch (e) {
          console.error('StudyHub: Goals update failed', e);
      }

      // Phase 3: clutch bonus (best-effort)
      try {
          if (window.Gamification?.awardXP && window.Gamification?.awardStudyCoins) {
              const currentTopic = paper.topic;
              const { data: prevPerfRows } = await supabase
                  .from('performance')
                  .select('paper_id, created_at, results')
                  .eq('user_id', user.id)
                  .order('created_at', { ascending: false })
                  .limit(10);

              const prevPapersToFetch = (prevPerfRows || [])
                  .filter((r) => r?.paper_id && r.paper_id !== paper.id)
                  .slice(0, 8)
                  .map((r) => r.paper_id);

              const { data: paperRows } = prevPapersToFetch.length
                  ? await supabase.from('papers').select('id, topic, content').in('id', prevPapersToFetch)
                  : { data: [] };

              const paperById = {};
              (paperRows || []).forEach((p) => (paperById[p.id] = p));

              const prevTopicAccuracies = [];
              for (const row of prevPerfRows || []) {
                  const pid = row.paper_id;
                  const p = paperById[pid];
                  if (!p || p.topic !== currentTopic) continue;

                  const qCount = (() => {
                      try {
                          const arr = JSON.parse(p.content || '[]');
                          return Array.isArray(arr) ? arr.length : 0;
                      } catch {
                          return 0;
                      }
                  })();

                  const prevErrors = row?.results?.errors;
                  if (!qCount || !Array.isArray(prevErrors)) continue;

                  const prevAcc = ((qCount - prevErrors.length) / qCount) * 100;
                  prevTopicAccuracies.push(prevAcc);
              }

              const last3 = prevTopicAccuracies.slice(0, 3);
              if (last3.length === 3) {
                  const prevAvg = last3.reduce((a, b) => a + b, 0) / 3;
                  const improvedBy = accuracy - prevAvg;
                  if (prevAvg < 70 && improvedBy > 20) {
                      await window.Gamification.awardXP(user.id, 30, 'clutch_bonus');
                      await window.Gamification.awardStudyCoins(user.id, 3, 'clutch_bonus');
                      UI.showNotification('Clutch bonus: +30 XP, +3 coins', 'success');
                  }
              }
          }
      } catch (e) {
          console.error('StudyHub: clutch bonus failed', e);
      }

      // Save performance data
      const storedResults = {
          ...result,
          analysis: analysisText,
          errors,
          clientMeta: {
              confidenceByIdx,
              questionTimesMsByIdx,
              skippedQueue,
              paperDifficulty: paper.difficulty,
          },
      };
      await supabase.from('performance').insert([{
          user_id: user.id,
          paper_id: paper.id,
          results: storedResults,
          confidence: confidenceByIdx,
          question_times_ms: questionTimesMsByIdx,
          skipped_questions: skippedQueue,
      }]);

      try {
          await OfflineDB.recordOfflineActivity?.({ type: 'paper_submitted', minutes: 15 });
      } catch {
          // ignore
      }

      // Phase 4: best-effort activity feed insert
      try {
          if (window.CommunityActivity?.render) {
              // no-op, just to ensure module is loaded in some builds
          }
          const metadata = {
              topic: paper.topic,
              difficulty: paper.difficulty,
              accuracy: Math.round(accuracy),
              paperId: paper.id,
          };
          await supabase.from('activity_feed').insert([{
              user_id: user.id,
              type: 'paper_completed',
              metadata_json: metadata,
          }]);
      } catch (e) {
          // ignore if schema differs
      }

      // Session summary screen modal
      const skippedSnapshot = [...skippedQueue];
      renderSessionSummaryModal({
          paper,
          accuracy,
          errors,
          mainMistakeType: (errors || []).reduce((acc, e) => {
              const k = e.errorType || 'unknown';
              acc[k] = (acc[k] || 0) + 1;
              return acc;
          }, {}),
          questionTimesMsByIdx,
      });

      // Show retry button after submission if needed
      // Priority 2 fix: clear skipped state so the retry button doesn't persist.
      skippedQueue = [];
      confidenceByIdx = confidenceByIdx || [];
      hintLevelByIdx = hintLevelByIdx || [];
      questionTimesMsByIdx = questionTimesMsByIdx || [];
      questionStartedAtMsByIdx = questionStartedAtMsByIdx || [];
      document.getElementById('retry-skipped-btn')?.classList.add('hidden');

      // ---- helpers inside submitPaper ----
      async function focusedDrillThroughFixAction({ topic, difficulty, errorType }) {
          // Generate 3 similar questions via the AI edge function
          const qCount = 3;
          const prompt = `Generate ${qCount} ${difficulty} questions on ${topic} that specifically target the common mistake type: ${errorType}. Return JSON like {"questions":[string,...]}.`;
          const newPaper = await generatePaperWithCustomPrompt({ userId: user.id, topic, difficulty, numQuestions: qCount, prompt });
          renderPaper(newPaper);
      }

      function showSimpleConceptModal(title, correction) {
          const existing = document.getElementById('concept-modal');
          existing?.remove();
          const overlay = document.createElement('div');
          overlay.id = 'concept-modal';
          overlay.className = 'fixed inset-0 z-[1100] bg-black/50 flex items-center justify-center p-4';
          overlay.innerHTML = `
            <div class="bg-[var(--bg-secondary)] border border-[var(--border)] rounded-lg w-full max-w-xl overflow-hidden">
              <div class="p-4 border-b border-[var(--border)] flex items-center justify-between">
                <div class="font-bold">Review concept</div>
                <button type="button" class="text-sm text-[var(--text-secondary)] hover:opacity-80" id="concept-modal-close">Close</button>
              </div>
              <div class="p-4 text-sm text-[var(--text-secondary)] space-y-3">
                <div><span class="font-semibold text-[var(--text-primary)]">${title}</span> is one of your common error patterns.</div>
                <div class="p-3 rounded border border-[var(--border)] bg-[var(--bg-primary)]">
                  <div class="font-semibold mb-1">Suggested correction</div>
                  <div>${correction || 'Check your marking feedback.'}</div>
                </div>
                <div class="text-xs">
                  Skill tree wiring comes in Phase 2. For now, use the correction + flashcards.
                </div>
              </div>
            </div>
          `;
          document.body.appendChild(overlay);
          overlay.querySelector('#concept-modal-close')?.addEventListener('click', () => overlay.remove());
          overlay.addEventListener('click', (e) => {
              if (e.target === overlay) overlay.remove();
          });
      }

      function renderSessionSummaryModal({ paper, accuracy, errors, mainMistakeType, questionTimesMsByIdx }) {
          const existing = document.getElementById('session-summary-modal');
          existing?.remove();
          const mainMistake = Object.entries(mainMistakeType || {}).sort((a, b) => b[1] - a[1])[0]?.[0] || 'unknown';

          const avgSeconds = (questionTimesMsByIdx || []).length
              ? questionTimesMsByIdx.reduce((a, b) => a + (b || 0), 0) / (questionTimesMsByIdx.length * 1000)
              : 0;

          // benchmark from local history
          const benchKey = `time_benchmark_${paper.difficulty}`;
          let past = [];
          try {
              past = JSON.parse(localStorage.getItem(benchKey) || '[]');
          } catch {
              past = [];
          }
          const benchAvg = past.length ? past.reduce((a, b) => a + b, 0) / past.length : null;
          const timeLabel = benchAvg == null ? 'Time benchmark will appear after a few sessions.' : avgSeconds > benchAvg * 1.15 ? 'You were slow compared to your benchmark.' : avgSeconds < benchAvg * 0.85 ? 'You were fast compared to your benchmark.' : 'Your pacing matched your benchmark.';

          // update benchmark history
          if (benchAvg == null || Number.isFinite(avgSeconds)) {
              const next = [...past, avgSeconds].slice(-20);
              localStorage.setItem(benchKey, JSON.stringify(next));
          }

          const overlay = document.createElement('div');
          overlay.id = 'session-summary-modal';
          overlay.className = 'fixed inset-0 z-[1100] bg-black/50 flex items-center justify-center p-4';
          overlay.innerHTML = `
            <div class="bg-[var(--bg-secondary)] border border-[var(--border)] rounded-lg w-full max-w-2xl overflow-hidden">
              <div class="p-4 border-b border-[var(--border)] flex items-center justify-between">
                <div class="font-bold">Session Summary</div>
                <button type="button" class="text-sm text-[var(--text-secondary)] hover:opacity-80" id="session-summary-close">Close</button>
              </div>
              <div class="p-4 space-y-4 text-sm text-[var(--text-secondary)]">
                <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div class="p-3 rounded border border-[var(--border)] bg-[var(--bg-primary)]">
                    <div class="font-semibold text-[var(--text-primary)]">Accuracy</div>
                    <div class="text-2xl font-bold text-[var(--accent)]">${Math.round(accuracy)}%</div>
                  </div>
                  <div class="p-3 rounded border border-[var(--border)] bg-[var(--bg-primary)]">
                    <div class="font-semibold text-[var(--text-primary)]">Main mistake</div>
                    <div class="text-lg font-semibold">${mainMistake}</div>
                  </div>
                </div>

                <div class="p-3 rounded border border-[var(--border)] bg-[var(--bg-primary)]">
                  <div class="font-semibold text-[var(--text-primary)]">Time performance</div>
                  <div class="mt-1">${timeLabel}</div>
                  <div class="text-xs mt-1">Average time per question: <span class="font-semibold">${avgSeconds.toFixed(1)}s</span></div>
                </div>

                <div class="flex flex-col sm:flex-row gap-2">
                  <button id="summary-new-paper" class="bg-[var(--accent)] text-white px-4 py-2 rounded flex-1">Start another paper</button>
                  <button id="summary-review-flashcards" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded flex-1">Review flashcards</button>
                  <button id="summary-focused-drill" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded flex-1">Focused drill</button>
                  ${skippedSnapshot.length ? `<button id="summary-retry-skipped" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded flex-1">Retry skipped</button>` : ''}
                </div>
              </div>
            </div>
          `;

          document.body.appendChild(overlay);

          overlay.querySelector('#session-summary-close')?.addEventListener('click', () => overlay.remove());
          overlay.addEventListener('click', (e) => {
              if (e.target === overlay) overlay.remove();
          });

          overlay.querySelector('#summary-new-paper')?.addEventListener('click', () => overlay.remove());

          overlay.querySelector('#summary-review-flashcards')?.addEventListener('click', () => {
              overlay.remove();
              if (window.Flashcards?.renderReview) {
                  void window.Flashcards.renderReview();
              } else {
                  document.querySelector('.sidebar-item[data-tab="home"]')?.click();
              }
          });

          overlay.querySelector('#summary-focused-drill')?.addEventListener('click', async () => {
              overlay.remove();
              await focusedDrillFromSummary(paper);
          });

          overlay.querySelector('#summary-retry-skipped')?.addEventListener('click', async () => {
              overlay.remove();
              await retrySkippedFromSnapshot(skippedSnapshot);
          });

          async function focusedDrillFromSummary(p) {
              const topic = p.topic;
              const difficulty = p.difficulty;
              const num = Math.min(5, p.questions.length);
              await focusedDrill({ topic, difficulty, num });
          }
      }

      async function retrySkippedFromSnapshot(queue) {
          if (!queue || !queue.length) {
              UI.showNotification('No skipped questions to retry.', 'info');
              return;
          }
          const retryPaper = {
              id: Date.now().toString(),
              userId: user.id,
              topic: paper.topic,
              difficulty: paper.difficulty,
              questions: queue.map((idx) => paper.questions[idx]).filter(Boolean),
              createdAt: new Date().toISOString(),
          };
          // renderPaper() resets session state arrays (including skippedQueue), so we only need to render.
          confidenceByIdx = [];
          questionTimesMsByIdx = [];
          questionStartedAtMsByIdx = [];
          hintLevelByIdx = [];
          renderPaper(retryPaper);
      }
  }

  async function saveDraft(paper) {
      // Just offline save
      await OfflineDB.savePaper(paper);
      UI.showNotification('Draft saved', 'success');
  }

  return {
      generatePaper,
      renderPaper,
      currentPaper,
      // Phase 1 UI controls
      setFocusMode,
      getRecommendedSessionMinutes: getProfileRecommendedMinutesSync,
      // Phase 1 learning session extensions
      generatePaperFromDocument,
      focusedDrill,
      retrySkipped,
  };
})();