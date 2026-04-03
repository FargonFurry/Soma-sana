// Splash demo + instant diagnosis + onboarding quiz + Driver.js tour
const Onboarding = (() => {
  const STORAGE = {
    splashComplete: 'splashComplete',
    onboardingComplete: 'onboardingComplete',
    instantDiagnosis: 'instantDiagnosis',
  };

  const DEMO_SUBJECT = 'Mathematics';

  const demoQuestions = [
    {
      topic: 'Fractions',
      prompt: 'What is 1/2 + 1/4?',
      options: ['1/3', '3/4', '1/4', '2/3'],
      correctIndex: 1,
      weaknessTag: 'Fractions',
    },
    {
      topic: 'Algebra',
      prompt: 'Solve for x: 2x + 3 = 11',
      options: ['x = 2', 'x = 3', 'x = 4', 'x = 5'],
      correctIndex: 2,
      weaknessTag: 'Algebra',
    },
    {
      topic: 'Word Problems',
      prompt: 'A shop has 60 items. 1/3 are sold. How many are left?',
      options: ['20', '30', '40', '50'],
      correctIndex: 1,
      weaknessTag: 'Word Problems',
    },
  ];

  function getOverlayRoot() {
    return document.getElementById('onboarding-overlay');
  }

  function getOverlayCloseBtn() {
    return document.getElementById('onboarding-overlay-close');
  }

  function setOverlayVisible(visible) {
    const root = getOverlayRoot();
    if (!root) return;
    root.classList.toggle('hidden', !visible);
  }

  function setOverlayTitle(title) {
    const el = document.getElementById('onboarding-overlay-title');
    if (el) el.textContent = title || 'Welcome';
  }

  function setOverlayBody(html) {
    const body = document.getElementById('onboarding-overlay-body');
    if (body) body.innerHTML = html;
  }

  function setCloseVisible(visible) {
    const btn = getOverlayCloseBtn();
    if (!btn) return;
    btn.classList.toggle('hidden', !visible);
  }

  function hideOverlay() {
    setOverlayVisible(false);
  }

  function showOverlay({ title, bodyHtml, closable = true }) {
    setOverlayTitle(title);
    setOverlayBody(bodyHtml);
    setOverlayVisible(true);
    setCloseVisible(closable);
  }

  function wireCloseBehavior() {
    const btn = getOverlayCloseBtn();
    if (!btn) return;
    btn.onclick = () => hideOverlay();
  }

  function coerceNumberInRange(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  function computeInstantDiagnosis(selectedCorrectCount, wrongWeaknesses) {
    // Heuristic: 0-1 correct => lower grade + shorter sessions, 2-3 correct => higher grade + longer sessions.
    const gradeLevel = Math.round(1 + selectedCorrectCount * 2.2); // 1..9 typical
    const clampedGrade = coerceNumberInRange(gradeLevel, 1, 9, 5);

    const weaknessCounts = {};
    for (const t of wrongWeaknesses) weaknessCounts[t] = (weaknessCounts[t] || 0) + 1;
    const mainWeakness = Object.entries(weaknessCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Concept gaps';

    // Recommend shorter sessions when weakness is high (more wrong answers).
    const wrongCount = demoQuestions.length - selectedCorrectCount;
    const recommendedSessionMinutes = wrongCount >= 2 ? 12 : wrongCount === 1 ? 15 : 20;

    const subjects = [DEMO_SUBJECT];
    const weakAreas = Array.from(new Set(wrongWeaknesses.length ? wrongWeaknesses : [mainWeakness]));

    return {
      gradeLevel: clampedGrade,
      mainWeakness,
      recommendedSessionMinutes,
      subjects,
      weakAreas,
    };
  }

  async function runSplashDemo() {
    // Stage 0: splash demo removed (replaced by logged-out landing page).
    // Keep function for backward compatibility; mark as complete and return.
    localStorage.setItem(STORAGE.splashComplete, 'true');
    return;
  }

  function getInstantDiagnosis() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE.instantDiagnosis) || 'null');
    } catch {
      return null;
    }
  }

  function renderOnboardingQuiz({ diagnosis }) {
    const gradeDefault = diagnosis?.gradeLevel || 5;
    const weakAreasDefault = diagnosis?.weakAreas || [];
    const subjectsDefault = diagnosis?.subjects || [DEMO_SUBJECT];

    const subjectOptions = ['Mathematics', 'English', 'Science', 'Social Studies'];
    const weakAreaOptions = ['Algebra', 'Fractions', 'Word Problems', 'Geometry', 'Grammar', 'Reading Comprehension', 'Trigonometry'];

    const subjectChecks = subjectOptions
      .map((s) => {
        const checked = subjectsDefault.includes(s) ? 'checked' : '';
        return `<label class="flex items-center gap-2 border border-[var(--border)] rounded px-3 py-2 cursor-pointer hover:border-[var(--accent)]">
          <input type="checkbox" name="subject" value="${s}" ${checked} />
          <span>${s}</span>
        </label>`;
      })
      .join('');

    const weakChecks = weakAreaOptions
      .map((w) => {
        const checked = weakAreasDefault.includes(w) ? 'checked' : '';
        return `<label class="flex items-center gap-2 border border-[var(--border)] rounded px-3 py-2 cursor-pointer hover:border-[var(--accent)]">
          <input type="checkbox" name="weakArea" value="${w}" ${checked} />
          <span>${w}</span>
        </label>`;
      })
      .join('');

    const body = `
      <div class="space-y-4">
        <div class="text-base font-semibold">Onboarding quiz</div>
        <div class="text-sm text-[var(--text-secondary)]">
          This helps personalize your study plan. You can change it later in Config.
        </div>

        <div>
          <label class="text-sm text-[var(--text-secondary)]">Grade level</label>
          <select id="onboarding-grade" class="mt-1 w-full bg-transparent border border-[var(--border)] rounded p-2">
            ${Array.from({ length: 9 }, (_, i) => i + 1)
              .map((g) => `<option value="${g}" ${g === gradeDefault ? 'selected' : ''}>Grade ${g}</option>`)
              .join('')}
          </select>
        </div>

        <div>
          <div class="text-sm text-[var(--text-secondary)] mb-2">Subjects</div>
          <div class="grid grid-cols-1 gap-2">${subjectChecks}</div>
        </div>

        <div>
          <div class="text-sm text-[var(--text-secondary)] mb-2">Weak areas</div>
          <div class="grid grid-cols-1 gap-2">${weakChecks}</div>
        </div>

        <div class="p-3 rounded border border-[var(--border)]">
          <div class="text-sm text-[var(--text-secondary)]">Instant diagnosis suggestion</div>
          <div class="mt-1">
            <div>Main weakness: <span class="font-semibold">${diagnosis?.mainWeakness || 'Concept gaps'}</span></div>
            <div>Recommended session: <span class="font-semibold">${diagnosis?.recommendedSessionMinutes || 15} minutes</span></div>
          </div>
        </div>

        <div class="pt-1 flex gap-3">
          <button id="onboarding-back" type="button" class="flex-1 border border-[var(--border)] rounded px-4 py-2 text-[var(--text-secondary)]">
            Back
          </button>
          <button id="onboarding-save" type="button" class="flex-1 bg-[var(--accent)] text-white rounded px-4 py-2">
            Save & Start Tour
          </button>
        </div>
      </div>
    `;

    return body;
  }

  async function saveOnboardingToProfiles({ gradeLevel, subjects, weakAreas, diagnosis }) {
    const user = Auth?.currentUser?.();
    if (!user?.id) throw new Error('Not logged in');

    const payload = {
      grade_level: gradeLevel,
      subjects_json: JSON.stringify(subjects || []),
      weak_areas_json: JSON.stringify(weakAreas || []),
      main_weakness: diagnosis?.mainWeakness || null,
      recommended_session_minutes: diagnosis?.recommendedSessionMinutes || null,
    };

    // Ensure profile row exists (it’s created on registration).
    const { error } = await supabase.from('profiles').update(payload).eq('id', user.id);
    if (error) throw error;
    return payload;
  }

  async function maybeRunOnboardingQuiz() {
    if (localStorage.getItem(STORAGE.onboardingComplete)) return;
    if (!Auth?.currentUser?.()) return;

    const diagnosis = getInstantDiagnosis() || {
      gradeLevel: 5,
      mainWeakness: 'Concept gaps',
      recommendedSessionMinutes: 15,
      subjects: [DEMO_SUBJECT],
      weakAreas: [],
    };

    showOverlay({
      title: 'Personalize your experience',
      bodyHtml: renderOnboardingQuiz({ diagnosis }),
      closable: false,
    });

    wireCloseBehavior();
    const backBtn = document.getElementById('onboarding-back');
    const saveBtn = document.getElementById('onboarding-save');

    backBtn?.addEventListener('click', () => hideOverlay());

    saveBtn?.addEventListener('click', async () => {
      try {
        const gradeLevel = coerceNumberInRange(
          document.getElementById('onboarding-grade')?.value,
          1,
          9,
          5
        );

        const subjects = Array.from(document.querySelectorAll('input[name="subject"]:checked')).map(
          (n) => n.value
        );
        const weakAreas = Array.from(document.querySelectorAll('input[name="weakArea"]:checked')).map(
          (n) => n.value
        );

        if (!subjects.length) throw new Error('Please select at least one subject');
        if (!weakAreas.length) throw new Error('Please select at least one weak area');

        await saveOnboardingToProfiles({ gradeLevel, subjects, weakAreas, diagnosis });
        localStorage.setItem(STORAGE.onboardingComplete, 'true');
        hideOverlay();
        startTour();
      } catch (err) {
        console.error('Onboarding: saveOnboardingToProfiles', err);
        window.UI?.showNotification?.(err.message || 'Could not save onboarding', 'error');
        // Don't permanently block the user if profile columns aren't ready yet.
        localStorage.setItem(STORAGE.onboardingComplete, 'true');
        hideOverlay();
        startTour();
      }
    });
  }

  function startTour() {
    // If user reloads, we still allow replay via Config.
    try {
      if (typeof window.driver !== 'function') {
        window.UI?.showNotification?.('Tour unavailable (Driver.js not loaded).', 'error');
        return;
      }

      const driver = window.driver({
        allowClose: true,
        animate: true,
        overlayOpacity: 0.55,
        showProgress: true,
        steps: [
          {
            element: '[data-tab="home"]',
            popover: {
              title: 'Dashboard',
              description: 'See your weak topics, recommendations, and performance trend.',
              side: 'right',
            },
          },
          {
            element: '[data-tab="study"]',
            popover: {
              title: 'Study mode',
              description: 'Generate a practice paper and submit answers to get AI marking + flashcards.',
              side: 'right',
            },
          },
          {
            element: '[data-tab="skill-tree"]',
            popover: {
              title: 'Skill Tree',
              description: 'Track mastery, unlock topics, and run recovery missions when you slip.',
              side: 'right',
            },
          },
          {
            element: '[data-tab="community"]',
            popover: {
              title: 'Community',
              description: 'Connect with friends, ask questions in forums, and join chapters & events.',
              side: 'right',
            },
          },
          {
            element: '[data-tab="config"]',
            popover: {
              title: 'Config',
              description: 'Update theme and replay the onboarding tour any time.',
              side: 'right',
            },
          },
          {
            element: '#ai-interface',
            popover: {
              title: 'AI Assistant',
              description: 'Ask questions in the chat dock (and get marking results after submitting a paper).',
              side: 'top',
            },
          },
        ],
      });

      driver.drive();
    } catch (err) {
      console.error('Onboarding: startTour', err);
      window.UI?.showNotification?.('Could not start tour', 'error');
    }
  }

  return { runSplashDemo, maybeRunOnboardingQuiz, startTour };
})();

window.Onboarding = Onboarding;

