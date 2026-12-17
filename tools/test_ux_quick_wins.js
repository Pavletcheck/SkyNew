#!/usr/bin/env node
/* UX-быстрые победы SkyNew без браузера: node tools/test_ux_quick_wins.js
 * Тосты у модалок, --hud-b, бой на узких телефонах, хаб «Прогресс»,
 * профиль, магазин/док, iOS safe-area/16px, навигация HUD, fullscreen,
 * динамический theme-color. */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = function (rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); };

let pass = 0;
let fail = 0;
function ok(name, cond, info) {
  if (cond) { pass++; return; }
  fail++;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
}

/* ================= 1. Тосты: runtime-проверки размещения и жизни ================= */
{
  class FakeEl {
    constructor(tag) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.style = {
        _vars: {},
        setProperty(k, v) { this._vars[k] = String(v); },
        getPropertyValue(k) { return this._vars[k] || ''; }
      };
      this.attrs = {};
      this._children = [];
      this._classes = new Set();
      this.parentNode = null;
      this.textContent = '';
      this.innerText = '';
      this.rect = { height: 0, bottom: 0 };
      this._id = '';
      const self = this;
      this.classList = {
        add(c) { self._classes.add(c); },
        remove(c) { self._classes.delete(c); },
        contains(c) { return self._classes.has(c); },
        toggle(c, force) {
          const on = force === undefined ? !self._classes.has(c) : !!force;
          if (on) self._classes.add(c); else self._classes.delete(c);
          return on;
        }
      };
    }
    get id() { return this._id; }
    set id(v) { this._id = String(v); }
    get children() { return this._children; }
    get childNodes() { return this._children; }
    get firstChild() { return this._children[0] || null; }
    get firstElementChild() { return this._children[0] || null; }
    appendChild(el) { if (el) { el.parentNode = this; this._children.push(el); } return el; }
    removeChild(el) {
      const i = this._children.indexOf(el);
      if (i >= 0) this._children.splice(i, 1);
      if (el) el.parentNode = null;
      return el;
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k); }
    getBoundingClientRect() { return this.rect; }
  }

  const body = new FakeEl('body');
  const head = new FakeEl('head');
  const html = new FakeEl('html');
  let modalEl = null;
  let bgEl = null;
  const doc = {
    readyState: 'complete',
    body: body,
    head: head,
    documentElement: html,
    createElement(tag) { return new FakeEl(tag); },
    createElementNS(ns, tag) { return new FakeEl(tag); },
    getElementById(id) {
      function find(node) {
        for (const c of node._children) {
          if (c.id === id) return c;
          const r = find(c);
          if (r) return r;
        }
        return null;
      }
      return find(body) || find(head);
    },
    querySelector(sel) {
      if (sel === '#modal-root .modal') return modalEl;
      if (sel === '#modal-root .modal-bg') return bgEl;
      return null;
    },
    addEventListener() {}
  };
  const timers = [];
  const listeners = {};
  const ctx = {
    console: console,
    document: doc,
    innerWidth: 390,
    innerHeight: 640,
    setTimeout(fn, ms) { timers.push({ fn: fn, ms: ms }); return timers.length; },
    clearTimeout() {},
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    MutationObserver: null
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('js/ui/toast.js'), ctx, { filename: 'js/ui/toast.js' });
  const UI = ctx.Sky.UI;

  ok('toast: _toastLife растёт с длиной текста в разумных пределах',
    UI._toastLife('коротко') === 1800 &&
    UI._toastLife('Очень длинное сообщение, которое игрок должен успеть прочитать целиком') >
      UI._toastLife('коротко') &&
    UI._toastLife(new Array(300).join('я')) <= 6500);
  ok('toast: жизнь длинного сообщения больше базовых 1800мс',
    UI._toastLife('Это довольно длинное уведомление о награде и результате боя') > 1800);

  /* создаём root первым тостом (без модалки) */
  UI.toast('Проверка');
  const rootEl = doc.getElementById('toast-root');
  ok('toast: есть контейнер #toast-root', !!rootEl);
  ok('toast: root имеет role=status и aria-live=polite',
    !!rootEl && rootEl.attrs.role === 'status' && rootEl.attrs['aria-live'] === 'polite',
    rootEl && rootEl.attrs);
  ok('toast: время показа берётся из _toastLife (есть setTimeout с рассчитанной задержкой)',
    timers.length > 0 && timers[timers.length - 1].ms === UI._toastLife('Проверка'));
  if (rootEl) rootEl.rect = { height: 40, bottom: 240 };
  UI._placeToasts();
  ok('toast: без модалки позиция сверху считается с var(--safe-t)',
    !!rootEl && /^calc\(\d+px \+ var\(--safe-t\)\)$/.test(String(rootEl.style.top)) &&
    rootEl.style.bottom === 'auto', rootEl && rootEl.style.top);

  /* маленькая модалка: место под ней есть — тост встаёт под нижнюю кромку */
  modalEl = new FakeEl('div');
  bgEl = new FakeEl('div');
  modalEl.closest = function (sel) { return sel === '.modal-bg' ? bgEl : null; };
  modalEl.rect = { height: 300, bottom: 300 };
  UI._placeToasts();
  ok('toast: при маленькой модалке тост ставится под её нижнюю кромку (bottom+8)',
    !!rootEl && rootEl.style.top === '308px' && rootEl.style.bottom === 'auto' &&
    bgEl.style._vars['--toast-reserve'] === '0px',
    { style: rootEl && rootEl.style, reserve: bgEl.style._vars });

  /* высокая модалка: места под ней нет — резервируем нижнюю полосу над safe-area */
  modalEl.rect = { height: 600, bottom: 600 };
  if (rootEl) {
    rootEl.rect = { height: 40, bottom: 626 };
    UI._placeToasts();
    const reserve = parseInt(bgEl.style._vars['--toast-reserve'], 10);
    ok('toast: у высокой модалки резервируется полоса снизу (--toast-reserve > 0)',
      reserve > 0 && bgEl.classList.contains('toast-reserve'), bgEl.style._vars);
    ok('toast: в режиме высокой модалки тост прижат к низу над safe-area',
      rootEl.classList.contains('toast-bottom') && rootEl.style.top === 'auto' &&
      /var\(--safe-b\)/.test(String(rootEl.style.bottom)), { style: rootEl.style, cls: Array.from(rootEl._classes) });

    /* Модалка ужимается от резерва: повторный placeToasts не должен
       переключаться обратно в «под модалку» и терять резерв. */
    modalEl.getBoundingClientRect = function () {
      const res = parseInt(bgEl.style._vars['--toast-reserve'] || '0', 10) || 0;
      return { height: Math.max(100, 600 - res), bottom: 600 - res };
    };
    UI.toast('Ещё один длинный тост, чтобы проверить отсутствие прыжков');
    ok('toast: режим нижней полосы не переключается на «под модалку» при ужатии модалки',
      rootEl.classList.contains('toast-bottom') &&
      parseInt(bgEl.style._vars['--toast-reserve'], 10) > 0,
      { style: rootEl.style, cls: Array.from(rootEl._classes), bg: bgEl.style._vars });
  }

  const toastSrc = read('js/ui/toast.js');
  ok('toast.js: нет innerHTML, есть безопасные зоны и пересчёт при resize/orientation',
    !/innerHTML/.test(toastSrc) && /--toast-reserve/.test(toastSrc) &&
    /orientationchange/.test(toastSrc) && /safe-area-inset-left/.test(toastSrc));
}

/* ================= 2. --hud-b и панели от реальной высоты HUD ================= */
{
  const css = read('css/style.css');
  const panels = read('js/ui/panels.js');
  const prof = read('js/ui/profile.js');
  const hud = read('js/ui/hud.js');
  ok('HUD: --hud-b объявлена и обновляется по getBoundingClientRect',
    /--hud-b:/.test(css) && /getBoundingClientRect/.test(hud) &&
    /syncHudBottom/.test(hud) && /setProperty\('--hud-b'/.test(hud));
  ok('HUD: пересчёт на resize/orientationchange/game:changed/scene:changed',
    /addEventListener\('resize', syncHudBottom\)/.test(hud) &&
    /orientationchange/.test(hud) && /'game:changed'[\s\S]*?syncHudBottom/.test(hud) &&
    /'scene:changed'[\s\S]*?syncHudBottom/.test(hud));
  ok('панели: .shop/.sky-army/.sky-profile используют var(--hud-b) вместо жёстких 158/166',
    /\.shop\{top:calc\(var\(--hud-b/.test(panels) &&
    /\.sky-army\{[^}]*top:calc\(var\(--hud-b/.test(panels) &&
    /\.sky-profile\{[^}]*top:calc\(var\(--hud-b/.test(prof) &&
    !/top:calc\(158px \+ var\(--safe-t\)\)/.test(panels) &&
    !/top:calc\(166px \+ var\(--safe-t\)\)/.test(prof));
  ok('панели: syncPanelOpen пересчитывает --hud-b при открытии',
    /function syncPanelOpen[\s\S]*?UI\.syncHudBottom/.test(panels));
  ok('ландшафт 17-8 сохранён: .shop/.sky-army/.sky-profile top 8px+safe-t',
    /\.shop, \.sky-army\{top:calc\(8px \+ var\(--safe-t\)\)/.test(panels) &&
    /\.sky-profile\{top:calc\(8px \+ var\(--safe-t\)\)/.test(prof));
}

/* ================= 3. Бой на узких телефонах ================= */
{
  const css = read('css/style.css');
  const battle = read('js/battle/battle.js');
  ok('бой: .battle-top слева с safe-area, не по центру поверх кнопок',
    /\.battle-top \{[\s\S]*?left: calc\(8px \+ env\(safe-area-inset-left, 0px\)\);[\s\S]*?transform: none;/.test(css) &&
    /max-width: calc\(100vw - 116px/.test(css));
  ok('бой: правый столбик .battle-side и кнопки .battle-btn >= 44px',
    /\.battle-side \{[\s\S]*?right: calc\(8px \+ env\(safe-area-inset-right, 0px\)\);/.test(css) &&
    /\.battle-side \.battle-btn \{[\s\S]*?min-height: 44px;/.test(css) &&
    /\.battle-side \.battle-btn \{[\s\S]*?height: 44px;/.test(css));
  ok('бой: JS кладёт «Сдаться» и «Вся база» в .battle-side',
    /el\('div', 'battle-side'\)/.test(battle) &&
    /side\.appendChild\(sur\)/.test(battle) && /side\.appendChild\(fitBtn\)/.test(battle) &&
    !/sur\.style\.right = '8px'/.test(battle));
  ok('бой: карточки войск и заклинаний — доступные кнопки (role/tabindex/aria-pressed)',
    /setAttribute\('role', 'button'\)/.test(battle) &&
    /setAttribute\('tabindex', '0'\)/.test(battle) &&
    /setAttribute\('aria-pressed', 'false'\)/.test(battle) &&
    /setAttribute\('aria-pressed', (?:isSel|on) \? 'true' : 'false'\)/.test(battle) &&
    /ev\.key === 'Enter' \|\| ev\.key === ' ' \|\| ev\.key === 'Spacebar'/.test(battle));
  ok('бой: кнопка способности героя — тап-зона 44×44 (визуальный круг 28px)',
    /abBtn\.style\.width = '44px'/.test(battle) && /abBtn\.style\.height = '44px'/.test(battle) &&
    /abBtn\.style\.minWidth = '44px'/.test(battle) && /abIco\.style\.width = '28px'/.test(battle));
  ok('бой: имена/уровни/ГЕРОЙ/подписи стали читаемыми (>=9–12px)',
    /nm\.style\.fontSize = compact \? '11px' : '12px'/.test(battle) &&
    /lv\.style\.fontSize = compact \? '10px' : '10\.5px'/.test(battle) &&
    /heroLabel\.style\.fontSize = compact \? '9px' : '9\.5px'/.test(battle) &&
    /spell-label[^>]*font-size:11px/.test(battle));
  ok('бой: мелкие <=380px правила и .battle-loot не заезжают под правый столбик',
    /@media \(max-width: 380px\) \{[\s\S]*?\.battle-top \{/.test(css) &&
    /\.battle-loot \{[\s\S]*?max-width: calc\(100vw - 116px/.test(css));
}

/* ================= 4. Хаб «Прогресс» ================= */
{
  const prog = read('js/ui/progress_panel.js');
  const pcss = read('css/progress.css');
  ok('прогресс: Приказ дня не дублируется в «Сейчас» (только в «Заданиях»)',
    /return profileHeroHTML\(\) \+ readyBlockHTML\(\) \+\s*(?:eventCardHTML\(\) \+\s*)?'<div class="pg-now-grid">' \+ citadelCardHTML\(\)/.test(prog) &&
    !/pg-now-grid">' \+ orderCardHTML/.test(prog) &&
    /return orderCardHTML\(\) \+ councilHTML\(\) \+ tutorialHTML\(\);/.test(prog));
  ok('прогресс: «Забрать всё» закрепляется (sticky) в «Сейчас» и «Наградах»',
    /\.pg-ready\.has \{[\s\S]*?position: sticky;[\s\S]*?top: 0;/.test(pcss) &&
    /\.pg-rewards-head \{[\s\S]*?position: sticky;[\s\S]*?top: 0;/.test(pcss));
  ok('прогресс: у модалки нет нижней кнопки «Понятно» (actions: [])',
    /actions: \[\],/.test(prog) && /\.modal\.progress-modal \.modal-actions:empty \{ display: none; \}/.test(pcss));
  ok('прогресс: pg-rise отключается на живых обновлениях (pg-no-anim + live)',
    /\.pg-panel:not\(\.pg-no-anim\)/.test(pcss) &&
    /\.pg-panel\.pg-no-anim[\s\S]*?animation: none !important;/.test(pcss) &&
    /refreshBody\(\{ live: true, animate: false \}\)/.test(prog) &&
    /if \(opts\.live && nextHTML === lastBodyHTML\) return;/.test(prog) &&
    /pg-no-anim/.test(prog));
  ok('прогресс: ARIA вкладок — roving tabindex, aria-label с числами, бейдж aria-hidden',
    /tabindex="' \+ \(on \? '0' : '-1'\)/.test(prog) &&
    /aria-label="' \+ esc\(tabAriaLabel\(t, bd\)\)/.test(prog) &&
    /доступно ' \+ bd\.text/.test(prog) &&
    /class="pg-tab-badge' \+ bd\.cls \+ '" aria-hidden="true"/.test(prog));
  ok('прогресс: клавиатура вкладок Left/Right/Home/End и focus',
    /ArrowRight/.test(prog) && /ArrowLeft/.test(prog) && /'Home'/.test(prog) && /'End'/.test(prog) &&
    /onBodyKeydown/.test(prog) && /addEventListener\('keydown', onBodyKeydown\)/.test(prog));
}

/* ================= 5. Профиль ================= */
{
  const prof = read('js/ui/profile.js');
  const css = read('css/style.css');
  ok('профиль: кнопка смены имени ~44px',
    /\.prof-name-btn\{width:44px;height:44px;min-width:44px;/.test(prof));
  ok('профиль: второстепенные действия компактнее (мин. 48px, список)',
    /\.prof-actions\{display:grid;grid-template-columns:1fr;gap:6px;\}/.test(prof) &&
    /\.prof-action\{min-height:48px;/.test(prof) &&
    /justify-content:flex-start/.test(prof));
  ok('профиль: «Удалить данные» — тихая текстовая кнопка под разделителем, подтверждение сохранено',
    /\.prof-danger\{[^}]*border-top:/.test(prof) &&
    /\.prof-delete-link\{/.test(prof) &&
    /class="prof-delete-link" data-act="delete"/.test(prof) &&
    /act === 'delete'/.test(prof) && /Удалить мои данные\?/.test(prof) &&
    !/btn btn-red prof-action" data-act="delete"/.test(prof));
  ok('профиль: блок облака компактнее',
    /\.prof-cloud\{flex:1;min-width:170px;[\s\S]*?padding:6px 9px;/.test(prof) &&
    /\.prof-cloud-txt b\{font-size:13px;/.test(prof));
  ok('профиль: fullscreen exit кнопка появляется по pwa:fullscreen и скрывается при выходе',
    /function syncFullscreenExit/.test(prof) && /fs-exit/.test(prof) &&
    /syncFullscreenExit\(fsOn\)/.test(prof) && /toggleFullscreen/.test(prof) &&
    /\.fs-exit \{[\s\S]*?position: fixed;/.test(css));
  ok('профиль: PWA-кнопки/код восстановления/облако не сломаны',
    /data-act="install"/.test(prof) && /data-act="fullscreen"/.test(prof) &&
    /function openRecovery/.test(prof) && /cloudBlockHTML/.test(prof));
}

/* ================= 6. Магазин, армия, док ================= */
{
  const panels = read('js/ui/panels.js');
  const css = read('css/style.css');
  ok('магазин: «Листай ▼» только при .can-scroll (не всегда)',
    /\.shop\.can-scroll::after\{content:"Листай ▼"/.test(panels) &&
    !/\.shop::after\{content:"Листай/.test(panels) &&
    /function updateShopScrollHint/.test(panels) &&
    /classList\.toggle\('can-scroll'/.test(panels) &&
    /grid\.addEventListener\('scroll', updateShopScrollHint/.test(panels));
  ok('магазин: на 320px вкладки/контент компактнее (больше места)',
    /@media \(max-width:360px\)\{[\s\S]*?\.sky-tabs \.tab\{min-height:54px;/.test(panels) &&
    /@media \(max-width:360px\)\{[\s\S]*?\.shop\{padding:8px/.test(panels));
  ok('док: при открытой панели не кликабелен/не перехватывает тапы (inert + aria-hidden + CSS)',
    /dock\.setAttribute\('inert', ''\)/.test(panels) &&
    /dock\.setAttribute\('aria-hidden', 'true'\)/.test(panels) &&
    /body\.sky-panel-open #dock \{[\s\S]*?pointer-events: none !important;[\s\S]*?visibility: hidden;/.test(css) &&
    /body\.sky-panel-open \.shop \{[\s\S]*?bottom: calc\(8px \+ var\(--safe-b\)\);/.test(css));
}

/* ================= 7. iOS/Safari, 16px и safe-area ================= */
{
  const css = read('css/style.css');
  const prof = read('js/ui/profile.js');
  const panels = read('js/ui/panels.js');
  ok('iOS: поля ввода в модалках/профиле >= 16px',
    /\.prof-recovery-code,\s*\.prof-recovery-input \{[\s\S]*?font-size: 16px;/.test(css) &&
    /\.prof-recovery-code\{[^}]*font-size:16px;/.test(prof) &&
    /\.prof-recovery-input\{font-size:16px;\}/.test(prof) &&
    /\.modal input\[type="text"\]/ .test(panels) && /font-size:16px;/.test(panels));
  ok('iOS: боковые safe-area для .sheet и .sheet-close',
    /\.sheet \{[\s\S]*?left: env\(safe-area-inset-left, 0px\);[\s\S]*?right: env\(safe-area-inset-right, 0px\);/.test(css) &&
    /\.sheet-close \{[\s\S]*?env\(safe-area-inset-right, 0px\)/.test(css));
  ok('safe-area: .place-bar и #toast-root центрируются внутри безопасной зоны',
    /\.place-bar \{[\s\S]*?left: env\(safe-area-inset-left, 0px\);[\s\S]*?right: env\(safe-area-inset-right, 0px\);/.test(css) &&
    /#toast-root \{[\s\S]*?left: env\(safe-area-inset-left, 0px\);[\s\S]*?right: env\(safe-area-inset-right, 0px\);/.test(css));
  ok('safe-area: модалки учитывают боковые вырезы и --toast-reserve',
    /#modal-root \.modal-bg \{[\s\S]*?env\(safe-area-inset-left, 0px\)[\s\S]*?--toast-reserve/.test(css) &&
    /\.modal \{[\s\S]*?var\(--toast-reserve, 0px\)/.test(css));
}

/* ================= 8. Навигация HUD, fullscreen, theme-color ================= */
{
  const hud = read('js/ui/hud.js');
  const main = read('js/main.js');
  ok('HUD: медаль → «Сейчас», кубки → «Бои», «Награды» → «Награды»/«Задания» динамически',
    /openProgressHub\('now'\)/.test(hud) && /openProgressHub\('battles'\)/.test(hud) &&
    /openProgressHub\('quests'\)/.test(hud) && /openProgressHub\('rewards'\)/.test(hud) &&
    /refs\.rewardsTarget/.test(hud));
  ok('HUD: aria-label объясняет, куда ведёт кнопка (Сейчас/Бои/Награды/Задания)',
    /Открыть раздел «Сейчас»/.test(hud) && /Открыть раздел «Бои»/.test(hud) &&
    /Открыть вкладку «Награды»/.test(hud) && /Открыть раздел «Задания»/.test(hud));
  ok('theme-color: динамические цвета по сценам (village/battle/campaign/holiday) + meta',
    /THEME_COLORS = \{[\s\S]*?village:[\s\S]*?battle:[\s\S]*?campaign:[\s\S]*?holiday:/.test(main) &&
    /meta\[name="theme-color"\]/.test(main) && /applySceneTheme/.test(main) &&
    /scene:changed[\s\S]*?applySceneTheme/.test(main));
  const html = read('index.html');
  ok('index: #toast-root — role=status + aria-live=polite',
    /id="toast-root"[^>]*role="status"[^>]*aria-live="polite"|id="toast-root"[^>]*aria-live="polite"[^>]*role="status"/.test(html));
}

if (fail) {
  console.log('\ntest_ux_quick_wins: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(1);
}
console.log('test_ux_quick_wins: ' + pass + ' passed, 0 failed');
