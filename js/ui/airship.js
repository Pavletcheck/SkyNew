/* SkyNew — заставка «Дирижабль летит к базе…».
 *
 * Самодостаточная полноэкранная сцена: тёплое небо на закате, солнце,
 * облака, парящие острова с Цитаделью и ветряком, птицы и большой
 * дирижабль, который пролетает через экран. Только SVG + CSS, без сети
 * и внешних библиотек.
 *
 * API:
 *   Sky.Airship.show(text)      -> { hide(), update(text) }  (полный экран)
 *   Sky.Airship.hide()          -> убрать заставку
 *   Sky.Airship.splashHTML(text) -> HTML-строка сцены (для вставки в контейнер)
 *
 * Файл можно грузить до/после любых других модулей: он не зависит от Sky.UI
 * и не трогает чужие стили (все классы с префиксом skya-).
 */
(function () {
  'use strict';

  window.Sky = window.Sky || {};

  var DEFAULT_TEXT = 'Дирижабль летит к базе…';
  var STYLE_ID = 'sky-style-airship';
  var BASE = Math.random().toString(36).slice(2, 6);
  var seq = 0;
  var current = null;

  function uidPrefix() {
    seq += 1;
    return 'skya' + BASE + seq.toString(36);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function normText(text) {
    return (text == null || text === '') ? DEFAULT_TEXT : String(text);
  }

  /* Лёгкий зимний акцент в даты события (CSS-only, без тяжёлых файлов). */
  function nyKilled() {
    try {
      var E = window.Sky && window.Sky.Events;
      // Fail-closed до первого /time: нет конфига события — нет акцента.
      if (!E || typeof E.state !== 'function' || typeof E.hasConfig !== 'function') return true;
      if (!E.hasConfig()) return true;
      var st = E.state();
      if (!st || st.enabled === false || st.phase === 'disabled' ||
          st.phase === 'ended' || st.phase === 'upcoming') return true;
    } catch (e) { return true; }
    return false;
  }
  function nyWinterNow() {
    if (nyKilled()) return false;
    var t = Date.now();
    try {
      var FX = window.Sky && window.Sky.HolidayFX;
      if (FX && typeof FX.isWinterWindow === 'function') return !!FX.isWinterWindow(t);
    } catch (e) { /* fallback ниже */ }
    return t >= Date.parse('2026-12-20T00:00:00+03:00') && t <= Date.parse('2027-01-14T23:59:59.999+03:00');
  }
  function nyGreetingNow() {
    if (nyKilled()) return false;
    var t = Date.now();
    try {
      var FX = window.Sky && window.Sky.HolidayFX;
      if (FX && typeof FX.isNewYearGreeting === 'function') return !!FX.isNewYearGreeting(t);
    } catch (e) { /* fallback ниже */ }
    // Приветствие только 31.12–01.01 по Москве.
    var d = new Date(t + 3 * 3600 * 1000);
    return (d.getUTCFullYear() === 2026 && d.getUTCMonth() === 11 && d.getUTCDate() === 31) ||
      (d.getUTCFullYear() === 2027 && d.getUTCMonth() === 0 && d.getUTCDate() === 1);
  }
  function nyOverlayHTML() {
    var flakes = '';
    for (var i = 0; i < 8; i++) flakes += '<i></i>';
    return '<div class="skya-ny-garland" aria-hidden="true"></div>' +
      '<div class="skya-ny-snow" aria-hidden="true">' + flakes + '</div>';
  }

  /* ================================================================
     Стили (один раз на страницу)
     ================================================================ */
  var CSS = `
/* ===== SkyNew Airship splash ===== */
.sky-airship{position:relative;display:block;width:100%;height:100%;min-height:320px;overflow:hidden;isolation:isolate;
  container-type:size;box-sizing:border-box;background:#f4bd82;color:#fff7e6;
  font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
  font-weight:800;line-height:1.2;text-align:center;user-select:none;-webkit-user-select:none;
  -webkit-tap-highlight-color:transparent;overscroll-behavior:contain;}
.sky-airship *,.sky-airship *::before,.sky-airship *::after{box-sizing:border-box;}
.sky-airship.skya-full{position:fixed;inset:0;width:auto;height:auto;min-height:0;z-index:10050;
  animation:skya-fade-in .34s ease both;}
.sky-airship.skya-embed{border-radius:inherit;}

.skya-scene{position:absolute;inset:0;overflow:hidden;pointer-events:none;
  --skya-vw:1vw;--skya-vh:1vh;--skya-u:1vmin;
  background:#f4bd82;}
@supports (width:1cqw){
  .skya-scene{--skya-vw:1cqw;--skya-vh:1cqh;--skya-u:1cqmin;}
}

/* ---------- небо и солнце ---------- */
.skya-sky{position:absolute;inset:0;z-index:0;
  background:
    radial-gradient(64% 54% at 70% 46%,rgba(255,243,200,.9) 0%,rgba(255,224,156,.48) 28%,rgba(255,208,140,.14) 50%,rgba(255,205,135,0) 70%),
    linear-gradient(180deg,#27518e 0%,#3e72b0 15%,#6699cd 29%,#9ebed8 42%,#dcc1b2 53%,#f6b981 64%,#ffd08c 75%,#ffe2aa 87%,#ffefc6 100%);}
.skya-sky::after{content:"";position:absolute;inset:0;
  background:
    radial-gradient(42% 28% at 16% 18%,rgba(150,205,255,.28) 0%,rgba(150,205,255,0) 70%),
    radial-gradient(50% 22% at 52% 61%,rgba(255,232,186,.42) 0%,rgba(255,232,186,0) 72%);}
.skya-sun-rays{position:absolute;left:70%;top:46%;width:clamp(420px,calc(var(--skya-u) * 96),940px);aspect-ratio:1;z-index:1;
  background:repeating-conic-gradient(from 0deg,rgba(255,243,208,.22) 0deg 2.4deg,rgba(255,243,208,0) 2.4deg 14deg);
  -webkit-mask-image:radial-gradient(circle,rgba(0,0,0,.95) 0%,rgba(0,0,0,.5) 24%,rgba(0,0,0,0) 66%);
  mask-image:radial-gradient(circle,rgba(0,0,0,.95) 0%,rgba(0,0,0,.5) 24%,rgba(0,0,0,0) 66%);
  opacity:.62;mix-blend-mode:screen;pointer-events:none;
  animation:skya-rays 120s linear infinite;}
.skya-sun{position:absolute;left:70%;top:46%;width:clamp(112px,calc(var(--skya-u) * 25),240px);aspect-ratio:1;z-index:2;
  transform:translate(-50%,-50%);pointer-events:none;}
.skya-sun::before{content:"";position:absolute;inset:-150%;border-radius:50%;
  background:radial-gradient(circle,rgba(255,246,210,.95) 0%,rgba(255,221,144,.64) 17%,rgba(255,193,116,.3) 37%,rgba(255,174,106,.11) 55%,rgba(255,174,106,0) 72%);}
.skya-sun-disc{position:absolute;inset:23%;border-radius:50%;
  background:radial-gradient(circle at 42% 38%,#fffef3 0%,#fff5c6 32%,#ffe08a 62%,#ffc25d 88%,#ffb250 100%);
  box-shadow:0 0 24px 8px rgba(255,235,170,.82),0 0 72px 26px rgba(255,192,102,.42);
  animation:skya-breathe 6s ease-in-out infinite;}
.skya-sun-ring{position:absolute;inset:-7%;border-radius:50%;border:1.5px solid rgba(255,246,210,.28);
  box-shadow:0 0 46px rgba(255,228,154,.26);}
.skya-wisp{position:absolute;z-index:2;height:clamp(7px,calc(var(--skya-u) * 1.3),14px);border-radius:999px;opacity:.55;
  background:linear-gradient(90deg,rgba(255,248,234,0),rgba(255,248,234,.5) 32%,rgba(255,234,206,.4) 68%,rgba(255,234,206,0));
  filter:blur(1px);pointer-events:none;animation:skya-wisp-sway 9s ease-in-out infinite alternate;}
.skya-wisp--1{left:6%;top:11%;width:25%;}
.skya-wisp--2{left:34%;top:19%;width:17%;opacity:.38;animation-delay:-3s;}
.skya-wisp--3{left:62%;top:8%;width:22%;opacity:.34;animation-delay:-5.5s;}

/* ---------- облака ---------- */
.skya-defs{position:absolute;width:0;height:0;overflow:hidden;pointer-events:none;}
.skya-clouds{position:absolute;inset:0;overflow:hidden;pointer-events:none;}
.skya-clouds--far{z-index:2;}
.skya-clouds--mid{z-index:4;}
.skya-clouds--front{z-index:6;}
.skya-cloud{position:absolute;left:0;top:var(--sy,20%);display:block;height:auto;
  width:clamp(120px,var(--cw,calc(var(--skya-u) * 30)),820px);opacity:var(--op,.7);
  will-change:transform;animation:skya-drift var(--dur,80s) linear var(--delay,0s) infinite;}

/* ---------- птицы ---------- */
.skya-birds{position:absolute;z-index:4;color:#2f4064;pointer-events:none;will-change:transform;
  animation:skya-glide 15s ease-in-out infinite alternate;}
.skya-birds svg{display:block;width:100%;height:auto;overflow:visible;}
.skya-birds--a{left:73%;top:26%;width:clamp(112px,calc(var(--skya-u) * 17),200px);opacity:.82;}
.skya-birds--b{left:8%;top:28%;width:clamp(82px,calc(var(--skya-u) * 11.5),140px);opacity:.58;animation-delay:-6s;}
.skya-bird{transform-box:fill-box;transform-origin:50% 46%;animation:skya-flap .9s ease-in-out infinite alternate;}
@media (max-aspect-ratio:4/5){
  .skya-birds--a{left:56%;top:17%;}
}

/* ---------- золотые искры у солнца ---------- */
.skya-motes{position:absolute;inset:0;z-index:4;pointer-events:none;}
.skya-mote{position:absolute;width:clamp(5px,calc(var(--skya-u) * .62),9px);aspect-ratio:1;border-radius:50%;opacity:.65;
  background:radial-gradient(circle,#fffce8 0%,#ffe39a 42%,rgba(255,214,120,0) 72%);
  box-shadow:0 0 10px 2px rgba(255,222,140,.45);
  animation:skya-mote var(--md,8s) ease-in-out var(--mdelay,0s) infinite;}
.skya-mote:nth-child(1){left:61%;top:29%;--md:7.5s;--mdelay:-1.2s;}
.skya-mote:nth-child(2){left:77%;top:35%;--md:9s;--mdelay:-3.4s;width:clamp(4px,calc(var(--skya-u) * .48),7px);}
.skya-mote:nth-child(3){left:67%;top:58%;--md:8.4s;--mdelay:-5.1s;}
.skya-mote:nth-child(4){left:84%;top:52%;--md:6.8s;--mdelay:-2.3s;width:clamp(4px,calc(var(--skya-u) * .52),8px);}
.skya-mote:nth-child(5){left:49%;top:40%;--md:10s;--mdelay:-4.2s;}
.skya-mote:nth-child(6){left:29%;top:48%;--md:9.2s;--mdelay:-6.3s;width:clamp(4px,calc(var(--skya-u) * .46),7px);}
.skya-mote:nth-child(7){left:90%;top:64%;--md:8.6s;--mdelay:-1.6s;}
.skya-mote:nth-child(8){left:40%;top:57%;--md:7.8s;--mdelay:-3.8s;width:clamp(4px,calc(var(--skya-u) * .5),8px);}

/* ---------- мир: острова и Цитадель ---------- */
.skya-world{position:absolute;left:0;bottom:0;width:100%;height:100%;z-index:3;display:block;pointer-events:none;}
.skya-mill{transform-origin:0 0;animation:skya-spin 9s linear infinite;}
.skya-waterline{animation:skya-water 1.15s linear infinite;}

/* ---------- дирижабль ---------- */
.skya-ship{position:absolute;left:0;top:37%;z-index:5;pointer-events:none;will-change:transform;
  width:min(clamp(270px,calc(var(--skya-vw) * 46),660px),calc(var(--skya-vh) * 76));
  animation:skya-fly 3.8s linear -0.95s infinite;}
.skya-ship-bob{display:block;width:100%;transform-origin:50% 52%;will-change:transform;
  animation:skya-bob 2.8s ease-in-out infinite;}
.skya-craft{display:block;width:100%;height:auto;overflow:visible;}
.skya-blades{transform-origin:0 0;animation:skya-spin .55s linear infinite;}
.skya-flag{transform-origin:0 0;animation:skya-flagwave 1.6s ease-in-out infinite;}

/* ---------- виньетка и подпись ---------- */
.skya-vignette{position:absolute;inset:0;z-index:7;pointer-events:none;
  background:
    radial-gradient(120% 92% at 50% 44%,rgba(16,26,52,0) 56%,rgba(18,28,56,.17) 84%,rgba(13,22,46,.36) 100%),
    linear-gradient(180deg,rgba(16,30,64,.16) 0%,rgba(16,30,64,0) 17%,rgba(16,30,64,0) 74%,rgba(74,42,70,.18) 100%);}
.skya-caption{position:absolute;left:0;right:0;z-index:9;pointer-events:none;
  bottom:clamp(16px,calc(var(--skya-vh) * 5),54px);
  display:flex;flex-direction:column;align-items:center;gap:10px;padding:0 14px;
  --skya-vh:1vh;--skya-u:1vmin;}
@supports (width:1cqw){
  .skya-caption{--skya-vh:1cqh;--skya-u:1cqmin;}
}
.sky-airship.skya-full .skya-caption{bottom:calc(clamp(16px,calc(var(--skya-vh) * 5),54px) + env(safe-area-inset-bottom,0px));}
.skya-plate{display:inline-flex;align-items:center;gap:12px;max-width:min(100%,700px);
  padding:11px 24px 11px 12px;border-radius:30px;
  background:linear-gradient(180deg,rgba(45,64,104,.84) 0%,rgba(24,36,65,.92) 100%);
  border:2px solid rgba(255,224,160,.48);
  box-shadow:0 5px 0 rgba(12,19,38,.42),0 16px 38px rgba(18,22,54,.32),inset 0 1px 0 rgba(255,255,255,.18);
  -webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);
  animation:skya-plate-in .7s cubic-bezier(.16,.84,.3,1) both;}
.skya-plate-ico{width:42px;height:42px;flex:none;display:flex;align-items:center;justify-content:center;border-radius:50%;
  background:radial-gradient(circle at 35% 28%,#fff4c0 0%,#ffd15d 55%,#e8a02c 100%);
  border:2.5px solid #26324f;box-shadow:0 3px 0 rgba(11,18,36,.35),inset 0 1px 0 rgba(255,255,255,.55);}
.skya-plate-ico svg{display:block;width:28px;height:28px;}
.skya-txt{display:block;min-width:0;font-size:clamp(17px,calc(var(--skya-u) * 2.3),25px);line-height:1.24;
  font-weight:800;letter-spacing:.15px;color:#fff8e8;text-shadow:0 2px 0 rgba(8,15,34,.52);overflow-wrap:anywhere;}
.skya-progress{width:min(46%,170px);height:5px;border-radius:99px;overflow:hidden;
  background:rgba(26,36,66,.44);box-shadow:0 1px 0 rgba(255,255,255,.16),inset 0 1px 2px rgba(8,14,32,.4);
  animation:skya-fade-in .8s ease .2s both;}
.skya-progress i{display:block;width:42%;height:100%;border-radius:inherit;
  background:linear-gradient(90deg,rgba(255,196,76,0) 0%,#ffd36d 30%,#fff6d4 55%,#ffd36d 80%,rgba(255,196,76,0) 100%);
  box-shadow:0 0 10px rgba(255,214,110,.8);animation:skya-progress 1.7s cubic-bezier(.45,.05,.55,.95) infinite;}

/* ---------- зимний акцент события ---------- */
.skya-ny-garland{position:absolute;left:0;right:0;top:0;height:14px;z-index:6;pointer-events:none;opacity:.85;
  background:
    radial-gradient(circle at 6px 6px,#ffd257 0 2.2px,rgba(255,210,87,0) 2.7px) 0 0/24px 12px repeat-x,
    radial-gradient(circle at 18px 6px,#7fd8ff 0 2px,rgba(127,216,255,0) 2.5px) 0 0/24px 12px repeat-x;}
.skya-ny-snow{position:absolute;inset:0;z-index:6;pointer-events:none;overflow:hidden;}
.skya-ny-snow i{position:absolute;top:-14px;width:clamp(4px,calc(var(--skya-u) * .5),7px);aspect-ratio:1;border-radius:50%;
  background:rgba(255,255,255,.86);box-shadow:0 0 6px rgba(255,255,255,.45);
  animation:skya-ny-fall var(--nd,8s) linear var(--ndl,0s) infinite;}
.skya-ny-snow i:nth-child(1){left:6%;--nd:7.5s;--ndl:-.4s;--ndx:18px;}
.skya-ny-snow i:nth-child(2){left:18%;--nd:9.5s;--ndl:-3.2s;--ndx:-14px;}
.skya-ny-snow i:nth-child(3){left:31%;--nd:8.2s;--ndl:-5.4s;--ndx:22px;}
.skya-ny-snow i:nth-child(4){left:44%;--nd:10s;--ndl:-1.5s;--ndx:-18px;}
.skya-ny-snow i:nth-child(5){left:57%;--nd:8.6s;--ndl:-6.3s;--ndx:12px;}
.skya-ny-snow i:nth-child(6){left:69%;--nd:9.2s;--ndl:-2.7s;--ndx:-22px;}
.skya-ny-snow i:nth-child(7){left:81%;--nd:7.8s;--ndl:-4.2s;--ndx:16px;}
.skya-ny-snow i:nth-child(8){left:92%;--nd:10.5s;--ndl:-.9s;--ndx:-10px;}
.skya-ny-greeting{display:inline-flex;align-items:center;padding:4px 12px;border-radius:999px;
  background:rgba(24,36,65,.74);border:1.5px solid rgba(255,224,160,.55);color:#ffe9a8;
  font-size:clamp(13px,calc(var(--skya-u) * 1.9),17px);font-weight:900;line-height:1.15;letter-spacing:.2px;
  text-shadow:0 2px 0 rgba(8,15,34,.5);pointer-events:none;animation:skya-fade-in .8s ease .15s both;}

/* ---------- ключевые кадры ---------- */
@keyframes skya-fade-in{from{opacity:0;}to{opacity:1;}}
@keyframes skya-rays{from{transform:translate(-50%,-50%) rotate(0deg);}to{transform:translate(-50%,-50%) rotate(360deg);}}
@keyframes skya-breathe{0%,100%{transform:scale(1);opacity:1;}50%{transform:scale(1.035);opacity:.94;}}
@keyframes skya-wisp-sway{from{transform:translateX(-1.5%);}to{transform:translateX(1.5%);}}
@keyframes skya-drift{
  0%{transform:translate3d(calc(var(--skya-vw) * 102),0,0);}
  100%{transform:translate3d(calc(var(--skya-vw) * -104 - 100%),0,0);}
}
@keyframes skya-glide{
  from{transform:translate3d(0,0,0);}
  to{transform:translate3d(calc(var(--skya-vw) * -3.5),calc(var(--skya-vh) * -1.5),0);}
}
@keyframes skya-flap{from{transform:scaleY(1);}to{transform:scaleY(.42);}}
@keyframes skya-mote{
  0%{opacity:0;transform:translate3d(0,14px,0) scale(.55);}
  38%{opacity:.85;}
  100%{opacity:0;transform:translate3d(calc(var(--skya-vw) * 1.4),-30px,0) scale(1.1);}
}
@keyframes skya-fly{
  0%{transform:translate3d(calc(-100% - var(--skya-vw) * 4),-50%,0) rotate(-1.2deg);}
  50%{transform:translate3d(calc(var(--skya-vw) * 50 - 50%),-50%,0) rotate(.4deg);}
  100%{transform:translate3d(calc(var(--skya-vw) * 104),-50%,0) rotate(1.2deg);}
}
@keyframes skya-bob{
  0%,100%{transform:translate3d(0,1.2%,0) rotate(-.9deg);}
  50%{transform:translate3d(0,-1.8%,0) rotate(.9deg);}
}
@keyframes skya-spin{from{transform:rotate(0deg);}to{transform:rotate(360deg);}}
@keyframes skya-flagwave{
  0%,100%{transform:rotate(-1.6deg) skewY(-1.2deg) scaleX(.99);}
  50%{transform:rotate(1.2deg) skewY(1.6deg) scaleX(1.02);}
}
@keyframes skya-water{from{stroke-dashoffset:0;}to{stroke-dashoffset:-52;}}
@keyframes skya-plate-in{from{opacity:0;transform:translateY(16px) scale(.96);}to{opacity:1;transform:translateY(0) scale(1);}}
@keyframes skya-progress{0%{transform:translateX(-112%);}100%{transform:translateX(252%);}}
@keyframes skya-ny-fall{0%{transform:translate3d(0,-10px,0);opacity:0;}12%{opacity:.85;}100%{transform:translate3d(var(--ndx,12px),calc(var(--skya-vh) * 108),0);opacity:0;}}

/* ---------- компактные экраны ---------- */
@media (max-width:520px){
  .skya-plate{padding:10px 18px 10px 10px;gap:10px;border-radius:26px;}
  .skya-plate-ico{width:36px;height:36px;}
  .skya-plate-ico svg{width:24px;height:24px;}
}
@media (max-height:480px){
  .skya-caption{gap:6px;bottom:calc(9px + env(safe-area-inset-bottom,0px));}
  .skya-plate{padding:6px 16px 6px 8px;gap:9px;border-radius:24px;}
  .skya-plate-ico{width:30px;height:30px;}
  .skya-plate-ico svg{width:20px;height:20px;}
  .skya-txt{font-size:15px;}
  .skya-progress{height:4px;}
  .skya-ship{top:35%;}
}

/* ---------- уменьшенная анимация ---------- */
@media (prefers-reduced-motion:reduce){
  .sky-airship.skya-full{animation:none;}
  .sky-airship .skya-sun-rays,
  .sky-airship .skya-sun-disc,
  .sky-airship .skya-wisp,
  .sky-airship .skya-cloud,
  .sky-airship .skya-birds,
  .sky-airship .skya-bird,
  .sky-airship .skya-mote,
  .sky-airship .skya-ship,
  .sky-airship .skya-ship-bob,
  .sky-airship .skya-blades,
  .sky-airship .skya-flag,
  .sky-airship .skya-mill,
  .sky-airship .skya-waterline,
  .sky-airship .skya-plate,
  .sky-airship .skya-progress,
  .sky-airship .skya-progress i{animation:none !important;}
  .sky-airship .skya-ship{left:50%;top:37%;transform:translate3d(-50%,-50%,0) !important;}
  .sky-airship .skya-cloud{left:var(--sx,8%) !important;transform:none !important;}
  .sky-airship .skya-birds{transform:none !important;}
  .sky-airship .skya-mote{opacity:.5;transform:none;}
  .sky-airship .skya-plate{opacity:1;transform:none;}
  .sky-airship .skya-progress{opacity:1;}
  .sky-airship .skya-progress i{width:55%;transform:none;}
  .sky-airship .skya-ny-snow i{animation:none !important;display:none;}
  .sky-airship .skya-ny-greeting{animation:none !important;}
}
`;

  function ensureStyle() {
    if (typeof document === 'undefined') return;
    if (document.getElementById(STYLE_ID)) return;
    var UI = window.Sky && window.Sky.UI;
    if (UI && typeof UI._style === 'function') {
      try { UI._style('airship', CSS); } catch (e) { /* ниже свой тег */ }
      if (document.getElementById(STYLE_ID)) return;
    }
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  }

  /* ================================================================
     Мелкие SVG-помощники для островов
     ================================================================ */
  function roundTree(x, y, s) {
    return '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')">' +
      '<ellipse cx="0" cy="-1" rx="20" ry="5" fill="#2f5a4b" opacity=".28"/>' +
      '<rect x="-4" y="-24" width="8" height="26" rx="3" fill="#5d403c"/>' +
      '<circle cx="-4" cy="-34" r="23" fill="#3f7858"/>' +
      '<circle cx="9" cy="-42" r="16" fill="#6aa65e"/>' +
      '<circle cx="15" cy="-49" r="8" fill="#a8ca6c"/>' +
      '<circle cx="-11" cy="-29" r="11" fill="#4f8a5b"/>' +
      '</g>';
  }

  function pine(x, y, s) {
    return '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')">' +
      '<ellipse cx="0" cy="-1" rx="17" ry="5" fill="#2f5a4b" opacity=".28"/>' +
      '<rect x="-4" y="-14" width="8" height="16" rx="2" fill="#5d403c"/>' +
      '<path d="M 0 -62 L -17 -36 L 17 -36 Z" fill="#3f7457"/>' +
      '<path d="M 0 -62 L 0 -36 L 17 -36 Z" fill="#70a664"/>' +
      '<path d="M 0 -48 L -23 -16 L 23 -16 Z" fill="#487f5b"/>' +
      '<path d="M 0 -48 L 0 -16 L 23 -16 Z" fill="#8ebc68"/>' +
      '<path d="M 0 -34 L -28 -4 L 28 -4 Z" fill="#508b5e"/>' +
      '<path d="M 0 -34 L 0 -4 L 28 -4 Z" fill="#a3ca72"/>' +
      '</g>';
  }

  function windmillSail(deg) {
    return '<g transform="rotate(' + deg + ')">' +
      '<line x1="0" y1="0" x2="0" y2="-27" stroke="#2c3557" stroke-width="4" stroke-linecap="round"/>' +
      '<path d="M 1.5 -8 L 10 -10 L 10 -24 L 1.5 -22 Z" fill="#fff1d3" stroke="#2c3557" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="M 3 -14 L 9 -15 M 3 -19 L 9 -20" stroke="#2c3557" stroke-width="1.4" opacity=".6"/>' +
      '</g>';
  }

  /* ================================================================
     Облака (defs + экземпляры)
     ================================================================ */
  function cloudDefs(p) {
    /* Силуэты облаков — один замкнутый path (без стыков между кругами),
       блики и тень — отдельными мягкими мазками внутри. */
    return `
<svg class="skya-defs" width="0" height="0" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="${p}cgA" x1="0" y1="10" x2="0" y2="164" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#fffbf3"/><stop offset=".34" stop-color="#ffeedb"/>
      <stop offset=".66" stop-color="#ffd4b1"/><stop offset=".88" stop-color="#f5b79b"/><stop offset="1" stop-color="#e6a095"/>
    </linearGradient>
    <linearGradient id="${p}cgB" x1="0" y1="8" x2="0" y2="174" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#fffbf3"/><stop offset=".36" stop-color="#ffecd6"/>
      <stop offset=".68" stop-color="#ffd0aa"/><stop offset=".9" stop-color="#f3b297"/><stop offset="1" stop-color="#e39d94"/>
    </linearGradient>
    <linearGradient id="${p}cgC" x1="0" y1="10" x2="0" y2="106" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#fffbf3"/><stop offset=".38" stop-color="#ffedda"/>
      <stop offset=".74" stop-color="#ffd3af"/><stop offset="1" stop-color="#eeae9c"/>
    </linearGradient>

    <symbol id="${p}c1" viewBox="0 0 340 180">
      <path d="M 48 164 C 24 164 10 150 10 133 C 10 117 22 106 38 106 C 44 86 60 72 82 72 C 94 72 104 78 108 88 C 116 62 136 44 160 44 C 174 44 186 50 194 62 C 204 34 228 14 256 14 C 284 14 306 32 310 60 C 322 56 334 74 334 100 C 334 136 312 164 280 164 Z" fill="url(#${p}cgA)"/>
      <ellipse cx="250" cy="40" rx="36" ry="10" fill="#fffdf6" opacity=".5" transform="rotate(-7 250 40)"/>
      <ellipse cx="154" cy="63" rx="22" ry="7" fill="#fffdf6" opacity=".32" transform="rotate(-8 154 63)"/>
      <ellipse cx="78" cy="87" rx="17" ry="6" fill="#fffdf6" opacity=".24" transform="rotate(-6 78 87)"/>
      <path d="M 38 148 C 100 161 236 163 310 142" fill="none" stroke="#e6a291" stroke-width="9" stroke-linecap="round" opacity=".34"/>
      <path d="M 46 157 C 112 167 228 167 292 154" fill="none" stroke="#fff4df" stroke-width="4" stroke-linecap="round" opacity=".3"/>
    </symbol>

    <symbol id="${p}c2" viewBox="0 0 480 190">
      <path d="M 52 174 C 26 174 12 158 12 141 C 12 124 25 111 43 112 C 50 91 68 77 91 77 C 102 77 112 81 118 90 C 126 62 150 44 177 44 C 192 44 204 50 212 61 C 224 30 252 10 284 10 C 316 10 342 30 346 60 C 354 46 368 38 382 40 C 398 42 412 58 420 82 C 436 80 452 92 458 108 C 464 124 460 144 446 156 C 438 166 426 172 414 174 Z" fill="url(#${p}cgB)"/>
      <ellipse cx="278" cy="38" rx="42" ry="11" fill="#fffdf6" opacity=".5" transform="rotate(-7 278 38)"/>
      <ellipse cx="382" cy="60" rx="24" ry="8" fill="#fffdf6" opacity=".32" transform="rotate(-4 382 60)"/>
      <ellipse cx="170" cy="64" rx="24" ry="8" fill="#fffdf6" opacity=".28" transform="rotate(-8 170 64)"/>
      <ellipse cx="88" cy="95" rx="18" ry="6" fill="#fffdf6" opacity=".22" transform="rotate(-6 88 95)"/>
      <path d="M 42 157 C 120 171 360 173 444 147" fill="none" stroke="#e6a291" stroke-width="10" stroke-linecap="round" opacity=".34"/>
      <path d="M 52 166 C 132 177 344 177 414 163" fill="none" stroke="#fff4df" stroke-width="4" stroke-linecap="round" opacity=".3"/>
    </symbol>

    <symbol id="${p}c3" viewBox="0 0 220 120">
      <path d="M 32 106 C 17 106 8 95 8 83 C 8 71 17 62 30 63 C 34 48 46 38 62 38 C 69 38 75 41 80 46 C 86 27 103 14 123 14 C 143 14 160 26 164 45 C 170 42 177 43 182 48 C 190 42 200 45 204 54 C 210 64 207 78 198 86 C 192 96 180 103 166 106 Z" fill="url(#${p}cgC)"/>
      <ellipse cx="124" cy="31" rx="25" ry="7" fill="#fffdf6" opacity=".5" transform="rotate(-7 124 31)"/>
      <ellipse cx="58" cy="50" rx="14" ry="5" fill="#fffdf6" opacity=".28" transform="rotate(-4 58 50)"/>
      <path d="M 26 94 C 64 102 140 104 186 92" fill="none" stroke="#e6a291" stroke-width="7" stroke-linecap="round" opacity=".32"/>
    </symbol>
  </defs>
</svg>`;
  }

  var CLOUD_VIEW = { c1: '0 0 340 180', c2: '0 0 480 190', c3: '0 0 220 120' };

  var CLOUD_LAYERS = {
    far: [
      { sym: 'c2', x: 5,  y: 6,  w: 28, op: .64, dur: 130, frac: .40 },
      { sym: 'c1', x: 42, y: 15, w: 19, op: .58, dur: 104, frac: .66 },
      { sym: 'c2', x: 69, y: 23, w: 24, op: .54, dur: 148, frac: .14 },
      { sym: 'c3', x: 23, y: 31, w: 13, op: .58, dur: 92,  frac: .55 },
      { sym: 'c1', x: 84, y: 8,  w: 15, op: .52, dur: 118, frac: .82 },
      { sym: 'c3', x: 55, y: 37, w: 11, op: .52, dur: 86,  frac: .28 }
    ],
    mid: [
      { sym: 'c2', x: -6, y: 53, w: 48, op: .96, dur: 82, frac: .18 },
      { sym: 'c1', x: 60, y: 58, w: 30, op: .93, dur: 72, frac: .58 },
      { sym: 'c2', x: 26, y: 60, w: 36, op: .9,  dur: 96, frac: .42 },
      { sym: 'c3', x: 82, y: 45, w: 18, op: .78, dur: 76, frac: .74 },
      { sym: 'c1', x: 36, y: 43, w: 21, op: .62, dur: 90, frac: .26 }
    ],
    front: [
      { sym: 'c2', x: -14, y: 82, w: 68, op: 1, dur: 98, frac: .20 },
      { sym: 'c2', x: 47,  y: 84, w: 64, op: 1, dur: 86, frac: .64 },
      { sym: 'c1', x: 17,  y: 88, w: 46, op: 1, dur: 76, frac: .42 },
      { sym: 'c3', x: 76,  y: 86, w: 24, op: 1, dur: 70, frac: .72 }
    ]
  };

  function cloudLayer(p, name) {
    var html = CLOUD_LAYERS[name].map(function (c) {
      var style = '--sx:' + c.x + '%;--sy:' + c.y + '%;--op:' + c.op +
        ';--dur:' + c.dur + 's;--delay:' + (-(c.frac * c.dur)).toFixed(2) + 's;--cw:calc(var(--skya-u) * ' + c.w + ');';
      return '<svg class="skya-cloud" style="' + style + '" viewBox="' + CLOUD_VIEW[c.sym] +
        '" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false"><use href="#' + p + c.sym + '"/></svg>';
    }).join('');
    return '<div class="skya-clouds skya-clouds--' + name + '" aria-hidden="true">' + html + '</div>';
  }

  /* ================================================================
     Мир: парящие острова, Цитадель, ветряк, водопад
     ================================================================ */
  function worldSVG(p) {
    return `
<svg class="skya-world" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="${p}-grass" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#5e9a58"/><stop offset=".55" stop-color="#87b962"/><stop offset="1" stop-color="#c9d074"/>
    </linearGradient>
    <linearGradient id="${p}-grassL" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#548f58"/><stop offset=".6" stop-color="#7eb05f"/><stop offset="1" stop-color="#a6c56c"/>
    </linearGradient>
    <linearGradient id="${p}-rim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#5d9758"/><stop offset="1" stop-color="#3b6c58"/>
    </linearGradient>
    <linearGradient id="${p}-rock" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#907191"/><stop offset=".45" stop-color="#645882"/><stop offset="1" stop-color="#3a416d"/>
    </linearGradient>
    <linearGradient id="${p}-water" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff3cd"/><stop offset=".3" stop-color="#c6edf5"/>
      <stop offset=".75" stop-color="#8fd2ef"/><stop offset="1" stop-color="#8fd2ef" stop-opacity=".1"/>
    </linearGradient>
    <linearGradient id="${p}-roofC" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f27c59"/><stop offset="1" stop-color="#ca4b3f"/>
    </linearGradient>
    <linearGradient id="${p}-roofB" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#4d8fb6"/><stop offset="1" stop-color="#2c5a85"/>
    </linearGradient>
    <linearGradient id="${p}-roofG" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffe17c"/><stop offset="1" stop-color="#e6a233"/>
    </linearGradient>
    <linearGradient id="${p}-wall" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f7e8cb"/><stop offset="1" stop-color="#d4b591"/>
    </linearGradient>
    <linearGradient id="${p}-glow" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff8d4"/><stop offset=".6" stop-color="#ffd978"/><stop offset="1" stop-color="#ffbd55"/>
    </linearGradient>
    <radialGradient id="${p}-lamp" cx=".5" cy=".5" r=".5">
      <stop offset="0" stop-color="#fff2bc" stop-opacity=".92"/><stop offset=".5" stop-color="#ffd36a" stop-opacity=".45"/><stop offset="1" stop-color="#ffd36a" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <!-- дальние парящие острова в дымке -->
  <g opacity=".62">
    <path d="M 236 632 C 260 618 300 612 342 618 C 368 622 388 630 400 640 L 380 652 L 360 676 L 338 664 L 312 700 L 292 668 L 268 680 L 252 654 Z" fill="#8b7fa8"/>
    <path d="M 400 640 L 380 652 L 360 676 L 372 650 L 384 640 Z" fill="#d39c96" opacity=".7"/>
    <path d="M 232 634 C 268 614 350 610 402 640 C 368 646 278 648 232 634 Z" fill="#b7b07c"/>
    <rect x="310" y="594" width="12" height="34" fill="#e7c9aa" stroke="#5d537a" stroke-width="2"/>
    <path d="M 306 596 L 316 578 L 326 596 Z" fill="#d9755e" stroke="#5d537a" stroke-width="2" stroke-linejoin="round"/>
    <rect x="332" y="606" width="9" height="22" fill="#d9bfa8" stroke="#5d537a" stroke-width="2"/>
    <path d="M 329 607 L 336 594 L 344 607 Z" fill="#5d77a2" stroke="#5d537a" stroke-width="2" stroke-linejoin="round"/>
  </g>
  <g opacity=".5">
    <path d="M 492 606 C 512 596 544 592 570 598 C 586 602 598 608 604 614 L 590 630 L 574 658 L 558 638 L 540 666 L 524 640 L 506 628 Z" fill="#9a86ab"/>
    <path d="M 484 607 C 512 592 566 590 606 614 C 576 622 516 624 484 607 Z" fill="#c4b883"/>
    <rect x="544" y="574" width="10" height="30" fill="#efd2b1"/>
    <path d="M 539 575 L 549 558 L 559 575 Z" fill="#e08a63"/>
  </g>
  <g opacity=".58">
    <path d="M 1188 646 C 1212 634 1250 628 1288 634 C 1310 638 1326 646 1334 652 L 1318 668 L 1296 698 L 1278 676 L 1256 710 L 1240 678 L 1220 690 L 1204 664 Z" fill="#877ba6"/>
    <path d="M 1184 647 C 1218 628 1290 626 1338 652 C 1300 660 1220 660 1184 647 Z" fill="#b9b17e"/>
    <rect x="1266" y="602" width="12" height="36" fill="#ecd0b0" stroke="#5d537a" stroke-width="2"/>
    <path d="M 1261 604 L 1272 584 L 1283 604 Z" fill="#e08762" stroke="#5d537a" stroke-width="2" stroke-linejoin="round"/>
    <rect x="1290" y="618" width="8" height="20" fill="#dcc2aa"/>
  </g>

  <!-- левый остров: дозорная башня и сосны -->
  <g class="skya-isle skya-isle--left">
    <path d="M 140 776 C 164 790 196 798 232 798 C 270 798 302 790 324 776 L 310 812 L 286 826 L 264 858 L 242 844 L 224 880 L 202 846 L 180 860 L 160 824 L 148 806 Z" fill="url(#${p}-rock)"/>
    <path d="M 324 776 L 310 812 L 286 826 L 264 858 L 280 826 L 304 800 Z" fill="#e4a489" opacity=".45"/>
    <path d="M 140 776 L 148 806 L 160 824 L 180 860 L 190 830 L 160 792 Z" fill="#343761" opacity=".4"/>
    <path d="M 222 838 L 240 846 L 246 862 M 180 834 L 194 826 L 208 832" fill="none" stroke="#2e315a" stroke-width="3.5" stroke-linecap="round" opacity=".25"/>
    <path d="M 136 758 C 158 773 192 782 232 782 C 270 782 308 774 328 758 L 324 776 C 302 790 270 798 232 798 C 192 798 160 790 140 776 Z" fill="url(#${p}-rim)"/>
    <path d="M 178 786 C 175 798 180 808 175 820 M 300 784 C 298 794 303 802 300 814" fill="none" stroke="#4f8a59" stroke-width="5.5" stroke-linecap="round"/>
    <circle cx="175" cy="822" r="4.5" fill="#80b563"/><circle cx="300" cy="816" r="4" fill="#a6ca70"/>
    <path d="M 136 758 C 158 742 190 734 232 734 C 274 734 308 743 328 758 C 308 774 270 782 232 782 C 192 782 158 773 136 758 Z" fill="url(#${p}-grassL)"/>
    <path d="M 149 754 C 170 742 198 738 232 737 C 266 737 296 742 315 753" fill="none" stroke="#fff2c2" stroke-width="3" stroke-linecap="round" opacity=".42"/>
    <!-- водопад с левого острова -->
    <path d="M 222 778 C 218 800 227 824 218 852 C 214 872 218 886 223 902" fill="none" stroke="url(#${p}-water)" stroke-width="11" stroke-linecap="round"/>
    <path class="skya-waterline" d="M 222 780 C 218 800 227 824 218 852 C 214 872 218 886 223 902" fill="none" stroke="#ffffff" stroke-width="3" stroke-linecap="round" stroke-dasharray="8 14" opacity=".85"/>
    <ellipse cx="220" cy="892" rx="26" ry="9" fill="#fff4dc" opacity=".24"/>
    ${pine(176, 762, 0.95)}
    ${pine(203, 757, 1.05)}
    <g>
      <rect x="236" y="712" width="24" height="52" rx="2" fill="url(#${p}-wall)" stroke="#2c3557" stroke-width="3.4"/>
      <path d="M 231 714 L 248 684 L 265 714 Z" fill="url(#${p}-roofB)" stroke="#2c3557" stroke-width="3.6" stroke-linejoin="round"/>
      <rect x="244" y="726" width="8" height="12" rx="4" fill="url(#${p}-glow)" stroke="#2c3557" stroke-width="2.4"/>
      <line x1="248" y1="686" x2="248" y2="674" stroke="#2c3557" stroke-width="3" stroke-linecap="round"/>
      <path d="M 248 674 L 262 678 L 248 684 Z" fill="#ffcf57" stroke="#2c3557" stroke-width="2" stroke-linejoin="round"/>
    </g>
    ${roundTree(292, 762, 0.82)}
    ${pine(313, 765, 0.6)}
  </g>

  <!-- правый остров: обсерватория с золотым куполом -->
  <g class="skya-isle skya-isle--right">
    <path d="M 1122 766 C 1150 782 1182 792 1224 792 C 1264 792 1298 784 1320 768 L 1304 806 L 1278 822 L 1256 852 L 1236 838 L 1214 876 L 1196 842 L 1170 854 L 1148 818 L 1132 802 Z" fill="url(#${p}-rock)"/>
    <path d="M 1320 768 L 1304 806 L 1278 822 L 1256 852 L 1272 820 L 1298 794 Z" fill="#f2b08e" opacity=".7"/>
    <path d="M 1256 852 L 1236 838 L 1214 876 L 1238 850 L 1250 836 Z" fill="#ffd0a8" opacity=".4"/>
    <path d="M 1122 766 L 1132 802 L 1148 818 L 1170 854 L 1180 822 L 1150 786 Z" fill="#343761" opacity=".42"/>
    <path d="M 1188 826 L 1208 816 L 1222 824 M 1262 812 L 1278 804" fill="none" stroke="#2e315a" stroke-width="3.5" stroke-linecap="round" opacity=".25"/>
    <path d="M 1118 748 C 1146 765 1182 774 1224 774 C 1264 774 1302 766 1324 748 L 1320 768 C 1298 784 1264 792 1224 792 C 1182 792 1150 782 1122 766 Z" fill="url(#${p}-rim)"/>
    <path d="M 1154 782 C 1151 794 1156 804 1151 816 M 1286 786 C 1283 796 1288 804 1284 814" fill="none" stroke="#4f8a59" stroke-width="5.5" stroke-linecap="round"/>
    <circle cx="1151" cy="818" r="4.5" fill="#80b563"/><circle cx="1284" cy="816" r="4" fill="#a6ca70"/>
    <path d="M 1118 748 C 1146 730 1182 722 1224 722 C 1266 722 1302 731 1324 748 C 1302 766 1264 774 1224 774 C 1182 774 1146 765 1118 748 Z" fill="url(#${p}-grass)"/>
    <path d="M 1133 744 C 1158 731 1188 727 1224 727 C 1260 727 1292 732 1312 744" fill="none" stroke="#fff2c2" stroke-width="3" stroke-linecap="round" opacity=".46"/>
    ${pine(1166, 760, 0.88)}
    ${pine(1187, 755, 0.66)}
    <circle cx="1222" cy="692" r="42" fill="url(#${p}-lamp)" opacity=".85"/>
    <g>
      <rect x="1206" y="690" width="32" height="58" rx="2" fill="url(#${p}-wall)" stroke="#2c3557" stroke-width="3.6"/>
      <rect x="1218" y="706" width="8" height="15" rx="4" fill="url(#${p}-glow)" stroke="#2c3557" stroke-width="2.4"/>
      <rect x="1219" y="728" width="6" height="9" rx="3" fill="url(#${p}-glow)" stroke="#2c3557" stroke-width="2"/>
      <path d="M 1198 692 A 24 24 0 0 1 1246 692 Z" fill="url(#${p}-roofG)" stroke="#2c3557" stroke-width="4" stroke-linejoin="round"/>
      <path d="M 1198 692 L 1246 692" stroke="#2c3557" stroke-width="4" stroke-linecap="round"/>
      <path d="M 1205 684 A 20 20 0 0 1 1222 673" fill="none" stroke="#fff6d0" stroke-width="3" stroke-linecap="round" opacity=".6"/>
      <line x1="1222" y1="670" x2="1222" y2="656" stroke="#2c3557" stroke-width="3.4" stroke-linecap="round"/>
      <circle cx="1222" cy="652" r="14" fill="url(#${p}-lamp)"/>
      <circle cx="1222" cy="652" r="6" fill="#fff3c0" stroke="#2c3557" stroke-width="3"/>
    </g>
    ${roundTree(1284, 760, 0.86)}
    ${pine(1308, 766, 0.6)}
  </g>

  <!-- центральный остров: Цитадель, ветряк и водопад -->
  <g class="skya-isle skya-isle--main">
    <path d="M 566 764 C 600 784 654 796 720 798 C 788 798 844 788 878 766 L 858 804 L 824 820 L 800 850 L 772 840 L 748 884 L 720 862 L 694 884 L 668 842 L 640 856 L 612 820 L 588 806 Z" fill="url(#${p}-rock)"/>
    <path d="M 878 766 L 858 804 L 824 820 L 800 850 L 812 820 L 846 794 Z" fill="#e4a489" opacity=".6"/>
    <path d="M 800 850 L 772 840 L 748 884 L 772 858 L 792 842 Z" fill="#ffd0a8" opacity=".35"/>
    <path d="M 566 764 L 588 806 L 612 820 L 640 856 L 652 822 L 602 788 Z" fill="#343761" opacity=".5"/>
    <path d="M 668 842 L 694 884 L 720 862 L 706 828 L 680 816 Z" fill="#2e315a" opacity=".36"/>
    <path d="M 614 794 L 652 814 L 674 836 M 796 786 L 832 793 L 854 787 M 760 816 L 784 826 L 798 818" fill="none" stroke="#2e315a" stroke-width="4" stroke-linecap="round" opacity=".28"/>
    <path d="M 562 742 C 596 764 652 776 720 776 C 788 776 848 766 882 744 L 878 766 C 844 788 788 798 720 798 C 652 798 598 786 566 764 Z" fill="url(#${p}-rim)"/>
    <path d="M 600 784 C 596 798 602 808 596 820 M 660 794 C 657 806 662 816 658 826 M 842 782 C 840 794 846 802 842 814" fill="none" stroke="#4f8a59" stroke-width="6" stroke-linecap="round"/>
    <circle cx="596" cy="822" r="5" fill="#80b563"/><circle cx="658" cy="828" r="4.5" fill="#8dbd68"/><circle cx="842" cy="816" r="4" fill="#a6ca70"/>
    <path d="M 562 742 C 596 723 654 714 720 714 C 786 714 848 724 882 744 C 848 766 788 776 720 776 C 652 776 596 764 562 742 Z" fill="url(#${p}-grass)"/>
    <path d="M 578 738 C 612 722 664 717 720 717 C 776 717 832 724 866 741" fill="none" stroke="#fff2c2" stroke-width="3.5" stroke-linecap="round" opacity=".5"/>
    <ellipse cx="888" cy="748" rx="56" ry="14" fill="#ffe6a0" opacity=".2"/>
    <path d="M 704 723 C 714 731 738 733 756 742" fill="none" stroke="#e4d28f" stroke-width="9" stroke-linecap="round" opacity=".55"/>

    ${roundTree(606, 746, 0.95)}
    ${roundTree(630, 742, 0.72)}

    <!-- ветряк -->
    <g>
      <path d="M 662 744 L 667 705 L 681 705 L 686 744 Z" fill="url(#${p}-wall)" stroke="#2c3557" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M 664 707 L 674 692 L 684 707 Z" fill="url(#${p}-roofC)" stroke="#2c3557" stroke-width="3.2" stroke-linejoin="round"/>
      <rect x="670" y="724" width="7" height="12" rx="3" fill="url(#${p}-glow)" stroke="#2c3557" stroke-width="2.2"/>
      <g transform="translate(674 702)">
        <g class="skya-mill">${windmillSail(0)}${windmillSail(90)}${windmillSail(180)}${windmillSail(270)}</g>
        <circle r="4.5" fill="#ffd15b" stroke="#2c3557" stroke-width="2.5"/>
      </g>
    </g>

    <!-- Цитадель -->
    <circle cx="762" cy="712" r="40" fill="url(#${p}-lamp)" opacity=".75"/>
    <rect x="704" y="738" width="116" height="8" rx="4" fill="#d9c19d" stroke="#2c3557" stroke-width="3"/>
    <rect x="714" y="697" width="24" height="47" rx="2" fill="url(#${p}-wall)" stroke="#2c3557" stroke-width="3.5"/>
    <path d="M 710 700 L 726 675 L 742 700 Z" fill="url(#${p}-roofB)" stroke="#2c3557" stroke-width="3.5" stroke-linejoin="round"/>
    <rect x="722" y="709" width="8" height="12" rx="4" fill="url(#${p}-glow)" stroke="#2c3557" stroke-width="2.4"/>
    <rect x="786" y="697" width="24" height="47" rx="2" fill="url(#${p}-wall)" stroke="#2c3557" stroke-width="3.5"/>
    <path d="M 782 700 L 798 675 L 814 700 Z" fill="url(#${p}-roofB)" stroke="#2c3557" stroke-width="3.5" stroke-linejoin="round"/>
    <rect x="794" y="709" width="8" height="12" rx="4" fill="url(#${p}-glow)" stroke="#2c3557" stroke-width="2.4"/>
    <rect x="741" y="679" width="42" height="65" rx="2" fill="url(#${p}-wall)" stroke="#2c3557" stroke-width="4"/>
    <path d="M 772 683 L 780 683 L 780 740 L 772 740 Z" fill="#d6b894" opacity=".55"/>
    <path d="M 732 683 L 762 644 L 792 683 Z" fill="url(#${p}-roofC)" stroke="#2c3557" stroke-width="4.5" stroke-linejoin="round"/>
    <path d="M 736 681 L 762 649 L 788 681" fill="none" stroke="#ffd570" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/>
    <line x1="762" y1="648" x2="762" y2="626" stroke="#2c3557" stroke-width="3.4" stroke-linecap="round"/>
    <path d="M 762 626 L 783 632 L 762 641 Z" fill="#ffcf57" stroke="#2c3557" stroke-width="2.6" stroke-linejoin="round"/>
    <path d="M 753 712 Q 762 698 771 712 L 771 727 L 753 727 Z" fill="url(#${p}-glow)" stroke="#2c3557" stroke-width="3.2" stroke-linejoin="round"/>
    <line x1="762" y1="702" x2="762" y2="726" stroke="#2c3557" stroke-width="2.2" opacity=".55"/>
    <circle cx="762" cy="688" r="4" fill="#ffd15b" stroke="#2c3557" stroke-width="2"/>

    ${pine(838, 744, 0.9)}
    ${pine(862, 748, 0.66)}

    <!-- кустики у кромки -->
    <g fill="#4f8a5b">
      <circle cx="580" cy="744" r="8"/><circle cx="590" cy="748" r="6"/>
      <circle cx="874" cy="744" r="7"/>
    </g>
    <g fill="#8ebd68">
      <circle cx="584" cy="740" r="4"/><circle cx="876" cy="740" r="3.5"/>
    </g>
  </g>
</svg>`;
  }

  /* ================================================================
     Дирижабль (viewBox 700x470)
     ================================================================ */
  var HULL_PATH = 'M 78 190 C 102 126 210 82 344 82 C 478 82 600 122 614 190 C 600 258 478 298 344 298 C 210 298 102 254 78 190 Z';

  function shipSVG(p) {
    var hull = HULL_PATH;
    var ports = [287, 315, 343, 371, 399].map(function (cx) {
      return '<g><circle cx="' + cx + '" cy="256" r="10.5" fill="#f3bc50" stroke="#25314f" stroke-width="4"/>' +
        '<circle cx="' + cx + '" cy="256" r="6.2" fill="url(#' + p + '-port)"/>' +
        '<circle cx="' + (cx - 2) + '" cy="254" r="1.7" fill="#fffdf2" opacity=".8"/></g>';
    }).join('');

    var blade = '<g><path d="M 0 -7 C 9 -16 14 -34 8 -50 C 4 -58 -4 -58 -8 -50 C -14 -34 -9 -16 0 -7 Z" fill="#f8ead0" stroke="#25314f" stroke-width="5" stroke-linejoin="round"/>' +
      '<path d="M -7 -41 C -2 -44 3 -44 8 -41 L 7 -50 C 4 -55 -4 -55 -7 -50 Z" fill="#dd5843"/></g>';

    return `
<svg class="skya-craft" viewBox="0 0 700 470" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="${p}-hull" x1="0" y1="82" x2="0" y2="298" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#fffbf0"/><stop offset=".3" stop-color="#fceccb"/>
      <stop offset=".62" stop-color="#f3d6a6"/><stop offset=".86" stop-color="#dcb17f"/><stop offset="1" stop-color="#c69263"/>
    </linearGradient>
    <linearGradient id="${p}-hullShade" x1="0" y1="190" x2="0" y2="300" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#8f584c" stop-opacity="0"/><stop offset=".7" stop-color="#8f584c" stop-opacity="0"/>
      <stop offset="1" stop-color="#7a4c59" stop-opacity=".36"/>
    </linearGradient>
    <linearGradient id="${p}-fin" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f27a5b"/><stop offset="1" stop-color="#cb493e"/>
    </linearGradient>
    <linearGradient id="${p}-finLow" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#dd5c45"/><stop offset="1" stop-color="#a93b3b"/>
    </linearGradient>
    <linearGradient id="${p}-wood" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#d28c4c"/><stop offset=".55" stop-color="#a96132"/><stop offset="1" stop-color="#7c4528"/>
    </linearGradient>
    <linearGradient id="${p}-roof" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#4596ae"/><stop offset="1" stop-color="#255675"/>
    </linearGradient>
    <linearGradient id="${p}-win" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff8d6"/><stop offset=".55" stop-color="#ffd978"/><stop offset="1" stop-color="#ffb54e"/>
    </linearGradient>
    <linearGradient id="${p}-port" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fff6d8"/><stop offset=".55" stop-color="#ffd276"/><stop offset="1" stop-color="#f09a3e"/>
    </linearGradient>
    <linearGradient id="${p}-metal" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#36476c"/><stop offset=".5" stop-color="#6278a3"/><stop offset="1" stop-color="#2d3b5f"/>
    </linearGradient>
    <linearGradient id="${p}-flag" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f37b5b"/><stop offset="1" stop-color="#ca463c"/>
    </linearGradient>
    <clipPath id="${p}-hullClip"><path d="${hull}"/></clipPath>
  </defs>

  <!-- хвостовые плавники (позади оболочки) -->
  <path d="M 224 130 C 186 88 132 54 56 42 C 70 70 82 100 94 152 C 122 160 166 154 224 130 Z" fill="url(#${p}-fin)" stroke="#25314f" stroke-width="7" stroke-linejoin="round"/>
  <path d="M 200 122 C 172 102 142 86 106 76" fill="none" stroke="#f9e5bd" stroke-width="10" stroke-linecap="round"/>
  <path d="M 214 128 C 188 111 160 97 126 87" fill="none" stroke="#f3bc50" stroke-width="3.6" stroke-linecap="round" opacity=".9"/>
  <path d="M 224 250 C 186 292 132 326 56 338 C 70 310 82 280 94 228 C 122 220 166 226 224 250 Z" fill="url(#${p}-finLow)" stroke="#25314f" stroke-width="7" stroke-linejoin="round"/>
  <path d="M 200 258 C 172 278 142 294 106 304" fill="none" stroke="#f9e5bd" stroke-width="10" stroke-linecap="round"/>
  <path d="M 214 252 C 188 269 160 283 126 293" fill="none" stroke="#f3bc50" stroke-width="3.6" stroke-linecap="round" opacity=".9"/>

  <!-- оболочка -->
  <path d="${hull}" fill="url(#${p}-hull)"/>
  <g clip-path="url(#${p}-hullClip)">
    <!-- полосы -->
    <ellipse cx="220" cy="190" rx="23" ry="150" fill="#f3bc50"/>
    <ellipse cx="220" cy="190" rx="15" ry="150" fill="#dc5843"/>
    <ellipse cx="466" cy="190" rx="23" ry="150" fill="#f3bc50"/>
    <ellipse cx="466" cy="190" rx="15" ry="150" fill="#dc5843"/>
    <ellipse cx="556" cy="190" rx="9" ry="135" fill="#f3bc50"/>
    <ellipse cx="556" cy="190" rx="5" ry="135" fill="#dc5843"/>
    <ellipse cx="130" cy="190" rx="10" ry="135" fill="#f3bc50"/>
    <ellipse cx="130" cy="190" rx="5.5" ry="135" fill="#dc5843"/>
    <ellipse cx="220" cy="190" rx="19" ry="150" fill="none" stroke="#ffe6ae" stroke-width="1.6" stroke-dasharray="2 10" stroke-linecap="round" opacity=".9"/>
    <ellipse cx="466" cy="190" rx="19" ry="150" fill="none" stroke="#ffe6ae" stroke-width="1.6" stroke-dasharray="2 10" stroke-linecap="round" opacity=".9"/>

    <!-- герб-роза ветров -->
    <circle cx="343" cy="190" r="47" fill="#f3bc50" stroke="#25314f" stroke-width="6"/>
    <circle cx="343" cy="190" r="36" fill="#2c4a78"/>
    <circle cx="343" cy="190" r="36" fill="none" stroke="#ffd978" stroke-width="2.5" opacity=".7"/>
    <path d="M 343 156 L 350 182 L 377 190 L 350 198 L 343 226 L 336 198 L 309 190 L 336 182 Z" fill="#ffe7a3"/>
    <path d="M 343 171 L 351 182 L 362 190 L 351 198 L 343 209 L 335 198 L 324 190 L 335 182 Z" fill="#ffc957" stroke="#25314f" stroke-width="2.5" stroke-linejoin="round"/>
    <circle cx="343" cy="190" r="6" fill="#fff6d6" stroke="#25314f" stroke-width="2.5"/>

    <!-- иллюминаторы -->
    ${ports}

    <!-- нижняя тень и верхний блик -->
    <path d="${hull}" fill="url(#${p}-hullShade)"/>
    <path d="M 142 143 C 206 106 322 97 448 108 C 518 114 566 130 590 152" fill="none" stroke="#fffdf6" stroke-width="12" stroke-linecap="round" opacity=".5"/>
    <path d="M 512 122 C 548 128 576 142 594 158" fill="none" stroke="#fffdf6" stroke-width="6" stroke-linecap="round" opacity=".4"/>
    <path d="M 594 214 C 580 246 520 274 448 286" fill="none" stroke="#ffe1a8" stroke-width="9" stroke-linecap="round" opacity=".22"/>
  </g>
  <path d="${hull}" fill="none" stroke="#25314f" stroke-width="7.5" stroke-linejoin="round"/>

  <!-- центральный хвостовой плавник -->
  <path d="M 190 190 C 146 177 92 176 34 190 C 92 204 146 203 190 190 Z" fill="#b8433d" stroke="#25314f" stroke-width="7" stroke-linejoin="round"/>
  <path d="M 164 190 C 130 183 92 182 58 188" fill="none" stroke="#f8e3b8" stroke-width="6" stroke-linecap="round"/>
  <path d="M 164 190 C 130 197 92 198 58 192" fill="none" stroke="#f3bc50" stroke-width="4" stroke-linecap="round"/>

  <!-- мачта и флаг -->
  <path d="M 536 116 L 560 44" fill="none" stroke="#25314f" stroke-width="9" stroke-linecap="round"/>
  <path d="M 536 116 L 560 44" fill="none" stroke="#f3bc50" stroke-width="4.5" stroke-linecap="round"/>
  <g transform="translate(556 64)">
    <g class="skya-flag">
      <path d="M -1 -14 C -36 -28 -66 2 -104 -12 C -124 -19 -142 -18 -160 -24 L -149 -3 L -162 18 C -136 19 -113 12 -86 22 C -53 34 -24 18 -1 18 Z" fill="url(#${p}-flag)" stroke="#25314f" stroke-width="6" stroke-linejoin="round"/>
      <path d="M -16 4 C -44 0 -68 10 -100 4 C -120 0 -136 0 -152 0" fill="none" stroke="#ffd36e" stroke-width="5" stroke-linecap="round"/>
      <circle cx="-50" cy="2" r="9" fill="#ffe8ad" stroke="#25314f" stroke-width="3"/>
      <circle cx="-50" cy="2" r="3.5" fill="#d95742"/>
    </g>
  </g>
  <circle cx="561" cy="41" r="7.5" fill="#ffd15b" stroke="#25314f" stroke-width="4"/>

  <!-- подвесы гондолы -->
  <g fill="none" stroke-linecap="round">
    <path d="M 266 284 L 286 344" stroke="#25314f" stroke-width="7"/>
    <path d="M 266 284 L 286 344" stroke="#d7a55e" stroke-width="3"/>
    <path d="M 408 284 L 392 344" stroke="#25314f" stroke-width="7"/>
    <path d="M 408 284 L 392 344" stroke="#d7a55e" stroke-width="3"/>
    <path d="M 302 292 L 300 340" stroke="#25314f" stroke-width="4.5"/>
    <path d="M 302 292 L 300 340" stroke="#d7a55e" stroke-width="1.8"/>
    <path d="M 380 292 L 382 340" stroke="#25314f" stroke-width="4.5"/>
    <path d="M 380 292 L 382 340" stroke="#d7a55e" stroke-width="1.8"/>
  </g>
  <circle cx="276" cy="314" r="5" fill="#f3bc50" stroke="#25314f" stroke-width="2.5"/>
  <circle cx="400" cy="314" r="5" fill="#f3bc50" stroke="#25314f" stroke-width="2.5"/>

  <!-- двигатель и винт -->
  <g>
    <path d="M 458 279 L 466 304" fill="none" stroke="#25314f" stroke-width="15" stroke-linecap="round"/>
    <path d="M 458 279 L 466 304" fill="none" stroke="#8b99bc" stroke-width="6" stroke-linecap="round"/>
    <path d="M 440 272 L 452 303" fill="none" stroke="#25314f" stroke-width="8" stroke-linecap="round"/>
    <path d="M 440 272 L 452 303" fill="none" stroke="#6f7ea4" stroke-width="3" stroke-linecap="round"/>
    <rect x="438" y="298" width="72" height="30" rx="15" fill="url(#${p}-metal)" stroke="#25314f" stroke-width="6.5"/>
    <path d="M 454 306 L 470 306 M 452 314 L 466 314 M 454 322 L 470 322" stroke="#25314f" stroke-width="2.4" stroke-linecap="round" opacity=".4"/>
    <rect x="480" y="300" width="10" height="26" rx="4" fill="#f3bc50" stroke="#25314f" stroke-width="4"/>
    <rect x="438" y="298" width="72" height="30" rx="15" fill="none" stroke="#25314f" stroke-width="6.5"/>
    <g transform="translate(512 313)">
      <g class="skya-blades">
        <circle r="55" fill="none" stroke="#fff7e0" stroke-width="2.5" stroke-dasharray="5 14" opacity=".35"/>
        <g transform="rotate(0)">${blade}</g>
        <g transform="rotate(120)">${blade}</g>
        <g transform="rotate(240)">${blade}</g>
      </g>
      <circle r="12" fill="#f3bc50" stroke="#25314f" stroke-width="5"/>
      <circle r="4.5" fill="#fff3c9"/>
    </g>
  </g>

  <!-- гондола -->
  <g>
    <ellipse cx="338" cy="374" rx="66" ry="28" fill="#ffd36a" opacity=".16"/>
    <path d="M 278 346 L 398 346 L 389 388 C 387 397 380 403 370 403 L 306 403 C 296 403 289 397 287 388 Z" fill="url(#${p}-wood)" stroke="#25314f" stroke-width="6.5" stroke-linejoin="round"/>
    <path d="M 286 391 C 310 397 366 397 390 391" fill="none" stroke="#f3bc50" stroke-width="4" stroke-linecap="round"/>
    <path d="M 322 349 L 322 390 M 354 349 L 354 390" stroke="#6f3c22" stroke-width="2.2" opacity=".3"/>
    <g>
      <rect x="294" y="356" width="22" height="28" rx="10" fill="url(#${p}-win)" stroke="#25314f" stroke-width="4"/>
      <line x1="305" y1="357" x2="305" y2="383" stroke="#25314f" stroke-width="2.2" opacity=".55"/>
      <rect x="327" y="356" width="22" height="28" rx="10" fill="url(#${p}-win)" stroke="#25314f" stroke-width="4"/>
      <line x1="338" y1="357" x2="338" y2="383" stroke="#25314f" stroke-width="2.2" opacity=".55"/>
      <rect x="360" y="356" width="22" height="28" rx="10" fill="url(#${p}-win)" stroke="#25314f" stroke-width="4"/>
      <line x1="371" y1="357" x2="371" y2="383" stroke="#25314f" stroke-width="2.2" opacity=".55"/>
      <path d="M 299 364 Q 300 361 304 360" fill="none" stroke="#fffdf2" stroke-width="2.4" stroke-linecap="round" opacity=".65"/>
      <path d="M 332 364 Q 333 361 337 360" fill="none" stroke="#fffdf2" stroke-width="2.4" stroke-linecap="round" opacity=".65"/>
      <path d="M 365 364 Q 366 361 370 360" fill="none" stroke="#fffdf2" stroke-width="2.4" stroke-linecap="round" opacity=".65"/>
    </g>
    <path d="M 256 342 C 266 322 298 312 338 312 C 378 312 410 322 420 342 C 423 349 418 354 408 354 L 268 354 C 258 354 253 349 256 342 Z" fill="url(#${p}-roof)" stroke="#25314f" stroke-width="6.5" stroke-linejoin="round"/>
    <path d="M 268 341 C 306 347 370 347 408 341" fill="none" stroke="#f3bc50" stroke-width="5" stroke-linecap="round"/>
    <path d="M 280 330 C 302 321 326 318 352 318" fill="none" stroke="#8fd2de" stroke-width="5" stroke-linecap="round" opacity=".45"/>
    <circle cx="338" cy="312" r="5" fill="#f3bc50" stroke="#25314f" stroke-width="2.5"/>
    <!-- фонарик на носу гондолы -->
    <circle cx="424" cy="372" r="16" fill="#ffd36b" opacity=".25"/>
    <path d="M 417 351 L 424 362" stroke="#25314f" stroke-width="3.5" stroke-linecap="round"/>
    <rect x="417" y="362" width="14" height="20" rx="5" fill="url(#${p}-win)" stroke="#25314f" stroke-width="3.5"/>
    <path d="M 420 367 L 428 367 M 420 377 L 428 377" stroke="#25314f" stroke-width="2" stroke-linecap="round" opacity=".55"/>
  </g>
</svg>`;
  }

  /* ================================================================
     Птицы, подпись, вся сцена
     ================================================================ */
  function birdsHTML(which) {
    var paths = [
      { x: 8,   y: 12, s: 0.9,  d: '-.05s' },
      { x: 66,  y: 38, s: 0.7,  d: '-.3s' },
      { x: 112, y: 10, s: 0.82, d: '-.55s' },
      { x: 148, y: 46, s: 0.58, d: '-.18s' }
    ].map(function (b) {
      return '<g transform="translate(' + b.x + ' ' + b.y + ') scale(' + b.s + ')">' +
        '<path class="skya-bird" style="animation-delay:' + b.d + '" d="M 0 18 Q 12 2 25 16 Q 38 2 50 18 Q 37 10 25 24 Q 13 10 0 18 Z"/></g>';
    }).join('');
    return '<div class="skya-birds skya-birds--' + which + '" aria-hidden="true"><svg viewBox="0 0 220 96" focusable="false"><g fill="currentColor">' + paths + '</g></svg></div>';
  }

  function plateIcon() {
    return '<span class="skya-plate-ico" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none">' +
      '<path d="M 5 16.5 C 7.5 12 11.5 10.5 16 10.5 C 20.5 10.5 24.5 12 27 16.5 C 24.5 21 20.5 23.5 16 23.5 C 11.5 23.5 7.5 21 5 16.5 Z" fill="#2c4a78" stroke="#25314f" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="M 11.2 10.8 L 10 21.8" stroke="#f6c24f" stroke-width="2.2"/>' +
      '<path d="M 20.6 12.1 L 19.8 20.6" stroke="#f6c24f" stroke-width="2.2"/>' +
      '<circle cx="15.4" cy="16.4" r="2.6" fill="#ffe6a3"/>' +
      '<path d="M 9.5 24.2 C 12 26 20 26 22.5 24.2" stroke="#25314f" stroke-width="2.2" stroke-linecap="round"/>' +
      '<path d="M 19.5 27.1 C 21 27.2 22.2 26.6 23 25.8" stroke="#25314f" stroke-width="2" stroke-linecap="round"/>' +
      '</svg></span>';
  }

  function buildMarkup(text, mode, p) {
    var winter = nyWinterNow();
    return `
<div class="sky-airship ${mode === 'full' ? 'skya-full' : 'skya-embed'}"${mode === 'full' ? ' data-sky-airship="1"' : ''} role="status" aria-live="polite" aria-atomic="true">
  <div class="skya-scene" aria-hidden="true">
    ${winter ? nyOverlayHTML() : ''}
    <div class="skya-sky"></div>
    <div class="skya-sun-rays"></div>
    <div class="skya-wisp skya-wisp--1"></div>
    <div class="skya-wisp skya-wisp--2"></div>
    <div class="skya-wisp skya-wisp--3"></div>
    <div class="skya-sun"><span class="skya-sun-ring"></span><span class="skya-sun-disc"></span></div>
    <div class="skya-motes"><i class="skya-mote"></i><i class="skya-mote"></i><i class="skya-mote"></i><i class="skya-mote"></i><i class="skya-mote"></i><i class="skya-mote"></i><i class="skya-mote"></i><i class="skya-mote"></i></div>
    ${cloudDefs(p)}
    ${birdsHTML('a')}
    ${birdsHTML('b')}
    ${worldSVG(p)}
    ${cloudLayer(p, 'far')}
    ${cloudLayer(p, 'mid')}
    <div class="skya-ship">
      <div class="skya-ship-bob">${shipSVG(p)}</div>
    </div>
    ${cloudLayer(p, 'front')}
    <div class="skya-vignette"></div>
  </div>
  <div class="skya-caption">
    ${winter && nyGreetingNow() ? '<div class="skya-ny-greeting">С Новым годом!</div>' : ''}
    <div class="skya-plate">
      ${plateIcon()}
      <span class="skya-txt" data-skya-text="1">${esc(normText(text))}</span>
    </div>
    <div class="skya-progress" aria-hidden="true"><i></i></div>
  </div>
</div>`;
  }

  /* ================================================================
     Публичный API
     ================================================================ */
  function splashHTML(text) {
    ensureStyle();
    return buildMarkup(normText(text), 'embed', uidPrefix());
  }

  function hide() {
    if (current) {
      var c = current;
      current = null;
      c.alive = false;
      if (c.root && c.root.parentNode) c.root.parentNode.removeChild(c.root);
    }
    if (typeof document !== 'undefined') {
      var old = document.querySelectorAll('[data-sky-airship]');
      for (var i = 0; i < old.length; i++) {
        if (old[i].parentNode) old[i].parentNode.removeChild(old[i]);
      }
    }
  }

  function show(text) {
    ensureStyle();
    hide();
    if (typeof document === 'undefined') {
      return { hide: function () {}, update: function () {} };
    }
    var p = uidPrefix();
    var holder = document.createElement('div');
    holder.innerHTML = buildMarkup(normText(text), 'full', p);
    var root = holder.firstElementChild;
    if (!root) return { hide: function () {}, update: function () {} };
    var entry = { root: root, alive: true };
    current = entry;

    var txt = root.querySelector('[data-skya-text]');
    var handle = {
      hide: function () {
        if (!entry.alive) {
          if (root.parentNode) root.parentNode.removeChild(root);
          if (current === entry) current = null;
          return;
        }
        entry.alive = false;
        if (root.parentNode) root.parentNode.removeChild(root);
        if (current === entry) current = null;
      },
      update: function (next) {
        if (!txt) return;
        txt.textContent = normText(next);
        if (txt.animate && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
          try {
            txt.animate(
              [{ opacity: .25, transform: 'translateY(2px)' }, { opacity: 1, transform: 'translateY(0)' }],
              { duration: 240, easing: 'ease-out' }
            );
          } catch (e) { /* анимация необязательна */ }
        }
      }
    };
    entry.handle = handle;

    (document.body || document.documentElement).appendChild(root);
    return handle;
  }

  window.Sky.Airship = {
    show: show,
    hide: hide,
    splashHTML: splashHTML
  };
})();
