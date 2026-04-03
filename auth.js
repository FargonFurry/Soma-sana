// Authentication handling using Supabase Auth
const Auth = (() => {
  let currentUser = null;

  async function init() {
      // Listen to auth changes
      supabase.auth.onAuthStateChange((event, session) => {
          if (session?.user) {
              currentUser = session.user;
              localStorage.setItem('userId', session.user.id);
              // Load user profile from database
              loadUserProfile(session.user.id);
              // Update UI
              updateUIForLoggedIn();
          } else {
              currentUser = null;
              localStorage.removeItem('userId');
              updateUIForLoggedOut();
          }
      });

      // Check existing session
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
          currentUser = session.user;
          await loadUserProfile(session.user.id);
          updateUIForLoggedIn();
      } else {
          showLoginModal();
      }
  }

  async function loadUserProfile(userId) {
      const { data, error } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .single();
      if (error) console.error('Error loading profile', error);
      else {
          localStorage.setItem('userProfile', JSON.stringify(data));
          document.getElementById('user-name').innerText = data.display_name || data.email;
          if (data.avatar_url) document.getElementById('user-avatar').src = data.avatar_url;
          if (data.background_url) {
              localStorage.setItem('profiles_background_url', data.background_url);
              UI.applyBackgroundImage?.();
          }
      }
  }

  async function loginWithEmail(email, password) {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      return data;
  }

  async function registerWithEmail(email, password, displayName) {
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) throw error;
      // Create profile
      await supabase.from('profiles').insert([{ id: data.user.id, email, display_name: displayName }]);
      return data;
  }

  async function requestPasswordReset(email) {
      const { error } = await supabase.auth.resetPasswordForEmail(email);
      if (error) throw error;
      return true;
  }

  async function loginWithGoogle() {
      const { data, error } = await supabase.auth.signInWithOAuth({ provider: 'google' });
      if (error) throw error;
      return data;
  }

  async function logout() {
      await supabase.auth.signOut();
  }

  function updateUIForLoggedIn() {
      // Hide login modal, show user menu
      const modal = document.getElementById('login-modal');
      if (modal) modal.style.display = 'none';
      document.getElementById('user-menu').style.display = 'flex';
      // Start first-time tour if needed
      if (!localStorage.getItem('onboardingComplete')) {
          if (window.Onboarding?.maybeRunOnboardingQuiz) {
              // Phase 0: run onboarding quiz + then Driver.js tour.
              void window.Onboarding.maybeRunOnboardingQuiz();
          } else {
              // Fallback (older builds): use alerts-based onboarding.
              startOnboardingTour();
          }
      }

      // Phase 2: apply topic decay on login and refresh skill tree (if enabled)
      if (window.SkillTree?.applyDecayOnLogin) {
          void window.SkillTree.applyDecayOnLogin().then(() => {
              if (window.SkillTree?.refreshSkillTree) void window.SkillTree.refreshSkillTree();
          });
      }

      // Phase 3: gamification login bonuses
      try {
          const userId = currentUser?.id || localStorage.getItem('userId');
          void (async () => {
              if (window.Gamification?.applyComebackBonusIfNeeded) {
                  await window.Gamification.applyComebackBonusIfNeeded(userId);
              }
              if (window.Gamification?.applyDailyLoginBonus) {
                  await window.Gamification.applyDailyLoginBonus(userId);
              }
              if (window.Gamification?.updateStreak) {
                  await window.Gamification.updateStreak(userId);
              }
              if (window.Gamification?.maybeAwardBadgesAfterStreak) {
                  await window.Gamification.maybeAwardBadgesAfterStreak({ userId });
              }
              if (window.Gamification?.subscribeToLeagueChanges) {
                  // keep channel handle on window so it can be cleaned up later if needed
                  window.__leagueChannel?.unsubscribe?.();
                  window.__leagueChannel = window.Gamification.subscribeToLeagueChanges(userId);
              }
          })();
      } catch (e) {
          console.error('StudyHub: login gamification failed', e);
      }
  }

  function updateUIForLoggedOut() {
      document.getElementById('user-menu').style.display = 'none';
      showLoginModal();
  }

  function showLoginModal() {
      // Simple modal HTML (injected if not exists)
      if (!document.getElementById('login-modal')) {
          const modalHtml = `
              <div id="login-modal" class="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
                  <div class="bg-[var(--bg-secondary)] rounded-lg p-6 max-w-md w-full mx-4">
                      <h2 class="text-xl font-bold mb-4">Login to StudyHub</h2>
                      <div class="space-y-3">
                          <input type="email" id="login-email" placeholder="Email" class="w-full border border-[var(--border)] rounded px-3 py-2 bg-transparent">
                          <input type="password" id="login-password" placeholder="Password" class="w-full border border-[var(--border)] rounded px-3 py-2 bg-transparent">
                          <button id="login-btn" class="w-full bg-[var(--accent)] text-white py-2 rounded">Login</button>
                          <button id="forgot-password" class="w-full text-[var(--accent)] text-sm">Forgot password?</button>
                          <button id="google-login-btn" class="w-full border border-[var(--border)] py-2 rounded">Login with Google</button>
                          <hr>
                          <button id="show-register" class="w-full text-[var(--accent)]">Create Account</button>
                      </div>
                  </div>
              </div>
          `;
          document.body.insertAdjacentHTML('beforeend', modalHtml);
          document.getElementById('login-btn').addEventListener('click', async () => {
              const email = document.getElementById('login-email').value;
              const pwd = document.getElementById('login-password').value;
              try {
                  await loginWithEmail(email, pwd);
              } catch (e) { UI.showNotification(e.message, 'error'); }
          });
          document.getElementById('forgot-password')?.addEventListener('click', async () => {
              const email = document.getElementById('login-email')?.value || '';
              const target = email || prompt('Enter your email to reset password:');
              if (!target) return;
              try {
                  await requestPasswordReset(target.trim());
                  UI.showNotification('Password reset email sent.', 'success');
              } catch (e) {
                  UI.showNotification(e.message || 'Could not send reset email', 'error');
              }
          });
          document.getElementById('google-login-btn').addEventListener('click', async () => {
              try {
                  await loginWithGoogle();
              } catch (e) { UI.showNotification(e.message, 'error'); }
          });
          document.getElementById('show-register').addEventListener('click', () => {
              // Switch to register form
              const modal = document.getElementById('login-modal');
              modal.innerHTML = `
                  <div class="bg-[var(--bg-secondary)] rounded-lg p-6 max-w-md w-full mx-4">
                      <h2 class="text-xl font-bold mb-4">Create Account</h2>
                      <div class="space-y-3">
                          <input type="text" id="reg-name" placeholder="Display Name" class="w-full border border-[var(--border)] rounded px-3 py-2 bg-transparent">
                          <input type="email" id="reg-email" placeholder="Email" class="w-full border border-[var(--border)] rounded px-3 py-2 bg-transparent">
                          <input type="password" id="reg-password" placeholder="Password" class="w-full border border-[var(--border)] rounded px-3 py-2 bg-transparent">
                          <input type="password" id="reg-password-confirm" placeholder="Confirm Password" class="w-full border border-[var(--border)] rounded px-3 py-2 bg-transparent">
                          <div id="reg-password-strength" class="text-xs text-[var(--text-secondary)]"></div>
                          <button id="register-btn" class="w-full bg-[var(--accent)] text-white py-2 rounded">Register</button>
                          <button id="back-to-login" class="w-full text-[var(--accent)]">Back to Login</button>
                      </div>
                  </div>
              `;
              UI.attachPasswordToggles?.(modal);

              const emailEl = () => document.getElementById('reg-email');
              const pwEl = () => document.getElementById('reg-password');
              const strengthEl = () => document.getElementById('reg-password-strength');
              const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
              const strength = (pw) => {
                  const v = String(pw || '');
                  let score = 0;
                  if (v.length >= 8) score++;
                  if (/[A-Z]/.test(v)) score++;
                  if (/[a-z]/.test(v)) score++;
                  if (/\d/.test(v)) score++;
                  if (/[^A-Za-z0-9]/.test(v)) score++;
                  if (score <= 2) return { label: 'Weak', cls: 'text-red-600' };
                  if (score === 3) return { label: 'Medium', cls: 'text-yellow-700' };
                  return { label: 'Strong', cls: 'text-green-700' };
              };
              pwEl()?.addEventListener('input', () => {
                  if (!APP_CONFIG?.features?.liveValidation) return;
                  const s = strength(pwEl().value);
                  const el = strengthEl();
                  if (!el) return;
                  el.className = `text-xs ${s.cls}`;
                  el.textContent = `Strength: ${s.label}`;
              });
              document.getElementById('register-btn').addEventListener('click', async () => {
                  const name = document.getElementById('reg-name').value;
                  const email = document.getElementById('reg-email').value;
                  const pwd = document.getElementById('reg-password').value;
                  try {
                      if (APP_CONFIG?.features?.liveValidation) {
                          if (!emailRegex.test(String(email || '').trim())) throw new Error('Enter a valid email.');
                      }
                      const confirmPwd = document.getElementById('reg-password-confirm')?.value || '';
                      if (pwd !== confirmPwd) throw new Error('Passwords do not match.');
                      await registerWithEmail(email, pwd, name);
                      UI.showNotification('Account created! Please login.', 'success');
                  } catch (e) { UI.showNotification(e.message, 'error'); }
              });
              document.getElementById('back-to-login').addEventListener('click', () => {
                  modal.remove();
                  showLoginModal();
              });
          });
      }
      UI.attachPasswordToggles?.(document.getElementById('login-modal'));
  }

  function startOnboardingTour() {
      // Simple tour using alerts for now; can be enhanced with a modal sequence
      alert('Welcome to StudyHub! We will guide you through the main features.');
      alert('1. Use the sidebar to navigate: Home, Study, Community, Leaderboard, Config.');
      alert('2. In Study mode, generate papers, upload documents, or use flashcards.');
      alert('3. The AI assistant is on the bottom (or top). Ask it anything.');
      alert('4. Customize your experience in Config.');
      localStorage.setItem('onboardingComplete', 'true');
  }

  return { init, loginWithEmail, registerWithEmail, loginWithGoogle, logout, currentUser: () => currentUser };
})();