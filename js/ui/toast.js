/* SkyNew — тосты + общие утилиты UI */
(function () {
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  const MAX = 3;
  const LIFE = 1800;
  const LIFE_MAX = 6500;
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
      root.setAttribute('role', 'status');
      document.body.appendChild(root);
    } else {
      if (!root.getAttribute || !root.getAttribute('aria-live')) {
        try { root.setAttribute('aria-live', 'polite'); } catch (e) { /* ignore */ }
      }
      if (!root.getAttribute || !root.getAttribute('role')) {
        try { root.setAttribute('role', 'status'); } catch (e) { /* ignore */ }
      }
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
      if (!el || typeof el.getBoundingClientRect !== 'function') return;
      const r = el.getBoundingClientRect();
      if (r.height > 0) bottom = Math.max(bottom, r.bottom);
    });
    return bottom;
  }

  function rectOf(el) {
    try {
      if (!el || typeof el.getBoundingClientRect !== 'function') return null;
      const r = el.getBoundingClientRect();
      if (!r || !(r.height > 0)) return null;
      return r;
    } catch (e) { return null; }
  }

  function setReserve(bg, px) {
    if (!bg) return;
    try {
      if (bg.classList) {
        if (px > 0) bg.classList.add('toast-reserve');
        else bg.classList.remove('toast-reserve');
      }
    } catch (e) { /* ignore */ }
    try {
      if (bg.style && typeof bg.style.setProperty === 'function') {
        bg.style.setProperty('--toast-reserve', Math.max(0, Math.round(px)) + 'px');
      } else if (bg.style) {
        bg.style['--toast-reserve'] = Math.max(0, Math.round(px)) + 'px';
      }
    } catch (e) { /* ignore */ }
  }

  function placeToasts() {
    const root = document.getElementById('toast-root');
    if (!root) return;
    if (!root.style) root.style = {};
    const style = root.style;

    let modal = null;
    try { modal = document.querySelector('#modal-root .modal'); } catch (e) { modal = null; }
    if (!modal) {
      try {
        const mr = document.getElementById('modal-root');
        if (mr && typeof mr.querySelector === 'function') modal = mr.querySelector('.modal');
      } catch (e) { modal = null; }
    }
    let bg = null;
    if (modal) {
      try { bg = typeof modal.closest === 'function' ? modal.closest('.modal-bg') : null; } catch (e) { bg = null; }
      if (!bg) {
        try {
          const mr = document.getElementById('modal-root');
          if (mr && typeof mr.querySelector === 'function') bg = mr.querySelector('.modal-bg');
        } catch (e) { bg = null; }
      }
    }
    const mRect = rectOf(modal);
    const vh = Number(window.innerHeight) || 0;

    if (mRect && vh > 0) {
      /* Модалка открыта: тост не должен ложиться на заголовок, крестик
         или действия. Есть место под нижней кромкой — ставим туда. */
      let bottomMode = false;
      try { bottomMode = root.classList.contains('toast-bottom'); } catch (e) { bottomMode = false; }
      if (!bottomMode && bg) {
        try { bottomMode = !!(bg.classList && bg.classList.contains('toast-reserve')); } catch (e) { /* ignore */ }
      }
      const hasToasts = !!(root.children && root.children.length) ||
        !!(root.childNodes && root.childNodes.length);
      if (!hasToasts) {
        /* Тост ещё не добавлен (или уже исчез) — снимаем резерв,
           чтобы модалка вернулась к обычному размеру. */
        setReserve(bg, 0);
        try { root.classList.remove('toast-bottom'); } catch (e) { /* ignore */ }
        return;
      }
      const spaceBelow = vh - mRect.bottom;
      /* Если мы уже зарезервировали нижнюю полосу под активные тосты,
         не переключаемся обратно: иначе модалка «прыгала» бы туда-сюда. */
      if (!(bottomMode && hasToasts) && spaceBelow >= 64) {
        setReserve(bg, 0);
        try { root.classList.remove('toast-bottom'); } catch (e) { /* ignore */ }
        style.top = Math.round(mRect.bottom + 8) + 'px';
        style.bottom = 'auto';
        return;
      }
      /* Высокая модалка: резервируем полосу над safe-area снизу и
         сдвигаем/ужимаем модалку, чтобы тост был виден и ничего не перекрывал. */
      try { root.classList.add('toast-bottom'); } catch (e) { /* ignore */ }
      style.top = 'auto';
      style.bottom = 'calc(14px + var(--safe-b))';
      const rRect = rectOf(root);
      let h = rRect && rRect.height ? rRect.height : 44;
      if (!(h > 0)) h = 44;
      const reserve = Math.min(Math.max(56, Math.round(h + 22)), Math.round(vh * 0.45));
      setReserve(bg, reserve);
      return;
    }

    /* Модалки нет (обычный экран/панель): под шапкой панели или HUD. */
    setReserve(bg, 0);
    try { root.classList.remove('toast-bottom'); } catch (e) { /* ignore */ }
    const top = Math.max(baseTop(), Math.round(headerBottom() + 8));
    style.top = 'calc(' + top + 'px + var(--safe-t))';
    style.bottom = 'auto';
  }
  UI._placeToasts = placeToasts;

  UI._style('toast', [
    '#toast-root{top:calc(132px + var(--safe-t));left:env(safe-area-inset-left,0px);right:env(safe-area-inset-right,0px);transform:none;margin-left:auto;margin-right:auto;width:max-content;max-width:min(94vw,calc(100vw - env(safe-area-inset-left,0px) - env(safe-area-inset-right,0px) - 12px));z-index:120;}',
    '.toast{font-size:16px;line-height:1.2;text-align:left;border-radius:18px;}',
    '.toast.dark{color:#cbb6ff;}',
    '.toast.gem{color:#bff2ff;}',
    '#toast-root.toast-bottom .toast{animation-name:toast-in-up;}',
    '@keyframes toast-in-up{from{opacity:0;transform:translateY(8px);}to{opacity:1;transform:translateY(0);}}',
    '@media (max-width:520px){#toast-root{top:calc(192px + var(--safe-t));}}'
  ].join('\n'));

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const XLINK_NS = 'http://www.w3.org/1999/xlink';

  function makeIconSvg(href) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', href);
    try { use.setAttributeNS(XLINK_NS, 'xlink:href', href); } catch (e) { /* старые движки */ }
    svg.appendChild(use);
    return svg;
  }

  /* Длинные сообщения должны успеть прочитаться: время растёт с длиной,
     но остаётся в разумных пределах. */
  function toastLife(text) {
    const len = String(text == null ? '' : text).length;
    const extra = Math.max(0, len - 16) * 55;
    return Math.max(LIFE, Math.min(LIFE_MAX, LIFE + extra));
  }
  UI._toastLife = toastLife;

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
    if (href) el.appendChild(makeIconSvg(href));
    const span = document.createElement('span');
    span.textContent = String(text);
    el.appendChild(span);

    root.appendChild(el);
    /* Пересчитываем позицию после добавления: высота нескольких тостов
       и длина сообщения влияют на резерв под модалкой. */
    placeToasts();

    const life = toastLife(text);
    setTimeout(function () {
      el.classList.add('out');
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
        placeToasts();
      }, 260);
    }, life);

    return el;
  };

  UI.clearToasts = function () {
    const root = document.getElementById('toast-root');
    if (!root) return;
    while (root.firstChild) root.removeChild(root.firstChild);
    placeToasts();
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
  window.addEventListener('orientationchange', placeToasts);
  if (window.visualViewport && typeof window.visualViewport.addEventListener === 'function') {
    try { window.visualViewport.addEventListener('resize', placeToasts); } catch (e) { /* ignore */ }
  }
})();
