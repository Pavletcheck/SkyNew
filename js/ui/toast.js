/* SkyNew — тосты + общие утилиты UI */
(function () {
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  const MAX = 3;
  const LIFE = 1800;
  const KIND_ICON = {
    gold: '#i-gold',
    elixir: '#i-elixir',
    dark: '#i-dark',
    gem: '#i-gem',
    good: '#i-check',
    bad: '#i-x'
  };

  /* ---------- общие помощники (используются hud.js / panels.js) ---------- */
  UI._style = UI._style || function (id, css) {
    if (document.getElementById('sky-style-' + id)) return;
    const s = document.createElement('style');
    s.id = 'sky-style-' + id;
    s.textContent = css;
    (document.head || document.documentElement).appendChild(s);
  };

  UI._iconHref = function (id) {
    if (!id) return '';
    id = String(id);
    if (id.charAt(0) === '#') return id;
    if (id.indexOf('i-') === 0) return '#' + id;
    return '#i-' + id;
  };

  UI._icon = function (id, cls) {
    const href = UI._iconHref(id);
    if (!href) return '';
    return '<svg class="' + (cls || '') + '" aria-hidden="true"><use href="' + href + '"/></svg>';
  };

  function ensureRoot() {
    let root = document.getElementById('toast-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'toast-root';
      root.setAttribute('aria-live', 'polite');
      document.body.appendChild(root);
    }
    return root;
  }

  function baseTop() {
    return window.innerWidth <= 520 ? 204 : 132;
  }

  function headerBottom() {
    let bottom = 0;
    const sels = [
      '#scene-ui .shop .shop-head',
      '#scene-ui .sky-army .army-head',
      '#modal-root .modal .modal-title',
      '#modal-root .modal .modal-icon'
    ];
    sels.forEach(function (sel) {
      const el = document.querySelector(sel);
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.height > 0) bottom = Math.max(bottom, r.bottom);
    });
    return bottom;
  }

  function placeToasts() {
    const root = document.getElementById('toast-root');
    if (!root) return;
    const modalRoot = document.getElementById('modal-root');
    const modalOpen = !!(modalRoot && modalRoot.firstElementChild);
    const top = modalOpen ? 10 : Math.max(baseTop(), Math.round(headerBottom() + 8));
    root.style.top = 'calc(' + top + 'px + var(--safe-t))';
  }

  UI._style('toast', [
    '#toast-root{top:calc(132px + var(--safe-t));width:max-content;max-width:94vw;}',
    '.toast{font-size:16px;line-height:1.2;text-align:left;border-radius:18px;}',
    '.toast.dark{color:#cbb6ff;}',
    '.toast.gem{color:#b8f7c4;}',
    '@media (max-width:520px){#toast-root{top:calc(192px + var(--safe-t));}}'
  ].join('\n'));

  UI.toast = function (text, kind, iconId) {
    if (text == null) return null;
    const root = ensureRoot();
    placeToasts();

    // не больше трёх одновременно — самый старый убираем сразу
    while (root.children.length >= MAX) {
      const first = root.firstElementChild;
      if (!first) break;
      root.removeChild(first);
    }

    const el = document.createElement('div');
    el.className = 'toast' + (kind ? ' ' + kind : '');
    const href = UI._iconHref(iconId || KIND_ICON[kind] || '');
    el.innerHTML = (href
      ? '<svg aria-hidden="true"><use href="' + href + '"/></svg>'
      : '') +
      '<span>' + String(text) + '</span>';

    root.appendChild(el);

    setTimeout(function () {
      el.classList.add('out');
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 260);
    }, LIFE);

    return el;
  };

  UI.clearToasts = function () {
    const root = document.getElementById('toast-root');
    if (root) root.innerHTML = '';
  };

  // при смене сцены старые уведомления не должны висеть поверх боя/карты
  if (Sky.Bus && Sky.Bus.on) {
    Sky.Bus.on('scene:changed', function () { UI.clearToasts(); });
  }

  // держим тосты ниже шапки открытой панели/модалки
  function watchPanels() {
    ['scene-ui', 'modal-root'].forEach(function (id) {
      const el = document.getElementById(id);
      if (!el || !window.MutationObserver) return;
      new MutationObserver(placeToasts).observe(el, { childList: true });
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', watchPanels);
  } else {
    watchPanels();
  }
  window.addEventListener('resize', placeToasts);
})();
