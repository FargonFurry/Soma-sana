// Flashcards with spaced repetition (SM-2 simplified)
const Flashcards = (() => {
  let activeReview = {
    cards: [],
    idx: 0,
    timerId: null,
    timerRemaining: 0,
    timerSeconds: 5,
    deckMode: 'mixed',
    reverse: false,
    awaitingQuality: false,
    timeExpired: false,
    userInput: '',
  };

  function getFlashcardEaseTier(card) {
    const ef = Number(card?.ease_factor ?? 2.5);
    if (ef >= 2.7) return 'easy';
    if (ef >= 2.2) return 'medium';
    return 'hard';
  }

  function parseErrorTypeFromFront(front) {
    if (!front || typeof front !== 'string') return null;
    const m = front.match(/\(([^)]+)\)\s*$/);
    return m?.[1] || null;
  }

  function getCardBucketKey(card) {
    // Prefer explicit topic metadata if present; otherwise fall back to errorType parsed from the card front.
    return card?.topic_id ?? card?.topicId ?? card?.topic ?? parseErrorTypeFromFront(card?.front) ?? 'default';
  }

  function clamp(n, min, max) {
    const x = Number(n);
    if (!Number.isFinite(x)) return min;
    return Math.max(min, Math.min(max, x));
  }

  function computeForgettingCurveStrengthBars(card) {
    // Heuristic: uses ease_factor + time until next_review relative to interval.
    const ef = Number(card?.ease_factor ?? 2.5);
    const intervalDays = Number(card?.interval ?? 1);
    const nextReview = card?.next_review ? new Date(card.next_review).getTime() : Date.now();
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    const ease01 = clamp((ef - 1.3) / (3 - 1.3), 0, 1);
    const timeRemainingDays = clamp((nextReview - now) / dayMs, 0, intervalDays || 1);
    const timeRatio = clamp(timeRemainingDays / (intervalDays || 1), 0, 1);

    const nowStrength = clamp(20 + 80 * ease01 * timeRatio, 0, 100);
    const midStrength = clamp(20 + 80 * ease01 * 0.5, 0, 100);
    const reviewStrength = clamp(20 + 80 * ease01 * 0, 0, 100);

    return {
      labels: ['Now', 'Mid', 'At review'],
      values: [nowStrength, midStrength, reviewStrength],
    };
  }

  function getChartAccent() {
    try {
      const root = getComputedStyle(document.documentElement);
      return root.getPropertyValue('--accent').trim() || '#3b82f6';
    } catch {
      return '#3b82f6';
    }
  }

  function renderForgettingCurveChart(card) {
    if (localStorage.getItem('performanceMode') === '1') return;
    if (typeof Chart === 'undefined') return;
    const canvas = document.getElementById('forgetting-curve-chart');
    if (!canvas) return;

    // Store chart on window to allow updates
    if (!window.__forgettingCurveChart) window.__forgettingCurveChart = null;
    const chart = window.__forgettingCurveChart;
    if (chart) {
      chart.destroy();
      window.__forgettingCurveChart = null;
    }

    const bars = computeForgettingCurveStrengthBars(card);
    window.__forgettingCurveChart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: bars.labels,
        datasets: [
          {
            label: 'Memory strength (%)',
            data: bars.values,
            backgroundColor: `${getChartAccent()}55`,
            borderColor: getChartAccent(),
            borderWidth: 1,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          y: {
            min: 0,
            max: 100,
            ticks: { stepSize: 20 },
          },
        },
      },
    });
  }

  function clearTimer() {
    if (activeReview.timerId) clearInterval(activeReview.timerId);
    activeReview.timerId = null;
    activeReview.awaitingQuality = false;
    activeReview.timeExpired = false;
  }

  function stopAndRevealOnTimeoutIfEmpty() {
    const inputEl = document.getElementById('flashcard-user-input');
    const typed = (inputEl?.value || '').trim();
    // Requirement: if user didn't type before timer expires, mark as incorrect (quality=0).
    if (!typed) {
      // Auto mark as forgot.
      void rateCardQuality(0, { source: 'timeout' });
      return;
    }
    // If they typed, reveal answer and let them rate.
    activeReview.timeExpired = true;
    stopAndAllowQualityButtons();
    if (activeReview.reverse) {
      const answerEl = document.getElementById('flashcard-answer');
      if (answerEl) answerEl.innerText = activeReview.cards[activeReview.idx]?.front ?? '';
    } else {
      const answerEl = document.getElementById('flashcard-answer');
      if (answerEl) answerEl.innerText = activeReview.cards[activeReview.idx]?.back ?? '';
    }
  }

  function stopAndAllowQualityButtons() {
    clearTimer();
    const revealBox = document.getElementById('flashcard-answer-wrapper');
    if (revealBox) revealBox.classList.remove('hidden');
    activeReview.awaitingQuality = true;
    document.querySelectorAll('[data-quality]').forEach((b) => b.disabled = false);
  }

  function showCard(card) {
    // Update card counters
    const idxEl = document.getElementById('flash-card-index');
    const totalEl = document.getElementById('flash-card-total');
    if (idxEl) idxEl.innerText = String(activeReview.idx + 1);
    if (totalEl) totalEl.innerText = String(activeReview.cards.length);

    const promptEl = document.getElementById('flashcard-prompt');
    const answerEl = document.getElementById('flashcard-answer');
    const promptTypeEl = document.getElementById('flashcard-mode-label');
    const timerEl = document.getElementById('flashcard-timer-remaining');
    const inputEl = document.getElementById('flashcard-user-input');

    if (promptEl) promptEl.innerText = activeReview.reverse ? (card?.back ?? '') : (card?.front ?? '');
    if (answerEl) answerEl.innerText = '';
    if (promptTypeEl) promptTypeEl.innerText = activeReview.reverse ? 'Reverse (Back → Front)' : 'Normal (Front → Back)';

    activeReview.userInput = '';
    activeReview.timeExpired = false;
    activeReview.awaitingQuality = false;
    document.querySelectorAll('[data-quality]').forEach((b) => b.disabled = true);

    const revealBox = document.getElementById('flashcard-answer-wrapper');
    if (revealBox) revealBox.classList.add('hidden');

    if (inputEl) {
      inputEl.value = '';
      inputEl.focus();
    }

    renderForgettingCurveChart(card);

    activeReview.timerRemaining = activeReview.timerSeconds;
    if (timerEl) timerEl.innerText = String(activeReview.timerRemaining);

    clearTimer();
    activeReview.timerId = setInterval(() => {
      activeReview.timerRemaining -= 1;
      if (timerEl) timerEl.innerText = String(Math.max(0, activeReview.timerRemaining));
      if (activeReview.timerRemaining <= 0) {
        clearTimer();
        void stopAndRevealOnTimeoutIfEmpty();
      }
    }, 1000);
  }

  async function finishReviewSession() {
    clearTimer();
    activeReview.cards = [];
    activeReview.idx = 0;

    try {
      const remaining = await getDueFlashcards();
      document.getElementById('viewport-content').innerHTML = `
        <div class="p-4 space-y-3">
          <h2 class="text-xl font-bold">Flashcard session complete</h2>
          <div class="text-sm text-[var(--text-secondary)]">Remaining due cards: <span class="font-semibold">${remaining?.length ?? 0}</span></div>
          <button id="flash-review-close" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded">Close</button>
        </div>
      `;
      document.getElementById('flash-review-close')?.addEventListener('click', () => {
        // Return to dashboard
        document.querySelector('.sidebar-item[data-tab="home"]')?.click();
      });
    } catch {
      document.getElementById('viewport-content').innerHTML =
        '<div class="p-4 text-[var(--text-secondary)]">Flashcard session complete.</div>';
    }
  }

  async function rateCardQuality(selectedQuality, { source } = {}) {
    const card = activeReview.cards[activeReview.idx];
    if (!card) return;
    if (!APP_CONFIG?.features?.phase2_flashcardsTimedRecall) {
      // Fallback to old behavior
      await reviewFlashcard(card.id, selectedQuality);
      return;
    }

    // Reverse cards: store a separate "reverse direction" attempt by inverting
    // the quality scale only for manual ratings.
    // (We keep timeout/skip as quality=0 so "didn't type before timer" still counts as incorrect.)
    let qualityToStore = selectedQuality;
    if (activeReview.reverse && source === 'manual') {
      qualityToStore = clamp(5 - selectedQuality, 0, 5);
    }

    clearTimer();
    activeReview.awaitingQuality = false;

    try {
      await reviewFlashcard(card.id, qualityToStore);
      // Phase 3: study coins for successful recall (quality >= 3)
      if (selectedQuality >= 3 && window.Gamification?.awardStudyCoins) {
        await window.Gamification.awardStudyCoins(Auth.currentUser().id, 1, 'flashcard_review');
      }
    } catch (e) {
      console.error('Flashcards.reviewFlashcard failed', e);
      UI.showNotification(e.message || 'Could not record your review', 'error');
      return;
    }

    // Move to next card (short delay for UX)
    setTimeout(() => {
      activeReview.idx += 1;
      if (activeReview.idx >= activeReview.cards.length) {
        finishReviewSession();
      } else {
        showCard(activeReview.cards[activeReview.idx]);
      }
    }, source === 'timeout' ? 200 : 300);
  }

  async function interleavedSelectCards(dueCards, { deckMode, userId }) {
    // Select cards in an interleaved manner: prefer buckets with lower mastery (best-effort).
    const deckCards = dueCards.filter((c) => {
      if (deckMode === 'mixed') return true;
      const tier = getFlashcardEaseTier(c);
      if (deckMode === 'easy') return tier === 'easy';
      if (deckMode === 'medium') return tier === 'medium';
      if (deckMode === 'hard') return tier === 'hard';
      return true;
    });

    if (!deckCards.length) return [];

    // Group by bucket key
    const buckets = {};
    for (const c of deckCards) {
      const k = String(getCardBucketKey(c));
      buckets[k] = buckets[k] || [];
      buckets[k].push(c);
    }

    // Best-effort: fetch topic progress and use it to order buckets.
    let masteryByBucket = {};
    try {
      const { data: topics } = await supabase.from('topics').select('*');
      const topicsArr = topics || [];
      const topicsByTitle = {};
      for (const t of topicsArr) {
        const title = String(t?.title ?? t?.name ?? '').toLowerCase().trim();
        if (title) topicsByTitle[title] = t;
      }

      // progress for user
      const { data: progressRows } = await supabase.from('topic_progress').select('*').eq('user_id', userId);
      const pr = progressRows || [];
      const topicIdCol = pr?.[0]?.topic_id ? 'topic_id' : (pr?.[0]?.topicId ? 'topicId' : 'topic_id');
      const masteryCol = pr?.[0]?.mastery_percentage ? 'mastery_percentage' : (pr?.[0]?.masteryPercentage ? 'masteryPercentage' : 'mastery_percentage');

      // Map progress to bucket by matching topic title/id.
      for (const row of pr) {
        const topicId = row?.[topicIdCol];
        const topic = topicsArr.find((t) => resolveTopicKey(t) === topicId);
        if (!topic) continue;
        const titleKey = String(topic?.title ?? topic?.name ?? '').toLowerCase().trim();
        if (!titleKey) continue;
        masteryByBucket[titleKey] = Number(row?.[masteryCol]);
      }

      function resolveTopicKey(t) {
        return t?.id ?? t?.topic_id ?? t?.topicId ?? t?.title ?? t?.name;
      }
    } catch {
      masteryByBucket = {};
    }

    // Sort buckets by mastery ascending (lower first)
    const bucketKeys = Object.keys(buckets).sort((a, b) => {
      const ma = masteryByBucket[String(a).toLowerCase()] ?? 0;
      const mb = masteryByBucket[String(b).toLowerCase()] ?? 0;
      return ma - mb;
    });

    const interleaved = [];
    const maxCards = Math.min(12, dueCards.length);
    while (interleaved.length < maxCards && bucketKeys.length) {
      for (const k of bucketKeys) {
        const list = buckets[k];
        if (!list?.length) continue;
        const pickIdx = Math.floor(Math.random() * list.length);
        const [picked] = list.splice(pickIdx, 1);
        if (picked) interleaved.push(picked);
        if (interleaved.length >= maxCards) break;
      }
    }

    return interleaved;
  }

  async function renderReview() {
    const user = Auth.currentUser();
    if (!user) {
      UI.showNotification('Log in to review flashcards.', 'info');
      return;
    }
    if (!APP_CONFIG?.features?.phase2_flashcardsTimedRecall) {
      UI.showNotification('Timed flashcard recall is disabled.', 'info');
      return;
    }

    const dueCards = await getDueFlashcards();
    if (!dueCards?.length) {
      document.getElementById('viewport-content').innerHTML =
        '<div class="p-4 text-[var(--text-secondary)]">No flashcards due right now.</div>';
      return;
    }

    // Controls + card area
    document.getElementById('viewport-content').innerHTML = `
      <div class="space-y-4">
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 class="text-xl font-bold">Flashcard Review</h2>
            <div class="text-sm text-[var(--text-secondary)]">Type your answer, then rate yourself before the next card.</div>
          </div>
          <div class="flex items-center gap-3">
            <label class="text-sm text-[var(--text-secondary)] flex items-center gap-2">
              <input type="checkbox" id="flash-reverse-toggle" class="w-4 h-4" />
              Reverse
            </label>
            <label class="text-sm text-[var(--text-secondary)]">
              Deck
              <select id="flash-deck-mode" class="ml-2 border border-[var(--border)] rounded px-2 py-1 bg-transparent">
                <option value="mixed" selected>Mixed</option>
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </label>
            <label class="text-sm text-[var(--text-secondary)]">
              Timer (s)
              <select id="flash-timer-seconds" class="ml-2 border border-[var(--border)] rounded px-2 py-1 bg-transparent">
                <option value="5" selected>5</option>
                <option value="8">8</option>
                <option value="10">10</option>
              </select>
            </label>
            <button id="flash-start-review" class="bg-[var(--accent)] text-white px-4 py-2 rounded">Start</button>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div class="lg:col-span-2 border border-[var(--border)] rounded-lg p-4">
            <div class="flex items-start justify-between gap-3">
              <div>
                <div class="text-xs text-[var(--text-secondary)]">Card <span id="flash-card-index">1</span> / <span id="flash-card-total">0</span></div>
                <div id="flashcard-mode-label" class="font-semibold mt-1"></div>
              </div>
              <div class="text-right">
                <div class="text-xs text-[var(--text-secondary)]">Timer</div>
                <div class="text-2xl font-bold text-[var(--accent)]"><span id="flashcard-timer-remaining">5</span>s</div>
              </div>
            </div>

            <div class="mt-4 p-3 rounded border border-[var(--border)] bg-[var(--bg-secondary)]">
              <div class="text-sm text-[var(--text-secondary)]">Prompt</div>
              <div id="flashcard-prompt" class="mt-1 font-medium"></div>
            </div>

            <div class="mt-4">
              <label class="text-sm text-[var(--text-secondary)]">Your typed answer</label>
              <input id="flashcard-user-input" type="text" class="mt-1 w-full border border-[var(--border)] rounded p-2 bg-transparent" placeholder="Type what you think..." />
              <div class="mt-3 flex gap-2">
                <button id="flash-check-btn" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded flex-1">Check</button>
                <button id="flash-skip-btn" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded flex-1">Skip</button>
              </div>
            </div>

            <div id="flashcard-answer-wrapper" class="mt-4 hidden">
              <div class="text-sm text-[var(--text-secondary)]">Answer</div>
              <div id="flashcard-answer" class="mt-1 font-medium p-3 rounded border border-[var(--border)] bg-[var(--bg-secondary)]"></div>

              <div class="mt-3 flex gap-2 flex-wrap">
                <button data-quality="0" disabled class="quality-btn border border-[var(--border)] text-[var(--text-secondary)] px-3 py-2 rounded text-xs">Again</button>
                <button data-quality="3" disabled class="quality-btn border border-[var(--border)] text-[var(--text-secondary)] px-3 py-2 rounded text-xs">Hard</button>
                <button data-quality="4" disabled class="quality-btn border border-[var(--border)] text-[var(--text-secondary)] px-3 py-2 rounded text-xs">Good</button>
                <button data-quality="5" disabled class="quality-btn bg-[var(--accent)] text-white px-3 py-2 rounded text-xs">Easy</button>
              </div>
            </div>
          </div>
          <div class="border border-[var(--border)] rounded-lg p-4">
            <div class="text-sm font-bold mb-2">Forgetting curve</div>
            <div class="h-56">
              <canvas id="forgetting-curve-chart"></canvas>
            </div>
            <div class="text-xs text-[var(--text-secondary)] mt-3">Based on ease factor + next review date.</div>
          </div>
        </div>
      </div>
    `;

    const checkBtn = document.getElementById('flash-check-btn');
    const skipBtn = document.getElementById('flash-skip-btn');
    const startBtn = document.getElementById('flash-start-review');
    const reverseToggle = document.getElementById('flash-reverse-toggle');
    const deckModeSelect = document.getElementById('flash-deck-mode');
    const timerSecondsSelect = document.getElementById('flash-timer-seconds');

    function readControls() {
      activeReview.reverse = !!reverseToggle?.checked;
      activeReview.deckMode = deckModeSelect?.value || 'mixed';
      activeReview.timerSeconds = Number(timerSecondsSelect?.value || 5);
      activeReview.timerRemaining = activeReview.timerSeconds;
    }

    startBtn?.addEventListener('click', async () => {
      try {
        clearTimer();
        readControls();
        const selected = await interleavedSelectCards(dueCards, { deckMode: activeReview.deckMode, userId: user.id });
        activeReview.cards = selected;
        activeReview.idx = 0;
        const totalEl = document.getElementById('flash-card-total');
        const idxEl = document.getElementById('flash-card-index');
        if (totalEl) totalEl.innerText = String(selected.length);
        if (idxEl) idxEl.innerText = String(selected.length ? 1 : 0);
        if (!selected.length) {
          UI.showNotification('No cards match the selected deck.', 'info');
          return;
        }
        showCard(selected[0]);
      } catch (e) {
        console.error(e);
        UI.showNotification(e.message || 'Could not start review', 'error');
      }
    });

    checkBtn?.addEventListener('click', async () => {
      const inputEl = document.getElementById('flashcard-user-input');
      const typed = (inputEl?.value || '').trim();
      if (!typed) {
        UI.showNotification('Type an answer first (active recall).', 'info');
        return;
      }
      // Only reveal answer when user clicks Check (no passive flipping).
      const card = activeReview.cards[activeReview.idx];
      if (!card) return;

      clearTimer();
      const revealBox = document.getElementById('flashcard-answer-wrapper');
      if (revealBox) revealBox.classList.remove('hidden');
      activeReview.awaitingQuality = true;

      const answerEl = document.getElementById('flashcard-answer');
      if (answerEl) answerEl.innerText = activeReview.reverse ? (card?.front ?? '') : (card?.back ?? '');
      document.querySelectorAll('[data-quality]').forEach((b) => b.disabled = false);
    });

    skipBtn?.addEventListener('click', async () => {
      // Skip counts as incorrect (quality=0) for timed recall flow.
      await rateCardQuality(0, { source: 'skip' });
    });

    document.querySelectorAll('[data-quality]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!activeReview.awaitingQuality) return;
        const q = Number(btn.dataset.quality);
        await rateCardQuality(q, { source: 'manual' });
      });
    });

    // Ensure the total indicator is correct initially
    const totalEl = document.getElementById('flash-card-total');
    if (totalEl) totalEl.innerText = String(dueCards.length);
  }
  function newFlashcardId() {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
          return crypto.randomUUID();
      }
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
          const r = (Math.random() * 16) | 0;
          const v = c === 'x' ? r : (r & 0x3) | 0x8;
          return v.toString(16);
      });
  }

  async function createFromError(question, errorType, correction) {
      const user = Auth.currentUser();
      if (!user) throw new Error('Not logged in');
      const userId = user.id;
      const flashcard = {
          id: newFlashcardId(),
          user_id: userId,
          front: `Mistake: ${question} (${errorType})`,
          back: correction,
          next_review: new Date().toISOString(),
          ease_factor: 2.5,
          interval: 1,
          repetitions: 0
      };
      await supabase.from('flashcards').insert([flashcard]);
      await OfflineDB.saveFlashcard(flashcard);
      return flashcard;
  }

  async function getDueFlashcards() {
      const user = Auth.currentUser();
      if (!user) return [];
      const { data } = await supabase
          .from('flashcards')
          .select('*')
          .eq('user_id', user.id)
          .lte('next_review', new Date().toISOString());
      return data || [];
  }

  async function reviewFlashcard(id, quality) {
      // quality: 0-5 (0 = forgot, 5 = perfect)
      const { data: card } = await supabase.from('flashcards').select('*').eq('id', id).single();
      if (!card) return;
      let { repetitions, ease_factor, interval } = card;
      if (quality >= 3) {
          if (repetitions === 0) interval = 1;
          else if (repetitions === 1) interval = 6;
          else interval = Math.round(interval * ease_factor);
          repetitions++;
      } else {
          repetitions = 0;
          interval = 1;
      }
      ease_factor = ease_factor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
      if (ease_factor < 1.3) ease_factor = 1.3;
      const next_review = new Date(Date.now() + interval * 24 * 60 * 60 * 1000).toISOString();
      await supabase.from('flashcards').update({ repetitions, ease_factor, interval, next_review }).eq('id', id);
  }

  return {
    createFromError,
    getDueFlashcards,
    reviewFlashcard,
    renderReview,
  };
})();