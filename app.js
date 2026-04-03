// Main app initialization, routing, UI events
document.addEventListener('DOMContentLoaded', async () => {
  // Init UI theme
  UI.initTheme();

  const supabaseReady =
      typeof supabase !== 'undefined' && typeof supabase.from === 'function';
  if (!supabaseReady) {
      console.error(
          'StudyHub: Supabase client is not initialized. Check config.js and js/supabase-client.js order.'
      );
      const vc = document.getElementById('viewport-content');
      if (vc) {
          vc.innerHTML =
              '<p class="p-4 text-red-600">Supabase failed to load. Verify config and network, then refresh.</p>';
      }
  } else {
      try {
          // Phase 0: onboarding splash demo (before login).
          let session = null;
          try {
              const sessionRes = await supabase.auth.getSession();
              session = sessionRes?.data?.session || null;
          } catch (e) {
              session = null;
          }

          const needsSplash = !session && !localStorage.getItem('splashComplete');
          if (needsSplash && window.Onboarding?.runSplashDemo) {
              await window.Onboarding.runSplashDemo();
          }

          await Auth.init();

          // If opened via shared paper link, load it once auth is ready (public access best-effort)
          try {
              if (window.Papers?.maybeOpenPublicPaperFromUrl) {
                  await window.Papers.maybeOpenPublicPaperFromUrl();
              }
          } catch {
              // ignore
          }
      } catch (err) {
          console.error('StudyHub: Auth.init', err);
      }
  }

  // Setup resize handle for viewport
  const viewport = document.getElementById('viewport');
  const aiInterface = document.getElementById('ai-interface');
  const handle = document.getElementById('resize-handle');
  let startY, startViewportHeight, startAiHeight;
  handle.addEventListener('mousedown', (e) => {
      startY = e.clientY;
      startViewportHeight = viewport.offsetHeight;
      startAiHeight = aiInterface.offsetHeight;
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
  });
  function onMouseMove(e) {
      const delta = startY - e.clientY;
      const newViewportHeight = startViewportHeight + delta;
      const containerHeight = window.innerHeight - document.getElementById('header').offsetHeight;
      const minViewport = 100;
      const maxViewport = containerHeight - 100;
      if (newViewportHeight >= minViewport && newViewportHeight <= maxViewport) {
          viewport.style.height = `${newViewportHeight}px`;
          aiInterface.style.height = `${containerHeight - newViewportHeight}px`;
      }
  }
  function onMouseUp() {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      localStorage.setItem('viewportHeight', viewport.style.height);
  }

  // Restore saved layout
  const savedHeight = localStorage.getItem('viewportHeight');
  if (savedHeight) viewport.style.height = savedHeight;

  // AI position toggle
  let aiPosition = 'bottom'; // 'top' or 'bottom'
  const toggleBtn = document.getElementById('toggle-ai-position');

  // Ensure the resize handle always sits between the viewport and the docked AI interface.
  function repositionHandle() {
    const parent = viewport?.parentElement;
    if (!parent || !handle || !aiInterface || !viewport) return;

    if (parent.contains(handle)) parent.removeChild(handle);

    if (aiPosition === 'top') {
      // order: aiInterface, viewport, handle
      parent.insertBefore(aiInterface, viewport);
      parent.appendChild(handle);
    } else {
      // order: viewport, handle, aiInterface
      parent.insertBefore(viewport, aiInterface);
      parent.insertBefore(handle, aiInterface);
    }
  }

  toggleBtn.addEventListener('click', () => {
      if (aiPosition === 'bottom') {
          aiPosition = 'top';
          toggleBtn.textContent = 'Move to Bottom';
      } else {
          aiPosition = 'bottom';
          toggleBtn.textContent = 'Move to Top';
      }
      localStorage.setItem('aiPosition', aiPosition);
      repositionHandle();
  });
  const savedPosition = localStorage.getItem('aiPosition');
  if (savedPosition === 'top') {
      aiPosition = 'top';
      toggleBtn.textContent = 'Move to Bottom';
      repositionHandle();
  }

  // Sidebar navigation
  const sidebarItems = document.querySelectorAll('.sidebar-item');
  const tabLinks = document.querySelectorAll('.tab-link');
  sidebarItems.forEach((item) => {
      item.setAttribute('role', 'button');
      item.setAttribute('tabindex', '0');
      const tab = item.dataset.tab || '';
      item.setAttribute('aria-label', `Open ${tab} tab`);
      item.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              item.click();
          }
      });
  });
  async function switchTab(tabId) {
      const container = document.getElementById('viewport-content');
      // Update active state in UI
      // Load appropriate content in viewport
      switch(tabId) {
          case 'home':
              void Dashboard.render().catch((err) => {
                  console.error('StudyHub: Dashboard failed', err);
                  const el = document.getElementById('viewport-content');
                  if (el) {
                      el.innerHTML =
                          '<p class="text-red-600 p-4">Unable to load the dashboard. Please refresh the page.</p>';
                  }
              });
              break;
          case 'study':
              // Show paper generation UI
              container.innerHTML = `
                  <div class="space-y-4">
                      <div class="flex items-start justify-between gap-3">
                        <div>
                          <h2 class="text-xl font-bold">Generate Practice Paper</h2>
                          <div class="text-sm text-[var(--text-secondary)] mt-1">Practice, get AI marking, and learn from your mistakes.</div>
                        </div>
                        <div class="text-sm text-[var(--text-secondary)] text-right">
                          <div class="flex items-center gap-2 justify-end">
                            <input id="focus-mode-toggle" type="checkbox" class="w-4 h-4" />
                            <label for="focus-mode-toggle">Focus Mode</label>
                          </div>
                          <div id="focus-timer" class="hidden mt-2 font-semibold"></div>
                        </div>
                      </div>

                      <div class="flex flex-col sm:flex-row gap-2">
                        <button id="my-papers-btn" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded">My Papers</button>
                        <button id="notebooklm-btn" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded">Open in NotebookLM</button>
                        <button id="youtube-search-btn" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded">Search YouTube</button>
                        <button id="wiki-btn" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded">Look up on Wikipedia</button>
                        <button id="youtube-summarise-btn" class="bg-[var(--accent)] text-white px-4 py-2 rounded">Summarise YouTube</button>
                        <button id="research-topic-btn" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded">Research Topic</button>
                      </div>

                      <div class="flex items-center gap-3">
                        <button id="focused-drill-btn" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded flex-1">
                          Focused Drill
                        </button>
                        <button id="retry-skipped-btn" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded flex-1 hidden">
                          Retry Skipped
                        </button>
                      </div>

                      <div class="border border-[var(--border)] rounded p-4 space-y-3">
                        <div>
                            <label>Topic:</label>
                            <input id="topic" class="border border-[var(--border)] rounded p-2 w-full bg-transparent">
                        </div>
                        <div class="flex gap-3">
                          <div class="flex-1">
                            <label>Difficulty:</label>
                            <select id="difficulty" class="border border-[var(--border)] rounded p-2 w-full bg-transparent">
                                <option>easy</option><option>medium</option><option>hard</option>
                            </select>
                          </div>
                          <div class="flex-1">
                            <label>Number of Questions:</label>
                            <input id="numQ" type="number" value="5" class="border border-[var(--border)] rounded p-2 w-full bg-transparent">
                          </div>
                        </div>

                        <div id="doc-upload-row" class="hidden items-center gap-3">
                          <div class="flex-1">
                            <label class="text-sm text-[var(--text-secondary)]">Upload document (PDF/DOCX/TXT)</label>
                            <input id="doc-upload" type="file" accept=".pdf,.docx,.txt,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" class="w-full mt-1">
                          </div>
                          <button id="doc-upload-btn" class="bg-[var(--accent)] text-white px-4 py-2 rounded whitespace-nowrap">
                            Upload & Extract
                          </button>
                        </div>

                        <div class="flex gap-3">
                          <button id="gen-paper" class="bg-[var(--accent)] text-white px-4 py-2 rounded flex-1">Generate</button>
                          <button id="clear-study-btn" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded whitespace-nowrap">Clear</button>
                        </div>
                      </div>
                  </div>
              `;
              const docUploadRow = document.getElementById('doc-upload-row');
              if (APP_CONFIG?.features?.phase1_docUpload) {
                  docUploadRow?.classList.remove('hidden');
              }

              // Apply dashboard time-mode selection to question count
              const mode = localStorage.getItem('studyMode') || 'standard';
              const modeToQuestionCount = { quick: 5, standard: 10, deep: 15 };
              const numQEl = document.getElementById('numQ');
              if (numQEl) numQEl.value = modeToQuestionCount[mode] || 10;

              // Optional prefill from dashboard
              try {
                  const presetStr = localStorage.getItem('studyPreset') || null;
                  if (presetStr) {
                      const preset = JSON.parse(presetStr);
                      if (preset?.topic) document.getElementById('topic').value = preset.topic;
                      if (preset?.difficulty) document.getElementById('difficulty').value = preset.difficulty;
                      localStorage.removeItem('studyPreset');
                  }
              } catch {
                  // ignore
              }

              // Optional prefill from Skill Tree (topic practice / recovery)
              try {
                  const stTopic = localStorage.getItem('skillTreePracticeTopic') || '';
                  const stNumOverride = localStorage.getItem('skillTreePracticeNumOverride') || '';
                  if (stTopic) {
                      document.getElementById('topic').value = stTopic;
                      if (stNumOverride && Number.isFinite(Number(stNumOverride))) {
                          document.getElementById('numQ').value = String(Number(stNumOverride));
                      } else {
                          document.getElementById('numQ').value = '5';
                      }
                      localStorage.removeItem('skillTreePracticeTopic');
                      localStorage.removeItem('skillTreePracticeNumOverride');
                  }
              } catch {
                  // ignore
              }

              document.getElementById('focus-mode-toggle')?.addEventListener('change', (e) => {
                  const enabled = e.target.checked;
                  const recommended = Study?.getRecommendedSessionMinutes?.() || null;
                  Study.setFocusMode?.(enabled, recommended);
                  const timerEl = document.getElementById('focus-timer');
                  if (timerEl) timerEl.classList.toggle('hidden', !enabled);
              });

              document.getElementById('gen-paper')?.addEventListener('click', async () => {
                  try {
                      if (APP_CONFIG?.features?.skeletons) UI.showSkeleton(container, 'paper');
                      const topic = document.getElementById('topic').value;
                      const difficulty = document.getElementById('difficulty').value;
                      const num = parseInt(document.getElementById('numQ').value, 10);
                      const paper = await Study.generatePaper(topic, difficulty, num);
                      Study.renderPaper(paper);
                  } catch (err) {
                      console.error('StudyHub: generatePaper', err);
                      UI.showNotification(err.message || 'Could not generate paper', 'error');
                  }
              });

              document.getElementById('doc-upload-btn')?.addEventListener('click', async () => {
                  try {
                      if (APP_CONFIG?.features?.skeletons) UI.showSkeleton(container, 'paper');
                      const topic = document.getElementById('topic').value;
                      const difficulty = document.getElementById('difficulty').value;
                      const num = parseInt(document.getElementById('numQ').value, 10);
                      const fileInput = document.getElementById('doc-upload');
                      const file = fileInput?.files?.[0];
                      if (!file) throw new Error('Select a document first.');
                      await Study.generatePaperFromDocument({ file, topic, difficulty, num });
                  } catch (err) {
                      console.error('StudyHub: doc upload', err);
                      UI.showNotification(err.message || 'Could not upload document', 'error');
                  }
              });

              document.getElementById('focused-drill-btn')?.addEventListener('click', async () => {
                  try {
                      if (APP_CONFIG?.features?.skeletons) UI.showSkeleton(container, 'paper');
                      const topic = document.getElementById('topic').value;
                      const difficulty = document.getElementById('difficulty').value;
                      const num = parseInt(document.getElementById('numQ').value, 10);
                      await Study.focusedDrill({ topic, difficulty, num });
                  } catch (err) {
                      console.error('StudyHub: focused drill', err);
                      UI.showNotification(err.message || 'Could not start focused drill', 'error');
                  }
              });

              document.getElementById('retry-skipped-btn')?.addEventListener('click', async () => {
                  await Study.retrySkipped?.();
              });

              document.getElementById('clear-study-btn')?.addEventListener('click', () => {
                  document.getElementById('viewport-content').innerHTML =
                      '<p class="text-[var(--text-secondary)] p-4">Study cleared. Generate a new paper when ready.</p>';
              });

              document.getElementById('my-papers-btn')?.addEventListener('click', async () => {
                  try {
                      if (window.Papers?.renderMyPapers) await window.Papers.renderMyPapers();
                  } catch (e) {
                      UI.showNotification(e.message || 'Could not load papers', 'error');
                  }
              });

              const topicValue = () => document.getElementById('topic')?.value || '';
              const openUrl = (url) => window.open(url, '_blank');
              document.getElementById('notebooklm-btn')?.addEventListener('click', () => {
                  const q = encodeURIComponent(topicValue());
                  openUrl(`https://notebooklm.google.com/?q=${q}`);
              });
              document.getElementById('youtube-search-btn')?.addEventListener('click', () => {
                  const q = encodeURIComponent(topicValue());
                  openUrl(`https://www.youtube.com/results?search_query=${q}`);
              });
              document.getElementById('wiki-btn')?.addEventListener('click', () => {
                  const q = encodeURIComponent(topicValue());
                  openUrl(`https://en.wikipedia.org/wiki/Special:Search?search=${q}`);
              });

              document.getElementById('research-topic-btn')?.addEventListener('click', async () => {
                  try {
                      const topic = topicValue().trim();
                      if (!topic) return UI.showNotification('Enter a topic first.', 'info');
                      const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(topic)}`;
                      const res = await fetch(url);
                      const data = await res.json();
                      const text = data?.extract || 'No summary found.';
                      const chatContainer = document.getElementById('chat-messages');
                      const msg = document.createElement('div');
                      msg.className = 'border border-[var(--border)] rounded p-2 bg-[var(--bg-secondary)]';
                      msg.innerHTML = `<div class="font-semibold">Wikipedia</div><div class="text-sm text-[var(--text-secondary)] mt-1">${text}</div>`;
                      chatContainer?.appendChild(msg);
                      chatContainer?.scrollTo?.(0, chatContainer.scrollHeight);
                  } catch (e) {
                      UI.showNotification(e.message || 'Could not research topic', 'error');
                  }
              });

              document.getElementById('youtube-summarise-btn')?.addEventListener('click', async () => {
                  try {
                      const url = prompt('Paste a YouTube URL:');
                      if (!url) return;
                      const promptText = `Summarise this YouTube video and generate 5 flashcards. URL: ${url}. Return JSON {"summary":"...","flashcards":[{"front":"...","back":"..."}]}`;
                      const res = await fetch(APP_CONFIG.edgeFunctionUrl, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ userId: Auth.currentUser()?.id, prompt: promptText, provider: 'deepseek' }),
                      });
                      const payload = await res.json();
                      const summary = payload?.summary || payload?.data?.summary || payload?.result?.summary || payload?.analysis || '(No summary)';
                      const flashcards = payload?.flashcards || payload?.data?.flashcards || payload?.result?.flashcards || [];
                      const chatContainer = document.getElementById('chat-messages');
                      const msg = document.createElement('div');
                      msg.className = 'bg-[var(--accent)]/10 p-2 rounded';
                      msg.innerHTML = `<div><strong>YouTube Summary:</strong></div><div class="text-sm mt-1">${summary}</div>`;
                      chatContainer?.appendChild(msg);

                      if (Array.isArray(flashcards) && flashcards.length && window.Flashcards?.createFromError) {
                          for (const fc of flashcards.slice(0, 8)) {
                              const front = fc.front || fc.q || fc.question;
                              const back = fc.back || fc.a || fc.answer;
                              if (front && back) {
                                  // reuse flashcards table by storing as "mistake" style card
                                  await supabase.from('flashcards').insert([{
                                      id: crypto?.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
                                      user_id: Auth.currentUser().id,
                                      front: `YT: ${front}`,
                                      back: back,
                                      next_review: new Date().toISOString(),
                                      ease_factor: 2.5,
                                      interval: 1,
                                      repetitions: 0
                                  }]);
                              }
                          }
                          UI.showNotification('Flashcards created from YouTube summary.', 'success');
                      }
                      chatContainer?.scrollTo?.(0, chatContainer.scrollHeight);
                  } catch (e) {
                      UI.showNotification(e.message || 'Could not summarise YouTube', 'error');
                  }
              });
              break;
          case 'skill-tree':
              container.innerHTML = `<div class="space-y-3"><h2 class="text-xl font-bold">Skill Tree</h2><div class="text-sm text-[var(--text-secondary)]">Loading...</div></div>`;
              setTimeout(() => {
                  if (window.SkillTree?.refreshSkillTree) {
                      window.SkillTree.refreshSkillTree();
                  } else {
                      container.innerHTML = '<p class="text-red-600 p-4">Skill Tree is unavailable.</p>';
                  }
              }, 0);
              break;
          case 'timetable':
              if (APP_CONFIG?.features?.timetable === false) {
                  container.innerHTML = '<p class="p-4 text-[var(--text-secondary)]">Timetable is disabled.</p>';
                  break;
              }
              container.innerHTML = `<div class="space-y-3"><h2 class="text-xl font-bold">Timetable</h2><div class="text-sm text-[var(--text-secondary)]">Loading...</div></div>`;
              setTimeout(() => {
                  if (window.Timetable?.loadTimetable) {
                      void window.Timetable.loadTimetable();
                  } else {
                      container.innerHTML = '<p class="text-red-600 p-4">Timetable is unavailable.</p>';
                  }
              }, 0);
              break;
          case 'goals':
              if (APP_CONFIG?.features?.goals === false) {
                  container.innerHTML = '<p class="p-4 text-[var(--text-secondary)]">Goals is disabled.</p>';
                  break;
              }
              container.innerHTML = `<div class="space-y-3"><h2 class="text-xl font-bold">Goals</h2><div class="text-sm text-[var(--text-secondary)]">Loading...</div></div>`;
              setTimeout(() => {
                  if (window.Goals?.loadGoals) {
                      void window.Goals.loadGoals();
                  } else {
                      container.innerHTML = '<p class="text-red-600 p-4">Goals is unavailable.</p>';
                  }
              }, 0);
              break;
          case 'profile':
              if (APP_CONFIG?.features?.profile === false) {
                  container.innerHTML = '<p class="p-4 text-[var(--text-secondary)]">Profile is disabled.</p>';
                  break;
              }
              container.innerHTML = `<div class="space-y-3"><h2 class="text-xl font-bold">Profile</h2><div class="text-sm text-[var(--text-secondary)]">Loading...</div></div>`;
              setTimeout(() => {
                  if (window.Profile?.render) {
                      void window.Profile.render();
                  } else {
                      container.innerHTML = '<p class="text-red-600 p-4">Profile is unavailable.</p>';
                  }
              }, 0);
              break;
          case 'community':
              // Load community view
              container.innerHTML = `
                <div class="space-y-3">
                  <div class="flex items-center justify-between gap-4">
                    <div>
                      <h2 class="text-xl font-bold">Community</h2>
                      <div class="text-sm text-[var(--text-secondary)] mt-1">Friends, forums, messages, chapters, events, and activity.</div>
                    </div>
                  </div>
                  <div class="flex flex-wrap gap-2">
                    <button class="comm-subtab px-3 py-2 rounded border border-[var(--border)] text-[var(--text-secondary)]" data-subtab="friends">Friends</button>
                    <button class="comm-subtab px-3 py-2 rounded border border-[var(--border)] text-[var(--text-secondary)]" data-subtab="forums">Forums</button>
                    <button class="comm-subtab px-3 py-2 rounded border border-[var(--border)] text-[var(--text-secondary)]" data-subtab="messages">Messages</button>
                    <button class="comm-subtab px-3 py-2 rounded border border-[var(--border)] text-[var(--text-secondary)]" data-subtab="chapters">Chapters & Events</button>
                    <button class="comm-subtab px-3 py-2 rounded border border-[var(--border)] text-[var(--text-secondary)]" data-subtab="papers">Papers</button>
                    <button class="comm-subtab px-3 py-2 rounded border border-[var(--border)] text-[var(--text-secondary)]" data-subtab="activity">Activity</button>
                  </div>
                  <div id="community-subview" class="pt-2"></div>
                </div>
              `;

              const subview = document.getElementById('community-subview');
              const initial = localStorage.getItem('communitySubtab') || 'friends';
              const renderSubtab = async (sub) => {
                  if (APP_CONFIG?.features?.skeletons) UI.showSkeleton(subview, 'community');
                  else subview.innerHTML = '<div class="text-sm text-[var(--text-secondary)]">Loading...</div>';
                  try {
                      if (sub === 'friends') return window.CommunityFriends?.render?.(subview) ?? window.Friends?.render?.(subview);
                      if (sub === 'forums') return window.CommunityForums?.render?.(subview) ?? window.Forums?.render?.(subview);
                      if (sub === 'messages') return window.CommunityMessages?.render?.(subview) ?? window.Messages?.render?.(subview);
                      if (sub === 'chapters') return window.CommunityChapters?.render?.(subview) ?? window.Chapters?.render?.(subview);
                      if (sub === 'papers') return window.Papers?.renderPublicPapers?.(subview);
                      if (sub === 'activity') return window.CommunityActivity?.render?.(subview) ?? window.ActivityFeed?.render?.(subview);
                      subview.innerHTML = '<div class="text-red-600 text-sm">Unknown view.</div>';
                  } catch (e) {
                      console.error('Community render failed', e);
                      subview.innerHTML = '<div class="text-red-600 text-sm">Could not load this community view.</div>';
                  }
              };

              await renderSubtab(initial);

              document.querySelectorAll('.comm-subtab').forEach((btn) => {
                  btn.addEventListener('click', async () => {
                      const sub = btn.dataset.subtab;
                      localStorage.setItem('communitySubtab', sub);
                      await renderSubtab(sub);
                  });
              });
              break;
          case 'leaderboard':
              try {
                  const friendsOnly = localStorage.getItem('leaderboardFriendsOnly') === '1';
                  container.innerHTML = `
                    <div class="space-y-3">
                      <div class="flex items-start justify-between gap-3">
                        <div>
                          <h2 class="text-xl font-bold">Leaderboard</h2>
                          <div class="text-sm text-[var(--text-secondary)]">Ranked by weekly XP.</div>
                        </div>
                        <div class="flex items-center gap-2">
                          <button id="lb-global" class="border border-[var(--border)] px-3 py-2 rounded text-sm ${friendsOnly ? '' : 'bg-[var(--accent)]/10 border-[var(--accent)]'}">Global</button>
                          <button id="lb-friends" class="border border-[var(--border)] px-3 py-2 rounded text-sm ${friendsOnly ? 'bg-[var(--accent)]/10 border-[var(--accent)]' : ''}">Friends only</button>
                        </div>
                      </div>
                      <div id="lb-table-wrap" class="border border-[var(--border)] rounded p-3 bg-[var(--bg-secondary)]">Loading...</div>
                    </div>
                  `;

                  const me = Auth.currentUser();
                  if (!me) throw new Error('Not logged in');

                  const rows = await Gamification.getLeaderboard('week');
                  let ids = (rows || []).map((r) => r.user_id).filter(Boolean);

                  if (friendsOnly) {
                      let friendIds = [];
                      try {
                          const { data: fr } = await supabase
                              .from('friends')
                              .select('friend_id')
                              .eq('user_id', me.id)
                              .eq('status', 'accepted');
                          friendIds = (fr || []).map((x) => x.friend_id).filter(Boolean);
                      } catch {
                          friendIds = [];
                      }
                      const allowed = new Set([me.id, ...friendIds]);
                      ids = ids.filter((id) => allowed.has(id));
                  }

                  const { data: profiles } = ids.length
                      ? await supabase.from('profiles').select('id, display_name, email, avatar_url, username').in('id', ids)
                      : { data: [] };
                  const byId = {};
                  (profiles || []).forEach((p) => (byId[p.id] = p));

                  const rankRows = (rows || [])
                      .filter((r) => ids.includes(r.user_id))
                      .map((r, i) => {
                          const p = byId[r.user_id] || {};
                          const name = p.username || p.display_name || p.email || 'User';
                          const xp = r.weekly_xp ?? 0;
                          const league = window.Gamification?.leagueFromWeeklyXp ? window.Gamification.leagueFromWeeklyXp(xp) : '';
                          return `
                            <tr class="border-t border-[var(--border)]">
                              <td class="px-2 py-2 text-sm font-semibold">${i + 1}</td>
                              <td class="px-2 py-2">
                                <div class="flex items-center gap-2">
                                  <img src="${p.avatar_url || 'https://via.placeholder.com/32'}" class="w-8 h-8 rounded-full object-cover" alt="avatar">
                                  <div class="text-sm">${name}</div>
                                </div>
                              </td>
                              <td class="px-2 py-2 text-sm">${xp}</td>
                              <td class="px-2 py-2 text-sm">${league || ''}</td>
                            </tr>
                          `;
                      })
                      .join('');

                  const wrap = document.getElementById('lb-table-wrap');
                  wrap.innerHTML = `
                    <table class="w-full text-left">
                      <thead>
                        <tr class="text-xs text-[var(--text-secondary)]">
                          <th class="px-2 py-2">Rank</th>
                          <th class="px-2 py-2">User</th>
                          <th class="px-2 py-2">XP</th>
                          <th class="px-2 py-2">League</th>
                        </tr>
                      </thead>
                      <tbody>${rankRows || ''}</tbody>
                    </table>
                  `;

                  document.getElementById('lb-global')?.addEventListener('click', () => {
                      localStorage.setItem('leaderboardFriendsOnly', '0');
                      void switchTab('leaderboard');
                  });
                  document.getElementById('lb-friends')?.addEventListener('click', () => {
                      localStorage.setItem('leaderboardFriendsOnly', '1');
                      void switchTab('leaderboard');
                  });
              } catch (err) {
                  console.error('StudyHub: leaderboard', err);
                  container.innerHTML = '<p class="text-red-600">Could not load leaderboard.</p>';
              }
              break;
          case 'config': {
              container.innerHTML = `
                <div class="space-y-4">
                  <h2 class="text-xl font-bold">Configuration</h2>

                  <div class="border border-[var(--border)] rounded p-4 space-y-3">
                    <div class="flex items-center justify-between gap-4">
                      <div>
                        <div class="text-sm text-[var(--text-secondary)]">Theme</div>
                      </div>
                      <div>
                        <select id="theme-select" class="border border-[var(--border)] rounded p-2 bg-transparent">
                          <option value="light">light</option>
                          <option value="dark">dark</option>
                          <option value="system">system</option>
                        </select>
                      </div>
                    </div>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div class="space-y-1">
                        <div class="text-sm text-[var(--text-secondary)]">--bg-primary</div>
                        <input id="color-bg-primary" type="color" class="w-full h-10 border border-[var(--border)] rounded bg-transparent">
                      </div>
                      <div class="space-y-1">
                        <div class="text-sm text-[var(--text-secondary)]">--bg-secondary</div>
                        <input id="color-bg-secondary" type="color" class="w-full h-10 border border-[var(--border)] rounded bg-transparent">
                      </div>
                      <div class="space-y-1">
                        <div class="text-sm text-[var(--text-secondary)]">--text-primary</div>
                        <input id="color-text-primary" type="color" class="w-full h-10 border border-[var(--border)] rounded bg-transparent">
                      </div>
                      <div class="space-y-1">
                        <div class="text-sm text-[var(--text-secondary)]">--accent</div>
                        <input id="color-accent" type="color" class="w-full h-10 border border-[var(--border)] rounded bg-transparent">
                      </div>
                      <div class="space-y-1">
                        <div class="text-sm text-[var(--text-secondary)]">--border</div>
                        <input id="color-border" type="color" class="w-full h-10 border border-[var(--border)] rounded bg-transparent">
                      </div>
                    </div>
                    <div class="flex gap-2">
                      <button id="save-colors" type="button" class="bg-[var(--accent)] text-white px-4 py-2 rounded flex-1">Save colors</button>
                      <button id="reset-colors" type="button" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded">Reset to default</button>
                    </div>
                  </div>

                  <div class="border border-[var(--border)] rounded p-4 space-y-3">
                    <div class="font-semibold">Background image</div>
                    <div class="text-sm text-[var(--text-secondary)]">Upload an image to your profile background.</div>
                    <div class="flex gap-2 flex-wrap">
                      <input id="bg-upload" type="file" accept="image/*" class="flex-1 min-w-[200px]">
                      <button id="bg-upload-btn" type="button" class="bg-[var(--accent)] text-white px-4 py-2 rounded">Upload</button>
                      <button id="bg-remove-btn" type="button" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded">Remove</button>
                    </div>
                  </div>

                  <div class="border border-[var(--border)] rounded p-4 space-y-3">
                    <div class="font-semibold">Font</div>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <div class="text-sm text-[var(--text-secondary)] mb-1">Family</div>
                        <select id="font-family" class="border border-[var(--border)] rounded p-2 w-full bg-transparent">
                          <option value="Inter, sans-serif">Inter</option>
                          <option value="Roboto, sans-serif">Roboto</option>
                          <option value="Open Sans, sans-serif">Open Sans</option>
                          <option value="Arial, sans-serif">Arial</option>
                        </select>
                      </div>
                      <div>
                        <div class="text-sm text-[var(--text-secondary)] mb-1">Size: <span id="font-size-value" class="font-semibold">16px</span></div>
                        <input id="font-size" type="range" min="12" max="20" value="16" class="w-full">
                      </div>
                    </div>
                  </div>

                  <div class="border border-[var(--border)] rounded p-4 space-y-3">
                    <div class="font-semibold">AI Provider & Demo Mode</div>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <div class="text-sm text-[var(--text-secondary)] mb-1">Preferred provider</div>
                        <select id="ai-provider" class="border border-[var(--border)] rounded p-2 w-full bg-transparent">
                          <option value="openai">openai</option>
                          <option value="claude">claude</option>
                          <option value="gemini">gemini</option>
                          <option value="deepseek">deepseek</option>
                          <option value="grok">grok</option>
                        </select>
                      </div>
                      <div class="flex items-end">
                        <button id="save-ai-provider-btn" type="button" class="bg-[var(--accent)] text-white px-4 py-2 rounded w-full">Save provider</button>
                      </div>
                    </div>

                    <div class="space-y-3">
                      <div class="text-sm text-[var(--text-secondary)]">API key management (ALPHA-encoded)</div>
                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <div class="text-xs text-[var(--text-secondary)] mb-1">OpenAI key</div>
                          <input id="key-openai" type="password" class="border border-[var(--border)] rounded p-2 w-full bg-transparent" autocomplete="off">
                          <button id="save-key-openai" type="button" class="mt-2 border border-[var(--border)] text-[var(--text-secondary)] px-3 py-2 rounded w-full">Save OpenAI key</button>
                        </div>
                        <div>
                          <div class="text-xs text-[var(--text-secondary)] mb-1">Claude key</div>
                          <input id="key-claude" type="password" class="border border-[var(--border)] rounded p-2 w-full bg-transparent" autocomplete="off">
                          <button id="save-key-claude" type="button" class="mt-2 border border-[var(--border)] text-[var(--text-secondary)] px-3 py-2 rounded w-full">Save Claude key</button>
                        </div>
                        <div>
                          <div class="text-xs text-[var(--text-secondary)] mb-1">Gemini key</div>
                          <input id="key-gemini" type="password" class="border border-[var(--border)] rounded p-2 w-full bg-transparent" autocomplete="off">
                          <button id="save-key-gemini" type="button" class="mt-2 border border-[var(--border)] text-[var(--text-secondary)] px-3 py-2 rounded w-full">Save Gemini key</button>
                        </div>
                        <div>
                          <div class="text-xs text-[var(--text-secondary)] mb-1">Deepseek key</div>
                          <input id="key-deepseek" type="password" class="border border-[var(--border)] rounded p-2 w-full bg-transparent" autocomplete="off">
                          <button id="save-key-deepseek" type="button" class="mt-2 border border-[var(--border)] text-[var(--text-secondary)] px-3 py-2 rounded w-full">Save Deepseek key</button>
                        </div>
                        <div>
                          <div class="text-xs text-[var(--text-secondary)] mb-1">Grok key</div>
                          <input id="key-grok" type="password" class="border border-[var(--border)] rounded p-2 w-full bg-transparent" autocomplete="off">
                          <button id="save-key-grok" type="button" class="mt-2 border border-[var(--border)] text-[var(--text-secondary)] px-3 py-2 rounded w-full">Save Grok key</button>
                        </div>
                      </div>
                    </div>

                    <label class="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                      <input id="demo-mode-toggle" type="checkbox" class="w-4 h-4">
                      Demo Mode (mock AI responses)
                    </label>
                  </div>

                  <div class="border border-[var(--border)] rounded p-4 space-y-3">
                    <div class="font-semibold">Spirit animal</div>
                    <div class="text-sm text-[var(--text-secondary)]">Pick a motivation style.</div>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label class="text-sm text-[var(--text-secondary)]">
                        <span class="block mb-1">Animal</span>
                        <select id="spirit-animal-select" class="border border-[var(--border)] rounded p-2 w-full bg-transparent">
                          <option value="bear">Bear</option>
                          <option value="eagle">Eagle</option>
                          <option value="panda">Panda</option>
                        </select>
                      </label>
                      <div class="flex items-end">
                        <button id="save-spirit-animal-btn" type="button" class="bg-[var(--accent)] text-white px-4 py-2 rounded w-full">
                          Save spirit animal
                        </button>
                      </div>
                    </div>
                  </div>

                  <div class="border border-[var(--border)] rounded p-4 space-y-3">
                    <div class="font-semibold">Accessibility</div>
                    <label class="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                      <input id="dyslexia-toggle" type="checkbox" class="w-4 h-4">
                      Dyslexia-friendly mode
                    </label>
                  </div>

                  <div class="border border-[var(--border)] rounded p-4 space-y-3">
                    <div class="font-semibold">Performance</div>
                    <label class="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                      <input id="performance-toggle" type="checkbox" class="w-4 h-4">
                      Performance Mode (reduced animations/heavy UI)
                    </label>
                  </div>

                  <div class="border border-[var(--border)] rounded p-4 space-y-3">
                    <div class="font-semibold">Streak Freezes</div>
                    <div class="text-sm text-[var(--text-secondary)]">
                      Cost: 10 study coins per freeze.
                      You have <span id="study-coins-count" class="font-semibold">0</span> coins and <span id="streak-freezes-count" class="font-semibold">0</span> freezes.
                    </div>
                    <button id="buy-streak-freeze-btn" type="button" class="bg-[var(--accent)] text-white px-4 py-2 rounded w-full">
                      Purchase streak freeze
                    </button>
                  </div>

                  ${
                    APP_CONFIG?.features?.shop
                      ? `
                      <div class="border border-[var(--border)] rounded p-4 space-y-3">
                        <div class="font-semibold">Shop</div>
                        <div class="text-sm text-[var(--text-secondary)]">
                          Buy items with study coins. Owned items are stored on your profile.
                        </div>
                        <div id="shop-items" class="grid grid-cols-1 sm:grid-cols-2 gap-3"></div>
                      </div>
                      `
                      : ''
                  }

                  <div class="border border-[var(--border)] rounded p-4 space-y-3">
                    <div class="font-semibold">High contrast</div>
                    <label class="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                      <input id="high-contrast-toggle" type="checkbox" class="w-4 h-4">
                      High contrast mode
                    </label>
                  </div>

                  <div class="border border-[var(--border)] rounded p-4 space-y-3">
                    <div class="font-semibold">Language</div>
                    <div class="text-sm text-[var(--text-secondary)]">Auto-detect from browser. You can override.</div>
                    <select id="lang-override" class="border border-[var(--border)] rounded p-2 w-full bg-transparent">
                      <option value="">Auto</option>
                      <option value="en">English</option>
                      <option value="sw">Swahili</option>
                    </select>
                  </div>

                  <div class="border border-[var(--border)] rounded p-4 space-y-3">
                    <div class="font-semibold">Usage stats</div>
                    <div id="usage-stats-container" class="text-sm text-[var(--text-secondary)]">Loading...</div>
                  </div>

                  <button id="replay-onboarding-tour" type="button" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded w-full">
                    Replay Onboarding Tour
                  </button>
                </div>
              `;
              const themeSelect = document.getElementById('theme-select');
              const replayTourBtn = document.getElementById('replay-onboarding-tour');
              if (!themeSelect || !replayTourBtn) {
                  console.warn('StudyHub: config panel DOM nodes missing after injection');
                  break;
              }
              themeSelect.value = localStorage.getItem('theme') || APP_CONFIG.theme;
              themeSelect.addEventListener('change', (e) => UI.applyTheme(e.target.value));
              replayTourBtn?.addEventListener('click', () => {
                  if (window.Onboarding?.startTour) window.Onboarding.startTour();
              });

              // Phase 3: apply initial custom UI values into controls
              const rootStyles = getComputedStyle(document.documentElement);
              const defaultColors = {
                  '--bg-primary': rootStyles.getPropertyValue('--bg-primary').trim(),
                  '--bg-secondary': rootStyles.getPropertyValue('--bg-secondary').trim(),
                  '--text-primary': rootStyles.getPropertyValue('--text-primary').trim(),
                  '--accent': rootStyles.getPropertyValue('--accent').trim(),
                  '--border': rootStyles.getPropertyValue('--border').trim(),
              };

              let savedColors = null;
              try {
                  savedColors = JSON.parse(localStorage.getItem('customColorsJson') || 'null');
              } catch {
                  savedColors = null;
              }
              const colorsToUse = savedColors || defaultColors;
              const setColorInput = (id, key) => {
                  const el = document.getElementById(id);
                  if (!el) return;
                  if (colorsToUse[key]) el.value = colorsToUse[key];
              };
              setColorInput('color-bg-primary', '--bg-primary');
              setColorInput('color-bg-secondary', '--bg-secondary');
              setColorInput('color-text-primary', '--text-primary');
              setColorInput('color-accent', '--accent');
              setColorInput('color-border', '--border');

              document.getElementById('font-size-value') && (document.getElementById('font-size-value').innerText = `${localStorage.getItem('customFontSizePx') || 16}px`);
              const fontFamilyEl = document.getElementById('font-family');
              const fontSizeEl = document.getElementById('font-size');
              if (fontFamilyEl) fontFamilyEl.value = localStorage.getItem('customFontFamily') || 'Inter, sans-serif';
              if (fontSizeEl) {
                  const px = localStorage.getItem('customFontSizePx');
                  if (px) fontSizeEl.value = String(Math.max(12, Math.min(20, Number(px))));
                  const updateSliderText = () => {
                      const val = Number(fontSizeEl.value);
                      const label = document.getElementById('font-size-value');
                      if (label && Number.isFinite(val)) label.innerText = `${val}px`;
                  };
                  updateSliderText();
                  fontSizeEl.addEventListener('input', updateSliderText);
                  fontSizeEl.addEventListener('change', () => {
                      localStorage.setItem('customFontSizePx', fontSizeEl.value);
                      UI.applyTypography();
                  });
              }

              if (fontFamilyEl) {
                  fontFamilyEl.addEventListener('change', () => {
                      localStorage.setItem('customFontFamily', fontFamilyEl.value);
                      UI.applyTypography();
                  });
              }

              // Color save/reset
              document.getElementById('save-colors')?.addEventListener('click', () => {
                  const pick = (id) => document.getElementById(id)?.value;
                  const obj = {
                      '--bg-primary': pick('color-bg-primary'),
                      '--bg-secondary': pick('color-bg-secondary'),
                      '--text-primary': pick('color-text-primary'),
                      '--accent': pick('color-accent'),
                      '--border': pick('color-border'),
                  };
                  localStorage.setItem('customColorsJson', JSON.stringify(obj));
                  UI.applyCustomCSSVariables();
                  UI.showNotification('Colors saved', 'success');
              });
              document.getElementById('reset-colors')?.addEventListener('click', () => {
                  localStorage.removeItem('customColorsJson');
                  const root = document.documentElement;
                  ['--bg-primary','--bg-secondary','--text-primary','--accent','--border'].forEach((k) => root.style.removeProperty(k));
                  UI.applyCustomCSSVariables();
                  UI.showNotification('Colors reset', 'info');
              });

              // Dyslexia / performance toggles
              const dyslexiaToggle = document.getElementById('dyslexia-toggle');
              if (dyslexiaToggle) {
                  dyslexiaToggle.checked = localStorage.getItem('dyslexiaMode') === '1';
                  dyslexiaToggle.addEventListener('change', () => {
                      localStorage.setItem('dyslexiaMode', dyslexiaToggle.checked ? '1' : '0');
                      UI.applyAccessibility();
                  });
              }
              const contrastToggle = document.getElementById('high-contrast-toggle');
              if (contrastToggle) {
                  contrastToggle.checked = localStorage.getItem('highContrastMode') === '1';
                  document.documentElement.classList.toggle('high-contrast', contrastToggle.checked);
                  contrastToggle.addEventListener('change', () => {
                      localStorage.setItem('highContrastMode', contrastToggle.checked ? '1' : '0');
                      document.documentElement.classList.toggle('high-contrast', contrastToggle.checked);
                      UI.showNotification('High contrast updated.', 'success');
                  });
              }
              const perfToggle = document.getElementById('performance-toggle');
              if (perfToggle) {
                  perfToggle.checked = localStorage.getItem('performanceMode') === '1';
                  perfToggle.addEventListener('change', () => {
                      localStorage.setItem('performanceMode', perfToggle.checked ? '1' : '0');
                      UI.applyAccessibility();
                      UI.showNotification('Performance mode updated.', 'success');
                  });
              }

              const langOverride = document.getElementById('lang-override');
              if (langOverride) {
                  langOverride.value = localStorage.getItem('langOverride') || '';
                  langOverride.addEventListener('change', () => {
                      localStorage.setItem('langOverride', langOverride.value);
                      UI.showNotification('Language updated.', 'success');
                  });
              }

              // Demo mode toggle
              const demoToggle = document.getElementById('demo-mode-toggle');
              if (demoToggle) {
                  demoToggle.checked = localStorage.getItem('demoMode') === '1';
                  demoToggle.addEventListener('change', () => {
                      localStorage.setItem('demoMode', demoToggle.checked ? '1' : '0');
                      UI.showNotification(demoToggle.checked ? 'Demo mode ON (mock AI).' : 'Demo mode OFF.', 'info');
                  });
              }

              // Load profile + user_stats values for provider, keys existence, background, coins
              (async () => {
                  try {
                      const user = Auth.currentUser();
                      if (!user) return;
                      const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).single();
                      const { data: stats } = await supabase.from('user_stats').select('*').eq('user_id', user.id).single();

                      if (profile?.preferred_ai_provider) {
                          const prov = document.getElementById('ai-provider');
                          if (prov) prov.value = profile.preferred_ai_provider;
                      }
                      const spiritEl = document.getElementById('spirit-animal-select');
                      if (spiritEl) {
                          spiritEl.value = profile?.spirit_animal || spiritEl.value || 'bear';
                      }
                      if (stats) {
                          const coinsEl = document.getElementById('study-coins-count');
                          const freezeEl = document.getElementById('streak-freezes-count');
                          if (coinsEl) coinsEl.innerText = String(stats.study_coins || 0);
                          if (freezeEl) freezeEl.innerText = String(stats.streak_freezes || 0);
                      }
                      if (profile?.background_url) {
                          localStorage.setItem('profiles_background_url', profile.background_url);
                          UI.applyBackgroundImage();
                        }

                      // usage stats
                      const usageContainer = document.getElementById('usage-stats-container');
                      if (usageContainer) {
                          try {
                              const { data: usageRows } = await supabase
                                .from('api_usage')
                                .select('*')
                                .order('created_at', { ascending: false })
                                .limit(200);
                              if (!usageRows?.length) {
                                  usageContainer.innerHTML = 'No usage rows yet.';
                              } else {
                                  const byProvider = {};
                                  for (const r of usageRows) {
                                      const p = r.provider || r.ai_provider || 'unknown';
                                      const tokens = Number(r.total_tokens || r.tokens || 0);
                                      const cents = Number(r.estimated_cost_cents || r.cost_cents || 0);
                                      byProvider[p] = byProvider[p] || { tokens: 0, cents: 0 };
                                      byProvider[p].tokens += tokens;
                                      byProvider[p].cents += cents;
                                  }
                                  const rowsHtml = Object.entries(byProvider).map(([p, v]) => `
                                      <tr>
                                        <td class="px-2 py-1 text-sm">${p}</td>
                                        <td class="px-2 py-1 text-sm">${v.tokens.toLocaleString()}</td>
                                        <td class="px-2 py-1 text-sm">$${(v.cents / 100).toFixed(2)}</td>
                                      </tr>
                                  `).join('');
                                  usageContainer.innerHTML = `
                                    <table class="w-full text-left">
                                      <thead>
                                        <tr><th class="px-2 py-1 text-xs text-[var(--text-secondary)]">Provider</th><th class="px-2 py-1 text-xs text-[var(--text-secondary)]">Tokens</th><th class="px-2 py-1 text-xs text-[var(--text-secondary)]">Cost</th></tr>
                                      </thead>
                                      <tbody>${rowsHtml}</tbody>
                                    </table>
                                  `;
                              }
                          } catch {
                              usageContainer.innerHTML = 'Could not load usage stats.';
                          }
                      }
                  } catch (err) {
                      console.error('Config: load profile/stats', err);
                  }
              })();

              // Save AI provider
              document.getElementById('save-ai-provider-btn')?.addEventListener('click', async () => {
                  try {
                      const user = Auth.currentUser();
                      if (!user) return UI.showNotification('Log in first.', 'info');
                      const provider = document.getElementById('ai-provider')?.value;
                      const { error } = await supabase.from('profiles').update({ preferred_ai_provider: provider }).eq('id', user.id);
                      if (error) throw error;
                      try {
                        const profileStr = localStorage.getItem('userProfile');
                        if (profileStr) {
                          const profile = JSON.parse(profileStr);
                          profile.preferred_ai_provider = provider;
                          localStorage.setItem('userProfile', JSON.stringify(profile));
                        }
                      } catch {
                        // ignore
                      }
                      UI.showNotification('Provider saved', 'success');
                  } catch (e) {
                      UI.showNotification(e.message || 'Could not save provider', 'error');
                  }
              });

              // Save spirit animal
              document.getElementById('save-spirit-animal-btn')?.addEventListener('click', async () => {
                  try {
                      const user = Auth.currentUser();
                      if (!user) return UI.showNotification('Log in first.', 'info');
                      const val = document.getElementById('spirit-animal-select')?.value || 'bear';
                      const { error } = await supabase
                          .from('profiles')
                          .update({ spirit_animal: val })
                          .eq('id', user.id);
                      if (error) throw error;
                      UI.showNotification('Spirit animal saved', 'success');
                  } catch (e) {
                      UI.showNotification(e.message || 'Could not save spirit animal', 'error');
                  }
              });

              // Save per-provider API keys
              const saveProviderKey = async ({ inputId, columnName, okMsg }) => {
                  const user = Auth.currentUser();
                  if (!user) return UI.showNotification('Log in first.', 'info');
                  const apiKey = document.getElementById(inputId)?.value || '';
                  if (!apiKey) return UI.showNotification('Enter a key first.', 'info');
                  const encodedKey = Alpha.encode(apiKey);
                  const { error } = await supabase.from('profiles').update({ [columnName]: encodedKey }).eq('id', user.id);
                  if (error) throw error;
                  UI.showNotification(okMsg || 'API key saved', 'success');
              };
              document.getElementById('save-key-openai')?.addEventListener('click', () =>
                  void saveProviderKey({ inputId: 'key-openai', columnName: 'openai_key_encoded', okMsg: 'OpenAI key saved' })
              );
              document.getElementById('save-key-claude')?.addEventListener('click', () =>
                  void saveProviderKey({ inputId: 'key-claude', columnName: 'claude_key_encoded', okMsg: 'Claude key saved' })
              );
              document.getElementById('save-key-gemini')?.addEventListener('click', () =>
                  void saveProviderKey({ inputId: 'key-gemini', columnName: 'gemini_key_encoded', okMsg: 'Gemini key saved' })
              );
              document.getElementById('save-key-deepseek')?.addEventListener('click', () =>
                  void saveProviderKey({ inputId: 'key-deepseek', columnName: 'deepseek_key_encoded', okMsg: 'Deepseek key saved' })
              );
              document.getElementById('save-key-grok')?.addEventListener('click', () =>
                  void saveProviderKey({ inputId: 'key-grok', columnName: 'grok_key_encoded', okMsg: 'Grok key saved' })
              );

              // Background upload
              document.getElementById('bg-upload-btn')?.addEventListener('click', async () => {
                  try {
                      const user = Auth.currentUser();
                      if (!user) return UI.showNotification('Log in first.', 'info');
                      const fileInput = document.getElementById('bg-upload');
                      const file = fileInput?.files?.[0];
                      if (!file) return UI.showNotification('Select an image first.', 'info');
                      const bucket = 'backgrounds';
                      const path = `${user.id}_${Date.now()}_${file.name}`;
                      const { data: uploadData, error: uploadErr } = await supabase.storage.from(bucket).upload(path, file);
                      if (uploadErr) throw uploadErr;
                      const publicUrl = supabase.storage.from(bucket).getPublicUrl(path)?.data?.publicUrl;
                      const urlToSave = publicUrl || null;
                      const { error } = await supabase.from('profiles').update({ background_url: urlToSave }).eq('id', user.id);
                      if (error) throw error;
                      localStorage.setItem('profiles_background_url', urlToSave || '');
                      UI.applyBackgroundImage();
                      UI.showNotification('Background updated', 'success');
                  } catch (e) {
                      UI.showNotification(e.message || 'Background upload failed', 'error');
                  }
              });
              document.getElementById('bg-remove-btn')?.addEventListener('click', async () => {
                  try {
                      const user = Auth.currentUser();
                      if (!user) return;
                      const { error } = await supabase.from('profiles').update({ background_url: null }).eq('id', user.id);
                      if (error) throw error;
                      localStorage.removeItem('profiles_background_url');
                      UI.applyBackgroundImage();
                      UI.showNotification('Background removed', 'info');
                  } catch (e) {
                      UI.showNotification(e.message || 'Could not remove background', 'error');
                  }
              });

              // Streak freeze purchase
              document.getElementById('buy-streak-freeze-btn')?.addEventListener('click', async () => {
                  try {
                      const user = Auth.currentUser();
                      if (!user) return UI.showNotification('Log in first.', 'info');
                      await Gamification.purchaseStreakFreeze(user.id, 10);
                      UI.showNotification('Streak freeze purchased!', 'success');
                      // Refresh counters
                      const { data: stats } = await supabase.from('user_stats').select('*').eq('user_id', user.id).single();
                      const coinsEl = document.getElementById('study-coins-count');
                      const freezeEl = document.getElementById('streak-freezes-count');
                      if (coinsEl) coinsEl.innerText = String(stats?.study_coins || 0);
                      if (freezeEl) freezeEl.innerText = String(stats?.streak_freezes || 0);
                  } catch (e) {
                      UI.showNotification(e.message || 'Could not purchase streak freeze', 'error');
                  }
              });

              // Shop handlers
              (async () => {
                  if (!APP_CONFIG?.features?.shop) return;
                  const user = Auth.currentUser();
                  if (!user) return;
                  const shopEl = document.getElementById('shop-items');
                  if (!shopEl) return;

                  let profile = null;
                  let stats = null;
                  try {
                      const { data: p } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
                      profile = p || null;
                      const { data: s } = await supabase.from('user_stats').select('*').eq('user_id', user.id).maybeSingle();
                      stats = s || null;
                  } catch {
                      profile = null;
                      stats = null;
                  }

                  const inventory = (() => {
                      try {
                          return typeof profile?.inventory_json === 'object'
                              ? profile.inventory_json
                              : JSON.parse(profile?.inventory_json || 'null') || {};
                      } catch {
                          return {};
                      }
                  })();
                  const owned = Array.isArray(inventory.owned) ? inventory.owned : [];

                  const items = APP_CONFIG.shopItems || [];
                  shopEl.innerHTML = items
                      .map((it) => {
                          const has = owned.includes(it.id);
                          return `
                            <div class="border border-[var(--border)] rounded p-3 bg-[var(--bg-secondary)]">
                              <div class="font-semibold">${it.name}</div>
                              <div class="text-xs text-[var(--text-secondary)] mt-1">${it.description}</div>
                              <div class="text-sm mt-2">Cost: <span class="font-semibold">${it.cost}</span> coins</div>
                              <button class="shop-buy-btn mt-3 w-full ${has ? 'border border-[var(--border)] text-[var(--text-secondary)]' : 'bg-[var(--accent)] text-white'} px-4 py-2 rounded" data-item-id="${it.id}" ${has ? 'disabled' : ''}>
                                ${has ? 'Owned' : 'Buy'}
                              </button>
                            </div>
                          `;
                      })
                      .join('');

                  shopEl.querySelectorAll('.shop-buy-btn').forEach((btn) => {
                      btn.addEventListener('click', async () => {
                          try {
                              const user = Auth.currentUser();
                              if (!user) throw new Error('Log in first.');
                              const itemId = btn.dataset.itemId;
                              const item = (APP_CONFIG.shopItems || []).find((x) => x.id === itemId);
                              if (!item) throw new Error('Item not found.');
                              const { data: s } = await supabase.from('user_stats').select('*').eq('user_id', user.id).single();
                              const coins = s?.study_coins || 0;
                              if (coins < item.cost) throw new Error('Not enough study coins.');

                              await supabase.from('user_stats').update({ study_coins: coins - item.cost }).eq('user_id', user.id);

                              const { data: p2 } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
                              const inv2 = (() => {
                                  try {
                                      return typeof p2?.inventory_json === 'object'
                                          ? p2.inventory_json
                                          : JSON.parse(p2?.inventory_json || 'null') || {};
                                  } catch {
                                      return {};
                                  }
                              })();
                              inv2.owned = Array.isArray(inv2.owned) ? inv2.owned : [];
                              if (!inv2.owned.includes(itemId)) inv2.owned.push(itemId);
                              await supabase.from('profiles').update({ inventory_json: JSON.stringify(inv2) }).eq('id', user.id);

                              // Special: streak freeze also increments streak_freezes for compatibility
                              if (itemId === 'streak_freeze') {
                                  const { data: s2 } = await supabase.from('user_stats').select('*').eq('user_id', user.id).maybeSingle();
                                  const freezes = s2?.streak_freezes || 0;
                                  await supabase.from('user_stats').update({ streak_freezes: freezes + 1 }).eq('user_id', user.id);
                              }

                              UI.showNotification('Purchase successful!', 'success');
                              void switchTab('config');
                          } catch (e) {
                              UI.showNotification(e.message || 'Purchase failed', 'error');
                          }
                      });
                  });
              })();
              break;
          }
      }
  }
  sidebarItems.forEach(item => {
      item.addEventListener('click', () => {
          const tab = item.dataset.tab;
          switchTab(tab);
      });
  });
  tabLinks.forEach(link => {
      link.addEventListener('click', (e) => {
          e.preventDefault();
          const tab = link.dataset.tab;
          switchTab(tab);
      });
  });

  // Load home by default
  switchTab('home');

  // Header user menu dropdown wiring
  (function wireHeaderDropdown() {
      const menuBtn = document.getElementById('user-menu-btn');
      const dd = document.getElementById('user-menu-dropdown');
      const profileBtn = document.getElementById('user-menu-profile');
      const settingsBtn = document.getElementById('user-menu-settings');
      const logoutBtn = document.getElementById('user-menu-logout');
      if (!menuBtn || !dd) return;

      function close() {
          dd.classList.add('hidden');
      }
      function toggle() {
          dd.classList.toggle('hidden');
      }
      menuBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          toggle();
      });
      document.addEventListener('click', () => close());

      profileBtn?.addEventListener('click', () => {
          close();
          document.querySelector('.sidebar-item[data-tab="profile"]')?.click();
      });
      settingsBtn?.addEventListener('click', () => {
          close();
          document.querySelector('.sidebar-item[data-tab="config"]')?.click();
      });
      logoutBtn?.addEventListener('click', async () => {
          close();
          try {
              await Auth.logout();
          } catch (e) {
              UI.showNotification(e.message || 'Logout failed', 'error');
          }
      });
  })();

  // Service worker registration + background sync (best-effort)
  (async () => {
      if (!('serviceWorker' in navigator)) return;
      try {
          const reg = await navigator.serviceWorker.register('js/sw.js');
          if ('sync' in reg) {
              try {
                  await reg.sync.register('studyhub-sync');
              } catch {
                  // ignore
              }
          }

          navigator.serviceWorker.addEventListener('message', async (event) => {
              if (event?.data?.type === 'processSyncQueue') {
                  try {
                      await OfflineDB.processSyncQueue?.();
                      await OfflineDB.applyOfflineCatchupBonus?.();
                  } catch {
                      // ignore
                  }
              }
          });
      } catch {
          // ignore
      }
  })();

  window.addEventListener('online', async () => {
      try {
          await OfflineDB.processSyncQueue?.();
          await OfflineDB.applyOfflineCatchupBonus?.();
      } catch {
          // ignore
      }
  });

  // Keyboard shortcuts
  if (APP_CONFIG?.features?.shortcuts) {
      document.addEventListener('keydown', (e) => {
          const tag = e.target?.tagName;
          const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
          if (typing && !(e.key === '?' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'))) return;

          if (e.key === '?') {
              e.preventDefault();
              alert('Shortcuts:\n\n? = Help\nCmd/Ctrl+K = Search (coming soon)\nn = New paper (Study)\nh = Home');
              return;
          }
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
              e.preventDefault();
              alert('Search coming soon');
              return;
          }
          if (!e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'h') {
              e.preventDefault();
              document.querySelector('.sidebar-item[data-tab="home"]')?.click();
              return;
          }
          if (!e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'n') {
              e.preventDefault();
              document.querySelector('.sidebar-item[data-tab="study"]')?.click();
              setTimeout(() => document.getElementById('topic')?.focus(), 50);
          }
      });
  }
});