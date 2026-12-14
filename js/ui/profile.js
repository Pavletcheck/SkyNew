/* SkyNew вЂ” РїСЂРѕС„РёР»СЊ РёРіСЂРѕРєР°: РёРјСЏ, Р°РІР°С‚Р°СЂ, СѓСЂРѕРІРµРЅСЊ Рё РЅР°РіСЂР°РґС‹ */
(function () {
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  function icon(id) { return UI._icon ? UI._icon(id) : ''; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  // РљР°СЂР°РЅРґР°С€ СЂРёСЃСѓРµРј СЃР°РјРё: РІ СЃРїСЂР°Р№С‚Рµ РёРєРѕРЅРєРё РЅРµС‚.
  function pencilSVG(cls) {
    return '<svg class="' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M4 20l1-4L16 5l3 3L8 19z" fill="#ffd257" stroke="#2b3a5b" stroke-width="1.8" stroke-linejoin="round"/>' +
      '<path d="M14 7l3 3" stroke="#2b3a5b" stroke-width="1.8"/></svg>';
  }
  function fmt(n) {
    return (Sky.State && Sky.State.formatNumber)
      ? Sky.State.formatNumber(n) : String(Math.floor(n || 0));
  }

  function versionLabel() {
    const v = (Sky.Update && typeof Sky.Update.version === 'function') ? Sky.Update.version() : '';
    return v ? 'Р’РµСЂСЃРёСЏ ' + v : '';
  }
  function sfx(name) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(name || 'click'); } catch (e) { /* Р±РµР· Р·РІСѓРєР° */ }
  }
  function isVkContext() {
    try {
      return !!(Sky.Platform && Sky.Platform.isVkContext && Sky.Platform.isVkContext());
    } catch (e) { return false; }
  }
  function thName() {
    const d = Sky.Data && Sky.Data.buildings && Sky.Data.buildings.townhall;
    return (d && d.name) || 'Р¦РёС‚Р°РґРµР»СЊ';
  }

  function leagueInfo(trophies) {
    if (Sky.Leagues) return Sky.Leagues.progress(trophies);
    return {
      league: { name: 'Р—РµР»С‘РЅС‹Рµ Р»СѓРіР°', color: '#7bd389' },
      next: { name: 'Р’РµС‚СЂСЏРЅС‹Рµ СЃРєР°Р»С‹', min: 400 },
      trophies: trophies || 0, left: Math.max(0, 400 - (trophies || 0)),
      pct: 0, max: false
    };
  }

  function shieldText(ms) {
    if (Sky.Pvp && typeof Sky.Pvp.formatLeft === 'function') return Sky.Pvp.formatLeft(ms);
    const sec = Math.max(0, Math.ceil((ms || 0) / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return h > 0 ? h + 'С‡ ' + m + 'Рј' : m + 'Рј';
  }

  function shieldLeft() {
    return (Sky.State && Sky.State.shieldLeft) ? Sky.State.shieldLeft() : 0;
  }

  function leagueBlock(trophies) {
    const prog = leagueInfo(trophies);
    const sub = prog.max
      ? 'Р’С‹СЃС€Р°СЏ Р»РёРіР° вЂ” РІС‹С€Рµ С‚РѕР»СЊРєРѕ Р·РІС‘Р·РґС‹'
      : 'Р”Рѕ В«' + prog.next.name + 'В»: ' + fmt(prog.left) + ' РєСѓР±РєРѕРІ';
    return [
      '<div class="prof-league" style="--lg:' + (prog.league.color || '#7bd389') + '">',
      '  <div class="prof-league-top"><span class="prof-league-dot"></span>',
      '    <b>' + esc(prog.league.name) + '</b><span>' + fmt(prog.trophies) + ' в…</span></div>',
      '  <span class="prof-league-bar"><i style="width:' + prog.pct + '%"></i></span>',
      '  <div class="prof-league-sub">' + esc(sub) + '</div>',
      '</div>'
    ].join('');
  }

  function shieldBlock(ms) {
    if (!(ms > 0)) return '';
    return [
      '<div class="prof-shield">' + icon('shield'),
      '<div><b>Р©РёС‚ РїСЂРµРґРєРѕРІ</b><br>Р‘СѓСЂРё РЅРµ РїСЂРёРґСѓС‚ РµС‰С‘ ',
      '<span data-shield-left>' + shieldText(ms) + '</span></div></div>'
    ].join('');
  }
  UI._style('profile', [
    '.sky-profile{position:absolute;left:0;right:0;bottom:0;top:calc(64px + var(--safe-t));',
    '  z-index:37;display:flex;flex-direction:column;padding:0;border-radius:24px 24px 0 0;overflow:hidden;}',
    '@media (max-width:520px){.sky-profile{top:calc(166px + var(--safe-t));}}',
    '.prof-head{flex:none;display:flex;align-items:center;gap:8px;padding:10px 12px 8px;',
    '  border-bottom:2px solid rgba(0,0,0,.25);}',
    '.prof-title{flex:1;min-width:0;font-size:23px;font-weight:900;white-space:nowrap;overflow:hidden;',
    '  text-overflow:ellipsis;}',
    '.prof-head .sky-close{width:56px;height:56px;min-width:56px;}',
    '.prof-body{flex:1;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;',
    '  padding:12px 12px calc(18px + var(--safe-b));}',
    '.prof-body > *{max-width:760px;margin-left:auto;margin-right:auto;}',

    '.prof-hero{display:grid;grid-template-columns:88px minmax(0,1fr);gap:12px;align-items:center;',
    '  background:linear-gradient(180deg,rgba(255,207,87,.13),rgba(0,0,0,.2));',
    '  border:2px solid rgba(255,255,255,.08);border-radius:20px;padding:12px;margin-bottom:10px;}',
    '.prof-avatar{position:relative;width:88px;height:88px;border-radius:50%;flex:none;',
    '  display:flex;align-items:center;justify-content:center;',
    '  background:radial-gradient(circle at 35% 28%,#7fb7ff,#3f5f9e 62%,#2b3a5b);',
    '  border:3px solid #0f1729;box-shadow:0 4px 0 rgba(0,0,0,.3);cursor:pointer;}',
    '.prof-avatar > svg{width:56px;height:56px;}',
    '.prof-avatar > img{width:100%;height:100%;object-fit:contain;display:block;border-radius:50%;}',
    '.prof-avatar-badge{position:absolute;left:-2px;top:-2px;width:30px;height:30px;border-radius:50%;',
    '  display:flex;align-items:center;justify-content:center;background:#2b3a5b;',
    '  border:2px solid #0f1729;box-shadow:0 2px 0 rgba(0,0,0,.3);pointer-events:none;}',
    '.prof-avatar-badge svg{width:18px;height:18px;}',
    '.prof-lvl{position:absolute;right:-4px;bottom:-4px;min-width:34px;height:28px;padding:0 7px;',
    '  border-radius:999px;background:linear-gradient(180deg,#ffe28a,#e9a51b);color:#3a2a00;',
    '  border:2px solid #0f1729;font-size:13px;font-weight:900;display:flex;align-items:center;',
    '  justify-content:center;white-space:nowrap;pointer-events:none;}',
    '.prof-id{min-width:0;}',
    '.prof-name-row{display:flex;align-items:center;gap:7px;min-width:0;}',
    '.prof-name{font-size:25px;font-weight:900;line-height:1.1;overflow:hidden;text-overflow:ellipsis;',
    '  white-space:nowrap;min-width:0;}',
    '.prof-name-btn{width:36px;height:36px;min-width:36px;padding:0;border-radius:50%;',
    '  border:2px solid #0f1729;background:linear-gradient(180deg,#46588a,#2b3a5b);',
    '  display:flex;align-items:center;justify-content:center;cursor:pointer;',
    '  box-shadow:0 3px 0 rgba(0,0,0,.3);}',
    '.prof-name-btn svg{width:20px;height:20px;}',
    '.prof-name-btn.is-disabled{opacity:.4;cursor:not-allowed;}',
    '.prof-xp-line{display:flex;align-items:center;justify-content:space-between;gap:8px;',
    '  font-size:13px;color:var(--dim);font-weight:800;margin-top:6px;line-height:1.1;}',
    '.prof-xp-line b{color:var(--text);font-size:14px;flex:none;}',
    '.prof-xp-line span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.prof-xp-bar{display:block;height:14px;border-radius:999px;background:rgba(0,0,0,.4);',
    '  border:2px solid rgba(0,0,0,.35);overflow:hidden;margin-top:5px;}',
    '.prof-xp-bar i{display:block;height:100%;border-radius:999px;',
    '  background:linear-gradient(90deg,#ffe28a,#e9a51b);transition:width .25s ease;}',

    '.prof-league{background:rgba(0,0,0,.2);border:2px solid rgba(255,255,255,.08);',
    '  border-left:5px solid var(--lg,#7bd389);border-radius:16px;padding:9px 11px;margin-bottom:10px;}',
    '.prof-league-top{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:900;line-height:1.1;}',
    '.prof-league-dot{width:12px;height:12px;border-radius:50%;flex:none;background:var(--lg,#7bd389);',
    '  box-shadow:0 0 0 3px rgba(255,255,255,.07);}',
    '.prof-league-top b{flex:1;min-width:0;color:var(--lg,#7bd389);white-space:nowrap;overflow:hidden;',
    '  text-overflow:ellipsis;}',
    '.prof-league-top span{font-size:14px;color:#ffe9a8;flex:none;}',
    '.prof-league-bar{display:block;height:11px;border-radius:999px;background:rgba(0,0,0,.42);',
    '  border:2px solid rgba(0,0,0,.35);overflow:hidden;margin:6px 0 4px;}',
    '.prof-league-bar i{display:block;height:100%;border-radius:999px;',
    '  background:linear-gradient(90deg,#9ef0aa,#54c96b);}',
    '.prof-league-sub{font-size:12px;color:var(--dim);line-height:1.2;}',
    '.prof-shield{display:flex;align-items:center;gap:9px;background:rgba(127,183,255,.14);',
    '  border:2px solid rgba(127,183,255,.4);border-radius:14px;padding:8px 10px;margin-bottom:10px;',
    '  font-size:14px;line-height:1.2;color:#dcecff;}',
    '.prof-shield svg{width:30px;height:30px;flex:none;}',
    '.prof-shield b{color:#bfe0ff;}',

    '.prof-chips{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:10px;}',
    '.prof-chip{display:flex;align-items:center;gap:7px;min-width:0;background:rgba(0,0,0,.22);',
    '  border-radius:14px;padding:8px 10px;font-size:13px;color:var(--dim);line-height:1.1;}',
    '.prof-chip svg{width:26px;height:26px;flex:none;}',
    '.prof-chip span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.prof-chip b{font-size:19px;color:#ffe9a8;flex:none;}',

    '.prof-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:12px;}',
    '.prof-stat{display:flex;align-items:center;gap:8px;min-width:0;background:rgba(0,0,0,.22);',
    '  border-radius:14px;padding:9px 10px;}',
    '.prof-stat svg{width:28px;height:28px;flex:none;}',
    '.prof-stat-txt{min-width:0;line-height:1.1;}',
    '.prof-stat-txt span{display:block;font-size:12px;color:var(--dim);font-weight:800;}',
    '.prof-stat-txt b{display:block;font-size:19px;margin-top:2px;white-space:nowrap;',
    '  overflow:hidden;text-overflow:ellipsis;}',

    '.prof-sec{display:flex;align-items:center;gap:7px;margin-top:10px;margin-bottom:7px;font-size:14px;',
    '  font-weight:900;color:#cdd8ee;letter-spacing:.3px;}',
    '.prof-sec svg{width:20px;height:20px;}',
    '.prof-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;}',
    '.prof-action{min-height:64px;padding:4px 8px;font-size:15px;line-height:1.1;gap:6px;white-space:normal;}',
    '.prof-action svg{width:26px;height:26px;flex:none;}',
    '.prof-action span{min-width:0;overflow-wrap:anywhere;}',
    '.prof-note{display:flex;align-items:center;gap:9px;background:rgba(0,0,0,.2);',
    '  border-radius:14px;padding:9px 10px;margin:0 0 10px;font-size:14px;line-height:1.3;color:#c9d6ee;}',
    '.prof-note svg{width:28px;height:28px;flex:none;}',
    '.prof-doc{background:rgba(0,0,0,.2);border-radius:14px;padding:10px 12px;margin:0 0 10px;',
    '  font-size:14px;line-height:1.4;color:#dbe6ff;}',
    '.prof-doc b{display:block;color:#fff;font-size:15px;margin-bottom:4px;}',
    '.prof-doc p{margin:0;}',

    /* СЂРµРґР°РєС‚РѕСЂ РёРјРµРЅРё */
    '.name-edit{display:flex;flex-direction:column;gap:8px;}',
    '.name-input{width:100%;height:56px;padding:0 14px;border-radius:14px;border:3px solid var(--line);',
    '  background:rgba(0,0,0,.3);color:var(--text);font:inherit;font-size:20px;font-weight:900;}',
    '.name-input:focus{outline:3px solid var(--accent);outline-offset:0;}',
    '.name-hint{font-size:13px;color:var(--dim);line-height:1.25;}',

    /* РІС‹Р±РѕСЂ Р°РІР°С‚Р°СЂР° */
    '.avatar-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;}',
    '.avatar-cell{display:flex;flex-direction:column;align-items:center;gap:3px;padding:6px 4px;',
    '  border-radius:14px;border:2px solid rgba(255,255,255,.1);background:rgba(0,0,0,.22);',
    '  cursor:pointer;font:inherit;color:var(--text);}',
    '.avatar-cell img{width:100%;height:56px;object-fit:contain;display:block;}',
    '.avatar-cell span{font-size:11px;font-weight:800;color:var(--dim);line-height:1.1;',
    '  max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.avatar-cell.on{border-color:#ffd257;background:rgba(255,207,87,.14);}',
    '.avatar-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px;}',
    '.avatar-actions .btn{min-height:56px;font-size:15px;}',

    '@media (max-width:390px){',
    '  .prof-title{font-size:20px;}',
    '  .prof-hero{grid-template-columns:76px minmax(0,1fr);gap:10px;padding:10px;}',
    '  .prof-avatar{width:76px;height:76px;}',
    '  .prof-avatar > svg{width:48px;height:48px;}',
    '  .prof-name{font-size:21px;}',
    '  .prof-action{font-size:14px;min-height:62px;}',
    '  .prof-action svg{width:23px;height:23px;}',
    '  .avatar-cell img{height:48px;}',
    '}',
    '@media (max-width:340px){',
    '  .prof-actions{grid-template-columns:1fr;}',
    '  .avatar-grid{grid-template-columns:repeat(3,minmax(0,1fr));}',
    '}',

    /* РџСЂРѕС„РёР»СЊ, РѕС‚РєСЂС‹С‚С‹Р№ СЃ СЌРєСЂР°РЅР° Р·Р°РіСЂСѓР·РєРё: РѕРєРЅРѕ РїРѕРІРµСЂС… Р»РѕР°РґРµСЂР°,
       СЃР°Рј Р»РѕР°РґРµСЂ РѕСЃС‚Р°С‘С‚СЃСЏ РІРёРґРёРјС‹Рј Р·Р° РїРѕР»СѓРїСЂРѕР·СЂР°С‡РЅС‹Рј С„РѕРЅРѕРј. */
    'body.sky-profile-loading .sky-profile{position:fixed;left:50%;right:auto;bottom:auto;top:50%;',
    '  transform:translate(-50%,-50%);width:min(600px,calc(100vw - 24px));',
    '  max-height:calc(100vh - 24px - var(--safe-t) - var(--safe-b));',
    '  border-radius:22px;z-index:130;',
    '  background:linear-gradient(180deg,rgba(58,76,115,.9),rgba(30,41,66,.84));}',
    'body.sky-profile-loading #modal-root{z-index:140;}',
    'body.sky-profile-loading #toast-root{z-index:150;}',
    '@media (max-width:520px){',
    '  body.sky-profile-loading .sky-profile{left:0;right:0;bottom:0;top:auto;transform:none;',
    '    width:100%;max-height:calc(86vh - var(--safe-b));border-radius:24px 24px 0 0;}',
    '}'
  ].join('\n'));

  function model() {
    const S = Sky.State;
    const g = S && S.game;
    if (!g) return null;
    const xi = (S.xpInfo && S.xpInfo()) || { level: 1, pct: 0, into: 0, need: 100, max: false, xp: 0 };
    const st = g.stats || {};
    return {
      name: g.name || 'Р’РѕР¶РґСЊ',
      avatar: g.avatar || '',
      canName: S.canChangeName ? S.canChangeName() : true,
      nameSet: !!g.nameSet,
      nameEdits: g.nameEdits | 0,
      level: xi.level,
      xp: xi,
      citadel: S.thLevel ? S.thLevel() : 1,
      citadelName: thName(),
      trophies: g.trophies || 0,
      league: leagueInfo(g.trophies || 0),
      shield: shieldLeft(),
      stats: {
        attacks: st.attacks || 0,
        wins: st.wins || 0,
        stars: st.stars || 0,
        loot: (st.lootGold || 0) + (st.lootElixir || 0)
      }
    };
  }

  function statHTML(ic, label, value) {
    return '<div class="prof-stat">' + icon(ic) +
      '<div class="prof-stat-txt"><span>' + label + '</span><b>' + value + '</b></div></div>';
  }

  const AVATAR_PRESETS = [
    'king', 'queen', 'prince', 'knight', 'archer', 'wizard',
    'dragon', 'goblin', 'giant', 'valkyrie', 'witch', 'baby_dragon'
  ];

  function avatarSrc(a) {
    a = String(a || '');
    if (a.indexOf('unit:') === 0) {
      const id = a.slice(5);
      if (!Sky.Data || !Sky.Data.units || !Sky.Data.units[id]) return '';
      return 'assets3d/units/' + id + '/t01/idle/ang000_0.webp';
    }
    if (/^data:image\/(png|jpeg|webp);base64,/.test(a)) return a;
    return '';
  }

  function openNameEditor(prefill) {
    if (!UI.modal) return;
    const S = Sky.State;
    const g = S && S.game;
    if (!g) return;
    const initial = !g.nameSet;
    const value = prefill == null ? (g.name || '') : prefill;
    const bodyHTML = [
      '<div class="name-edit">',
      '  <input type="text" class="name-input" maxlength="16" autocomplete="off" spellcheck="false"',
      '    data-name-input value="' + esc(value) + '" aria-label="РРјСЏ РёРіСЂРѕРєР°">',
      '  <div class="name-hint">' + (initial
        ? 'Р—Р°РґР°Р№ РёРјСЏ вЂ” РїРѕС‚РѕРј РµРіРѕ РјРѕР¶РЅРѕ Р±СѓРґРµС‚ РёР·РјРµРЅРёС‚СЊ СЂРѕРІРЅРѕ РѕРґРёРЅ СЂР°Р·.'
        : 'РћСЃС‚Р°РЅРµС‚СЃСЏ 1 РёР·РјРµРЅРµРЅРёРµ.') + '</div>',
      '</div>'
    ].join('');
    const panel = UI.modal({
      title: initial ? 'РљР°Рє С‚РµР±СЏ Р·РѕРІСѓС‚?' : 'РР·РјРµРЅРёС‚СЊ РёРјСЏ',
      icon: '#i-people',
      bodyHTML: bodyHTML,
      actions: [
        { label: 'РћС‚РјРµРЅР°', kind: 'dark' },
        {
          label: 'РЎРѕС…СЂР°РЅРёС‚СЊ', kind: 'green', icon: '#i-check',
          onClick: function () { submitName(panel); }
        }
      ]
    });
    const input = panel.querySelector('[data-name-input]');
    if (!input) return;
    setTimeout(function () { try { input.focus(); input.select(); } catch (e) { /* ignore */ } }, 40);
    input.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      const btns = panel.querySelectorAll('.modal-actions .btn');
      const save = btns[btns.length - 1];
      if (save) save.click();
    });
  }

  function submitName(panel) {
    const input = panel && panel.querySelector('[data-name-input]');
    const r = Sky.State.setName(input ? input.value : '');
    if (!r.ok) {
      UI.toast(r.error || 'РќРµ РїРѕР»СѓС‡РёР»РѕСЃСЊ', 'bad', '#i-x');
      openNameEditor(input ? input.value : '');
      return;
    }
    sfx('click');
    UI.toast(r.initial ? 'РРјСЏ СЃРѕС…СЂР°РЅРµРЅРѕ!' : 'РРјСЏ РёР·РјРµРЅРµРЅРѕ!', 'good', '#i-people');
  }

  // 128Г—128 cover-РѕР±СЂРµР·РєР° Рё JPEG 0.82: С„Р°Р№Р» СЃ С‚РµР»РµС„РѕРЅР° РІРµСЃРёС‚ РЅРµРјРЅРѕРіРѕ.
  function resizePhoto(dataUrl, cb) {
    const img = new Image();
    img.onload = function () {
      const size = 128;
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const ctx = c.getContext('2d');
      if (!ctx || !img.width || !img.height) {
        UI.toast('РќРµ СѓРґР°Р»РѕСЃСЊ РѕР±СЂР°Р±РѕС‚Р°С‚СЊ С„РѕС‚Рѕ', 'bad', '#i-x');
        return;
      }
      ctx.fillStyle = '#0f1729';
      ctx.fillRect(0, 0, size, size);
      const scale = Math.max(size / img.width, size / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
      cb(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = function () { UI.toast('РќРµ СѓРґР°Р»РѕСЃСЊ РѕС‚РєСЂС‹С‚СЊ С„РѕС‚Рѕ', 'bad', '#i-x'); };
    img.src = dataUrl;
  }

  function openAvatarPicker() {
    if (!UI.modal) return;
    const S = Sky.State;
    const g = S && S.game;
    if (!g) return;
    const cur = g.avatar || '';
    const grid = AVATAR_PRESETS.map(function (id) {
      const u = (Sky.Data && Sky.Data.units && Sky.Data.units[id]) || {};
      const src = 'assets3d/units/' + id + '/t01/idle/ang000_0.webp';
      return '<button type="button" class="avatar-cell' + (cur === 'unit:' + id ? ' on' : '') +
        '" data-avatar="' + esc(id) + '">' +
        '<img src="' + esc(src) + '" alt="" loading="lazy">' +
        '<span>' + esc(u.name || id) + '</span></button>';
    }).join('');
    const canUpload = !(Sky.Platform && typeof Sky.Platform.isVkContext === 'function' &&
      Sky.Platform.isVkContext());
    const bodyHTML = [
      '<div class="avatar-grid">' + grid + '</div>',
      '<div class="avatar-actions">',
      canUpload ? '  <button type="button" class="btn btn-green" data-avatar-upload>' + icon('plus') + '<span>Р—Р°РіСЂСѓР·РёС‚СЊ С„РѕС‚Рѕ</span></button>' : '',
      '  <button type="button" class="btn btn-dark" data-avatar-remove>' + icon('trash') + '<span>РЈР±СЂР°С‚СЊ</span></button>',
      '</div>',
      canUpload ? '<input type="file" class="avatar-file" accept="image/png,image/jpeg,image/webp" data-avatar-file hidden>' : ''
    ].join('');
    const panel = UI.modal({
      title: 'РђРІР°С‚Р°СЂ',
      icon: '#i-people',
      bodyHTML: bodyHTML,
      actions: [{ label: 'Р“РѕС‚РѕРІРѕ', kind: 'primary', icon: '#i-check' }]
    });

    panel.querySelectorAll('[data-avatar]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-avatar');
        const r = S.setAvatar('unit:' + id);
        if (!r.ok) { UI.toast(r.error || 'РќРµ РїРѕР»СѓС‡РёР»РѕСЃСЊ', 'bad', '#i-x'); return; }
        sfx('click');
        UI.closeModal();
        UI.toast('РђРІР°С‚Р°СЂ РѕР±РЅРѕРІР»С‘РЅ', 'good', '#i-people');
      });
    });

    const fileInput = panel.querySelector('[data-avatar-file]');
    const upload = panel.querySelector('[data-avatar-upload]');
    if (upload && fileInput) {
      upload.addEventListener('click', function () { fileInput.click(); });
      fileInput.addEventListener('change', function () {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;
        if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
          UI.toast('РќСѓР¶РµРЅ С„Р°Р№Р» PNG, JPEG РёР»Рё WebP', 'bad', '#i-x');
          return;
        }
        const reader = new FileReader();
        reader.onload = function () {
          resizePhoto(String(reader.result || ''), function (dataUrl) {
            const r = S.setAvatar(dataUrl);
            if (!r.ok) { UI.toast(r.error || 'РќРµ РїРѕР»СѓС‡РёР»РѕСЃСЊ', 'bad', '#i-x'); return; }
            sfx('click');
            UI.closeModal();
            UI.toast('Р¤РѕС‚Рѕ СѓСЃС‚Р°РЅРѕРІР»РµРЅРѕ', 'good', '#i-people');
          });
        };
        reader.onerror = function () { UI.toast('РќРµ СѓРґР°Р»РѕСЃСЊ РїСЂРѕС‡РёС‚Р°С‚СЊ С„Р°Р№Р»', 'bad', '#i-x'); };
        reader.readAsDataURL(file);
      });
    }

    const remove = panel.querySelector('[data-avatar-remove]');
    if (remove) {
      remove.addEventListener('click', function () {
        const r = S.setAvatar('');
        if (!r.ok) { UI.toast(r.error || 'РќРµ РїРѕР»СѓС‡РёР»РѕСЃСЊ', 'bad', '#i-x'); return; }
        sfx('click');
        UI.closeModal();
        UI.toast('РђРІР°С‚Р°СЂ СѓР±СЂР°РЅ', 'good', '#i-people');
      });
    }
  }

  function openDocuments() {
    if (isVkContext()) { openDocumentsModal(); return; }
    // РЎР°Р№С‚: РїРѕР»РЅС‹Рµ РґРѕРєСѓРјРµРЅС‚С‹ РЅР° РѕС‚РґРµР»СЊРЅРѕР№ СЃС‚СЂР°РЅРёС†Рµ.
    let w = null;
    try { w = window.open('legal.html#offer', '_blank', 'noopener'); } catch (e) { w = null; }
    if (!w) {
      try { window.location.href = 'legal.html#offer'; } catch (e) { /* ignore */ }
    }
  }

  function openDocumentsModal() {
    if (!UI.modal) return;
    UI.modal({
      title: 'Р”РѕРєСѓРјРµРЅС‚С‹',
      icon: '#i-check',
      bodyHTML: [
        '<div class="prof-doc"><b>РћС„РµСЂС‚Р° (РєСЂР°С‚РєРѕ)</b><p>SkyNew вЂ” Р±СЂР°СѓР·РµСЂРЅР°СЏ РёРіСЂР°. ' +
          'Р”РѕР±СЂРѕРІРѕР»СЊРЅС‹Рµ РїРѕРєСѓРїРєРё РґР°СЋС‚ РІРёСЂС‚СѓР°Р»СЊРЅС‹Рµ Р°Р»РјР°Р·С‹ Рё РїРѕРґРїРёСЃРєСѓ. Р¦РµРЅС‹ Рё СЃРѕСЃС‚Р°РІ ' +
          'РїРѕРєСѓРїРєРё РїРѕРєР°Р·С‹РІР°СЋС‚СЃСЏ РґРѕ РѕРїР»Р°С‚С‹.</p></div>',
        '<div class="prof-doc"><b>РћРїР»Р°С‚Р° Рё РІРѕР·РІСЂР°С‚</b><p>РџРѕРєСѓРїРєРё РёРґСѓС‚ Р·Р° РіРѕР»РѕСЃР° ' +
          'Р’РљРѕРЅС‚Р°РєС‚Рµ. Р•СЃР»Рё РїРѕРєСѓРїРєР° РЅРµ Р·Р°С‡РёСЃР»РёР»Р°СЃСЊ, РЅР°РїРёС€РёС‚Рµ РІ РїРѕРґРґРµСЂР¶РєСѓ РёР· РїСЂРѕС„РёР»СЏ вЂ” ' +
          'СЂР°Р·Р±РµСЂС‘РјСЃСЏ Рё РІРµСЂРЅС‘Рј РїРѕ Р·Р°РєРѕРЅСѓ Рё РїСЂР°РІРёР»Р°Рј РїР»Р°С‚С„РѕСЂРјС‹. РђР»РјР°Р·С‹ вЂ” РІРёСЂС‚СѓР°Р»СЊРЅР°СЏ ' +
          'С†РµРЅРЅРѕСЃС‚СЊ.</p></div>',
        '<div class="prof-doc"><b>РџРѕРґРїРёСЃРєР°</b><p>В«РќРµР±РµСЃРЅС‹Р№ РїСЂРѕРїСѓСЃРєВ» РѕС„РѕСЂРјР»СЏРµС‚СЃСЏ ' +
          'С‚РѕР»СЊРєРѕ РЅР° СЃР°Р№С‚Рµ: 249 в‚Ѕ/РјРµСЃ, Р°РІС‚РѕРїСЂРѕРґР»РµРЅРёРµ. РћС‚РјРµРЅРёС‚СЊ РјРѕР¶РЅРѕ РІ РјР°РіР°Р·РёРЅРµ ' +
          'РёР»Рё С‡РµСЂРµР· РїРѕРґРґРµСЂР¶РєСѓ РґРѕ РґР°С‚С‹ СЃРїРёСЃР°РЅРёСЏ.</p></div>',
        '<div class="prof-doc"><b>РџРѕР»РёС‚РёРєР° (РєСЂР°С‚РєРѕ)</b><p>РҐСЂР°РЅРёРј РёРјСЏ, Р°РІР°С‚Р°СЂ, ' +
          'playerId Рё РёРіСЂРѕРІРѕР№ РїСЂРѕРіСЂРµСЃСЃ. Р”Р°РЅРЅС‹Рµ РЅРµ РїСЂРѕРґР°С‘Рј Рё РЅРµ РёСЃРїРѕР»СЊР·СѓРµРј РґР»СЏ ' +
          'СЂРµРєР»Р°РјС‹. РљР°СЂС‚С‹ РѕР±СЂР°Р±Р°С‚С‹РІР°РµС‚ РїР»Р°С‚С‘Р¶РЅС‹Р№ СЃРµСЂРІРёСЃ. РЈРґР°Р»РёС‚СЊ РґР°РЅРЅС‹Рµ РјРѕР¶РЅРѕ ' +
          'РІ РїСЂРѕС„РёР»Рµ.</p></div>',
        '<div class="prof-doc"><b>Р’РѕР·СЂР°СЃС‚ 12+</b><p>РРіСЂР° РґР»СЏ РёРіСЂРѕРєРѕРІ 12+. Р•СЃР»Рё ' +
          'С‚РµР±Рµ РјРµРЅСЊС€Рµ 18 Р»РµС‚, РёРіСЂР°С‚СЊ Рё РїРѕРєСѓРїР°С‚СЊ РјРѕР¶РЅРѕ С‚РѕР»СЊРєРѕ СЃ СЃРѕРіР»Р°СЃРёСЏ ' +
          'СЂРѕРґРёС‚РµР»РµР№ РёР»Рё Р·Р°РєРѕРЅРЅС‹С… РїСЂРµРґСЃС‚Р°РІРёС‚РµР»РµР№.</p></div>'
      ].join(''),
      actions: [{ label: 'РџРѕРЅСЏС‚РЅРѕ', kind: 'primary', icon: '#i-check' }],
      dismissible: true
    });
  }

  /* РџРµСЂРµРЅРѕСЃ Р°РєРєР°СѓРЅС‚Р°: РєРѕРґ РІРѕСЃСЃС‚Р°РЅРѕРІР»РµРЅРёСЏ (player + token) РґР»СЏ СЃР°Р№С‚Р°.
     Р’ Р’Рљ РїСЂРѕРіСЂРµСЃСЃ РїСЂРёРІСЏР·Р°РЅ Рє Р°РєРєР°СѓРЅС‚Сѓ Р’РљРѕРЅС‚Р°РєС‚Рµ, РєРѕРґ РЅРµ РЅСѓР¶РµРЅ. */
  function openRecovery() {
    if (!UI.modal) return;
    const C = Sky.Cloud;
    if (isVkContext()) {
      UI.toast('Р’ Р’Рљ РїСЂРѕРіСЂРµСЃСЃ РїСЂРёРІСЏР·Р°РЅ Рє Р°РєРєР°СѓРЅС‚Сѓ Р’РљРѕРЅС‚Р°РєС‚Рµ', 'good', '#i-check');
      return;
    }
    if (!C || C.mode !== 'web' || typeof C.exportRecovery !== 'function') {
      UI.toast('РџРµСЂРµРЅРѕСЃ РґРѕСЃС‚СѓРїРµРЅ РїРѕСЃР»Рµ РІС…РѕРґР° РІ РѕР±Р»Р°РєРѕ', 'bad', '#i-cloud');
      return;
    }

    const exp = C.exportRecovery();
    const code = (exp && exp.ok && exp.code) ? exp.code : '';
    const bodyHTML = [
      '<div class="prof-note">' + icon('shield') +
        '<span>РљРѕРґ РІРѕСЃСЃС‚Р°РЅРѕРІР»РµРЅРёСЏ РѕС‚РєСЂС‹РІР°РµС‚ РґРѕСЃС‚СѓРї Рє РїСЂРѕРіСЂРµСЃСЃСѓ Рё РїРѕРєСѓРїРєР°Рј. ' +
        'РџРµСЂРµРґР°РІР°Р№С‚Рµ РµРіРѕ С‚РѕР»СЊРєРѕ СЃРµР±Рµ: Р»СЋР±РѕР№, РєС‚Рѕ РїРѕР»СѓС‡РёР» РєРѕРґ, СЃРјРѕР¶РµС‚ РІРѕР№С‚Рё РІ Р°РєРєР°СѓРЅС‚.</span></div>',
      code
        ? '<textarea class="prof-recovery-code" readonly rows="3" spellcheck="false">' + esc(code) + '</textarea>'
        : '<div class="prof-note">' + icon('x') + '<span>РљРѕРґ РїРѕРєР° РЅРµРґРѕСЃС‚СѓРїРµРЅ вЂ” РѕР±Р»Р°РєРѕ РµС‰С‘ РЅРµ РїРѕРґРєР»СЋС‡РёР»РѕСЃСЊ. РџРѕРїСЂРѕР±СѓР№С‚Рµ С‡РµСЂРµР· РјРёРЅСѓС‚Сѓ.</span></div>',
      code
        ? '<div class="avatar-actions"><button type="button" class="btn btn-green" data-recovery-copy>' +
          icon('check') + '<span>РЎРєРѕРїРёСЂРѕРІР°С‚СЊ РєРѕРґ</span></button></div>'
        : '',
      '<div class="prof-note">' + icon('people') +
        '<span>Р’РѕСЃСЃС‚Р°РЅРѕРІР»РµРЅРёРµ РЅР° РґСЂСѓРіРѕРј СѓСЃС‚СЂРѕР№СЃС‚РІРµ: РІСЃС‚Р°РІСЊС‚Рµ РєРѕРґ Рё РЅР°Р¶РјРёС‚Рµ В«Р’РѕСЃСЃС‚Р°РЅРѕРІРёС‚СЊВ». ' +
        'РўРµРєСѓС‰РёР№ Р»РѕРєР°Р»СЊРЅС‹Р№ РїСЂРѕРіСЂРµСЃСЃ РЅР° СЌС‚РѕРј СѓСЃС‚СЂРѕР№СЃС‚РІРµ Р±СѓРґРµС‚ Р·Р°РјРµРЅС‘РЅ РѕР±Р»Р°С‡РЅС‹Рј.</span></div>',
      '<input class="prof-recovery-input" type="text" inputmode="text" autocomplete="off" ' +
        'spellcheck="false" placeholder="SKYNEW1.вЂ¦" data-recovery-input>',
      '<div class="avatar-actions"><button type="button" class="btn btn-primary" data-recovery-import>' +
        icon('cloud') + '<span>Р’РѕСЃСЃС‚Р°РЅРѕРІРёС‚СЊ</span></button></div>'
    ].join('');

    const panel = UI.modal({
      title: 'РџРµСЂРµРЅРѕСЃ Р°РєРєР°СѓРЅС‚Р°',
      icon: '#i-shield',
      bodyHTML: bodyHTML,
      actions: [{ label: 'Р—Р°РєСЂС‹С‚СЊ', kind: 'dark', icon: '#i-x' }],
      dismissible: true
    });
    if (!panel) return;

    const copyBtn = panel.querySelector('[data-recovery-copy]');
    if (copyBtn && code) {
      copyBtn.addEventListener('click', function () {
        const done = function () {
          try { UI.toast('РљРѕРґ СЃРєРѕРїРёСЂРѕРІР°РЅ', 'good', '#i-check'); } catch (e) { /* ignore */ }
        };
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(code).then(done, function () { /* fallback РЅРёР¶Рµ */ });
            return;
          }
        } catch (e) { /* fallback */ }
        const ta = panel.querySelector('.prof-recovery-code');
        if (ta) {
          try { ta.focus(); ta.select(); document.execCommand('copy'); done(); }
          catch (e) { UI.toast('Р’С‹РґРµР»РёС‚Рµ РєРѕРґ Рё СЃРєРѕРїРёСЂСѓР№С‚Рµ РІСЂСѓС‡РЅСѓСЋ', 'bad', '#i-x'); }
        }
      });
    }

    const importBtn = panel.querySelector('[data-recovery-import]');
    const input = panel.querySelector('[data-recovery-input]');
    if (importBtn && input) {
      importBtn.addEventListener('click', function () {
        const value = String(input.value || '').trim();
        if (!value) { UI.toast('Р’СЃС‚Р°РІСЊС‚Рµ РєРѕРґ РІРѕСЃСЃС‚Р°РЅРѕРІР»РµРЅРёСЏ', 'bad', '#i-x'); return; }
        const r = C.importRecovery(value);
        if (!r || !r.ok) {
          const text = (r && r.error === 'bad_format') || (r && r.error === 'bad_code')
            ? 'РљРѕРґ РЅРµ РїРѕРґРѕС€С‘Р» вЂ” РїСЂРѕРІРµСЂСЊС‚Рµ, С‡С‚Рѕ СЃРєРѕРїРёСЂРѕРІР°Р»Рё РµРіРѕ С†РµР»РёРєРѕРј'
            : 'РќРµ СѓРґР°Р»РѕСЃСЊ РІРѕСЃСЃС‚Р°РЅРѕРІРёС‚СЊ Р°РєРєР°СѓРЅС‚';
          UI.toast(text, 'bad', '#i-x');
          return;
        }
        try { UI.closeModal(); } catch (e) { /* ignore */ }
        UI.toast('РђРєРєР°СѓРЅС‚ РІРѕСЃСЃС‚Р°РЅРѕРІР»РµРЅ, Р·Р°РіСЂСѓР¶Р°РµРј РїСЂРѕРіСЂРµСЃСЃвЂ¦', 'good', '#i-check');
      });
    }
  }

  UI.openDocuments = openDocuments;

  function render() {
    if (!el) return;
    const m = model();
    if (!m) { closeProfile(true); return; }
    const xi = m.xp;
    const xpLine = xi.max
      ? 'РњР°РєСЃРёРјР°Р»СЊРЅС‹Р№ СѓСЂРѕРІРµРЅСЊ'
      : 'Р”Рѕ СѓСЂ. ' + (m.level + 1) + ': ' + fmt(Math.max(0, xi.need - xi.into)) + ' XP';
    const avSrc = avatarSrc(m.avatar);

    el.innerHTML = [
      '<div class="prof-head">',
      '  <div class="prof-title">РџСЂРѕС„РёР»СЊ</div>',
      '  <button type="button" class="sky-close" data-close aria-label="Р—Р°РєСЂС‹С‚СЊ">' + icon('x') + '</button>',
      '</div>',
      '<div class="prof-body">',
      '  <div class="prof-hero">',
      '    <div class="prof-avatar" role="button" tabindex="0" data-act="avatar" aria-label="РЎРјРµРЅРёС‚СЊ Р°РІР°С‚Р°СЂ">' +
        (avSrc ? '<img src="' + esc(avSrc) + '" alt="РђРІР°С‚Р°СЂ">' : icon('people')) +
        '<span class="prof-avatar-badge">' + pencilSVG('') + '</span>' +
        '<span class="prof-lvl">РЈСЂ. ' + m.level + '</span></div>',
      '    <div class="prof-id">',
      '      <div class="prof-name-row"><span class="prof-name">' + esc(m.name) + '</span>' +
        '<button type="button" class="prof-name-btn' + (m.canName ? '' : ' is-disabled') +
        '" data-act="name" aria-label="РР·РјРµРЅРёС‚СЊ РёРјСЏ"' + (m.canName ? '' : ' aria-disabled="true"') +
        '>' + pencilSVG('') + '</button></div>',
      '      <div class="prof-xp-line"><b>' + fmt(xi.xp || 0) + ' XP</b><span>' + xpLine + '</span></div>',
      '      <span class="prof-xp-bar"><i style="width:' + (xi.pct || 0) + '%"></i></span>',
      '    </div>',
      '  </div>',
      leagueBlock(m.trophies),
      shieldBlock(m.shield),
      '  <div class="prof-chips">',
      '    <div class="prof-chip">' + icon('home') + '<span>' + esc(m.citadelName) + '</span><b>' + m.citadel + '</b></div>',
      '    <div class="prof-chip">' + icon('star') + '<span>РљСѓР±РєРё</span><b>' + fmt(m.trophies) + '</b></div>',
      '  </div>',
      '  <div class="prof-stats">',
      statHTML('swords', 'Р‘РѕРё', fmt(m.stats.attacks)),
      statHTML('shield', 'РџРѕР±РµРґС‹', fmt(m.stats.wins)),
      statHTML('star', 'Р—РІС‘Р·РґС‹', fmt(m.stats.stars)),
      statHTML('gold', 'Р›СѓС‚', fmt(m.stats.loot)),
      '  </div>',
      '  <div class="prof-sec">' + icon('star') + '<span>РќР°РіСЂР°РґС‹ Рё РґРµР»Р°</span></div>',
      '  <div class="prof-actions">',
      '    <button type="button" class="btn btn-green prof-action" data-act="ach">' + icon('star') + '<span>Р”РѕСЃС‚РёР¶РµРЅРёСЏ</span></button>',
      '    <button type="button" class="btn btn-dark prof-action" data-act="defense">' + icon('shield') + '<span>Р–СѓСЂРЅР°Р» Р±СѓСЂСЊ</span></button>',
      '    <button type="button" class="btn btn-green prof-action" data-act="battles">' + icon('swords') + '<span>Р–СѓСЂРЅР°Р» Р±РѕС‘РІ</span></button>',
      '    <button type="button" class="btn btn-dark prof-action" data-act="settings">' + icon('gear') + '<span>РќР°СЃС‚СЂРѕР№РєРё</span></button>',
      '    <button type="button" class="btn btn-dark prof-action" data-act="how">' + icon('check') + '<span>РљР°Рє РёРіСЂР°С‚СЊ</span></button>',
      '    <button type="button" class="btn btn-dark prof-action" data-act="support">' + icon('people') + '<span>РџРѕРґРґРµСЂР¶РєР°</span></button>',
      '    <button type="button" class="btn btn-dark prof-action" data-act="docs">' + icon('shield') + '<span>Р”РѕРєСѓРјРµРЅС‚С‹</span></button>',
      '    <button type="button" class="btn btn-dark prof-action" data-act="recovery">' + icon('cloud') + '<span>РџРµСЂРµРЅРѕСЃ Р°РєРєР°СѓРЅС‚Р°</span></button>',
      '    <button type="button" class="btn btn-red prof-action" data-act="delete">' + icon('trash') + '<span>РЈРґР°Р»РёС‚СЊ РґР°РЅРЅС‹Рµ</span></button>',
      '  </div>',
      versionLabel() ? '  <div class="prof-version">' + esc(versionLabel()) + '</div>' : '',
      '</div>'
    ].join('');

    const closeBtn = el.querySelector('[data-close]');
    if (closeBtn) closeBtn.addEventListener('click', function () { closeProfile(); });
    startShieldTimer();

    const av = el.querySelector('[data-act="avatar"]');
    if (av) {
      av.addEventListener('keydown', function (ev) {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        ev.preventDefault();
        sfx('click');
        openAvatarPicker();
      });
    }

    el.querySelectorAll('[data-act]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        const act = btn.getAttribute('data-act');
        if (act === 'ach') {
          sfx('click');
          if (Sky.openAchievements) Sky.openAchievements();
          else UI.toast('Р”РѕСЃС‚РёР¶РµРЅРёСЏ Р·Р°РіСЂСѓР¶Р°СЋС‚СЃСЏвЂ¦', 'bad', '#i-star');
          return;
        }
        if (act === 'battles') {
          sfx('click');
          if (Sky.Pvp && typeof Sky.Pvp.openJournal === 'function') {
            try { closeProfile(true); Sky.Pvp.openJournal(); return; } catch (e) { /* Р·Р°РіР»СѓС€РєР° */ }
          }
          UI.toast('Р–СѓСЂРЅР°Р» Р±РѕС‘РІ Р·Р°РіСЂСѓР¶Р°РµС‚СЃСЏвЂ¦', 'bad', '#i-swords');
          return;
        }
        if (act === 'defense') {
          sfx('click');
          if (typeof UI.openDefense === 'function') {
            try { closeProfile(true); UI.openDefense(); return; } catch (e) { /* РїРѕРєР°Р·С‹РІР°РµРј Р·Р°РіР»СѓС€РєСѓ */ }
          }
          UI.modal({
            title: 'Р–СѓСЂРЅР°Р» Р±СѓСЂСЊ',
            icon: '#i-shield',
            bodyHTML: '<div class="prof-note">' + icon('shield') +
              '<span>РџРѕРєР° С‚РёС…Рѕ. Р—РґРµСЃСЊ РїРѕСЏРІСЏС‚СЃСЏ РѕС‚С‡С‘С‚С‹ Рѕ Р·Р°С‰РёС‚Рµ РѕСЃС‚СЂРѕРІР°.</span></div>' +
              '<div class="prof-note">' + icon('clock') +
              '<span>Р—Р°РіР»СЏРЅРё РїРѕР·Р¶Рµ вЂ” СЃРѕРІРµС‚ РѕСЃС‚СЂРѕРІР° СЃР»РµРґРёС‚ Р·Р° РїРѕСЂСЏРґРєРѕРј.</span></div>',
            actions: [{ label: 'РџРѕРЅСЏС‚РЅРѕ', kind: 'primary', icon: '#i-check' }],
            dismissible: true
          });
          return;
        }
        if (act === 'settings') {
          sfx('click');
          if (UI.openSettings) UI.openSettings();
          else UI.toast('РќР°СЃС‚СЂРѕР№РєРё Р·Р°РіСЂСѓР¶Р°СЋС‚СЃСЏвЂ¦', 'bad', '#i-gear');
          return;
        }
        if (act === 'how') {
          sfx('click');
          if (UI.openHowTo) UI.openHowTo();
          else UI.toast('РџРѕРґСЃРєР°Р·РєРё Р·Р°РіСЂСѓР¶Р°СЋС‚СЃСЏвЂ¦', 'bad', '#i-star');
          return;
        }
        if (act === 'support') {
          sfx('click');
          const url = (Sky.Config && Sky.Config.SUPPORT_URL) || 'mailto:support@skynew.space';
          try {
            if (/^https?:/i.test(url)) window.open(url, '_blank', 'noopener');
            else window.location.href = url;
          } catch (e) { UI.toast('РџРѕРґРґРµСЂР¶РєР°: ' + url, 'bad', '#i-people'); }
          return;
        }
        if (act === 'docs') {
          sfx('click');
          openDocuments();
          return;
        }
        if (act === 'recovery') {
          sfx('click');
          openRecovery();
          return;
        }
        if (act === 'delete') {
          sfx('click');
          UI.modal({
            title: 'РЈРґР°Р»РёС‚СЊ РјРѕРё РґР°РЅРЅС‹Рµ?',
            icon: '#i-trash',
            bodyHTML: '<div class="prof-note">' + icon('trash') +
              '<span>Р‘СѓРґСѓС‚ СѓРґР°Р»РµРЅС‹ РѕР±Р»Р°С‡РЅС‹Р№ СЃРµР№РІ, РїРѕРєСѓРїРєРё Рё РЅР°СЃС‚СЂРѕР№РєРё РЅР° СЃРµСЂРІРµСЂРµ. Р›РѕРєР°Р»СЊРЅС‹Р№ РїСЂРѕРіСЂРµСЃСЃ С‚РѕР¶Рµ РѕС‡РёСЃС‚РёС‚СЃСЏ. РћС‚РјРµРЅРёС‚СЊ СЌС‚Рѕ РЅРµР»СЊР·СЏ.</span></div>',
            actions: [
              { label: 'РћС‚РјРµРЅР°', kind: 'dark', icon: '#i-x' },
              {
                label: 'РЈРґР°Р»РёС‚СЊ', kind: 'red', icon: '#i-trash',
                onClick: function () {
                  const done = function () {
                    try { localStorage.clear(); } catch (e) { /* ignore */ }
                    window.location.reload();
                  };
                  if (Sky.Cloud && typeof Sky.Cloud.deleteAll === 'function') {
                    Promise.resolve(Sky.Cloud.deleteAll()).then(function (r) {
                      if (r && r.ok) done();
                      else UI.toast('РќРµ СѓРґР°Р»РѕСЃСЊ СѓРґР°Р»РёС‚СЊ РґР°РЅРЅС‹Рµ. РџРѕРїСЂРѕР±СѓР№С‚Рµ РїРѕР·Р¶Рµ.', 'bad', '#i-x');
                    }).catch(function () {
                      UI.toast('РќРµ СѓРґР°Р»РѕСЃСЊ СѓРґР°Р»РёС‚СЊ РґР°РЅРЅС‹Рµ. РџРѕРїСЂРѕР±СѓР№С‚Рµ РїРѕР·Р¶Рµ.', 'bad', '#i-x');
                    });
                  } else {
                    done();
                  }
                }
              }
            ],
            dismissible: true
          });
          return;
        }
        if (act === 'avatar') {
          sfx('click');
          openAvatarPicker();
          return;
        }
        if (act === 'name') {
          const cur = model();
          if (!cur || !cur.canName) {
            UI.toast('РРјСЏ РјРѕР¶РЅРѕ РёР·РјРµРЅРёС‚СЊ С‚РѕР»СЊРєРѕ РѕРґРёРЅ СЂР°Р·', 'bad', '#i-x');
            return;
          }
          sfx('click');
          openNameEditor();
        }
      });
    });
  }

  let el = null;
  let shieldTimer = null;
  let hadDock = false;
  let dockWasHidden = false;
  let fromLoaderMode = false;

  function startShieldTimer() {
    if (shieldTimer) { clearInterval(shieldTimer); shieldTimer = null; }
    if (!el || !el.querySelector('[data-shield-left]')) return;
    shieldTimer = setInterval(function () {
      if (!el || !el.parentNode) {
        clearInterval(shieldTimer);
        shieldTimer = null;
        return;
      }
      const node = el.querySelector('[data-shield-left]');
      if (!node) {
        clearInterval(shieldTimer);
        shieldTimer = null;
        return;
      }
      const left = shieldLeft();
      if (left <= 0) {
        node.textContent = 'РёСЃС‚С‘Рє';
        clearInterval(shieldTimer);
        shieldTimer = null;
        return;
      }
      node.textContent = shieldText(left);
    }, 1000);
  }

  function sceneUI() {
    return document.getElementById('scene-ui') || document.getElementById('ui') || document.body;
  }

  function openProfile(opts) {
    const fromLoader = !!(opts && opts.fromLoader);
    const S = Sky.State;
    if (!S || !S.game) {
      if (UI.toast) UI.toast('РџСЂРѕС„РёР»СЊ Р·Р°РіСЂСѓР¶Р°РµС‚СЃСЏвЂ¦', 'bad', '#i-people');
      return;
    }
    if (el && el.parentNode) {
      render();
      return;
    }
    if (UI.closeShop) UI.closeShop(true);
    if (UI.closeSheet) UI.closeSheet(true);
    if (UI.closeArmy) UI.closeArmy();

    fromLoaderMode = fromLoader;
    if (fromLoader) {
      // Р›РѕР°РґРµСЂ РµС‰С‘ РІРёРґРёРј: РґРѕРє/СЃС†РµРЅР° РЅРµ С‚СЂРѕРіР°РµРј, РїСЂРѕС„РёР»СЊ РІРµС€Р°РµРј РЅР° #app,
      // С‡С‚РѕР±С‹ РѕРЅ РЅРµ РѕРєР°Р·Р°Р»СЃСЏ РІРЅСѓС‚СЂРё СЃРєСЂС‹С‚РѕРіРѕ #ui.
      hadDock = false;
      dockWasHidden = true;
    } else {
      hadDock = !!document.getElementById('dock');
      dockWasHidden = hadDock ? document.getElementById('dock').classList.contains('hidden') : true;
      if (UI.setDockVisible) UI.setDockVisible(false);
    }

    el = document.createElement('div');
    el.className = 'sky-profile panel' + (fromLoader ? ' sky-profile--loader' : '');
    const host = fromLoader
      ? (document.getElementById('app') || document.body)
      : sceneUI();
    host.appendChild(el);
    document.body.classList.add('sky-profile-open');
    if (fromLoader) document.body.classList.add('sky-profile-loading');
    render();
    sfx('open');
  }

  function closeProfile(silent) {
    if (!el) return;
    const wasFromLoader = fromLoaderMode;
    if (shieldTimer) { clearInterval(shieldTimer); shieldTimer = null; }
    if (el.parentNode) el.parentNode.removeChild(el);
    el = null;
    fromLoaderMode = false;
    document.body.classList.remove('sky-profile-open');
    document.body.classList.remove('sky-profile-loading');
    const sc = Sky.Scenes && Sky.Scenes.currentName;
    if (!wasFromLoader && hadDock && UI.setDockVisible && (!sc || sc === 'village')) {
      UI.setDockVisible(!dockWasHidden);
    }
    hadDock = false;
    if (!silent) sfx('click');
  }

  UI.openProfile = openProfile;
  UI.closeProfile = closeProfile;
  UI._profileIsOpen = function () { return !!el; };
  UI._profileModel = model;

  if (Sky.Bus && Sky.Bus.on) {
    Sky.Bus.on('game:changed', function () { if (el) render(); });
    Sky.Bus.on('scene:changed', function () { closeProfile(true); });
    Sky.Bus.on('game:reset', function () { closeProfile(true); });
  }

  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape' && ev.key !== 'Esc') return;
    if (!el) return;
    // РµСЃР»Рё СЃРІРµСЂС…Сѓ РѕС‚РєСЂС‹С‚Р° РјРѕРґР°Р»РєР° вЂ” СЃРЅР°С‡Р°Р»Р° Р·Р°РєСЂС‹РІР°РµРј РµС‘ (СЌС‚Рѕ РґРµР»Р°РµС‚ panels.js)
    if (document.querySelector('#modal-root .modal-bg')) return;
    ev.preventDefault();
    closeProfile();
  });
})();
