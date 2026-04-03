// UI helpers: theme, notifications, modals, etc.
const UI = (() => {
  const LOADER = {
    overlayId: 'global-loader-overlay',
  };

  const SKELETON = {
    id: 'ui-skeleton-overlay',
  };

  function t(str) {
    if (!APP_CONFIG?.features?.i18n) return str;
    const langOverride = localStorage.getItem('langOverride') || '';
    const lang = langOverride || navigator.language || 'en';
    const isSw = String(lang).toLowerCase().startsWith('sw');
    if (!isSw) return str;
    return APP_CONFIG?.i18n?.sw?.[str] || str;
  }

  function applyTheme(theme = APP_CONFIG.theme) {
      const isDark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      if (isDark) document.documentElement.classList.add('dark');
      else document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', theme);
  }

  function applyCustomCSSVariables() {
    const json = localStorage.getItem('customColorsJson');
    if (!json) return;
    try {
      const obj = JSON.parse(json);
      if (!obj || typeof obj !== 'object') return;
      const root = document.documentElement;
      Object.entries(obj).forEach(([key, val]) => {
        // Expect key like "--bg-primary"
        if (typeof key === 'string' && key.startsWith('--') && typeof val === 'string' && val) {
          root.style.setProperty(key, val);
        }
      });
    } catch {
      // ignore
    }
  }

  function applyBackgroundImage() {
    const bgUrl = localStorage.getItem('profiles_background_url') || null;
    if (!bgUrl) {
      document.body.style.backgroundImage = '';
      return;
    }
    document.body.style.backgroundImage = `url("${bgUrl}")`;
    document.body.style.backgroundSize = 'cover';
    document.body.style.backgroundRepeat = 'no-repeat';
    document.body.style.backgroundPosition = 'center';
  }

  function applyTypography() {
    const fontFamily = localStorage.getItem('customFontFamily');
    if (fontFamily) document.body.style.fontFamily = fontFamily;
    const fontSize = localStorage.getItem('customFontSizePx');
    if (fontSize) {
      const px = Number(fontSize);
      if (Number.isFinite(px)) document.body.style.fontSize = `${px}px`;
    }
  }

  function applyAccessibility() {
    const dyslexia = localStorage.getItem('dyslexiaMode') === '1';
    document.documentElement.classList.toggle('dyslexia-mode', dyslexia);

    const perf = localStorage.getItem('performanceMode') === '1';
    document.documentElement.classList.toggle('performance-mode', perf);
  }

  function initTheme() {
      const saved = localStorage.getItem('theme') || APP_CONFIG.theme;
      applyTheme(saved);
    applyCustomCSSVariables();
    applyBackgroundImage();
    applyTypography();
    applyAccessibility();
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
          if (localStorage.getItem('theme') === 'system') applyTheme('system');
      });
  }

  function ensureToastContainer() {
    const existing = document.getElementById('toast-container');
    if (existing) return existing;
    const el = document.createElement('div');
    el.id = 'toast-container';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.className = 'fixed bottom-4 right-4 z-[2500] space-y-2 max-w-sm w-[min(360px,95vw)]';
    document.body.appendChild(el);
    return el;
  }

  function toastIcon(type) {
    if (type === 'success') return '✅';
    if (type === 'error') return '❌';
    if (type === 'warning') return '⚠️';
    return 'ℹ️';
  }

  function showNotification(message, type = 'info') {
    if (APP_CONFIG?.features?.toastV2 === false) {
      alert(String(message || ''));
      return;
    }
    const container = ensureToastContainer();
    const toast = document.createElement('div');
    toast.className =
      'border border-[var(--border)] bg-[var(--bg-secondary)] rounded-lg shadow-lg p-3 text-sm overflow-hidden';

    const durationMs = 3500;
    const id = `toast_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    toast.id = id;
    toast.innerHTML = `
      <div class="flex items-start gap-3">
        <div class="text-lg leading-none">${toastIcon(type)}</div>
        <div class="flex-1">
          <div class="text-sm text-[var(--text-primary)]">${t(String(message || ''))}</div>
        </div>
        <button type="button" class="toast-close text-xs text-[var(--text-secondary)] border border-[var(--border)] rounded px-2 py-1" aria-label="Close toast">✕</button>
      </div>
      <div class="mt-2 h-1 w-full bg-gray-200 rounded overflow-hidden">
        <div class="toast-progress h-1 bg-[var(--accent)]" style="width:100%"></div>
      </div>
    `;
    container.appendChild(toast);

    const close = () => toast.remove();
    toast.querySelector('.toast-close')?.addEventListener('click', close);

    const progress = toast.querySelector('.toast-progress');
    const startedAt = Date.now();
    const timer = setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const pct = Math.max(0, 100 - (elapsed / durationMs) * 100);
      if (progress) progress.style.width = `${pct}%`;
      if (elapsed >= durationMs) {
        clearInterval(timer);
        close();
      }
    }, 50);
  }

  function showSkeleton(containerOrEl, type = 'generic') {
    if (!APP_CONFIG?.features?.skeletons) return;
    const el = typeof containerOrEl === 'string' ? document.querySelector(containerOrEl) : containerOrEl;
    if (!el) return;
    el.dataset.__prevHtml = el.innerHTML;
    const blocks = {
      dashboard: `
        <div class="space-y-4 animate-pulse">
          <div class="h-6 bg-gray-200 rounded w-1/3"></div>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div class="h-32 bg-gray-200 rounded"></div>
            <div class="h-32 bg-gray-200 rounded"></div>
            <div class="h-32 bg-gray-200 rounded"></div>
          </div>
          <div class="h-48 bg-gray-200 rounded"></div>
        </div>
      `,
      skillTree: `
        <div class="space-y-4 animate-pulse">
          <div class="h-6 bg-gray-200 rounded w-1/3"></div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            ${Array.from({ length: 6 }).map(() => `<div class="h-28 bg-gray-200 rounded"></div>`).join('')}
          </div>
        </div>
      `,
      community: `
        <div class="space-y-3 animate-pulse">
          <div class="h-6 bg-gray-200 rounded w-1/3"></div>
          <div class="h-10 bg-gray-200 rounded"></div>
          <div class="h-40 bg-gray-200 rounded"></div>
        </div>
      `,
      paper: `
        <div class="space-y-3 animate-pulse">
          <div class="h-6 bg-gray-200 rounded w-1/2"></div>
          ${Array.from({ length: 4 }).map(() => `<div class="h-24 bg-gray-200 rounded"></div>`).join('')}
        </div>
      `,
      generic: `<div class="animate-pulse h-24 bg-gray-200 rounded"></div>`,
    };
    el.innerHTML = blocks[type] || blocks.generic;
  }

  function hideSkeleton(containerOrEl) {
    const el = typeof containerOrEl === 'string' ? document.querySelector(containerOrEl) : containerOrEl;
    if (!el) return;
    if (el.dataset.__prevHtml != null) {
      el.innerHTML = el.dataset.__prevHtml;
      delete el.dataset.__prevHtml;
    }
  }

  function ensureGlobalLoaderOverlay() {
    if (document.getElementById(LOADER.overlayId)) return;
    const el = document.createElement('div');
    el.id = LOADER.overlayId;
    el.className =
      'hidden fixed inset-0 z-[2000] bg-black/40 flex items-center justify-center p-4';
    el.innerHTML = `
      <div class="bg-[var(--bg-secondary)] border border-[var(--border)] rounded-lg px-5 py-4 shadow-lg flex items-center gap-3">
        <div class="w-5 h-5 border-2 border-[var(--border)] border-t-[var(--accent)] rounded-full animate-spin"></div>
        <div id="${LOADER.overlayId}-text" class="text-sm text-[var(--text-secondary)]">Loading...</div>
      </div>
    `;
    document.body.appendChild(el);
  }

  function showGlobalLoader(text = 'Loading...') {
    ensureGlobalLoaderOverlay();
    const el = document.getElementById(LOADER.overlayId);
    const t = document.getElementById(`${LOADER.overlayId}-text`);
    if (t) t.textContent = text || 'Loading...';
    el?.classList.remove('hidden');
  }

  function hideGlobalLoader() {
    const el = document.getElementById(LOADER.overlayId);
    el?.classList.add('hidden');
  }

  async function withLoader(button, asyncFn, loadingText = 'Loading...') {
    const btn = typeof button === 'string' ? document.querySelector(button) : button;
    if (!btn) return await asyncFn();

    const isButton = btn.tagName === 'BUTTON';
    const prevDisabled = !!btn.disabled;
    const prevHtml = isButton ? btn.innerHTML : btn.textContent;

    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    if (isButton) {
      btn.innerHTML = `
        <span class="inline-flex items-center justify-center gap-2">
          <span class="w-4 h-4 border-2 border-white/50 border-t-white rounded-full animate-spin"></span>
          <span>${loadingText || 'Loading...'}</span>
        </span>
      `;
    } else {
      btn.textContent = loadingText || 'Loading...';
    }

    try {
      return await asyncFn();
    } finally {
      btn.disabled = prevDisabled;
      btn.removeAttribute('aria-busy');
      if (isButton) btn.innerHTML = prevHtml;
      else btn.textContent = prevHtml;
    }
  }

  function attachPasswordToggles(root = document) {
    const inputs = Array.from(root.querySelectorAll('input[type="password"]'));
    inputs.forEach((input) => {
      if (!input || input.dataset?.pwToggleAttached === '1') return;
      input.dataset.pwToggleAttached = '1';

      const wrapper = document.createElement('div');
      wrapper.className = 'relative';

      const parent = input.parentNode;
      if (!parent) return;
      parent.insertBefore(wrapper, input);
      wrapper.appendChild(input);

      input.classList.add('pr-10');

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className =
        'absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-black/5 dark:hover:bg-white/10';
      btn.setAttribute('aria-label', 'Toggle password visibility');
      btn.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5 text-[var(--text-secondary)]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
            d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
            d="M2.458 12C3.732 7.943 7.523 5 12 5c4.477 0 8.268 2.943 9.542 7-1.274 4.057-5.065 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
        </svg>
      `;
      btn.addEventListener('click', () => {
        input.type = input.type === 'password' ? 'text' : 'password';
      });
      wrapper.appendChild(btn);
    });
  }

  function updateStatusWidget(type, data) {
      const widget = document.getElementById('status-widget');
      const icon = document.getElementById('widget-icon');
      const text = document.getElementById('widget-text');
      if (type === 'exam') {
          icon.innerText = '⏱️';
          text.innerText = `Time: ${data.timeRemaining}`;
          widget.classList.add('pulse');
      } else {
          icon.innerText = '🏆';
          text.innerText = `Rank: ${data.rank || 'Bronze'}`;
          widget.classList.remove('pulse');
      }
  }

  return {
    applyTheme,
    initTheme,
    showNotification,
    updateStatusWidget,
    applyCustomCSSVariables,
    applyBackgroundImage,
    applyTypography,
    applyAccessibility,
    withLoader,
    showGlobalLoader,
    hideGlobalLoader,
    attachPasswordToggles,
    showSkeleton,
    hideSkeleton,
    t,
  };
})();

window.UI = UI;