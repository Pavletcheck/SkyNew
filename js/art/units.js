/* SkyNew — процедурные юниты (чиби, яркий мультяшный стиль) */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  const Art = (Sky.Art = Sky.Art || {});
  const U = Art.util;

  const OL = '#2b2338';
  const clamp = U.clamp, lerp = U.lerp, poly = U.poly, ell = U.ell, rrect = U.rrect;
  const capsule = U.capsule, line = U.line, star = U.star, glow = U.glow, coin = U.coin;
  const prism = U.prism;

  const FLY = { dirizhablik: 1, sky_serpent: 1, young_serpent: 1, bes: 1, flame_hound: 1, tselitel: 1, grozoderzhets: 1 };

  const SPEC = {
    knight: {
      skin: '#ffd2a8', cloth: '#5b8fe8', cloth2: '#3a64b4', pants: '#33538f',
      belt: '#f6c945', boots: '#4a3a30', hat: 'knight', weapon: 'sword', cape: '#2f55a8', hair: '#8a5a2b'
    },
    arbalest: {
      skin: '#ffd8b0', cloth: '#69bf59', cloth2: '#478f3a', pants: '#5a4a3a',
      belt: '#8a5a2b', boots: '#5b3a20', hat: 'hood', weapon: 'crossbow', hair: '#e08a3a', dress: null
    },
    velikan: {
      skin: '#e8b98a', cloth: '#a8703a', cloth2: '#7a4e26', pants: '#8a5a2b',
      belt: '#6b4522', boots: '#5b3a20', hat: 'none', weapon: 'none', hair: '#b07a3c',
      beard: '#c98a4b', scale: 1.42, big: true
    },
    skripun: {
      skin: '#8fd06a', cloth: '#3f9a4f', cloth2: '#2f7a3c', pants: '#4a3a30',
      belt: '#5b3a20', boots: '#3a2a20', hat: 'leprechaun', weapon: 'none', pot: true,
      beard: '#e0642f', mustache: '#e0642f', bushyBeard: true, curlyBoots: true
    },
    gromoboy: {
      skin: '#ffd2a8', cloth: '#5b4a3a', cloth2: '#3f3228', pants: '#4a3a30',
      belt: '#3f2d1c', boots: '#3f2d1c', hat: 'hardhat', weapon: 'bomb', scale: 0.82
    },
    dirizhablik: { special: 'dirizhablik' },
    charoplet: {
      skin: '#ffd2a8', cloth: '#4a6fd0', cloth2: '#31509c', pants: '#31509c',
      belt: '#f6c945', boots: '#3a2a20', hat: 'charoplet', weapon: 'staff', beard: '#f2eee2', dress: '#4a6fd0'
    },
    tselitel: {
      skin: '#ffd8b0', cloth: '#eef2f8', cloth2: '#cfd8e8', pants: '#dfe6f2',
      belt: '#f6c945', boots: '#cfd8e8', hat: 'none', weapon: 'none', hair: '#ffd27a',
      dress: '#f4f7ff', wings: 'feather', halo: true
    },
    sky_serpent: { special: 'sky_serpent', scale: 1.05 },
    young_serpent: { special: 'sky_serpent', scale: 0.7, baby: true },
    lancer: {
      skin: '#c9d3e6', cloth: '#6b7390', cloth2: '#474e68', pants: '#3f4558',
      belt: '#8e97a8', boots: '#2f3542', hat: 'horns', weapon: 'bigsword', visor: true, scale: 1.12
    },
    zemlekop: {
      skin: '#e8b98a', cloth: '#4f6b8f', cloth2: '#3a506b', pants: '#3a506b',
      belt: '#5b3a20', boots: '#3f2d1c', hat: 'zemlekop', weapon: 'pick', scale: 0.94
    },
    bes: {
      skin: '#a67ae0', cloth: '#5b3f8f', cloth2: '#3b2566', pants: '#5b3f8f',
      belt: '#2c1b4d', boots: '#3b2566', hat: 'none', weapon: 'none', wings: 'bat', scale: 0.8
    },
    kavaleriya: { special: 'kavaleriya' },
    vihrevaya: {
      skin: '#ffd2a8', cloth: '#8a5a3a', cloth2: '#6b4522', pants: '#6b4522',
      belt: '#f6c945', boots: '#4a3a30', hat: 'horns', weapon: 'axe', hair: '#ff6a3a', scale: 1.02
    },
    stone_guard: { special: 'stone_guard' },
    zaklinatelnitsa: {
      skin: '#d8e8d0', cloth: '#6a4b9a', cloth2: '#45306b', pants: '#6a4b9a',
      belt: '#2c1b4d', boots: '#2c1b4d', hat: 'zaklinatelnitsa', weapon: 'staff', dress: '#5a3f8a', hair: '#9a6a3a'
    },
    flame_hound: { special: 'flame_hound' },
    valunshchik: {
      skin: '#7fbfc9', cloth: '#5b4a8f', cloth2: '#3f3166', pants: '#5b4a8f',
      belt: '#f6c945', boots: '#3f2d1c', hat: 'none', weapon: 'boulder', scale: 1.3, big: true
    },
    frost_guard: { special: 'frost_guard' },
    strazh: {
      skin: '#ffc99a', cloth: '#b9c6d8', cloth2: '#7f8fa8', pants: '#58657a',
      belt: '#f6c945', boots: '#4a4a55', hat: 'knight', weapon: 'hammer', hair: '#8a6a4a',
      cape: '#6f7f96', scale: 1.18, big: true
    },
    ohotnica: {
      skin: '#ffd8b0', cloth: '#2f9e9a', cloth2: '#1f7472', pants: '#2f7f7a',
      belt: '#f6c945', boots: '#1f4f4f', hat: 'none', weapon: 'bow', hair: '#d8fbff',
      cape: '#7fd6c2', dress: '#3fb8b0', scale: 1.06
    },
    iskrozhrets: {
      skin: '#ffd2a8', cloth: '#d94a2a', cloth2: '#9a2f1c', pants: '#7a2a1c',
      belt: '#f6c945', boots: '#4a2318', hat: 'none', weapon: 'staff', hair: '#ff8a3c',
      cape: '#ffb347', dress: '#e05a2a', orbCol: '#ffb347', scale: 1.08
    },
    klinok: {
      skin: '#ffe0bb', cloth: '#2f3550', cloth2: '#1f243a', pants: '#1f243a',
      belt: '#f6c945', boots: '#2a2030', hat: 'hood', weapon: 'bigsword', hair: '#ffcf57',
      cape: '#ffcf57', scale: 1.04
    },
    grozoderzhets: {
      skin: '#e8dcff', cloth: '#5f4fc9', cloth2: '#3d3190', pants: '#4a3fa8',
      belt: '#e8dcff', boots: '#2f2880', hat: 'charoplet', weapon: 'staff', hair: '#f2ecff',
      cape: '#9a7cff', wings: 'feather', wingsCol1: '#d8ccff', wingsCol2: '#8f6fff',
      dress: '#6f5fd8', orbCol: '#d8ccff', scale: 1.1
    }
  };

  function darkOutline(ctx) {
    ctx.strokeStyle = OL;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
  }

  /* ------------------------- голова/лицо ------------------------- */
  function drawFace(ctx, c) {
    const t = c.t, anim = c.anim;
    const hx = 2, hy = -42 + c.y, hurt = anim === 'hurt';
    // глаза
    if (!c.visor) {
      if (hurt) {
        line(ctx, hx - 3.2, hy - 1.5, hx - 0.6, hy - 1.5, '#3a2a28', 1.8);
        line(ctx, hx + 3.4, hy - 1.5, hx + 6, hy - 1.5, '#3a2a28', 1.8);
      } else {
        ell(ctx, hx - 2.4, hy - 1, 1.8, 2.1, '#3a2a28', false);
        ell(ctx, hx + 3.8, hy - 1, 1.8, 2.1, '#3a2a28', false);
        ell(ctx, hx - 2.9, hy - 1.7, 0.7, 0.7, '#fff', false);
        ell(ctx, hx + 3.3, hy - 1.7, 0.7, 0.7, '#fff', false);
      }
      // рот
      ctx.beginPath();
      if (hurt) ell(ctx, hx + 0.8, hy + 6, 2, 2.6, '#6b3a3a', false);
      else {
        ctx.arc(hx + 0.8, hy + 4.2, 3, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.strokeStyle = '#8a4a3a';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      // румянец
      ell(ctx, hx - 6.2, hy + 3, 2.4, 1.4, 'rgba(255,120,120,0.28)', false);
      ell(ctx, hx + 7.4, hy + 3, 2.4, 1.4, 'rgba(255,120,120,0.28)', false);
    }
  }

  /* ------------------------- шляпы ------------------------- */
  function drawHat(ctx, spec, c) {
    const kind = spec.hat;
    if (!kind || kind === 'none') return;
    const hx = 2, hy = -42 + c.y;
    const team = c.teamCol || '#4a86e8';
    if (kind === 'knight') {
      // купол
      ctx.beginPath();
      ctx.arc(hx, hy - 0.5, 11.6, Math.PI * 1.02, Math.PI * 1.98);
      ctx.closePath();
      ctx.fillStyle = '#d7dce8';
      ctx.fill();
      darkOutline(ctx);
      ctx.lineWidth = 2.2;
      ctx.stroke();
      // обод
      rrect(ctx, hx - 12, hy - 2.5, 24, 4.5, 2, '#aab2c4', OL, 1.8);
      // наносник
      rrect(ctx, hx + 3.4, hy - 2, 4, 8.5, 2, '#aab2c4', OL, 1.6);
      // плюмаж
      poly(ctx, [[hx - 1, hy - 10], [hx - 5, hy - 21], [hx + 4, hy - 14], [hx + 7, hy - 21], [hx + 6, hy - 9]], team, OL, 1.7);
    } else if (kind === 'hood') {
      // капюшон уже за головой; здесь — поля и шнурок
      ctx.beginPath();
      ctx.moveTo(hx - 13, hy + 1);
      ctx.quadraticCurveTo(hx, hy - 9, hx + 15, hy + 1);
      ctx.strokeStyle = '#478f3a';
      ctx.lineWidth = 3;
      ctx.stroke();
      line(ctx, hx + 9, hy + 4, hx + 11, hy + 10, '#e8cf9a', 1.6);
    } else if (kind === 'charoplet') {
      ell(ctx, hx, hy - 8, 17, 4.5, '#3a5cb8', OL, 1.8);
      ctx.beginPath();
      ctx.moveTo(hx - 10, hy - 9);
      ctx.quadraticCurveTo(hx - 6, hy - 26, hx + 3, hy - 33);
      ctx.quadraticCurveTo(hx + 9, hy - 30, hx + 12, hy - 22);
      ctx.quadraticCurveTo(hx + 6, hy - 20, hx + 10, hy - 9);
      ctx.closePath();
      ctx.fillStyle = '#4a6fd0';
      ctx.fill();
      darkOutline(ctx);
      ctx.lineWidth = 2.2;
      ctx.stroke();
      star(ctx, hx + 1, hy - 19, 3.4, P_GOLD, false);
      rrect(ctx, hx - 10, hy - 11, 20, 3.5, 1.5, P_GOLD, OL, 1.4);
    } else if (kind === 'zaklinatelnitsa') {
      ell(ctx, hx, hy - 6, 19, 5, '#45306b', OL, 1.8);
      ctx.beginPath();
      ctx.moveTo(hx - 10, hy - 8);
      ctx.quadraticCurveTo(hx - 4, hy - 30, hx + 8, hy - 38);
      ctx.quadraticCurveTo(hx + 3, hy - 27, hx + 12, hy - 8);
      ctx.closePath();
      ctx.fillStyle = '#6a4b9a';
      ctx.fill();
      darkOutline(ctx);
      ctx.lineWidth = 2.2;
      ctx.stroke();
      rrect(ctx, hx - 6, hy - 14, 12, 4, 1.5, '#f6c945', OL, 1.2);
    } else if (kind === 'crown') {
      poly(ctx, [[hx - 11, hy - 8], [hx - 11, hy - 17], [hx - 5, hy - 12], [hx, hy - 20], [hx + 5, hy - 12], [hx + 11, hy - 17], [hx + 11, hy - 8]], P_GOLD, P_GOLD_D, 1.8);
      ell(ctx, hx, hy - 11, 2.2, 2.2, '#e5533d', false);
    } else if (kind === 'queencrown') {
      poly(ctx, [[hx - 10, hy - 8], [hx - 9, hy - 16], [hx - 4, hy - 12], [hx, hy - 19], [hx + 4, hy - 12], [hx + 9, hy - 16], [hx + 10, hy - 8]], P_GOLD, P_GOLD_D, 1.6);
      ell(ctx, hx, hy - 12, 2, 2, '#c96ff0', false);
      ell(ctx, hx - 6, hy - 10, 1.4, 1.4, '#57d36b', false);
      ell(ctx, hx + 6, hy - 10, 1.4, 1.4, '#57d36b', false);
    } else if (kind === 'zemlekop') {
      ctx.beginPath();
      ctx.arc(hx, hy - 2, 11.8, Math.PI * 1.02, Math.PI * 1.98);
      ctx.closePath();
      ctx.fillStyle = '#f6c945';
      ctx.fill();
      darkOutline(ctx);
      ctx.lineWidth = 2.2;
      ctx.stroke();
      rrect(ctx, hx - 13, hy - 3, 26, 4, 2, '#e0a92a', OL, 1.7);
      // фонарь
      ell(ctx, hx, hy - 13, 3.4, 3.4, '#fff7c0', OL, 1.4);
      glow(ctx, hx, hy - 13, 10, 'rgba(255,245,150,0.55)');
    } else if (kind === 'hardhat') {
      ctx.beginPath();
      ctx.arc(hx, hy - 2, 11, Math.PI * 1.02, Math.PI * 1.98);
      ctx.closePath();
      ctx.fillStyle = '#ffd257';
      ctx.fill();
      darkOutline(ctx);
      ctx.lineWidth = 2.2;
      ctx.stroke();
      rrect(ctx, hx - 12, hy - 3, 24, 4, 2, '#e0a92a', OL, 1.7);
      // очки
      rrect(ctx, hx - 9, hy - 2, 8, 5, 2, '#9fd8ff', OL, 1.4);
      rrect(ctx, hx + 2, hy - 2, 8, 5, 2, '#9fd8ff', OL, 1.4);
      line(ctx, hx - 1, hy, hx + 2, hy, '#5b6577', 1.6);
    } else if (kind === 'horns') {
      ctx.beginPath();
      ctx.arc(hx, hy - 1, 11.6, Math.PI * 1.02, Math.PI * 1.98);
      ctx.closePath();
      ctx.fillStyle = spec.visor ? '#8e97a8' : '#cfd4e2';
      ctx.fill();
      darkOutline(ctx);
      ctx.lineWidth = 2.2;
      ctx.stroke();
      rrect(ctx, hx - 12, hy - 2, 24, 4, 2, spec.visor ? '#5b6577' : '#aab2c4', OL, 1.6);
      // рога
      poly(ctx, [[hx - 9, hy - 7], [hx - 18, hy - 15], [hx - 13, hy - 5]], '#f2e3c4', OL, 1.6);
      poly(ctx, [[hx + 9, hy - 7], [hx + 19, hy - 14], [hx + 13, hy - 5]], '#f2e3c4', OL, 1.6);
      if (spec.visor) {
        rrect(ctx, hx - 10, hy - 4, 21, 5.5, 2, '#3a4152', OL, 1.6);
        ell(ctx, hx - 4, hy - 1.5, 1.8, 1.6, '#8fe6ff', false);
        ell(ctx, hx + 4, hy - 1.5, 1.8, 1.6, '#8fe6ff', false);
      }
    } else if (kind === 'leprechaun') {
      // зелёный цилиндр с пряжкой
      ell(ctx, hx, hy - 6.5, 13.5, 4.2, '#2f7a3c', OL, 1.9);
      ell(ctx, hx, hy - 6.5, 13.5, 4.2, false, '#57b566', 1.2);
      rrect(ctx, hx - 8.6, hy - 24, 17.2, 19, 3.4, '#46a857', OL, 2.2);
      rrect(ctx, hx - 6, hy - 22, 3.4, 15, 1.5, 'rgba(255,255,255,0.28)', false);
      rrect(ctx, hx - 8.6, hy - 12.5, 17.2, 5, 1.4, '#22321f', false);
      rrect(ctx, hx - 4, hy - 13.6, 8, 7.4, 1.6, P_GOLD, '#8a5a10', 1.3);
      rrect(ctx, hx - 1.6, hy - 11.9, 3.2, 4.2, 0.9, '#22321f', false);
      // трилистник на тулье
      ell(ctx, hx + 5.6, hy - 19, 1.9, 1.6, '#8ee06a', '#2f7a3c', 1);
      ell(ctx, hx + 7.6, hy - 20.4, 1.9, 1.6, '#8ee06a', '#2f7a3c', 1);
      ell(ctx, hx + 7.4, hy - 17.6, 1.9, 1.6, '#8ee06a', '#2f7a3c', 1);
    }
  }

  const P_GOLD = '#f6c945', P_GOLD_D = '#c48f1c';

  /* ------------------------- чiби-тело ------------------------- */
  function chibi(ctx, c) {
    const t = c.t || 0, anim = c.anim || 'idle';
    const walk = anim === 'walk', atk = anim === 'attack', hurt = anim === 'hurt';
    const bob = hurt ? Math.sin(t * 0.05) * 2 : walk ? Math.abs(Math.sin(t * 0.012)) * 3.2 : Math.sin(t * 0.004) * 1.4;
    const leg = walk ? Math.sin(t * 0.012) * 7 : 0;
    const y = -bob;
    const skin = c.skin, cloth = c.cloth, c2 = c.cloth2, pants = c.pants || c2;
    const boots = c.boots || '#4a3a30';
    const team = c.teamCol;
    const headX = 2, headY = -42 + y, headR = 11;

    // плащ
    if (c.cape) {
      const sway = Math.sin(t * 0.004) * 2;
      poly(ctx, [[-7, -31 + y], [-15 + sway, -9 + y], [-8, -6 + y], [-1, -28 + y]], c.cape, OL, 2);
    }

    // крылья за спиной
    if (c.wings) drawWings(ctx, headX - 2, -31 + y, c.wings, t, c.wingsCol1, c.wingsCol2);

    // дальняя рука
    capsule(ctx, -6, -28 + y, -12, -18 + y, 6, c2, OL, 2.1);
    ell(ctx, -12, -18 + y, 3.4, 3.4, skin, OL, 1.5);

    // ноги
    capsule(ctx, -4, -15 + y, -5 + leg * 0.6, -3, 7, pants, OL, 2.1);
    rrect(ctx, -10 + leg * 0.6, -4, 11, 5, 2.4, boots, OL, 1.7);
    capsule(ctx, 4, -15 + y, 5 - leg * 0.6, -3, 7, pants, OL, 2.1);
    rrect(ctx, -1 - leg * 0.6, -4, 11, 5, 2.4, boots, OL, 1.7);
    // загнутые носы башмаков (лепрекон)
    if (c.curlyBoots) {
      for (const bx of [-10 + leg * 0.6, -1 - leg * 0.6]) {
        ctx.beginPath();
        ctx.moveTo(bx + 7.4, -6.4);
        ctx.quadraticCurveTo(bx + 13.6, -6.6, bx + 14.2, -11);
        ctx.quadraticCurveTo(bx + 14.4, -14.4, bx + 11.2, -13.6);
        ctx.quadraticCurveTo(bx + 12.4, -11.2, bx + 10.8, -9.2);
        ctx.quadraticCurveTo(bx + 9.4, -7.4, bx + 7.4, -7.8);
        ctx.closePath();
        ctx.fillStyle = boots;
        ctx.fill();
        ctx.strokeStyle = OL;
        ctx.lineWidth = 1.5;
        ctx.lineJoin = 'round';
        ctx.stroke();
        ell(ctx, bx + 4.4, -5.6, 2.4, 1.1, 'rgba(255,255,255,0.18)', false);
      }
    }

    // юбка/мантия
    if (c.dress) {
      ctx.beginPath();
      ctx.moveTo(-8, -20 + y);
      ctx.lineTo(-13, 0 + y);
      ctx.quadraticCurveTo(0, 3 + y, 13, 0 + y);
      ctx.lineTo(8, -20 + y);
      ctx.closePath();
      ctx.fillStyle = c.dress;
      ctx.fill();
      darkOutline(ctx);
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    // торс
    ctx.beginPath();
    ctx.moveTo(-8.5, -31 + y);
    ctx.quadraticCurveTo(-10.5, -17 + y, -7.5, -11 + y);
    ctx.lineTo(7.5, -11 + y);
    ctx.quadraticCurveTo(10.5, -17 + y, 8.5, -31 + y);
    ctx.quadraticCurveTo(0, -35 + y, -8.5, -31 + y);
    ctx.closePath();
    ctx.fillStyle = cloth;
    ctx.fill();
    darkOutline(ctx);
    ctx.lineWidth = 2.3;
    ctx.stroke();
    // пояс
    rrect(ctx, -8, -18 + y, 16, 4.5, 1.6, c.belt || c2, OL, 1.6);
    // пряжка
    if (c.belt) ell(ctx, 0, -15.8 + y, 2, 2, P_GOLD, P_GOLD_D, 1);

    // передняя рука (в атаке поднимается)
    const asw = atk ? Math.sin(t * 0.018) : 0;
    const hx = 14 + (atk ? 3 - Math.max(0, asw) * 3 : 0);
    const hy = -17 + y - (atk ? Math.max(0, asw) * 10 : 0);
    capsule(ctx, 9, -28 + y, hx - 3, hy - 3, 6, cloth, OL, 2.1);
    // наплечник/кант команды
    if (team) {
      rrect(ctx, 5, -31 + y, 7, 5.5, 2.4, team, OL, 1.5);
      rrect(ctx, -11, -30 + y, 5.5, 4.5, 2, team, OL, 1.4);
    }
    ell(ctx, hx, hy, 3.4, 3.4, skin, OL, 1.5);

    // голова
    if (c.hair && !c.hatWide) {
      ell(ctx, headX - 1, headY - 1, headR + 1, headR + 1, c.hair, false);
    }
    if (c.hat === 'hood') {
      ell(ctx, headX, headY - 1, headR + 2.6, headR + 2.4, '#69bf59', OL, 2.2);
      poly(ctx, [[headX - 11, headY - 4], [headX - 19, headY - 13], [headX - 8, headY - 12]], '#69bf59', OL, 1.8);
    }
    ell(ctx, headX, headY, headR, headR, skin, OL, 2.3);
    // ушки
    if (c.hat === 'leprechaun') {
      poly(ctx, [[headX - 9, headY - 1], [headX - 17, headY - 5], [headX - 9, headY + 4]], c.skin, OL, 1.7);
      poly(ctx, [[headX + 11, headY - 1], [headX + 19, headY - 5], [headX + 11, headY + 4]], c.skin, OL, 1.7);
    } else {
      ell(ctx, headX - 10, headY + 1, 2.4, 2.8, skin, OL, 1.4);
      ell(ctx, headX + 10, headY + 1, 2.4, 2.8, skin, OL, 1.4);
    }

    drawFace(ctx, { t, anim, y, visor: c.visor });
    drawHat(ctx, c, { y, teamCol: team });

    // борода
    if (c.beard) {
      if (c.bushyBeard) {
        // пышная борода лепрекона
        ctx.beginPath();
        ctx.moveTo(headX - 9.5, headY + 3);
        ctx.quadraticCurveTo(headX - 13, headY + 16, headX - 4, headY + 23);
        ctx.quadraticCurveTo(headX, headY + 26, headX + 4, headY + 23);
        ctx.quadraticCurveTo(headX + 13, headY + 16, headX + 9.5, headY + 3);
        ctx.quadraticCurveTo(headX, headY + 9, headX - 9.5, headY + 3);
        ctx.closePath();
        ctx.fillStyle = c.beard;
        ctx.fill();
        darkOutline(ctx);
        ctx.lineWidth = 1.8;
        ctx.stroke();
        line(ctx, headX - 5, headY + 12, headX - 3, headY + 20, 'rgba(150,55,20,0.55)', 1.4);
        line(ctx, headX + 4, headY + 13, headX + 2, headY + 21, 'rgba(150,55,20,0.55)', 1.4);
        ell(ctx, headX - 2, headY + 15, 2.2, 3, 'rgba(255,170,120,0.28)', false);
      } else {
        ctx.beginPath();
        ctx.moveTo(headX - 7, headY + 5);
        ctx.quadraticCurveTo(headX - 5, headY + 16, headX, headY + 17);
        ctx.quadraticCurveTo(headX + 5, headY + 16, headX + 7, headY + 5);
        ctx.quadraticCurveTo(headX, headY + 9, headX - 7, headY + 5);
        ctx.closePath();
        ctx.fillStyle = c.beard;
        ctx.fill();
        darkOutline(ctx);
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }
    // усы
    if (c.mustache) {
      ell(ctx, headX - 4, headY + 5, 4, 1.8, c.mustache, false);
      ell(ctx, headX + 5, headY + 5, 4, 1.8, c.mustache, false);
    }
    // аура лечения
    if (c.halo) {
      const pulse = 0.35 + Math.sin(t * 0.004) * 0.12;
      ctx.save();
      ctx.globalAlpha *= pulse;
      glow(ctx, 0, -26 + y, 32, 'rgba(255,255,200,0.55)');
      ctx.restore();
      ell(ctx, headX, headY - 17, 8, 2.4, false, 'rgba(255,240,150,0.9)', 2);
    }

    return { hand: { x: hx, y: hy }, head: { x: headX, y: headY }, y, atk };
  }

  function drawWings(ctx, x, y, kind, t, c1, c2) {
    const flap = Math.sin(t * 0.009) * 0.35 + 0.15;
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(s, 1);
      ctx.rotate(flap * s * 0.9);
      if (kind === 'bat') {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(-16, -20, -30, -14);
        ctx.quadraticCurveTo(-24, -6, -27, 2);
        ctx.quadraticCurveTo(-19, -3, -16, 5);
        ctx.quadraticCurveTo(-8, 0, 0, 7);
        ctx.closePath();
        ctx.fillStyle = c1 || '#8a5fd0';
        ctx.fill();
        darkOutline(ctx);
        ctx.lineWidth = 1.8;
        ctx.stroke();
        line(ctx, 0, 0, -25, -12, c2 || '#5b3f8f', 1.4);
        line(ctx, 0, 2, -22, -5, c2 || '#5b3f8f', 1.2);
      } else {
        // перьевые крылья
        for (let i = 0; i < 3; i++) {
          ctx.save();
          ctx.rotate(-0.35 - i * 0.18);
          ell(ctx, -10 - i * 6, -2 - i * 3, 13 - i * 2, 5.2, i === 2 ? (c2 || '#dfe6f2') : (c1 || '#ffffff'), OL, 1.6);
          ctx.restore();
        }
      }
      ctx.restore();
    }
  }

  /* ------------------------- оружие ------------------------- */
  function drawWeapon(ctx, kind, hand, t, atk, spec) {
    const swing = atk ? (0.5 + 0.5 * Math.sin(t * 0.018)) : 0;
    if (kind === 'crossbow') {
      const pull = atk ? (0.35 + 0.65 * Math.max(0, Math.sin(t * 0.018))) * 6 : 0.6;
      const ang = atk ? (-0.12 + Math.sin(t * 0.018) * 0.07) : -0.04;
      ctx.save();
      ctx.translate(hand.x + 2, hand.y - 3);
      ctx.rotate(ang);

      // ложе с прикладом и стальным наконечником
      rrect(ctx, -16, -4, 42, 8, 3, '#b07a3c', OL, 2.2);
      rrect(ctx, -18, -6, 5, 12, 2, '#5b6577', OL, 1.4);
      rrect(ctx, 23, -5.5, 8, 11, 2, '#8e97a8', OL, 1.6);
      line(ctx, -11, -1.2, 27, -1.2, '#7a4a22', 1.2);

      // дуги
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(7, 0);
        ctx.quadraticCurveTo(23, s * 10, 15, s * 19);
        ctx.strokeStyle = OL;
        ctx.lineWidth = 5.6;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.strokeStyle = '#c9d3e6';
        ctx.lineWidth = 2.8;
        ctx.stroke();
        poly(ctx, [[15, s * 19], [20, s * 24], [13, s * 22]], '#dfe7f5', OL, 1.1);
        ell(ctx, 17, s * 18, 1.4, 1.4, P_GOLD, P_GOLD_D, 0.8);
      }

      // тетива к замку
      const nut = 2 - pull;
      ctx.beginPath();
      ctx.moveTo(15, -19);
      ctx.lineTo(nut, 0);
      ctx.lineTo(15, 19);
      ctx.strokeStyle = OL;
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.strokeStyle = '#f2eee2';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ell(ctx, nut, 0, 2.2, 2.2, '#5b6577', OL, 1);

      // болт
      const bx = atk ? 4 + Math.max(0, Math.sin(t * 0.018)) * 8 : 0;
      line(ctx, nut + 2 + bx, -1.5, 31 + bx, -1.5, '#c9a06a', 2.4);
      poly(ctx, [[38 + bx, -1.5], [30 + bx, -5.5], [30 + bx, 2.5]], '#dfe7f5', OL, 1.2);
      poly(ctx, [[nut + 2 + bx, -1.5], [nut + 8 + bx, -4.5], [nut + 8 + bx, 1.5]], '#e5533d', false);

      // стремя и ворот
      ctx.beginPath();
      ctx.arc(31, 6, 3.4, 0.1, Math.PI - 0.1);
      ctx.strokeStyle = '#8e97a8';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ell(ctx, -12, 5, 2.4, 2.4, '#8e97a8', OL, 1);
      line(ctx, -12, 5, -8, 8, '#5b6577', 1.4);

      // кисть на рукояти
      if (spec && spec.skin) ell(ctx, 0, 0, 2.2, 2.2, spec.skin, OL, 1);

      // искра выстрела
      if (atk && Math.sin(t * 0.018) > 0.6) {
        star(ctx, 37 + bx, -2, 2.6, 'rgba(255,240,180,0.95)', false);
      }
      ctx.restore();
      return;
    }
    if (kind === 'bow') {
      const pull = atk ? Math.max(0, Math.sin(t * 0.012)) * 6 : 0;
      ctx.save();
      ctx.translate(hand.x + 3, hand.y - 2);
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.quadraticCurveTo(14, 0, 0, 16);
      ctx.strokeStyle = OL;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.strokeStyle = spec.bowCol || '#8a5a2b';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      // тетива
      ctx.beginPath();
      ctx.moveTo(0, -15);
      ctx.lineTo(-4 + pull, 0);
      ctx.lineTo(0, 15);
      ctx.strokeStyle = '#f2eee2';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      if (atk) {
        line(ctx, -4 + pull, 0, 22, 0, '#c9a06a', 2.6);
        poly(ctx, [[26, 0], [20, -3.5], [20, 3.5]], '#dfe7f5', OL, 1.2);
      }
      ctx.restore();
      return;
    }
    if (kind === 'staff') {
      ctx.save();
      ctx.translate(hand.x, hand.y + 4);
      ctx.rotate(-1.42 + (atk ? Math.sin(t * 0.018) * 0.18 : 0));
      line(ctx, -4, 0, 34, 0, OL, 5);
      line(ctx, -4, 0, 34, 0, '#8a5a2b', 2.8);
      const orb = spec.orbCol || '#7ee8ff';
      glow(ctx, 40, 0, 16, spec.orbGlow || 'rgba(120,230,255,0.6)');
      ell(ctx, 40, 0, 5.5, 5.5, orb, OL, 1.8);
      ell(ctx, 38.5, -1.5, 1.8, 1.8, 'rgba(255,255,255,0.85)', false);
      ctx.restore();
      return;
    }
    if (kind === 'bomb') {
      ctx.save();
      ctx.translate(hand.x + 3, hand.y + 1);
      const pulse = 0.65 + Math.sin(t * 0.02) * 0.35;
      ell(ctx, 0, 0, 10, 10, '#2b303b', OL, 2.4);
      ell(ctx, -3, -3, 3, 2.2, 'rgba(255,255,255,0.3)', false);
      line(ctx, 3, -9, 8, -15, '#8a6a3a', 2);
      ctx.save();
      ctx.globalAlpha *= pulse;
      star(ctx, 9, -17, 4.5, '#ffd25a', false);
      ctx.restore();
      ctx.restore();
      return;
    }
    // оружие на рукояти
    let ang;
    if (kind === 'hammer' && spec.idleHammer != null) ang = -1.35;
    else ang = atk ? (-2.25 + swing * 2.5) : (-0.95 + Math.sin(t * 0.004) * 0.05);
    ctx.save();
    ctx.translate(hand.x, hand.y);
    ctx.rotate(ang);
    if (kind === 'sword') {
      rrect(ctx, -9, -2.4, 10, 4.8, 2, '#8a5a2b', OL, 1.5);
      rrect(ctx, -1, -6, 4, 12, 1.5, P_GOLD, OL, 1.4);
      poly(ctx, [[2, -4], [26, -2.8], [32, 0], [26, 2.8], [2, 4]], '#dfe7f5', OL, 1.8);
      line(ctx, 6, -2, 24, -1, '#ffffff', 1.6);
    } else if (kind === 'bigsword') {
      rrect(ctx, -10, -2.6, 12, 5.2, 2, '#5b3a20', OL, 1.6);
      rrect(ctx, -1, -8, 5, 16, 2, '#b8a06a', OL, 1.5);
      poly(ctx, [[2, -6], [30, -4], [37, 0], [30, 4], [2, 6]], '#c9d3e6', OL, 2);
      line(ctx, 7, -3, 28, -1.5, '#ffffff', 1.8);
      line(ctx, 7, 3, 28, 1.5, '#8e97a8', 1.2);
    } else if (kind === 'hammer') {
      rrect(ctx, -8, -2.8, 22, 5.6, 2.4, '#8a5a2b', OL, 1.8);
      rrect(ctx, 12, -9, 14, 18, 3, '#9aa6bb', OL, 2);
      rrect(ctx, 14, -6, 10, 12, 2, '#c9d3e6', false);
      line(ctx, 15, -5, 15, 5, '#eef3ff', 1.6);
    } else if (kind === 'axe') {
      rrect(ctx, -9, -2.4, 28, 4.8, 2, '#8a5a2b', OL, 1.7);
      poly(ctx, [[14, -2], [26, -12], [33, -4], [26, 6], [14, 3]], '#c9d3e6', OL, 1.9);
      poly(ctx, [[16, -1], [26, -8], [26, 3]], '#eef3ff', false);
    } else if (kind === 'pick') {
      rrect(ctx, -7, -2.2, 30, 4.4, 2, '#8a5a2b', OL, 1.6);
      ctx.beginPath();
      ctx.moveTo(18, -1);
      ctx.quadraticCurveTo(28, -12, 38, -8);
      ctx.quadraticCurveTo(30, -4, 20, 2);
      ctx.closePath();
      ctx.fillStyle = '#9aa6bb';
      ctx.fill();
      darkOutline(ctx);
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else if (kind === 'club') {
      rrect(ctx, -7, -2.4, 20, 4.8, 2, '#8a5a2b', OL, 1.7);
      ell(ctx, 20, 0, 8, 7, '#a8703a', OL, 1.8);
      line(ctx, 17, -3, 18, 0, '#6b4522', 1.2);
    }
    ctx.restore();
  }

  /* ------------------------- кастомные юниты ------------------------- */
  function drawDragon(ctx, o, spec) {
    const t = o.time, atk = o.anim === 'attack', hurt = o.anim === 'hurt';
    const baby = !!spec.baby;
    const flap = Math.sin(t * (atk ? 0.016 : 0.008)) * (baby ? 0.55 : 0.45);
    const bob = Math.sin(t * 0.003) * 1.4;
    const body = baby ? '#6fc9e8' : '#6fbf5a';
    const bodyD = baby ? '#3f8fb8' : '#3f8f3a';
    const bodyL = baby ? '#b8f0ff' : '#b8e89a';
    const wing = baby ? '#b08ae8' : '#ef8a4a';
    const wingD = baby ? '#7a5ac0' : '#c2562a';
    const belly = baby ? '#e8fbff' : '#e2f2b8';
    const headX = baby ? 17 : 24, headY = baby ? -43 : -50;

    // хвост
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-10, -24 + bob);
    ctx.quadraticCurveTo(-32, -28, -38, -14);
    ctx.quadraticCurveTo(-30, -18, -22, -16);
    ctx.closePath();
    ctx.fillStyle = bodyD;
    ctx.fill();
    darkOutline(ctx);
    ctx.lineWidth = 2;
    ctx.stroke();
    poly(ctx, [[-38, -14], [-46, -19], [-41, -9]], wingD, OL, 1.6);
    ctx.restore();

    // крылья
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(-3, -34 + bob);
      ctx.scale(s, 1);
      ctx.rotate(0.12 + s * flap * 0.5);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-20, -26, -42, -22 + flap * 6);
      ctx.quadraticCurveTo(-34, -10, -36, -2);
      ctx.quadraticCurveTo(-24, -8, -19, 0);
      ctx.quadraticCurveTo(-10, -4, 0, 3);
      ctx.closePath();
      ctx.fillStyle = wing;
      ctx.fill();
      darkOutline(ctx);
      ctx.lineWidth = 2;
      ctx.stroke();
      line(ctx, 0, 0, -38, -20, wingD, 1.8);
      line(ctx, -8, -2, -32, -12, wingD, 1.4);
      ctx.restore();
    }

    // тело
    ell(ctx, -2, -27 + bob, 20, 15, body, OL, 2.4);
    ell(ctx, -1, -23 + bob, 12, 9, belly, false);
    // шипы
    for (let i = 0; i < 3; i++) {
      poly(ctx, [[-12 + i * 7, -39 + bob], [-8 + i * 7, -46 + bob], [-4 + i * 7, -38 + bob]], wingD, OL, 1.4);
    }
    // лапы
    for (const s of [-1, 1]) {
      rrect(ctx, s * 8 - 4, -15 + bob, 9, 11, 4, bodyD, OL, 1.7);
      ell(ctx, s * 8 + 1, -5 + bob, 5, 2.2, bodyL, OL, 1.3);
    }
    // шея и голова
    ctx.beginPath();
    ctx.moveTo(10, -36 + bob);
    ctx.quadraticCurveTo(headX - 8, -38 + bob, headX - 4, headY + 6 + bob);
    ctx.lineTo(headX - 12, headY + 10 + bob);
    ctx.lineTo(6, -26 + bob);
    ctx.closePath();
    ctx.fillStyle = body;
    ctx.fill();
    darkOutline(ctx);
    ctx.lineWidth = 2.3;
    ctx.stroke();
    ell(ctx, headX, headY + bob, baby ? 12 : 13, baby ? 10 : 11, body, OL, 2.3);
    // морда
    ell(ctx, headX + 10, headY + 3 + bob, baby ? 9 : 10, baby ? 6.5 : 7, bodyL, OL, 2);
    // ноздри
    ell(ctx, headX + 15, headY + 1 + bob, 1.2, 1, bodyD, false);
    // глаза
    ell(ctx, headX + 2, headY - 3 + bob, 2.2, 2.6, '#2a2530', false);
    ell(ctx, headX + 2.6, headY - 4 + bob, 0.8, 0.8, '#fff', false);
    if (hurt) line(ctx, headX - 1, headY - 5, headX + 5, headY - 4, '#2a2530', 1.4);
    // рожки
    poly(ctx, [[headX - 5, headY - 8 + bob], [headX - 8, headY - 18 + bob], [headX - 1, headY - 10 + bob]], '#f2e3c4', OL, 1.6);
    poly(ctx, [[headX + 3, headY - 9 + bob], [headX + 2, headY - 18 + bob], [headX + 7, headY - 9 + bob]], '#f2e3c4', OL, 1.5);
    // гребень
    poly(ctx, [[headX - 9, headY - 7 + bob], [headX - 15, headY - 14 + bob], [headX - 11, headY - 3 + bob]], wingD, OL, 1.4);
    // огонь при атаке
    if (atk) {
      const f = 0.65 + Math.sin(t * 0.03) * 0.25;
      ctx.save();
      ctx.globalAlpha *= f;
      ell(ctx, headX + 24, headY + 4 + bob, 8, 5, 'rgba(255,160,60,0.9)', false);
      ell(ctx, headX + 34, headY + 4 + bob, 10, 6, 'rgba(255,120,40,0.65)', false);
      ell(ctx, headX + 46, headY + 4 + bob, 8, 5, 'rgba(255,90,40,0.35)', false);
      ell(ctx, headX + 22, headY + 3 + bob, 4, 2.6, 'rgba(255,240,150,0.95)', false);
      ctx.restore();
    }
  }

  function drawBalloon(ctx, o) {
    const t = o.time, anim = o.anim, atk = anim === 'attack';
    const bob = Math.sin(t * 0.0026) * 2.2;
    const spin = t * 0.028;
    const atkP = atk ? 0.5 + 0.5 * Math.sin(t * 0.018) : 0;
    const cy = -64 + bob;
    const tilt = anim === 'walk' ? 0.06 : (atk ? -0.10 - 0.08 * atkP : 0);

    ctx.save();
    ctx.translate(0, cy);
    ctx.rotate(tilt);

    // --- tail fins / rudder (behind the hull) ---
    ctx.beginPath();
    ctx.moveTo(-26, -4); ctx.lineTo(-44, -24); ctx.lineTo(-31, -26); ctx.lineTo(-16, -8);
    ctx.closePath(); ctx.fillStyle = '#8f2a1f'; ctx.fill();
    darkOutline(ctx); ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-27, 2); ctx.lineTo(-44, 16); ctx.lineTo(-31, 18); ctx.lineTo(-16, 8);
    ctx.closePath(); ctx.fillStyle = '#c0392b'; ctx.fill();
    darkOutline(ctx); ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-34, 8); ctx.lineTo(-46, 4); ctx.lineTo(-47, 12); ctx.lineTo(-36, 15);
    ctx.closePath(); ctx.fillStyle = '#f6c945'; ctx.fill();
    darkOutline(ctx); ctx.lineWidth = 1.8; ctx.stroke();

    // --- hull (elongated rounded airship body) ---
    ctx.beginPath();
    ctx.ellipse(0, 0, 34, 14, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#d4503c';
    ctx.fill();
    darkOutline(ctx); ctx.lineWidth = 2.4; ctx.stroke();
    // nose cap
    ctx.beginPath();
    ctx.ellipse(29, 0, 10, 12, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#e4674e'; ctx.fill();
    darkOutline(ctx); ctx.lineWidth = 1.6; ctx.stroke();

    // cream / gold bands + portholes (clipped to the hull)
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, 0, 33, 13, 0, 0, Math.PI * 2);
    ctx.clip();
    for (const bx of [-20, 0, 20]) {
      ctx.beginPath();
      ctx.ellipse(bx, 0, 3.4, 14, 0, 0, Math.PI * 2);
      ctx.fillStyle = bx === 0 ? '#f6c945' : '#f2e3c4';
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.ellipse(-6, -6, 22, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // portholes
    for (const px of [-9, 11]) {
      ell(ctx, px, -1, 2.6, 2.6, '#bfe8ff', false);
      ell(ctx, px + 0.7, -1.7, 0.8, 0.8, 'rgba(255,255,255,0.8)', false);
    }
    // gold trim ring behind the nose
    ctx.beginPath();
    ctx.ellipse(21, 0, 2.2, 12.4, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#ffe48f'; ctx.fill();
    darkOutline(ctx); ctx.lineWidth = 1.2; ctx.stroke();

    // --- side propeller on a pylon ---
    ctx.save();
    ctx.translate(-4, 5);
    rrect(ctx, -3, -9, 6, 18, 2, '#565f72', OL, 1.4);
    ctx.translate(0, 0);
    ctx.rotate(spin);
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI * 2) / 3);
      ctx.beginPath();
      ctx.ellipse(0, -12, 3.2, 11, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#e9edf7'; ctx.fill();
      darkOutline(ctx); ctx.lineWidth = 1.5; ctx.stroke();
      ctx.restore();
    }
    ell(ctx, 0, 0, 3.4, 3.4, '#f6c945', OL, 1.4);
    ctx.restore();

    // --- gondola + struts ---
    line(ctx, -13, 8, -10, 15, 'rgba(60,48,40,0.8)', 1.6);
    line(ctx, 12, 9, 9, 15, 'rgba(60,48,40,0.8)', 1.6);
    rrect(ctx, -14, 13, 28, 12, 3, '#a8703a', OL, 1.8);
    ctx.fillStyle = '#7a4a24';
    ctx.fillRect(-14, 21.5, 28, 3.5);
    ctx.fillStyle = '#f6c945';
    ctx.fillRect(-14, 13.4, 28, 1.8);
    // cabin windows + nose glass
    for (const wx of [-8, 1]) {
      rrect(ctx, wx, 16.5, 5, 4, 1.4, '#bfe8ff', OL, 1.1);
    }
    rrect(ctx, 9, 16.5, 4.4, 4, 1.4, '#bfe8ff', OL, 1.1);

    // --- bomb rack + bombs ---
    ctx.fillStyle = '#2e2740';
    ctx.fillRect(-11, 25, 22, 3);
    darkOutline(ctx); ctx.lineWidth = 1.2; ctx.strokeRect(-11, 25, 22, 3);
    const drop = atk ? 8 + atkP * 26 : 0;
    for (let b = 0; b < 3; b++) {
      const bx = -8 + b * 8;
      const by = 27 + (atk ? drop + b * 5 : 0);
      const fade = atk ? Math.max(0.25, 1 - atkP * 0.55 - b * 0.12) : 1;
      ctx.save();
      ctx.globalAlpha *= fade;
      ell(ctx, bx, by + 3, 4.2, 5.4, '#3b4352', OL, 1.4);
      // tail fins
      ctx.beginPath();
      ctx.moveTo(bx - 3, by - 2); ctx.lineTo(bx - 1, by + 1); ctx.lineTo(bx + 1, by - 2);
      ctx.closePath(); ctx.fillStyle = '#8e97a8'; ctx.fill();
      // fuse
      ell(ctx, bx, by - 3.4, 1.1, 1.1, '#ffd25a', false);
      ctx.restore();
    }
    if (atk) {
      // impact flash / falling streak
      const f = 0.45 + atkP * 0.4;
      ctx.save();
      ctx.globalAlpha *= f;
      star(ctx, 0, 43 + atkP * 6, 7, '#ffd25a', false);
      ell(ctx, 0, 46 + atkP * 6, 5, 5, '#ff8a2b', false);
      ctx.restore();
    }
    ctx.restore();
  }

  function drawLavaHound(ctx, o) {
    const t = o.time, hurt = o.anim === 'hurt';
    const bob = Math.sin(t * 0.0035) * 2;
    const flap = Math.sin(t * 0.008) * 0.5;
    // крылья
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(0, -32 + bob);
      ctx.scale(s, 1);
      ctx.rotate(0.15 + flap * 0.35);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-14, -16, -28, -12);
      ctx.quadraticCurveTo(-22, -2, -24, 6);
      ctx.quadraticCurveTo(-12, 0, 0, 6);
      ctx.closePath();
      ctx.fillStyle = '#6b4a58';
      ctx.fill();
      darkOutline(ctx);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
    // хвост
    ctx.beginPath();
    ctx.moveTo(-18, -26 + bob);
    ctx.quadraticCurveTo(-34, -34, -40, -22);
    ctx.quadraticCurveTo(-31, -26, -24, -18);
    ctx.closePath();
    ctx.fillStyle = '#5b3f4a';
    ctx.fill();
    darkOutline(ctx);
    ctx.lineWidth = 2;
    ctx.stroke();
    // лапы
    for (const s of [-1, 1]) {
      capsule(ctx, s * 10, -18 + bob, s * 13, -6 + bob, 6, '#5b3f4a', OL, 1.8);
      ell(ctx, s * 13, -5 + bob, 4, 2.2, '#3f2c36', OL, 1.2);
    }
    // тело
    ell(ctx, -2, -26 + bob, 25, 17, '#5b3f4a', OL, 2.4);
    // лава
    ell(ctx, 0, -22 + bob, 15, 9, '#ff8a2b', false);
    ell(ctx, 4, -21 + bob, 9, 5, '#ffd25a', false);
    // трещины
    ctx.save();
    ctx.strokeStyle = '#ffb04a';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-20, -32 + bob); ctx.lineTo(-12, -27 + bob); ctx.lineTo(-15, -22 + bob);
    ctx.moveTo(-4, -38 + bob); ctx.lineTo(-2, -30 + bob);
    ctx.stroke();
    ctx.restore();
    // голова
    const hX = 24, hY = -34 + bob;
    ell(ctx, hX, hY, 13, 12, '#6b4a58', OL, 2.3);
    ell(ctx, hX + 8, hY + 4, 9, 6, '#7d5a68', OL, 1.9);
    // уши
    poly(ctx, [[hX - 9, hY - 8], [hX - 6, hY - 21], [hX + 1, hY - 9]], '#5b3f4a', OL, 1.8);
    poly(ctx, [[hX + 7, hY - 8], [hX + 13, hY - 18], [hX + 13, hY - 6]], '#5b3f4a', OL, 1.8);
    // глаза
    if (hurt) {
      line(ctx, hX + 1, hY - 5, hX + 6, hY - 4, '#2a2530', 1.5);
      line(ctx, hX + 9, hY - 4, hX + 14, hY - 5, '#2a2530', 1.5);
    } else {
      ell(ctx, hX + 3, hY - 3, 2.4, 2.6, '#ffe08a', false);
      ell(ctx, hX + 11, hY - 3, 2.4, 2.6, '#ffe08a', false);
      ell(ctx, hX + 3, hY - 3, 1, 1.2, '#3a2a20', false);
      ell(ctx, hX + 11, hY - 3, 1, 1.2, '#3a2a20', false);
    }
    // пасть
    ctx.beginPath();
    ctx.arc(hX + 7, hY + 6, 5, 0.1, Math.PI - 0.1);
    ctx.strokeStyle = '#2a2028';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ell(ctx, hX + 15, hY + 2, 2, 1.4, '#2a2028', false);
  }

  function drawGolem(ctx, o, ice) {
    const t = o.time, atk = o.anim === 'attack', hurt = o.anim === 'hurt';
    const bob = hurt ? Math.sin(t * 0.05) * 2 : Math.sin(t * 0.003) * 1.6;
    const arm = atk ? Math.sin(t * 0.018) * 0.5 : Math.sin(t * 0.003) * 0.08;
    const rock = ice ? '#8fd0e0' : '#8a8478';
    const rockD = ice ? '#4f8fa8' : '#5f5a50';
    const rockL = ice ? '#d8f4ff' : '#b8b0a0';
    const y = bob;
    // ноги
    rrect(ctx, -18, -18 + y, 14, 18, 5, rockD, OL, 2.2);
    rrect(ctx, 4, -18 + y, 14, 18, 5, rock, OL, 2.2);
    // торс
    poly(ctx, [[-20, -52 + y], [-14, -68 + y], [12, -70 + y], [22, -54 + y], [20, -30 + y], [8, -22 + y], [-12, -24 + y], [-22, -36 + y]], rock, OL, 2.6);
    // грани
    poly(ctx, [[-20, -52 + y], [-14, -68 + y], [0, -60 + y], [-4, -34 + y], [-18, -38 + y]], rockL, false);
    poly(ctx, [[12, -70 + y], [22, -54 + y], [16, -32 + y], [4, -46 + y]], rockD, false);
    // руки
    for (const s of [-1, 1]) {
      const a = s * arm;
      ctx.save();
      ctx.translate(s * 20, -56 + y);
      ctx.rotate(a);
      capsule(ctx, 0, 0, s * 12, 22, 13, s < 0 ? rockL : rock, OL, 2.2);
      ell(ctx, s * 14, 25, 9, 7, rockD, OL, 2);
      ctx.restore();
    }
    // голова
    poly(ctx, [[-9, -68 + y], [-6, -82 + y], [8, -83 + y], [13, -71 + y], [6, -64 + y], [-6, -65 + y]], rockL, OL, 2.2);
    // глаза
    const eye = ice ? '#e8ffff' : '#8fe6ff';
    glow(ctx, -2, -75 + y, 10, ice ? 'rgba(180,255,255,0.5)' : 'rgba(140,230,255,0.45)');
    ell(ctx, -2, -74 + y, 2.2, 1.8, eye, false);
    ell(ctx, 4, -74 + y, 2.2, 1.8, eye, false);
    // трещины
    ctx.strokeStyle = ice ? '#b8f0ff' : '#a8e6ff';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-10, -58 + y); ctx.lineTo(-4, -48 + y); ctx.lineTo(-8, -40 + y);
    ctx.moveTo(12, -44 + y); ctx.lineTo(6, -36 + y);
    ctx.stroke();
    if (ice) {
      for (let i = 0; i < 4; i++) {
        poly(ctx, [[-14 + i * 8, -68 + y], [-12 + i * 8, -78 + y], [-8 + i * 8, -68 + y]], '#d8f8ff', OL, 1.2);
      }
      for (let i = 0; i < 3; i++) {
        const a = t * 0.001 + i * 2;
        star(ctx, Math.cos(a) * 28, -50 + Math.sin(a) * 20 + y, 2, 'rgba(220,250,255,0.8)', false);
      }
    }
  }

  function drawHog(ctx, o) {
    const t = o.time, walk = o.anim === 'walk';
    const bob = Math.abs(Math.sin(t * 0.012)) * (walk ? 3 : 1.2);
    const leg = walk ? Math.sin(t * 0.012) * 4 : 0;
    // кабан
    ell(ctx, 0, -20 + bob, 24, 13, '#b07a5a', OL, 2.4);
    // щетина
    for (let i = 0; i < 4; i++) {
      poly(ctx, [[-12 + i * 7, -31 + bob], [-10 + i * 7, -38 + bob], [-6 + i * 7, -30 + bob]], '#6b4522', OL, 1.2);
    }
    // лапы
    for (const s of [-1, 1]) {
      capsule(ctx, s * 14, -14 + bob, s * 15 + leg * s, -3, 6, '#8a5a3a', OL, 1.8);
      capsule(ctx, s * 7, -14 + bob, s * 7 - leg * s, -3, 5, '#8a5a3a', OL, 1.6);
    }
    // голова
    ell(ctx, 24, -24 + bob, 13, 11, '#a87050', OL, 2.2);
    ell(ctx, 34, -20 + bob, 8, 6.5, '#e8a8a0', OL, 1.9);
    ell(ctx, 33, -21 + bob, 1.2, 1.2, '#8a4a4a', false);
    ell(ctx, 38, -20 + bob, 1.2, 1.2, '#8a4a4a', false);
    // клыки
    poly(ctx, [[31, -15 + bob], [33, -9 + bob], [35, -15 + bob]], '#f2eee2', OL, 1.2);
    // глаз
    ell(ctx, 26, -28 + bob, 2, 2.2, '#2a2530', false);
    ell(ctx, 26.4, -28.5 + bob, 0.7, 0.7, '#fff', false);
    // ухо
    poly(ctx, [[18, -32 + bob], [16, -42 + bob], [24, -34 + bob]], '#8a5a3a', OL, 1.6);
    // всадник
    ctx.save();
    ctx.translate(0, -30 + bob);
    ctx.scale(0.78, 0.78);
    chibi(ctx, {
      t, anim: o.anim, x: 0,
      skin: '#ffd2a8', cloth: '#8a5a2b', cloth2: '#6b4522', pants: '#6b4522',
      belt: '#3f2d1c', boots: '#3f2d1c', hat: 'horns', teamCol: o.teamCol, y: 0
    });
    drawWeapon(ctx, 'hammer', { x: 14, y: -17 }, t, o.anim === 'attack', {});
    ctx.restore();
  }

  function drawWitchFriend(ctx, t) {
    const bob = Math.sin(t * 0.004 + 1) * 1.2;
    ctx.save();
    ctx.translate(-27, bob);
    ell(ctx, 0, 0, 6, 2.4, 'rgba(0,0,0,0.14)', false);
    line(ctx, -2, -9, -3, -1, '#f2efe4', 2.2);
    line(ctx, 2, -9, 3, -1, '#f2efe4', 2.2);
    ell(ctx, 0, -12, 4, 5, '#f7f4ea', OL, 1.4);
    line(ctx, -3, -13, 3, -13, '#d8d2c4', 1.2);
    ell(ctx, 0, -20, 6, 5.5, '#f7f4ea', OL, 1.6);
    ell(ctx, -2, -21, 1.3, 1.6, '#3a3440', false);
    ell(ctx, 2.2, -21, 1.3, 1.6, '#3a3440', false);
    ctx.beginPath();
    ctx.arc(0, -17.5, 2, 0.1, Math.PI - 0.1);
    ctx.strokeStyle = '#8a8070';
    ctx.lineWidth = 1;
    ctx.stroke();
    line(ctx, 4, -12, 9, -2, '#8a5a2b', 1.6);
    poly(ctx, [[9, -2], [7, -7], [11, -6]], '#c9d3e6', OL, 1);
    ctx.restore();
  }

  /* ------------------------- общий гуманоид ------------------------- */
  function drawHumanoid(ctx, o, spec, type) {
    const t = o.time, anim = o.anim || 'idle';
    const teamCol = o.team === 'defense' ? '#e5533d' : (o.team === 'none' ? null : '#4a86e8');
    const c = Object.assign({}, spec, {
      t, anim, teamCol,
      wings: spec.wings,
      wingsCol1: spec.wingsCol1 || (type === 'bes' ? '#8a5fd0' : '#ffffff'),
      wingsCol2: spec.wingsCol2 || (type === 'bes' ? '#5b3f8f' : '#dfe6f2'),
      orbCol: type === 'zaklinatelnitsa' ? '#b06fff' : '#7ee8ff',
      orbGlow: type === 'zaklinatelnitsa' ? 'rgba(180,110,255,0.6)' : 'rgba(120,230,255,0.6)'
    });

    // лепрекон: горшочек с золотом в дальней руке
    if (spec.pot) {
      const sway = Math.sin(t * 0.004) * 0.8;
      const px = -19 + sway, py = -6;
      ell(ctx, px, py + 2, 10, 3.4, 'rgba(15,20,10,0.24)', false);
      // дужка
      ctx.beginPath();
      ctx.arc(px, py - 8, 6.4, Math.PI * 1.06, Math.PI * 1.94);
      ctx.strokeStyle = OL;
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.strokeStyle = '#c48f1c';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      // тело горшка
      ctx.beginPath();
      ctx.moveTo(px - 8.4, py - 9);
      ctx.quadraticCurveTo(px - 10.4, py - 1, px - 4.6, py + 1.6);
      ctx.quadraticCurveTo(px, py + 2.6, px + 4.6, py + 1.6);
      ctx.quadraticCurveTo(px + 10.4, py - 1, px + 8.4, py - 9);
      ctx.closePath();
      ctx.fillStyle = '#3a3038';
      ctx.fill();
      darkOutline(ctx);
      ctx.lineWidth = 2;
      ctx.stroke();
      ell(ctx, px - 3, py - 3, 2.6, 2.2, 'rgba(255,255,255,0.22)', false);
      // золотой обод
      ell(ctx, px, py - 9, 9, 3.4, P_GOLD, '#8a5a10', 1.6);
      // монеты
      coin(ctx, px - 5, py - 11, 2.9);
      coin(ctx, px + 4, py - 11, 2.7);
      coin(ctx, px - 0.5, py - 14, 3.1);
      coin(ctx, px + 6, py - 9, 2.2);
      if (Math.sin(t * 0.003) > 0.55) star(ctx, px + 7, py - 17, 2.2, 'rgba(255,250,200,0.9)', false);
      // рука поверх обода
      ell(ctx, px + 7.5, py - 8, 3.2, 3.2, spec.skin, OL, 1.5);
    }
    // лучница: колчан
    if (type === 'arbalest') {
      ctx.save();
      ctx.translate(-7, -27);
      ctx.rotate(-0.3);
      rrect(ctx, -4, -8, 8, 20, 3, '#7a4a24', OL, 1.7);
      for (let i = 0; i < 3; i++) line(ctx, -2 + i * 2, -8, -2 + i * 2, -15, '#c9a06a', 1.4);
      poly(ctx, [[-2, -15], [0, -19], [2, -15]], '#e5533d', false);
      ctx.restore();
    }
    // копьё/меч на спине латника? — щит
    if (type === 'lancer') {
      ell(ctx, -14, -20, 8, 10, '#5b6577', OL, 2);
      ell(ctx, -14, -20, 3, 4, '#8fe6ff', false);
    }
    // крылья лечение/бес
    if (spec.wings) { /* рисуются внутри chibi */ }
    // ведьма: маленький скелетик
    if (type === 'zaklinatelnitsa') drawWitchFriend(ctx, t);

    const h = chibi(ctx, c);

    // оружие
    if (spec.weapon) drawWeapon(ctx, spec.weapon, h.hand, t, anim === 'attack', spec);

    // бес: рожки и хвостик
    if (type === 'bes') {
      poly(ctx, [[h.head.x - 8, h.head.y - 7], [h.head.x - 11, h.head.y - 16], [h.head.x - 3, h.head.y - 8]], '#f2e3c4', OL, 1.4);
      poly(ctx, [[h.head.x + 7, h.head.y - 8], [h.head.x + 11, h.head.y - 16], [h.head.x + 12, h.head.y - 6]], '#f2e3c4', OL, 1.4);
      ctx.beginPath();
      ctx.moveTo(-8, -14 + h.y);
      ctx.quadraticCurveTo(-20, -12 + h.y, -24, -20 + h.y);
      ctx.strokeStyle = spec.cloth2;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.stroke();
      poly(ctx, [[-25, -21 + h.y], [-22, -15 + h.y], [-28, -16 + h.y]], spec.cloth2, OL, 1.2);
    }

    // новые герои: узнаваемые детали
    if (type === 'strazh') {
      // каменный щит за спиной
      ell(ctx, -14, -20, 9, 11, '#8f9fb5', OL, 2);
      ell(ctx, -14, -20, 4.2, 5.2, '#d8e2ef', false);
      rrect(ctx, -16, -22, 4, 4, 1.2, '#f6c945', '#8a5a10', 1);
    }
    if (type === 'ohotnica') {
      // эфирный ободок и искры у лука
      const pulse = 0.55 + Math.sin(t * 0.005) * 0.2;
      ctx.save();
      ctx.globalAlpha *= pulse;
      glow(ctx, 0, -48 + h.y, 20, 'rgba(127,214,194,0.45)');
      ctx.restore();
      ctx.beginPath();
      ctx.ellipse(0, -50 + h.y, 11, 3.2, 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(220,255,250,0.85)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      star(ctx, h.hand.x + 4, h.hand.y - 4, 2.2, 'rgba(220,255,250,0.95)', false);
    }
    if (type === 'iskrozhrets') {
      // пламя над плечами и в ладони
      const pulse = 0.55 + Math.sin(t * 0.007) * 0.25;
      ctx.save();
      ctx.globalAlpha *= pulse;
      glow(ctx, h.hand.x + 3, h.hand.y - 3, 15, 'rgba(255,140,60,0.6)');
      ctx.restore();
      for (let i = 0; i < 3; i++) {
        const fx2 = -8 + i * 8 + Math.sin(t * 0.006 + i) * 2;
        poly(ctx, [[fx2 - 3, -48 + h.y], [fx2, -57 + h.y - (i % 2) * 3], [fx2 + 3, -48 + h.y]],
          i % 2 ? '#ffcf57' : '#ff7a3c', false);
      }
      star(ctx, h.hand.x + 3, h.hand.y - 3, 2.8, '#fff2b0', false);
    }
    if (type === 'klinok') {
      // солнечный блик на клинке
      const pulse = 0.55 + Math.sin(t * 0.008) * 0.25;
      ctx.save();
      ctx.globalAlpha *= pulse;
      glow(ctx, h.hand.x + 8, h.hand.y - 8, 16, 'rgba(255,226,120,0.55)');
      ctx.restore();
      star(ctx, h.hand.x + 9, h.hand.y - 10, 3.2, 'rgba(255,246,190,0.95)', false);
    }
    if (type === 'grozoderzhets') {
      // разряды вокруг посоха
      const pulse = 0.55 + Math.sin(t * 0.009) * 0.25;
      ctx.save();
      ctx.globalAlpha *= pulse;
      glow(ctx, h.hand.x + 4, h.hand.y - 4, 16, 'rgba(170,140,255,0.6)');
      ctx.restore();
      ctx.strokeStyle = '#f2ecff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(h.hand.x - 4, h.hand.y - 10);
      ctx.lineTo(h.hand.x, h.hand.y - 4);
      ctx.lineTo(h.hand.x - 3, h.hand.y);
      ctx.lineTo(h.hand.x + 4, h.hand.y - 5);
      ctx.stroke();
      star(ctx, h.hand.x + 5, h.hand.y - 9, 2.6, '#fff7b0', false);
    }
    if (type === 'zaklinatelnitsa') {
      // зелье в руке
      const pulse = 0.5 + Math.sin(t * 0.006) * 0.2;
      ctx.save();
      ctx.globalAlpha *= pulse;
      glow(ctx, h.hand.x + 3, h.hand.y - 3, 10, 'rgba(180,110,255,0.5)');
      ctx.restore();
    }
    // метатель валуна: поднятые руки и камень
    if (spec.weapon === 'boulder') {
      const hy = -84 + h.y;
      // руки вверх
      capsule(ctx, -8, -31 + h.y, -11, hy + 8, 7, spec.cloth, OL, 2.1);
      capsule(ctx, 8, -31 + h.y, 11, hy + 8, 7, spec.cloth, OL, 2.1);
      ell(ctx, -11, hy + 8, 4.2, 4.2, spec.skin, OL, 1.5);
      ell(ctx, 11, hy + 8, 4.2, 4.2, spec.skin, OL, 1.5);
      ell(ctx, 0, hy, 13, 12, '#8e97a8', OL, 2.4);
      poly(ctx, [[-9, hy - 8], [-2, hy - 13], [7, hy - 8], [3, hy - 2], [-6, hy - 3]], '#aab2c4', false);
      line(ctx, -5, hy + 4, 4, hy + 6, '#6f788a', 1.8);
      line(ctx, -8, hy - 5, -2, hy - 7, '#c9d3e6', 1.4);
    }
    // лекарь: свет в ладонях
    if (type === 'tselitel') {
      const pulse = 0.5 + Math.sin(t * 0.005) * 0.2;
      ctx.save();
      ctx.globalAlpha *= pulse;
      glow(ctx, h.hand.x, h.hand.y, 13, 'rgba(255,255,180,0.6)');
      ctx.restore();
      star(ctx, h.hand.x, h.hand.y, 3.2, '#fff7c0', false);
    }
    // громила-гоблин? нет. Гигант: ремень с пряжкой и браслеты
    if (type === 'velikan') {
      rrect(ctx, -10, -18 + h.y, 20, 5, 2, '#5b3a20', OL, 1.5);
      ell(ctx, 0, -15.5 + h.y, 2.6, 2.6, P_GOLD, P_GOLD_D, 1);
    }
    // шахтёр: фонарь светит
    if (type === 'zemlekop') {
      ctx.save();
      ctx.globalAlpha *= 0.3 + Math.sin(t * 0.004) * 0.06;
      glow(ctx, 2, -55 + h.y, 22, 'rgba(255,245,150,0.5)');
      ctx.restore();
    }
  }

  /* ------------------------- API ------------------------- */
  function drawUnit(ctx, o) {
    o = o || {};
    const type = o.type || 'knight';
    const spec = SPEC[type] || SPEC.knight;
    const t = o.time || 0;
    const alpha = o.alpha == null ? 1 : o.alpha;
    const anim = o.anim || 'idle';
    const flip = !!o.flip;
    const sc = (o.scale || 1) * (spec.scale || 1);
    const flying = !!FLY[type];

    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // тень
    if (!o.noShadow) {
      if (flying) {
        const sw = type === 'sky_serpent' ? 28 : type === 'dirizhablik' ? 16 : 18;
        ell(ctx, 0, 0, sw, sw * 0.36, 'rgba(15,25,15,0.17)', false);
      } else if (type === 'kavaleriya') {
        ell(ctx, 0, 0, 26, 9, 'rgba(15,25,15,0.2)', false);
      } else if (type === 'stone_guard' || type === 'frost_guard') {
        ell(ctx, 0, 0, 23, 9, 'rgba(15,25,15,0.22)', false);
      } else {
        ell(ctx, 0, 0, 15, 6, 'rgba(15,25,15,0.2)', false);
      }
    }

    const hover = flying ? 10 + Math.sin(t * 0.003 + 1) * 4 : 0;
    ctx.translate(0, -hover);
    ctx.scale(flip ? -sc : sc, sc);

    if (type === 'dirizhablik') drawBalloon(ctx, { time: t, anim });
    else if (type === 'sky_serpent' || type === 'young_serpent') drawDragon(ctx, { time: t, anim }, spec);
    else if (type === 'flame_hound') drawLavaHound(ctx, { time: t, anim });
    else if (type === 'stone_guard') drawGolem(ctx, { time: t, anim }, false);
    else if (type === 'frost_guard') drawGolem(ctx, { time: t, anim }, true);
    else if (type === 'kavaleriya') drawHog(ctx, { time: t, anim, teamCol: o.team === 'defense' ? '#e5533d' : '#4a86e8' });
    else drawHumanoid(ctx, { time: t, anim, team: o.team }, spec, type);

    ctx.restore();
  }

  /* ------------------------- превью ------------------------- */
  const thumbCache = new Map();

  function buildUnitThumb(type, anim, flip) {
    const OS = 360;
    const off = document.createElement('canvas');
    off.width = OS; off.height = OS;
    const octx = off.getContext('2d');
    octx.translate(OS / 2, OS * 0.8);
    drawUnit(octx, { type, time: 900, anim, flip, scale: 1, team: 'none' });
    let minX = OS, minY = OS, maxX = 0, maxY = 0;
    try {
      const data = octx.getImageData(0, 0, OS, OS).data;
      for (let y = 0; y < OS; y += 2) {
        for (let x = 0; x < OS; x += 2) {
          if (data[(y * OS + x) * 4 + 3] > 8) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
    } catch (e) { minX = 0; minY = 0; maxX = OS - 1; maxY = OS - 1; }
    if (maxX <= minX || maxY <= minY) { minX = 0; minY = 0; maxX = OS - 1; maxY = OS - 1; }
    minX = Math.max(0, minX - 4); minY = Math.max(0, minY - 4);
    maxX = Math.min(OS - 1, maxX + 4); maxY = Math.min(OS - 1, maxY + 4);
    return { canvas: off, x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }

  Art.unitThumb = function (canvas, type, opts) {
    if (!canvas) return;
    opts = opts || {};
    type = type || 'knight';
    const anim = opts.anim || 'idle';
    const flip = !!opts.flip;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = canvas.clientWidth || canvas.width || 96;
    const ch = canvas.clientHeight || canvas.height || 96;
    if (!cw || !ch) return;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const A = window.Sky && Sky.Assets;
    if (A && A.unitFrame && A.hasUnit && A.hasUnit(type)) {
      const lvl = opts.level || 1;
      const di = A.unitDirIndex(type, 135);
      const rec = A.unitFrame(type, lvl, 'idle', di, 0);
      if (rec) {
        const sc = Math.min((cw * 0.88) / rec.w, (ch * 0.88) / rec.h);
        const dw = rec.w * sc, dh = rec.h * sc;
        ctx.drawImage(rec.img, cw / 2 - dw / 2, ch / 2 - dh / 2 + ch * 0.04, dw, dh);
        return;
      }
      if (!canvas.__unit3dWait && Sky.Bus) {
        canvas.__unit3dWait = true;
        const off = Sky.Bus.on('assets:item', () => {
          const r = A.unitFrame(type, lvl, 'idle', di, 0);
          if (!r) return;
          off();
          canvas.__unit3dWait = false;
          if (canvas.isConnected) Art.unitThumb(canvas, type, opts);
        });
      }
      // Пока 3D-кадр не загружен — только лёгкая тень, без 2D-арта.
      ctx.save();
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = '#26324a';
      ctx.beginPath();
      ctx.ellipse(cw / 2, ch * 0.82, cw * 0.14, ch * 0.04, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    const key = type + '|' + anim + '|' + (flip ? 1 : 0);
    let rec = thumbCache.get(key);
    if (!rec) {
      rec = buildUnitThumb(type, anim, flip);
      if (thumbCache.size > 70) thumbCache.delete(thumbCache.keys().next().value);
      thumbCache.set(key, rec);
    }
    const scale = Math.min((cw * 0.86) / rec.w, (ch * 0.86) / rec.h);
    const dw = rec.w * scale, dh = rec.h * scale;
    ctx.drawImage(rec.canvas, rec.x, rec.y, rec.w, rec.h, cw / 2 - dw / 2, ch / 2 - dh / 2, dw, dh);
  };

  Art.drawUnit = drawUnit;
  Art._unitSpec = SPEC;
})();
