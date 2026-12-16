/* SkyNew — верхняя панель ресурсов (HUD) */
(function () {
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  const ICON = UI._icon || function () { return ''; };
  const fmt = function (n) {
    return Sky.State && Sky.State.formatNumber ? Sky.State.formatNumber(n) : String(Math.floor(n || 0));
  };

  /* Варианты правого HUD: ?hudVariant=1..5.
     Без параметра — вариант 5 (компактная вертикальная карточка). */
  const HUD_VARIANT = (function () {
    try {
      const v = parseInt(new URLSearchParams(window.location.search).get('hudVariant'), 10);
      return v >= 1 && v <= 5 ? v : 5;
    } catch (e) { return 5; }
  })();

  const RES = {
    gold: { name: 'Золото', icon: '#i-gold' },
    elixir: { name: 'Эфир', icon: '#i-elixir' },
    dark: { name: 'Мрак', icon: '#i-dark' }
  };

  function fmtCompact(n) {
    n = Math.floor(n || 0);
    if (n < 1000) return String(n);
    if (n < 1e6) {
      if (n >= 999500) return '1М';
      const v = n / 1000;
      return (v < 10 ? v.toFixed(1).replace(/\.0$/, '') : String(Math.round(v))) + 'К';
    }
    if (n < 1e9) {
      const v = n / 1e6;
      return (v < 10 ? v.toFixed(1).replace(/\.0$/, '') : String(Math.round(v))) + 'М';
    }
    const v = n / 1e9;
    return (v < 10 ? v.toFixed(1).replace(/\.0$/, '') : String(Math.round(v))) + 'Б';
  }
  function fmtFull(n) {
    try { return Math.floor(n || 0).toLocaleString('ru-RU'); }
    catch (e) { return String(Math.floor(n || 0)); }
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }

  let root = null;
  let refs = {};
  let inited = false;
  let buildersPanel = null;
  let buildersTimer = null;

  UI._style('hud', [
    /* Стили верхней панели ресурсов живут в css/style.css.
       Здесь остаются только модальные окна, которые открывает HUD. */
    '.bar.elixir > i{background:linear-gradient(90deg,#9FE6FF,#3FB8FF);}',
    '.bar.dark > i{background:linear-gradient(90deg,#b79cff,#7a52c7);}',
    '.res-big{text-align:center;font-size:36px;line-height:1.05;margin:4px 0 10px;font-variant-numeric:tabular-nums;}',
    '.res-big span{font-size:18px;color:var(--dim);font-weight:800;}',
    '.res-big.gold{color:#ffe9a8;}',
    '.res-big.elixir{color:#9FE6FF;}',
    '.res-big.dark{color:#cbb6ff;}',
    '.res-big.full{color:#ffb3a8;}',
    '.res-modal-bar{height:16px;margin:6px 0 2px;}',
    '.res-modal-bar.full > i{background:linear-gradient(90deg,#ffd257,#e5533d);}',
    '.res-free{text-align:center;font-size:14px;color:var(--dim);margin:8px 0 4px;}',
    '.res-free.full{color:#ffb3a8;font-weight:800;}',
    '.res-sec{font-size:13px;color:var(--dim);font-weight:800;letter-spacing:.3px;margin:14px 0 6px;}',
    '.res-cap{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:2px 10px;',
    '  background:rgba(0,0,0,.2);border-radius:12px;padding:8px 10px;margin-bottom:6px;',
    '  font-size:13px;font-weight:700;color:var(--dim);}',
    '.res-cap span{white-space:nowrap;}',
    '.res-cap b{font-size:15px;color:var(--text);font-variant-numeric:tabular-nums;margin-left:2px;}',
    '.res-src{display:flex;align-items:center;gap:9px;background:rgba(0,0,0,.2);border-radius:12px;',
    '  padding:8px 10px;margin-bottom:6px;}',
    '.res-src svg{width:24px;height:24px;flex:none;}',
    '.src-txt{flex:1;min-width:0;}',
    '.res-src .nm{font-size:15px;line-height:1.1;}',
    '.res-src .sub{font-size:12px;color:var(--dim);margin-top:2px;}',
    '.res-src .amt{font-size:14px;font-weight:800;white-space:nowrap;color:var(--text);}',
    '.res-src.gold .amt{color:#ffe9a8;}',
    '.res-src.elixir .amt{color:#9FE6FF;}',
    '.res-src.dark .amt{color:#cbb6ff;}',
    '.res-hint{display:flex;align-items:center;gap:9px;background:rgba(0,0,0,.2);border-radius:14px;',
    '  padding:9px 10px;margin:12px 0 2px;font-size:14px;line-height:1.25;color:#c9d6ee;text-align:left;}',
    '.res-hint svg{width:28px;height:28px;flex:none;}',
    '.res-empty{text-align:center;color:var(--dim);font-size:14px;padding:8px 0;}',
    '.lvl-big{text-align:center;font-size:38px;line-height:1.05;margin:2px 0 4px;color:#ffe9a8;}',
    '.lvl-xp-line{text-align:center;font-size:15px;color:var(--dim);font-variant-numeric:tabular-nums;}',
    '.lvl-xp-line b{color:var(--text);}',
    '.lvl-modal-bar{height:14px;margin:8px 0 4px;}',
    '.lvl-modal-bar > i{background:linear-gradient(90deg,#ffe28a,#e9a51b);}',
    '.lvl-to-next{text-align:center;font-size:13px;color:var(--dim);margin-bottom:10px;}',
    '.lvl-sec{font-size:13px;color:var(--dim);font-weight:800;letter-spacing:.3px;margin:12px 0 6px;}',
    '.lvl-perk{display:flex;align-items:center;gap:9px;background:rgba(0,0,0,.2);border-radius:12px;',
    '  padding:8px 10px;margin-bottom:6px;font-size:15px;}',
    '.lvl-perk svg{width:24px;height:24px;flex:none;}',
    '.builders-top{text-align:center;font-size:15px;color:var(--dim);margin:0 0 10px;}',
    '.builders-top b{color:var(--text);font-size:18px;}',
    '.builders-free{text-align:center;color:#b8f7c4;font-size:16px;padding:18px 8px 12px;}',
    '.builder-job{display:flex;gap:10px;padding:8px;border-radius:14px;background:rgba(0,0,0,.2);margin-bottom:8px;}',
    '.job-art{width:52px;height:52px;flex:none;border-radius:12px;background:rgba(0,0,0,.22);display:block;}',
    '.job-main{flex:1;min-width:0;}',
    '.job-title{font-size:15px;line-height:1.1;}',
    '.job-sub{font-size:13px;color:var(--dim);margin-top:2px;}',
    '.job-bar{height:10px;margin:5px 0;}',
    '.job-bottom{display:flex;align-items:center;gap:6px;}',
    '.job-left{font-size:13px;color:var(--dim);white-space:nowrap;font-variant-numeric:tabular-nums;}',
    '.job-boost{margin-left:auto;min-height:44px;padding:0 9px;font-size:13px;border-radius:12px;white-space:nowrap;}',
    '.job-boost svg{width:19px;height:19px;}',
    '.job-boost.poor{filter:grayscale(.55) brightness(.9);opacity:.85;}',
    '.sky-gem-big{display:flex;align-items:center;justify-content:center;gap:12px;font-size:38px;margin:6px 0 14px;}',
    '.sky-gem-big svg{width:52px;height:52px;}',
    '.sky-trophy-big{display:flex;align-items:center;justify-content:center;gap:12px;font-size:40px;margin:2px 0 12px;}',
    '.sky-trophy-big svg{width:54px;height:54px;}',
    '.sky-trophy-big b{color:#ffe9a8;}'
  ].join('\n'));

  function resBarHTML(cur) {
    const d = RES[cur];
    return '<button type="button" class="hud-bar hud-res ' + cur + ' sky-pill-btn" data-pill="' + cur + '">' +
      '<span class="hbar-ic" aria-hidden="true">' + ICON(d.icon) + '</span>' +
      '<span class="hbar-txt">' +
        '<span class="hbar-val" data-val="' + cur + '">0</span>' +
      '</span>' +
      '<span class="hbar-bar" aria-hidden="true"><i data-bar="' + cur + '"></i></span>' +
      '</button>';
  }

  UI._style('hud-cards', [
    '#hud{flex-wrap:nowrap;justify-content:space-between;align-items:flex-start;gap:8px;}',
    '#hud .hud-col{display:flex;flex-direction:column;gap:6px;pointer-events:none;min-width:0;}',
    '#hud .hud-col > *{pointer-events:auto;}',
    '#hud .hud-left{display:flex;flex-direction:row;align-items:flex-start;gap:4px;width:auto;}',
    '#hud .hud-res-col{display:flex;flex-direction:column;gap:6px;width:min(33.3vw,168px);min-width:0;}',
    '#hud .hud-bonus-col{display:flex;flex-direction:column;gap:6px;width:min(22.56vw,96px);min-width:0;}',
    '#hud .hud-res-col > *,#hud .hud-bonus-col > *{pointer-events:auto;}',
    '#hud .hud-right{align-items:stretch;margin-left:auto;gap:6px;width:148px;}',
    '#hud .hud-right-card{display:flex;flex-direction:column;align-items:center;gap:5px;padding:5px;',
    '  border-radius:18px;border:2px solid rgba(255,255,255,.09);',
    '  background:linear-gradient(180deg,rgba(43,61,96,.95),rgba(17,26,45,.95));',
    '  box-shadow:0 5px 0 rgba(0,0,0,.3),inset 0 1px 0 rgba(255,255,255,.08);}',
    '#hud .hud-right-card .hud-medal{width:54px;height:54px;}',
    '#hud .hud-right-card .hud-dchips{display:flex;flex-wrap:nowrap;gap:3px;justify-content:center;width:100%;}',
    '#hud .hud-right-card .hud-chip{width:44px;min-width:44px;height:44px;min-height:44px;padding:0;}',
    '#hud .hud-medal{position:relative;flex:none;width:58px;height:58px;padding:3px;border-radius:50%;',
    '  border:2px solid #0f1729;overflow:visible;',
    '  background:conic-gradient(#ffd257 var(--xp,0%),rgba(3,8,18,.62) 0);',
    '  box-shadow:0 4px 0 rgba(0,0,0,.32),inset 0 1px 0 rgba(255,255,255,.08);}',
    '#hud .hud-medal:active{transform:translateY(2px);box-shadow:0 2px 0 rgba(0,0,0,.32);}',
    '#hud .hud-medal .lvl-top{position:absolute;inset:4px;border-radius:50%;display:flex;flex-direction:column;',
    '  align-items:center;justify-content:center;gap:0;background:linear-gradient(180deg,#334464,#1e2942);',
    '  color:#c9d6ee;font-size:9px;line-height:1;letter-spacing:.3px;text-transform:uppercase;}',
    '#hud .hud-medal .lvl-top b{font-size:20px;line-height:1;color:#fff;font-weight:900;}',
    '#hud .hud-medal .lvl-bar{display:none;}',
    '#hud .hud-dchips{display:flex;flex-wrap:wrap;gap:3px;justify-content:flex-end;width:100%;}',
    '#hud .hud-chip{height:44px;min-width:44px;min-height:44px;padding:0 5px;border-radius:11px;border:2px solid #0f1729;',
    '  background:linear-gradient(180deg,#3b4f74,#1b2540);color:#fff;display:flex;align-items:center;justify-content:center;gap:4px;',
    '  font-size:14px;font-weight:900;flex:none;',
    '  box-shadow:0 3px 0 rgba(0,0,0,.3),inset 0 1px 0 rgba(255,255,255,.07);}',
    '#hud .hud-chip svg{width:19px;height:19px;flex:none;}',
    '#hud .hud-chip .val{font-size:14px;color:#fff;}',
    '#hud .hud-chip.trophy{color:#ffe9a8;}',
    '#hud .hud-chip.quests{color:#c9d6ee;position:relative;}',
    '#hud [data-hud-quests]{position:relative;}',
    '#hud [data-hud-quests].has-reward{color:#ffe28a;}',
    '#hud [data-hud-quests].remind{color:#ffb3a8;}',
    '#hud [data-hud-quests].has-reward .val,',
    '#hud .v2-seg.v2-quests.has-reward .v2-val,',
    '#hud .v3-cell.v3-quests.has-reward .v3-val,',
    '#hud .v4-row.v4-quests.has-reward .v4-val,',
    '#hud .v5-line.v5-quest.has-reward .v5-line-val{color:#ffcf57;}',
    '#hud [data-hud-quests].remind .val,',
    '#hud .v2-seg.v2-quests.remind .v2-val,',
    '#hud .v3-cell.v3-quests.remind .v3-val,',
    '#hud .v4-row.v4-quests.remind .v4-val,',
    '#hud .v5-line.v5-quest.remind .v5-line-val{color:#ffb3a8;}',
    '#hud [data-hud-quests].has-reward::after{content:"";position:absolute;right:-3px;top:-4px;',
    '  width:11px;height:11px;border-radius:50%;background:#54c96b;border:2px solid #10241a;pointer-events:none;}',
    '#hud [data-hud-quests].remind::after{content:"!";position:absolute;right:-4px;top:-5px;',
    '  width:14px;height:14px;border-radius:50%;background:#e5533d;border:2px solid #2a1612;',
    '  color:#fff;font-size:10px;font-weight:900;line-height:1;display:flex;align-items:center;',
    '  justify-content:center;pointer-events:none;}',
    '#hud .hud-chip.storms{color:#7fb7ff;position:relative;padding:0 6px;}',
    '#hud .hud-chip.storms .hud-dot{position:absolute;right:-3px;top:-4px;width:10px;height:10px;',
    '  border-radius:50%;background:#e5533d;border:2px solid #2a1612;}',
    '#hud .hud-chip.storms .hud-dot[hidden]{display:none;}',
    '#hud .hud-chip.storms.shielded{color:#9ecbff;}',
    '#hud .hud-chip.storms.shielded::after{content:"";position:absolute;right:-2px;bottom:-2px;width:11px;height:11px;',
    '  border-radius:50%;background:#7fb7ff;border:2px solid #0f1729;}',
    '.sky-league{background:rgba(0,0,0,.22);border:2px solid rgba(255,255,255,.08);',
    '  border-left:5px solid var(--lg,#7bd389);border-radius:14px;padding:9px 10px;margin:0 0 10px;',
    '  font-size:12.5px;color:var(--dim);line-height:1.2;}',
    '.sky-league-top{display:flex;align-items:center;gap:7px;font-size:15px;font-weight:900;',
    '  color:var(--lg,#7bd389);margin-bottom:5px;}',
    '.sky-league-top span{margin-left:auto;color:#ffe9a8;font-size:14px;}',
    '.sky-league-bar{display:block;height:11px;border-radius:999px;background:rgba(0,0,0,.42);',
    '  border:2px solid rgba(0,0,0,.35);overflow:hidden;margin:4px 0 3px;}',
    '.sky-league-bar i{display:block;height:100%;border-radius:999px;',
    '  background:linear-gradient(90deg,#9ef0aa,#54c96b);}',
    '.sky-shield-note{display:flex;align-items:center;gap:8px;background:rgba(127,183,255,.14);',
    '  border:2px solid rgba(127,183,255,.4);border-radius:13px;padding:8px 10px;margin:0 0 10px;',
    '  font-size:13px;line-height:1.2;color:#dcecff;}',
    '.sky-shield-note svg{width:26px;height:26px;flex:none;}',
    '#hud .hud-chip:active{transform:translateY(2px);box-shadow:0 1px 0 rgba(0,0,0,.3);}',
    /* Кнопка «Дела»/«Совет» (.sky-quests) должна оставаться доступной,
       даже когда HUD уже построен; скрываем только FAB бурь. */
    '#ui.hud-d-active .sky-defense-fab{display:none!important;}',
    '#hud .hud-bar{position:relative;display:flex;align-items:center;justify-content:flex-start;gap:6px;',
    '  width:100%;height:36px;padding:0 7px 5px 8px;border-radius:12px;border:2px solid #0f1729;',
    '  background:linear-gradient(180deg,#3b4f74,#1b2540);color:#f3f6ff;cursor:pointer;',
    '  font:800 16px/1 -apple-system,"Segoe UI",sans-serif;',
    '  box-shadow:0 4px 0 rgba(0,0,0,.32),inset 0 1px 0 rgba(255,255,255,.07);overflow:hidden;}',
    '#hud .hud-bar:active{transform:translateY(2px);box-shadow:0 2px 0 rgba(0,0,0,.32),inset 0 1px 0 rgba(255,255,255,.07);}',
    '#hud .hud-res{height:44px;padding:0 6px 5px 7px;}',
    '#hud .hud-res .hbar-ic{order:1;width:28px;height:28px;flex:none;border-radius:50%;display:flex;',
    '  align-items:center;justify-content:center;border:0;padding:3px;',
    '  background:conic-gradient(currentColor var(--p,0%),rgba(3,8,18,.55) 0);',
    '  box-shadow:0 0 0 2px rgba(0,0,0,.4);}',
    '#hud .hud-res .hbar-ic svg{width:19px;height:19px;background:#243250;border-radius:50%;padding:2px;}',
    '#hud .hud-bar .hbar-txt{position:absolute;left:0;right:0;top:0;bottom:3px;display:flex;',
    '  align-items:center;justify-content:center;gap:3px;padding:0 30px;pointer-events:none;',
    '  white-space:nowrap;overflow:hidden;}',
    '#hud .hud-res .hbar-txt{bottom:5px;padding:0 7px 0 30px;}',
    '#hud .hud-bar .hbar-val{font-size:17px;font-weight:900;letter-spacing:.2px;color:#fff;',
    '  text-shadow:0 2px 0 rgba(0,0,0,.4);overflow:hidden;text-overflow:ellipsis;}',
    '#hud .hud-res .hbar-val{font-size:18px;letter-spacing:.1px;}',
    '#hud .hud-res .hbar-val.tight{font-size:14px;letter-spacing:0;}',
    '#hud .hud-bar .hbar-cap{font-size:11px;font-weight:800;color:#a9b6cf;flex:none;}',
    '#hud .hud-bar .hbar-bar{position:absolute;left:7px;right:7px;bottom:3px;height:3px;border-radius:2px;',
    '  background:rgba(0,0,0,.42);overflow:hidden;}',
    '#hud .hud-bar .hbar-bar i{display:block;height:100%;border-radius:2px;background:currentColor;}',
    '#hud .hud-res .hbar-bar{left:8px;right:8px;bottom:4px;height:5px;border-radius:2px;}',
    '#hud .hud-res .hbar-bar::after{content:"";position:absolute;inset:0;pointer-events:none;',
    '  background:repeating-linear-gradient(90deg,transparent 0 calc(16.666% - 2px),',
    '  rgba(3,8,18,.62) calc(16.666% - 2px) 16.666%);}',
    '#hud .hud-bar.gold{color:#f6c945;}#hud .hud-bar.elixir{color:#3FB8FF;}',
    '#hud .hud-bar.dark{color:#a98bff;}',
    '#hud .hud-bar.full{border-color:#8fe0a0;box-shadow:0 0 0 2px rgba(84,201,107,.22),0 4px 0 rgba(0,0,0,.32),inset 0 1px 0 rgba(255,255,255,.07);}',
    '#hud .hud-bar.full .hbar-cap{color:#b8f7c4;}',
    '#hud .hud-bar.full .hbar-ic{box-shadow:0 0 0 2px rgba(84,201,107,.55);}',
    '#hud .hud-gem{height:44px;border-color:#1d5a72;color:#8fe8ff;',
    '  background:linear-gradient(180deg,#2f86a8,#17465f);',
    '  box-shadow:0 4px 0 rgba(0,0,0,.32),inset 0 1px 0 rgba(255,255,255,.18);}',
    '#hud .hud-gem .hbar-ic{order:0;width:22px;height:22px;flex:none;border-radius:50%;display:flex;',
    '  align-items:center;justify-content:center;border:2px solid rgba(0,0,0,.28);',
    '  background:radial-gradient(circle at 35% 30%,#e8fdff,#5fd6ff 55%,#1d6f8f);',
    '  box-shadow:0 0 7px rgba(95,214,255,.5);}',
    '#hud .hud-gem .hbar-ic svg{width:14px;height:14px;background:none;padding:0;border-radius:0;}',
    '#hud .hud-gem .hbar-txt{padding:0 6px 0 26px;bottom:3px;}',
    '#hud .hud-gem .hbar-val{color:#e8fdff;font-size:14px;text-shadow:0 1px 0 rgba(0,0,0,.35);}',
    '#hud .hud-gem .hbar-bar{left:5px;right:5px;bottom:3px;height:2px;}',
    '#hud .hud-gem .hbar-bar i{width:100%;opacity:.6;}',
    '#hud .hud-builder{height:44px;border-color:#4a2f0d;color:#ffd36a;',
    '  background:linear-gradient(180deg,#9a6a2c,#5c3a16);',
    '  box-shadow:0 4px 0 rgba(0,0,0,.32),inset 0 1px 0 rgba(255,255,255,.18);}',
    '#hud .hud-builder .hbar-ic{order:0;width:22px;height:22px;flex:none;border-radius:50%;display:flex;',
    '  align-items:center;justify-content:center;border:2px solid rgba(0,0,0,.28);padding:2px;',
    '  background:radial-gradient(circle at 35% 30%,#ffe9b0,#d99a3a 60%,#7a4a16);',
    '  box-shadow:0 0 6px rgba(255,207,87,.35);}',
    '#hud .hud-builder .hbar-ic svg{width:15px;height:15px;background:none;padding:0;border-radius:0;}',
    '#hud .hud-builder .hbar-txt{gap:1px;padding:0 4px 0 27px;bottom:3px;}',
    '#hud .hud-builder .hbar-val{color:#ffe9a8;font-size:14px;}',
    '#hud .hud-builder .hbar-cap{color:#e8c97a;font-size:12px;}',
    '#hud .hud-builder .hbar-bar{left:5px;right:5px;bottom:3px;height:2px;}',
    '@media (max-width:520px){#hud{gap:4px;}}',
    /* узкие телефоны: оставляем запас между ресурсами и правой колонкой */
    '@media (max-width:380px){',
    '  #hud .hud-res-col{width:31.5vw;}',
    '  #hud .hud-bonus-col{width:21vw;}',
    '  #hud .hud-right{width:147px;}',
    '  #hud .hud-right-card .hud-dchips{gap:2px;}',
    '}',
    '@media (max-width:340px){',
    '  #hud .hud-res-col{width:30vw;}',
    '  #hud .hud-bonus-col{width:20vw;}',
    '  #hud .hud-right{width:128px;}',
    '  #hud .hud-right-card{padding:4px;}',
    '  #hud .hud-right-card .hud-dchips{gap:2px;}',
    '  #hud .hud-right-card .hud-chip{width:38px;min-width:38px;height:38px;min-height:38px;}',
    '}'
  ].join('\n'));

  /* ================================================================
     Варианты правого HUD (превью: ?hudVariant=1..5).
     Общий принцип: карточка фиксированной ширины, числа сжимаются
     до 54К/123К, все нажимаемые элементы не меньше 44×44.
     ================================================================ */
  UI._style('hud-variants', [
    '#hud .v-dot{position:absolute;right:-3px;top:-4px;width:10px;height:10px;border-radius:50%;',
    '  background:#e5533d;border:2px solid #2a1612;pointer-events:none;}',
    '#hud .v-dot[hidden]{display:none;}',
    '#hud .v2-seg,#hud .v3-trophy,#hud .v3-cell,#hud .v4-row{position:relative;appearance:none;',
    '  -webkit-appearance:none;font:inherit;color:#fff;cursor:pointer;border:2px solid #0f1729;',
    '  background:linear-gradient(180deg,#3b4f74,#1b2540);box-shadow:0 3px 0 rgba(0,0,0,.3),',
    '  inset 0 1px 0 rgba(255,255,255,.07);}',
    '#hud .v2-seg:active,#hud .v3-trophy:active,#hud .v3-cell:active,#hud .v4-row:active{',
    '  transform:translateY(2px);box-shadow:0 1px 0 rgba(0,0,0,.3);}',

    /* V1 — компактная карточка: медаль сверху, 3 чипа в ряд */
    '#hud.hud-v1 .hud-right{width:152px;}',
    '#hud .hud-card-v1{padding:4px;gap:4px;border-radius:16px;}',
    '#hud .hud-card-v1 .hud-medal{width:50px;height:50px;padding:2px;}',
    '#hud .hud-card-v1 .hud-medal .lvl-top{inset:3px;font-size:7.5px;gap:0;}',
    '#hud .hud-card-v1 .hud-medal .lvl-top b{font-size:18px;}',
    '#hud .hud-card-v1 .hud-dchips{gap:2px;}',
    '#hud .hud-card-v1 .hud-chip{flex:1 1 0;min-width:44px;height:44px;min-height:44px;',
    '  padding:0 3px;gap:2px;border-radius:10px;}',
    '#hud .hud-card-v1 .hud-chip.trophy{flex-grow:1.25;min-width:54px;}',
    '#hud .hud-card-v1 .hud-chip svg{width:14px;height:14px;}',
    '#hud .hud-card-v1 .hud-chip .val{font-size:11px;max-width:100%;overflow:hidden;',
    '  text-overflow:ellipsis;white-space:nowrap;line-height:1;}',

    /* V2 — горизонтальная полоса: медаль слева, 3 подписанных сегмента */
    '#hud.hud-v2 .hud-right{width:186px;}',
    '#hud .hud-card-v2{flex-direction:row;align-items:center;gap:1px;padding:2px;border-radius:16px;}',
    '#hud .hud-card-v2 .hud-medal{width:44px;height:44px;padding:2px;align-self:center;}',
    '#hud .hud-card-v2 .hud-medal .lvl-top{inset:3px;font-size:6.5px;}',
    '#hud .hud-card-v2 .hud-medal .lvl-top b{font-size:16px;}',
    '#hud .hud-card-v2 .v2-seg{flex:1 1 0;min-width:44px;height:52px;border-radius:10px;',
    '  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;padding:0 1px;}',
    '#hud .hud-card-v2 .v2-seg svg{width:15px;height:15px;flex:none;}',
    '#hud .hud-card-v2 .v2-lbl{font-size:7px;line-height:1;color:#a9b6cf;letter-spacing:.2px;',
    '  text-transform:uppercase;white-space:nowrap;}',
    '#hud .hud-card-v2 .v2-val{font-size:10.5px;line-height:1.05;font-weight:900;white-space:nowrap;}',
    '#hud .hud-card-v2 .v2-trophy .v2-val{color:#ffe9a8;}',
    '#hud .hud-card-v2 .v2-storms .v2-val{color:#7fb7ff;}',

    /* V3 — сетка 2×2: медаль + кубки сверху, задания + бури снизу */
    '#hud.hud-v3 .hud-right{width:156px;}',
    '#hud .hud-card-v3{padding:4px;gap:4px;border-radius:16px;}',
    '#hud .hud-card-v3 .v3-top{display:flex;gap:4px;width:100%;height:44px;}',
    '#hud .hud-card-v3 .hud-medal{width:44px;height:44px;padding:2px;}',
    '#hud .hud-card-v3 .hud-medal .lvl-top{inset:3px;font-size:6.5px;}',
    '#hud .hud-card-v3 .hud-medal .lvl-top b{font-size:16px;}',
    '#hud .hud-card-v3 .v3-trophy{flex:1 1 auto;min-width:0;display:flex;align-items:center;',
    '  gap:5px;padding:0 6px;border-radius:10px;}',
    '#hud .hud-card-v3 .v3-trophy svg{width:18px;height:18px;flex:none;}',
    '#hud .hud-card-v3 .v3-bottom{display:flex;gap:4px;width:100%;height:44px;}',
    '#hud .hud-card-v3 .v3-cell{flex:1 1 0;min-width:0;display:flex;align-items:center;',
    '  gap:4px;padding:0 5px;border-radius:10px;}',
    '#hud .hud-card-v3 .v3-cell svg{width:16px;height:16px;flex:none;}',
    '#hud .hud-card-v3 .v3-col{display:flex;flex-direction:column;gap:1px;min-width:0;text-align:left;}',
    '#hud .hud-card-v3 .v3-nm{font-size:7.5px;line-height:1;color:#a9b6cf;text-transform:uppercase;',
    '  letter-spacing:.2px;white-space:nowrap;}',
    '#hud .hud-card-v3 .v3-val{font-size:13px;line-height:1;font-weight:900;color:#fff;',
    '  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '#hud .hud-card-v3 .v3-trophy .v3-val{color:#ffe9a8;}',
    '#hud .hud-card-v3 .v3-quests .v3-val{color:#dfe7f5;}',
    '#hud .hud-card-v3 .v3-storms .v3-val{color:#7fb7ff;font-size:9.5px;text-transform:uppercase;}',

    /* V4 — профиль-карточка: медаль слева, 3 строки со значениями */
    '#hud.hud-v4 .hud-right{width:154px;}',
    '#hud .hud-card-v4{flex-direction:row;align-items:center;gap:4px;padding:3px;border-radius:16px;}',
    '#hud .hud-card-v4 .hud-medal{width:48px;height:48px;padding:2px;align-self:center;}',
    '#hud .hud-card-v4 .hud-medal .lvl-top{inset:3px;font-size:6.5px;}',
    '#hud .hud-card-v4 .hud-medal .lvl-top b{font-size:17px;}',
    '#hud .hud-card-v4 .v4-rows{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;}',
    '#hud .hud-card-v4 .v4-row{height:44px;min-height:44px;display:flex;align-items:center;',
    '  gap:3px;padding:0 4px;border-radius:9px;}',
    '#hud .hud-card-v4 .v4-row svg{width:15px;height:15px;flex:none;}',
    '#hud .hud-card-v4 .v4-nm{flex:1;min-width:0;font-size:8.5px;line-height:1;color:#a9b6cf;',
    '  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left;}',
    '#hud .hud-card-v4 .v4-val{font-size:11px;line-height:1;font-weight:900;color:#fff;white-space:nowrap;}',
    '#hud .hud-card-v4 .v4-trophy .v4-val{color:#ffe9a8;}',
    '#hud .hud-card-v4 .v4-storms .v4-val{color:#7fb7ff;font-size:9px;text-transform:uppercase;}',

    /* V5 — вертикальная карточка: Ур+Кубки, Задания, Бури.
       Первая строка на ~15% крупнее стандартной. */
    '#hud.hud-v5 .hud-right{width:156px;}',
    '#hud .hud-card-v5{flex-direction:column;align-items:stretch;gap:4px;padding:4px;border-radius:16px;}',
    '#hud .hud-card-v5 .v5-top{display:flex;align-items:stretch;gap:4px;width:100%;}',
    '#hud .hud-card-v5 .v5-top .hud-medal{width:50px;height:50px;padding:2px;flex:none;}',
    '#hud .hud-card-v5 .v5-top .hud-medal .lvl-top{inset:3px;font-size:8px;}',
    '#hud .hud-card-v5 .v5-top .hud-medal .lvl-top b{font-size:19px;}',
    '#hud .hud-card-v5 .v5-top .hud-chip.trophy{flex:1;height:50px;min-height:50px;padding:0 6px;gap:4px;}',
    '#hud .hud-card-v5 .v5-top .hud-chip.trophy svg{width:18px;height:18px;}',
    '#hud .hud-card-v5 .v5-top .hud-chip.trophy .val{font-size:14px;}',
    '#hud .hud-card-v5 .v5-line{width:100%;height:44px;min-height:44px;display:flex;align-items:center;',
    '  justify-content:flex-start;gap:6px;padding:0 8px;border-radius:10px;font-size:13px;font-weight:900;',
    '  text-align:left;color:#dfe7f5;}',
    '#hud .hud-card-v5 .v5-line svg{width:17px;height:17px;flex:none;}',
    '#hud .hud-card-v5 .v5-line .v5-line-val{margin-left:auto;font-size:14px;color:#fff;}',
    '#hud .hud-card-v5 .v5-quest .v5-line-val{color:#dfe7f5;}',
    '#hud .hud-card-v5 .v5-storm .v5-line-val{color:#7fb7ff;font-size:11px;text-transform:uppercase;}',
    '#hud .hud-chip[hidden]{display:none!important;}',
    '#hud [hidden]{display:none!important;}',

    /* Освобождаем место справа на телефонах: ресурсы чуть уже, правый блок не наезжает. */
    '@media (max-width:430px){',
    '  #hud.hud-v1 .hud-res-col,#hud.hud-v3 .hud-res-col,#hud.hud-v4 .hud-res-col,#hud.hud-v5 .hud-res-col{width:30vw;}',
    '  #hud.hud-v1 .hud-bonus-col,#hud.hud-v3 .hud-bonus-col,#hud.hud-v4 .hud-bonus-col,#hud.hud-v5 .hud-bonus-col{width:19vw;}',
    '  #hud.hud-v2 .hud-res-col{width:28vw;}',
    '  #hud.hud-v2 .hud-bonus-col{width:17vw;}',
    '}',
    /* На 360 V2 не влезает в одну строку — переносим правый блок, без horizontal overflow. */
    '@media (max-width:380px){',
    '  #hud.hud-v2{flex-wrap:wrap;}',
    '  #hud.hud-v2 .hud-right{margin-top:4px;}',
    '}',
    '@media (max-width:340px){',
    '  #hud.hud-v1,#hud.hud-v3,#hud.hud-v4,#hud.hud-v5{flex-wrap:wrap;}',
    '  #hud.hud-v1 .hud-right,#hud.hud-v3 .hud-right,#hud.hud-v4 .hud-right,#hud.hud-v5 .hud-right{margin-top:4px;}',
    '}'
  ].join('\n'));

  function leftHTML() {
    return [
      '<div class="hud-col hud-left">',
      '  <div class="hud-res-col">',
      '    ' + resBarHTML('gold'),
      '    ' + resBarHTML('elixir'),
      '    ' + resBarHTML('dark'),
      '  </div>',
      '  <div class="hud-bonus-col">',
      '    <button type="button" class="hud-bar hud-gem sky-pill-btn" data-pill="gems" title="Алмазы" aria-label="Алмазы">',
      '      <span class="hbar-ic" aria-hidden="true">' + ICON('gem') + '</span>',
      '      <span class="hbar-txt"><span class="hbar-val" data-val="gems">0</span></span>',
      '      <span class="hbar-bar" aria-hidden="true"><i data-bar="gems"></i></span>',
      '    </button>',
      '    <button type="button" class="hud-bar hud-builder sky-pill-btn" data-pill="builders" title="Свободные бригады" aria-label="Свободные бригады">',
      '      <span class="hbar-ic" aria-hidden="true">' + ICON('hammer') + '</span>',
      '      <span class="hbar-txt"><span class="hbar-val" data-val="free">0</span><span class="hbar-cap" data-val="builders">/0</span></span>',
      '      <span class="hbar-bar" aria-hidden="true"><i data-bar="builders"></i></span>',
      '    </button>',
      '  </div>',
      '</div>'
    ].join('');
  }

  function medalHTML() {
    return [
      '<button type="button" class="hud-level hud-medal sky-pill-btn" data-level-btn title="Уровень" aria-label="Уровень">',
      '  <span class="lvl-top">Ур. <b data-level>1</b></span>',
      '  <span class="lvl-bar" aria-hidden="true"><i data-xpbar></i></span>',
      '</button>'
    ].join('');
  }

  function defaultRightHTML() {
    return [
      '<div class="hud-col hud-right">',
      '  <div class="hud-right-card">',
      '    ' + medalHTML(),
      '    <div class="hud-dchips">',
      '      <button type="button" class="hud-chip trophy sky-pill-btn" data-pill="trophies" aria-label="Кубки">' +
        ICON('star') + '<span class="val" data-val="trophies">0</span></button>',
      '      <button type="button" class="hud-chip quests sky-pill-btn" data-hud-quests title="Задания" aria-label="Задания">' +
        ICON('swords') + '<span class="val" data-val="quests">0</span></button>',
      '      <button type="button" class="hud-chip storms sky-pill-btn" data-hud-storms title="Бури" aria-label="Бури">' +
        ICON('shield') + '<em class="hud-dot" data-storm-dot hidden></em></button>',
      '    </div>',
      '  </div>',
      '</div>'
    ].join('');
  }

  function variantRightHTML(v) {
    const medal = medalHTML();
    if (v === 1) {
      return [
        '<div class="hud-col hud-right">',
        ' <div class="hud-right-card hud-card-v1">',
        '  ' + medal,
        '  <div class="hud-dchips">',
        '   <button type="button" class="hud-chip trophy sky-pill-btn" data-pill="trophies" aria-label="Кубки">' +
          ICON('star') + '<span class="val" data-val="trophies">0</span></button>',
        '   <button type="button" class="hud-chip quests sky-pill-btn" data-hud-quests title="Задания" aria-label="Задания">' +
          ICON('swords') + '<span class="val" data-val="quests">0</span></button>',
        '   <button type="button" class="hud-chip storms sky-pill-btn" data-hud-storms title="Бури" aria-label="Бури">' +
          ICON('shield') + '<em class="hud-dot" data-storm-dot hidden></em></button>',
        '  </div>',
        ' </div>',
        '</div>'
      ].join('');
    }
    if (v === 2) {
      return [
        '<div class="hud-col hud-right">',
        ' <div class="hud-right-card hud-card-v2">',
        '  ' + medal,
        '  <button type="button" class="v2-seg v2-trophy sky-pill-btn" data-pill="trophies" aria-label="Кубки">' +
          ICON('star') + '<span class="v2-lbl">Кубки</span><span class="v2-val" data-val="trophies">0</span></button>',
        '  <button type="button" class="v2-seg v2-quests sky-pill-btn" data-hud-quests title="Задания" aria-label="Задания">' +
          ICON('swords') + '<span class="v2-lbl" data-quest-label>Задания</span><span class="v2-val" data-val="quests">0</span></button>',
        '  <button type="button" class="v2-seg v2-storms sky-pill-btn" data-hud-storms title="Бури" aria-label="Бури">' +
          ICON('shield') + '<span class="v2-lbl">Бури</span><span class="v2-val" data-storm-text>тихо</span>' +
          '<em class="v-dot" data-storm-dot hidden></em></button>',
        ' </div>',
        '</div>'
      ].join('');
    }
    if (v === 3) {
      return [
        '<div class="hud-col hud-right">',
        ' <div class="hud-right-card hud-card-v3">',
        '  <div class="v3-top">',
        '   ' + medal,
        '   <button type="button" class="v3-trophy sky-pill-btn" data-pill="trophies" aria-label="Кубки">' +
          ICON('star') + '<span class="v3-col"><span class="v3-nm">Кубки</span>' +
          '<span class="v3-val" data-val="trophies">0</span></span></button>',
        '  </div>',
        '  <div class="v3-bottom">',
        '   <button type="button" class="v3-cell v3-quests sky-pill-btn" data-hud-quests title="Задания" aria-label="Задания">' +
          ICON('swords') + '<span class="v3-col"><span class="v3-nm" data-quest-label>Задания</span>' +
          '<span class="v3-val" data-val="quests">0</span></span></button>',
        '   <button type="button" class="v3-cell v3-storms sky-pill-btn" data-hud-storms title="Бури" aria-label="Бури">' +
          ICON('shield') + '<span class="v3-col"><span class="v3-nm">Бури</span>' +
          '<span class="v3-val" data-storm-text>тихо</span></span><em class="v-dot" data-storm-dot hidden></em></button>',
        '  </div>',
        ' </div>',
        '</div>'
      ].join('');
    }
    if (v === 4) {
      return [
        '<div class="hud-col hud-right">',
        ' <div class="hud-right-card hud-card-v4">',
        '  ' + medal,
        '  <div class="v4-rows">',
        '   <button type="button" class="v4-row v4-trophy sky-pill-btn" data-pill="trophies" aria-label="Кубки">' +
          ICON('star') + '<span class="v4-nm">Кубки</span><b class="v4-val" data-val="trophies">0</b></button>',
        '   <button type="button" class="v4-row v4-quests sky-pill-btn" data-hud-quests title="Задания" aria-label="Задания">' +
          ICON('swords') + '<span class="v4-nm" data-quest-label>Задания</span><b class="v4-val" data-val="quests">0</b></button>',
        '   <button type="button" class="v4-row v4-storms sky-pill-btn" data-hud-storms title="Бури" aria-label="Бури">' +
          ICON('shield') + '<span class="v4-nm">Бури</span><b class="v4-val" data-storm-text>тихо</b>' +
          '<em class="v-dot" data-storm-dot hidden></em></button>',
        '  </div>',
        ' </div>',
        '</div>'
      ].join('');
    }
    return [
      '<div class="hud-col hud-right">',
      ' <div class="hud-right-card hud-card-v5">',
      '  <div class="v5-top">',
      '   ' + medal,
      '   <button type="button" class="hud-chip trophy sky-pill-btn" data-pill="trophies" aria-label="Кубки">' +
        ICON('star') + '<span class="val" data-val="trophies">0</span></button>',
      '  </div>',
      '  <button type="button" class="hud-chip v5-line v5-quest sky-pill-btn" data-hud-quests title="Задания" aria-label="Задания">' +
        ICON('swords') + '<span data-quest-label>Задания</span><span class="v5-line-val" data-val="quests">0</span></button>',
      '  <button type="button" class="hud-chip v5-line v5-storm sky-pill-btn" data-hud-storms title="Бури" aria-label="Бури">' +
        ICON('shield') + '<span>Бури</span><span class="v5-line-val" data-storm-text>нет</span>' +
        '<em class="v-dot" data-storm-dot hidden></em></button>',
      ' </div>',
      '</div>'
    ].join('');
  }

  function build() {
    root = document.getElementById('hud');
    if (!root) return;
    ['1', '2', '3', '4', '5'].forEach(function (n) { root.classList.remove('hud-v' + n); });
    if (HUD_VARIANT) root.classList.add('hud-v' + HUD_VARIANT);
    root.setAttribute('data-hud-variant', String(HUD_VARIANT));
    root.innerHTML = leftHTML() + (HUD_VARIANT ? variantRightHTML(HUD_VARIANT) : defaultRightHTML());

    refs = {};
    refs.caps = {};
    refs.bars = { builders: root.querySelector('[data-bar="builders"]') };
    refs.resPills = {};
    root.querySelectorAll('[data-val]').forEach(function (n) {
      refs[n.getAttribute('data-val')] = n;
    });
    refs.darkPill = root.querySelector('[data-pill="dark"]');
    refs.gemsPill = root.querySelector('[data-pill="gems"]');
    refs.trophyPill = root.querySelector('[data-pill="trophies"]');
    refs.builderPill = root.querySelector('[data-pill="builders"]');
    refs.levelBtn = root.querySelector('[data-level-btn]');
    refs.levelText = root.querySelector('[data-level]');
    refs.xpBar = root.querySelector('[data-xpbar]');
    refs.questPill = root.querySelector('[data-hud-quests]');
    refs.questLabels = root.querySelectorAll('[data-quest-label]');
    refs.questIconUse = refs.questPill ? refs.questPill.querySelector('use') : null;
    refs.stormPill = root.querySelector('[data-hud-storms]');
    refs.stormDot = root.querySelector('[data-storm-dot]');
    refs.stormTexts = root.querySelectorAll('[data-storm-text]');

    const uiRoot = document.getElementById('ui');
    if (uiRoot) uiRoot.classList.add('hud-d-active');

    ['gold', 'elixir', 'dark'].forEach(function (cur) {
      const pill = root.querySelector('[data-pill="' + cur + '"]');
      refs.resPills[cur] = pill;
      refs.caps[cur] = root.querySelector('[data-cap="' + cur + '"]');
      refs.bars[cur] = root.querySelector('[data-bar="' + cur + '"]');
      if (pill) pill.addEventListener('click', function () { openResource(cur); });
    });

    if (refs.levelBtn) refs.levelBtn.addEventListener('click', openLevel);

    const gems = root.querySelector('[data-pill="gems"]');
    if (gems) gems.addEventListener('click', function () {
      if (typeof UI.openGems === 'function') UI.openGems();
      else openGems();
    });
    const trophies = root.querySelector('[data-pill="trophies"]');
    if (trophies) trophies.addEventListener('click', openTrophies);
    const builders = root.querySelector('[data-pill="builders"]');
    if (builders) builders.addEventListener('click', openBuilders);

    if (refs.questPill) refs.questPill.addEventListener('click', function () {
      const done = !!(Sky.Quests && Sky.Quests.tutorialDone && Sky.Quests.tutorialDone());
      if (Sky.Quests && typeof Sky.Quests.open === 'function') {
        try { Sky.Quests.open(done ? 'council' : 'quests'); return; }
        catch (e) { /* fallback на FAB */ }
      }
      const fab = document.querySelector('.sky-quests');
      if (fab) { fab.click(); return; }
      if (UI.toast) UI.toast('Задания откроются в деревне', 'bad', '#i-star');
    });
    if (refs.stormPill) refs.stormPill.addEventListener('click', function () {
      if (typeof UI.openDefense === 'function') { UI.openDefense(); return; }
      const fab = document.querySelector('.sky-defense-fab');
      if (fab) fab.click();
    });
  }

  function setText(key, value) {
    if (refs[key]) refs[key].textContent = value;
  }

  function refresh() {
    const g = Sky.State && Sky.State.game;
    if (!g || !root) return;
    const r = g.resources || {};
    const th = Sky.State.thLevel ? Sky.State.thLevel() : 1;
    const S = Sky.State;

    ['gold', 'elixir', 'dark'].forEach(function (cur) {
      const amount = r[cur] || 0;
      let cap = 0;
      try { cap = S.capacity ? S.capacity(cur) : 0; } catch (e) { cap = 0; }
      if (!isFinite(cap) || cap < 0) cap = 0;
      const full = cap > 0 && amount >= cap;
      const pct = cap > 0 ? Math.max(0, Math.min(100, Math.round(amount / cap * 100))) : 0;

      const shown = fmtFull(amount);
      setText(cur, shown);
      if (refs[cur]) refs[cur].classList.toggle('tight', shown.length >= 6);
      if (refs.caps[cur]) refs.caps[cur].textContent = '';
      if (refs.bars[cur]) refs.bars[cur].style.width = pct + '%';

      const pill = refs.resPills[cur];
      if (pill) {
        pill.classList.toggle('full', full);
        pill.style.setProperty('--p', pct + '%');
        pill.title = RES[cur].name + ': ' + fmtFull(amount) + ' из ' + fmtFull(cap) +
          (full ? ' · склад полон' : '');
        pill.setAttribute('aria-label', RES[cur].name + ': ' + fmtFull(amount) + ' из ' + fmtFull(cap) +
          (full ? ', склад полон' : ''));
      }
    });

    setText('gems', fmtCompact(r.gems));
    setText('trophies', fmtCompact(g.trophies || 0));

    const qFab = document.querySelector('.sky-quests');
    const qBadge = qFab && qFab.querySelector('.q-badge');
    let quests = qBadge ? Math.max(0, parseInt(qBadge.textContent, 10) || 0) : 0;
    if (!quests && qFab) {
      const m = /выполнено\s+(\d+)/.exec(qFab.getAttribute('aria-label') || '');
      if (m) quests = parseInt(m[1], 10) || 0;
    }
    const tutorialDone = !!(Sky.Quests && Sky.Quests.tutorialDone && Sky.Quests.tutorialDone());

    /* После туториала кнопка «Задания» превращается в «Дела»/«Совет»:
       показываем число доступных наград Совета + готового Приказа дня,
       а если приказ ещё не выбран — напоминаем «!». */
    let councilN = 0;
    try {
      councilN = (S && S.dailyClaimableCount) ? (parseInt(S.dailyClaimableCount(), 10) || 0) : 0;
    } catch (e) { councilN = 0; }
    if (councilN < 0) councilN = 0;
    let order = null;
    const hasOrderApi = !!(S && typeof S.dailyOrder === 'function');
    try { order = hasOrderApi ? S.dailyOrder() : null; } catch (e) { order = null; }
    const orderPicked = !!(order && order.picked);
    const orderReady = orderPicked && order && order.ready ? 1 : 0;
    const orderUnpicked = hasOrderApi && (!order || !order.picked);
    const rewardN = councilN + orderReady;
    const questVal = tutorialDone
      ? (rewardN > 0 ? String(rewardN) : (orderUnpicked ? '!' : '0'))
      : String(quests);
    setText('quests', questVal);

    if (refs.questPill) {
      refs.questPill.hidden = false;
      refs.questPill.classList.toggle('has-reward', tutorialDone && rewardN > 0);
      refs.questPill.classList.toggle('remind', tutorialDone && orderUnpicked);
      if (tutorialDone) {
        const title = rewardN > 0
          ? 'Дела: наград к получению ' + rewardN + (orderUnpicked ? ' · выбери приказ дня' : '')
          : (orderUnpicked ? 'Дела: выбери приказ дня' : 'Дела: Совет острова и приказ дня');
        refs.questPill.title = title;
        refs.questPill.setAttribute('aria-label', title);
      } else {
        refs.questPill.title = 'Задания: доступно ' + quests;
        refs.questPill.setAttribute('aria-label', 'Задания: доступно ' + quests);
      }
      if (refs.questLabels && refs.questLabels.forEach) {
        refs.questLabels.forEach(function (n) {
          n.textContent = tutorialDone ? 'Дела' : 'Задания';
        });
      }
      if (refs.questIconUse) {
        refs.questIconUse.setAttribute('href', tutorialDone ? '#i-shield' : '#i-swords');
      }
    }

    const stormsN = (Sky.State && Sky.State.unseenRaids) ? Sky.State.unseenRaids() : 0;
    const storms = stormsN > 0;
    const stormLocked = th < 2;
    const shieldMs = (Sky.State && Sky.State.shieldLeft) ? Sky.State.shieldLeft() : 0;
    const shielded = shieldMs > 0;
    if (refs.stormPill) refs.stormPill.hidden = stormLocked;
    if (refs.stormDot) {
      refs.stormDot.hidden = stormLocked || !storms || shielded;
    }
    if (refs.stormTexts) {
      const stormLabel = stormLocked ? 'Цитадель 2' : shielded ? 'щит' : storms ? 'есть' : 'тихо';
      refs.stormTexts.forEach(function (n) { n.textContent = stormLabel; });
    }
    if (refs.stormPill) {
      refs.stormPill.classList.toggle('shielded', shielded);
      let stormTitle;
      if (stormLocked) {
        stormTitle = 'Бури откроются на Цитадели 2';
      } else if (shielded) {
        const left = (Sky.Pvp && Sky.Pvp.formatLeft) ? Sky.Pvp.formatLeft(shieldMs)
          : Math.ceil(shieldMs / 60000) + 'м';
        stormTitle = 'Щит: бури не придут ещё ' + left;
      } else {
        stormTitle = storms ? 'Бури: есть новые события' : 'Бури: тихо';
      }
      refs.stormPill.title = stormTitle;
      refs.stormPill.setAttribute('aria-label', stormTitle);
    }
    if (refs.gemsPill) {
      refs.gemsPill.title = 'Алмазы: ' + fmtFull(r.gems || 0) + ' · магазин';
      refs.gemsPill.setAttribute('aria-label', 'Алмазы: ' + fmtFull(r.gems || 0) + '. Открыть магазин');
    }
    if (refs.trophyPill) {
      refs.trophyPill.title = 'Кубки: ' + fmtFull(g.trophies || 0);
      refs.trophyPill.setAttribute('aria-label', 'Кубки: ' + fmtFull(g.trophies || 0));
    }

    if (refs.darkPill) refs.darkPill.style.display = th >= 7 ? '' : 'none';

    if (S.xpInfo) {
      const xi = S.xpInfo();
      if (refs.levelText) refs.levelText.textContent = String(xi.level);
      if (refs.xpBar) refs.xpBar.style.width = xi.pct + '%';
      if (refs.levelBtn) {
        refs.levelBtn.style.setProperty('--xp', xi.pct + '%');
        refs.levelBtn.title = 'Уровень ' + xi.level + ': ' + fmtFull(xi.into) + ' из ' + fmtFull(xi.need) + ' XP';
        refs.levelBtn.setAttribute('aria-label', 'Уровень ' + xi.level + ', опыт ' + fmtFull(xi.xp));
      }
    }

    const total = g.builders || 0;
    let free = total;
    if (Sky.State && typeof Sky.State.freeBuilders === 'function') {
      const v = Sky.State.freeBuilders();
      if (typeof v === 'number' && isFinite(v)) free = Math.max(0, Math.min(total, v));
    }
    setText('free', String(free));
    setText('builders', '/' + total);
    if (refs.bars.builders) {
      refs.bars.builders.style.width = (total > 0 ? Math.round(free / total * 100) : 0) + '%';
    }
    if (refs.builderPill) {
      refs.builderPill.classList.toggle('none', free <= 0);
      refs.builderPill.title = 'Свободно ' + free + ' из ' + total;
      refs.builderPill.setAttribute('aria-label', 'Свободно бригад: ' + free + ' из ' + total);
    }
  }

  /* ---------- модалки HUD ---------- */
  function openMarket() {
    const sc = Sky.Scenes && Sky.Scenes.current;
    if (sc && typeof sc.openShop === 'function') {
      try { sc.openShop(); return; } catch (e) { /* подсказка ниже */ }
    }
    const dock = document.getElementById('dock');
    if (dock) {
      const btn = Array.prototype.find.call(dock.querySelectorAll('.dock-btn'), function (b) {
        return /Строить|Магазин/.test(b.innerText);
      });
      if (btn) { btn.click(); return; }
    }
    if (UI.modal) {
      UI.modal({
        title: 'Магазин',
        icon: '#i-hammer',
        text: 'Магазин доступен в деревне — кнопка «Строить».',
        actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }]
      });
    }
  }

  function openLevel() {
    if (!UI.modal || !Sky.State || !Sky.State.xpInfo) return;
    const xi = Sky.State.xpInfo();
    const perks = [
      ['star', 'Бейдж у имени'],
      ['gear', 'Косметика и рамки'],
      ['check', 'Повод гордиться']
    ];
    const body = [
      '<div class="lvl-big">Ур. ' + xi.level + '</div>',
      '<div class="lvl-xp-line"><b>' + fmtFull(xi.xp) + '</b> XP</div>',
      '<div class="bar lvl-modal-bar"><i style="width:' + xi.pct + '%"></i></div>',
      xi.max ? '<div class="lvl-to-next">Достигнут максимальный уровень</div>'
        : '<div class="lvl-to-next">До ур. ' + (xi.level + 1) + ': ' +
          fmtFull(Math.max(0, xi.need - xi.into)) + ' XP</div>',
      '<div class="lvl-sec">Что даёт уровень</div>'
    ].concat(perks.map(function (p) {
      return '<div class="lvl-perk">' + ICON(p[0]) + '<span>' + p[1] + '</span></div>';
    })).join('');

    UI.modal({
      title: 'Уровень',
      icon: '#i-star',
      bodyHTML: body,
      actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }]
    });
  }

  function resourceSources(cur) {
    const S = Sky.State;
    const g = S && S.game;
    const out = { collectors: [], storages: [], thMax: 0 };
    if (!g) return out;

    const thDef = S.townHallDef ? S.townHallDef() : null;
    if (thDef && thDef.storageCap) out.thMax = thDef.storageCap[cur] || 0;

    for (const b of g.buildings) {
      if (!b || b.level <= 0) continue;
      const d = S.def(b.type);
      if (!d) continue;
      if (S.resourceOf && S.resourceOf(b.type) !== cur) continue;

      if (d.category === 'storage') {
        const eff = S.storageEffective ? S.storageEffective(b) : 0;
        out.storages.push({ name: d.name, level: b.level, cap: eff });
      }
      const info = S.collectorInfo ? S.collectorInfo(b) : null;
      if (info && info.currency === cur && info.perHour > 0) {
        out.collectors.push({
          name: d.name,
          perHour: info.perHour,
          pending: info.amount || 0
        });
      }
    }
    return out;
  }

  function openResource(cur) {
    if (!UI.modal) return;
    const S = Sky.State;
    const g = S && S.game;
    if (!g) return;

    const R = RES[cur];
    const amount = S.amount ? S.amount(cur) : 0;
    const cap = S.capacity ? S.capacity(cur) : 0;
    const full = cap > 0 && amount >= cap;
    const pct = cap > 0 ? Math.max(0, Math.min(100, Math.round(amount / cap * 100))) : 0;
    const src = resourceSources(cur);

    const row = function (name, sub, amt) {
      return '<div class="res-src ' + cur + '">' + ICON(R.icon) +
        '<div class="src-txt"><div class="nm">' + esc(name) + '</div><div class="sub">' + esc(sub) + '</div></div>' +
        '<div class="amt">' + amt + '</div></div>';
    };

    const parts = [
      '<div class="res-big ' + cur + (full ? ' full' : '') + '">' + fmtFull(amount) +
        ' <span>из ' + fmtFull(cap) + '</span></div>',
      '<div class="bar res-modal-bar ' + cur + (full ? ' full' : '') + '"><i style="width:' + pct + '%"></i></div>',
      '<div class="res-free' + (full ? ' full' : '') + '">' +
        (full ? 'Склад полон' : 'Свободно: ' + fmtFull(Math.max(0, cap - amount))) + '</div>'
    ];

    parts.push('<div class="res-sec">Хранение</div>');
    parts.push('<div class="res-cap"><span>Ёмкость <b>' + fmtFull(cap) + '</b></span></div>');
    if (src.storages.length) {
      src.storages.forEach(function (s) {
        parts.push(row(s.name, 'ур. ' + s.level + ' · вклад в потолок', '+' + fmtFull(s.cap)));
      });
    } else {
      parts.push('<div class="res-empty">Построй склад — без него ресурсы не хранятся</div>');
    }

    if (src.collectors.length) {
      parts.push('<div class="res-sec">Добывают</div>');
      src.collectors.forEach(function (c) {
        parts.push(row(c.name, c.pending > 0 ? 'сейчас +' + fmtCompact(c.pending) : 'пока пусто',
          '+' + fmtCompact(c.perHour) + '/ч'));
      });
    }

    if (!src.collectors.length) {
      parts.push('<div class="res-empty">Пока нет построек, которые добывают этот ресурс</div>');
    }

    parts.push('<div class="res-hint">' + ICON('hammer') +
      '<span>Построй или улучши склад, чтобы хранить больше.</span></div>');

    UI.modal({
      title: R.name,
      icon: R.icon,
      bodyHTML: parts.join(''),
      actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }]
    });
  }

  function openGems() {
    // если подключён полноценный магазин алмазов (js/ui/gems.js) — открываем его
    if (UI.openGems && UI.openGems !== openGems) {
      try { UI.openGems(); return; } catch (e) { /* показываем заглушку */ }
    }
    if (!UI.modal) return;
    const g = Sky.State && Sky.State.game;
    const gems = (g && g.resources && g.resources.gems) || 0;
    UI.modal({
      title: 'Алмазы',
      icon: '#i-gem',
      bodyHTML: '<div class="sky-gem-big">' + ICON('gem') + '<b>' + fmt(gems) + '</b></div>' +
        '<div class="modal-text" style="margin:0 0 14px">Скоро можно будет купить</div>',
      actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }]
    });
  }

  function openTrophies() {
    if (!UI.modal) return;
    const g = Sky.State && Sky.State.game;
    if (!g) return;
    const st = g.stats || {};
    const prog = Sky.Leagues ? Sky.Leagues.progress(g.trophies || 0) : null;
    const leagueBlock = prog ? [
      '<div class="sky-league" style="--lg:' + prog.league.color + '">',
      '  <div class="sky-league-top"><b>' + esc(prog.league.name) + '</b>',
      '    <span>' + fmt(g.trophies || 0) + ' ★</span></div>',
      '  <span class="sky-league-bar"><i style="width:' + prog.pct + '%"></i></span>',
      '  <div>' + (prog.max ? 'Высшая лига — выше только звёзды'
        : 'До «' + esc(prog.next.name) + '»: ' + fmt(prog.left) + ' кубков') + '</div>',
      '</div>'
    ].join('') : '';
    const shieldMs = (Sky.State && Sky.State.shieldLeft) ? Sky.State.shieldLeft() : 0;
    const shield = shieldMs > 0 ? [
      '<div class="sky-shield-note">' + ICON('shield'),
      '<div><b>Щит предков</b><br>Бури не придут ещё ' +
      ((Sky.Pvp && Sky.Pvp.formatLeft) ? Sky.Pvp.formatLeft(shieldMs)
        : Math.ceil(shieldMs / 60000) + 'м') + '</div></div>'
    ].join('') : '';
    const body = [
      '<div class="sky-trophy-big">' + ICON('star') + '<b>' + fmt(g.trophies || 0) + '</b></div>',
      leagueBlock,
      shield,
      '<div class="stat-row">',
      '  <div class="stat">Атаки<b>' + fmt(st.attacks || 0) + '</b></div>',
      '  <div class="stat">Победы<b>' + fmt(st.wins || 0) + '</b></div>',
      '  <div class="stat">Звёзды<b>' + fmt(st.stars || 0) + '</b></div>',
      '</div>',
      '<div class="stat-row">',
      '  <div class="stat">Лут золота<b>' + fmt(st.lootGold || 0) + '</b></div>',
      '  <div class="stat">Лут эфира<b>' + fmt(st.lootElixir || 0) + '</b></div>',
      '</div>'
    ].join('');
    UI.modal({
      title: 'Кубки',
      icon: '#i-star',
      bodyHTML: body,
      actions: [{ label: 'Понятно', kind: 'primary' }]
    });
  }

  function timeLeft(sec) {
    sec = Math.max(0, Math.ceil(sec));
    if (sec < 60) return sec + 'с';
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return h + 'ч' + (m > 0 ? ' ' + m + 'м' : '');
    return m + 'м' + (s > 0 ? ' ' + s + 'с' : '');
  }

  function buildersWord(n) {
    n = Math.abs(n) % 100;
    if (n >= 11 && n <= 14) return 'бригад';
    const d = n % 10;
    if (d === 1) return 'бригада';
    if (d >= 2 && d <= 4) return 'бригады';
    return 'бригад';
  }

  function activeBuilds() {
    const g = Sky.State && Sky.State.game;
    if (!g) return [];
    const now = Date.now();
    return g.buildings.filter(function (b) { return b.upEnd && b.upEnd > now; })
      .sort(function (a, b) { return a.upEnd - b.upEnd; });
  }

  function drawJobArt(canvas, type, level) {
    if (!canvas) return;
    if (Sky.Art && typeof Sky.Art.buildingThumb === 'function') {
      try { Sky.Art.buildingThumb(canvas, type, level || 1); return; } catch (e) { /* fallback */ }
    }
    const d = Sky.State.def(type) || {};
    const w = canvas.clientWidth || 52;
    const h = canvas.clientHeight || 52;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = d.color || '#8fb3e0';
    ctx.fillRect(0, 0, w, h);
    const real = canvas.getContext('2d');
    canvas.width = w;
    canvas.height = h;
    real.drawImage(cv, 0, 0);
  }

  function buildersBody() {
    const S = Sky.State;
    const g = S && S.game;
    if (!g) return '';
    const jobs = activeBuilds();
    const total = g.builders || 0;
    const free = S.freeBuilders ? S.freeBuilders() : total;
    const gems = S.amount ? S.amount('gems') : 0;

    const parts = [
      '<div class="builders-top">Свободно <b>' + free + '</b> из <b>' + total + '</b></div>'
    ];

    if (!jobs.length) {
      parts.push('<div class="builders-free">' + (free > 0
        ? 'Свободно ' + free + ' ' + buildersWord(free)
        : 'Все бригады заняты') + '</div>');
      return parts.join('');
    }

    jobs.forEach(function (b) {
      const d = S.def(b.type) || {};
      const left = Math.max(0, (b.upEnd - Date.now()) / 1000);
      const totalTime = b.upTime || (left * 1000) || 1;
      const pct = Math.max(0, Math.min(100, Math.round(100 - (b.upEnd - Date.now()) / totalTime * 100)));
      const cost = Math.max(1, Math.ceil(left / 60));
      const poor = gems < cost;
      const isNew = !b.level || b.level <= 0;
      const target = b.upTo || (b.level || 0) + 1;
      parts.push([
        '<div class="builder-job" data-uid="' + b.uid + '">',
        '  <canvas class="job-art" width="52" height="52"></canvas>',
        '  <div class="job-main">',
        '    <div class="job-title">' + esc(d.name || b.type) + '</div>',
        '    <div class="job-sub">' + (isNew ? 'Строится' : 'Улучшается до ур. ' + target) + '</div>',
        '    <div class="bar slim job-bar"><i style="width:' + pct + '%"></i></div>',
        '    <div class="job-bottom">',
        '      <span class="job-left">' + timeLeft(left) + '</span>',
        '      <button type="button" class="btn btn-green job-boost' + (poor ? ' poor' : '') + '"' +
          ' data-boost="' + b.uid + '" data-poor="' + (poor ? '1' : '0') + '">' +
          ICON('gem') + '<span>Ускорить · <span class="job-cost">' + cost + '</span></span></button>',
        '    </div>',
        '  </div>',
        '</div>'
      ].join(''));
    });
    return parts.join('');
  }

  function bindBuilders() {
    if (!buildersPanel) return;
    buildersPanel.querySelectorAll('.builder-job').forEach(function (row) {
      const uid = Number(row.getAttribute('data-uid'));
      const b = Sky.State.byUid ? Sky.State.byUid(uid) : null;
      drawJobArt(row.querySelector('canvas'), b ? b.type : '', b ? b.level : 1);
    });
    buildersPanel.querySelectorAll('[data-boost]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (btn.getAttribute('data-poor') === '1') {
          UI.toast('Не хватает алмазов', 'bad', '#i-gem');
          return;
        }
        const uid = Number(btn.getAttribute('data-boost'));
        const r = Sky.State.finishNow(uid);
        if (!r || !r.ok) {
          UI.toast('Не хватает алмазов', 'bad', '#i-gem');
          return;
        }
        try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play('upgrade'); } catch (e) { /* mute */ }
        UI.toast('Готово!', 'good', '#i-check');
        if (UI.refresh) UI.refresh();
        refreshBuilders();
      });
    });
    buildersPanel._jobCount = activeBuilds().length;
  }

  function refreshBuilders() {
    if (!buildersPanel || !buildersPanel.isConnected) {
      clearInterval(buildersTimer);
      buildersTimer = null;
      buildersPanel = null;
      return;
    }
    const body = buildersPanel.querySelector('.modal-body');
    if (!body) return;
    body.innerHTML = buildersBody();
    bindBuilders();
  }

  function tickBuilders() {
    if (!buildersPanel || !buildersPanel.isConnected) {
      clearInterval(buildersTimer);
      buildersTimer = null;
      buildersPanel = null;
      return;
    }
    const jobs = activeBuilds();
    if (jobs.length !== buildersPanel._jobCount) {
      refreshBuilders();
      return;
    }
    const gems = Sky.State.amount ? Sky.State.amount('gems') : 0;
    jobs.forEach(function (b) {
      const row = buildersPanel.querySelector('.builder-job[data-uid="' + b.uid + '"]');
      if (!row) return;
      const left = Math.max(0, (b.upEnd - Date.now()) / 1000);
      const total = b.upTime || 1;
      const pct = Math.max(0, Math.min(100, Math.round(100 - (b.upEnd - Date.now()) / total * 100)));
      const leftEl = row.querySelector('.job-left');
      const bar = row.querySelector('.job-bar i');
      if (leftEl) leftEl.textContent = timeLeft(left);
      if (bar) bar.style.width = pct + '%';
      const btn = row.querySelector('.job-boost');
      if (btn) {
        const cost = Math.max(1, Math.ceil(left / 60));
        const poor = gems < cost;
        btn.classList.toggle('poor', poor);
        btn.setAttribute('data-poor', poor ? '1' : '0');
        const costEl = btn.querySelector('.job-cost');
        if (costEl) costEl.textContent = String(cost);
      }
    });
  }

  function openBuilders() {
    if (!UI.modal) return;
    clearInterval(buildersTimer);
    if (buildersPanel && buildersPanel.isConnected) UI.closeModal();
    buildersPanel = UI.modal({
      title: 'Бригады',
      icon: '#i-hammer',
      bodyHTML: buildersBody(),
      actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }]
    });
    bindBuilders();
    buildersTimer = setInterval(tickBuilders, 1000);
  }

  /* ---------- публичный init ---------- */
  UI.init = function () {
    build();
    if (UI.refresh) UI.refresh();
    if (inited) {
      refresh();
      if (UI._initPanels) UI._initPanels();
      return;
    }
    inited = true;

    if (Sky.Bus) {
      Sky.Bus.on('game:changed', refresh);
      Sky.Bus.on('tick', refresh);
      Sky.Bus.on('level:up', function (e) {
        const n = (e && e.level) || 0;
        if (n > 0) UI.toast('Новый уровень ' + n + '!', 'good', '#i-star');
      });
      Sky.Bus.on('game:changed', function () {
        if (buildersPanel && buildersPanel.isConnected) refreshBuilders();
      });
      Sky.Bus.on('loot:full', function () {
        UI.toast('Склады полны', 'bad', '#i-gold');
      });
      Sky.Bus.on('game:reset', function () {
        build();
        refresh();
      });
    }

    if (UI._initPanels) UI._initPanels();
  };

  UI.refresh = refresh;
  UI.openBuilders = openBuilders;
  /* Для reference/hud_variants: отдаём настоящую разметку HUD, чтобы превью
     использовало те же классы/стили, что и живая игра. */
  UI._hudLeftHTML = leftHTML;
  UI._hudRightHTML = function (v) { return v ? variantRightHTML(v) : defaultRightHTML(); };
})();
