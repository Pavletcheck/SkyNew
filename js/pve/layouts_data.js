/* SkyNew — ПвЕ: 26 архетипов баз в виде данных для генератора.
   ------------------------------------------------------------------
   Каждая запись — «паспорт» архетипа: геометрия, симметрия, поведение
   цитадели (в центре / в поясе / снаружи как приманка), мёртвая зона,
   разброс ПВО и роль в регионе.

   Архетипы разложены по 10 Цитаделям (2–3 на каждую) и привязаны к
   50 уровням кампании: по 5 уровней на Цитадель (см. levels.js).
   LEVEL_PLAN задаёт для каждого уровня Цитадели конкретный архетип и
   роль: 1 — обучающая, 2–4 — фарм/гибрид/кубки/война, 5 — босс региона.

   Файл только с данными: движок раскладок — js/pve/layouts.js.
   Поля:
     th        — Цитадель, для которой архетип задуман;
     symmetry  — 4 (поворот на 90°), 2 (зеркало по X), 1 (асимметрия),
                  3 (три направления, как у ПВО-схем);
     geometry  — 'square' | 'diamond';
     thOutside — цитадель снаружи стен, как приманка;
     thBand    — цитадель в среднем слое (не в ядре);
     deadzone  — пустая полоса-обманка между ядром и внешним кольцом;
     airSpread — ПВО разнесены по углам/треугольником;
     gates     — число ворот во внешнем кольце;
     wideGate  — ворота шире обычных (коридор-приманка);
     compartments — желаемое число камер (4..9), ориентир для спиц;
     purpose   — beginner | farm | trophy | war | hybrid.
   ------------------------------------------------------------------ */
(function () {
  'use strict';
  window.Sky = window.Sky || {};

  const A = [
    /* ---------------- TH1 ---------------- */
    {
      id: 'th1_hut_cluster', th: 1, name: 'Домик у Цитадели', style: 'beginner',
      purpose: 'beginner', symmetry: 2, geometry: 'square', gates: 0,
      w: 5, h: 5, compartments: 1, density: 0.9,
      weak: ['barbarians', 'archers']
    },
    {
      id: 'th1_open_yard', th: 1, name: 'Открытый двор', style: 'beginner',
      purpose: 'beginner', symmetry: 1, geometry: 'square', gates: 0,
      w: 7, h: 7, compartments: 1, density: 0.55,
      weak: ['archers', 'goblins']
    },

    /* ---------------- TH2 ---------------- */
    {
      id: 'th2_square', th: 2, name: 'Квадрат', style: 'box',
      purpose: 'beginner', symmetry: 4, geometry: 'square', gates: 2,
      compartments: 1, density: 0.85,
      weak: ['giants', 'wall_breakers']
    },
    {
      id: 'th2_two_cell', th: 2, name: 'Две камеры', style: 'compartment',
      purpose: 'beginner', symmetry: 2, geometry: 'square', gates: 2,
      compartments: 2, density: 0.8,
      weak: ['wall_breakers', 'giants']
    },

    /* ---------------- TH3 ---------------- */
    {
      id: 'th3_box', th: 3, name: 'Коробка', style: 'turtle',
      purpose: 'hybrid', symmetry: 4, geometry: 'square', gates: 3,
      compartments: 4, density: 0.9,
      weak: ['giants', 'wall_breakers', 'archers']
    },
    {
      id: 'th3_diamond', th: 3, name: 'Ромб', style: 'diamond',
      purpose: 'trophy', symmetry: 4, geometry: 'diamond', gates: 3,
      compartments: 4, density: 0.75,
      weak: ['wall_breakers', 'giants']
    },
    {
      id: 'th3_corner_farm', th: 3, name: 'Ферма в углу', style: 'farming',
      purpose: 'farm', symmetry: 1, geometry: 'square', gates: 2,
      thOutside: true, compartments: 4, density: 0.6,
      weak: ['town_hall_snipe', 'archers', 'wall_breakers']
    },

    /* ---------------- TH4 ---------------- */
    {
      id: 'th4_double_ring', th: 4, name: 'Двойное кольцо с ПВО', style: 'ring',
      purpose: 'hybrid', symmetry: 4, geometry: 'square', gates: 3,
      compartments: 6, density: 0.85,
      weak: ['giants', 'balloons', 'wall_breakers']
    },
    {
      id: 'th4_anti_giant', th: 4, name: 'Анти-гигант', style: 'anti_giant',
      purpose: 'war', symmetry: 2, geometry: 'square', gates: 2, wideGate: true,
      compartments: 6, density: 0.7,
      weak: ['balloons', 'archers', 'wall_breakers']
    },

    /* ---------------- TH5 ---------------- */
    {
      id: 'th5_ring_farm', th: 5, name: 'Кольцо-ферма', style: 'ring',
      purpose: 'farm', symmetry: 4, geometry: 'square', gates: 3,
      thBand: true,
      compartments: 6, density: 0.8,
      weak: ['giants', 'wall_breakers', 'zap_balloon']
    },
    {
      id: 'th5_th_outside', th: 5, name: 'Цитадель-приманка', style: 'farming',
      purpose: 'farm', symmetry: 2, geometry: 'square', gates: 3,
      thOutside: true, compartments: 6, density: 0.7,
      weak: ['town_hall_snipe', 'giants', 'barch']
    },

    /* ---------------- TH6 ---------------- */
    {
      id: 'th6_anti_giant_healer', th: 6, name: 'Анти-гигант-хилер', style: 'anti_giant',
      purpose: 'war', symmetry: 2, geometry: 'square', gates: 3, wideGate: true,
      compartments: 6, density: 0.8,
      weak: ['dragons', 'balloons', 'hogs']
    },
    {
      id: 'th6_sweeper_fan', th: 6, name: 'ПВО-веер', style: 'anti_air',
      purpose: 'war', symmetry: 2, geometry: 'square', gates: 3,
      airSpread: true, compartments: 6, density: 0.75,
      weak: ['giants', 'wall_breakers', 'hogs']
    },
    {
      id: 'th6_compact_box', th: 6, name: 'Компактная коробка', style: 'turtle',
      purpose: 'trophy', symmetry: 4, geometry: 'square', gates: 3,
      compartments: 8, density: 0.95,
      weak: ['dragons', 'balloons', 'giants']
    },

    /* ---------------- TH7 ---------------- */
    {
      id: 'th7_anti_dragon', th: 7, name: 'Треугольник ПВО', style: 'anti_air',
      purpose: 'war', symmetry: 3, geometry: 'square', gates: 3,
      airSpread: true, compartments: 8, density: 0.78,
      weak: ['hogs', 'giants', 'wall_breakers']
    },
    {
      id: 'th7_giant_funnel', th: 7, name: 'Воронка на гигантов', style: 'funnel',
      purpose: 'war', symmetry: 1, geometry: 'square', gates: 2, wideGate: true,
      compartments: 6, density: 0.72,
      weak: ['dragons', 'balloons', 'archers']
    },
    {
      id: 'th7_de_fortress', th: 7, name: 'ДЭ-крепость', style: 'farming',
      purpose: 'farm', symmetry: 2, geometry: 'square', gates: 3,
      coreFocus: ['dark_storage'], thBand: true, compartments: 8, density: 0.75,
      weak: ['dragons', 'hogs', 'town_hall_snipe']
    },

    /* ---------------- TH8 ---------------- */
    {
      id: 'th8_star9', th: 8, name: 'Звезда из 9 камер', style: 'compartment',
      purpose: 'hybrid', symmetry: 4, geometry: 'square', gates: 3,
      compartments: 9, density: 0.88,
      weak: ['hogs', 'gowipe', 'wall_breakers']
    },
    {
      id: 'th8_anti_hog', th: 8, name: 'Анти-хог', style: 'anti_hog',
      purpose: 'war', symmetry: 2, geometry: 'square', gates: 3, wideGate: true,
      compartments: 8, density: 0.8,
      weak: ['dragons', 'lavaloon', 'gowipe']
    },
    {
      id: 'th8_anti_dragon', th: 8, name: 'Треугольник ПВО', style: 'anti_air',
      purpose: 'war', symmetry: 3, geometry: 'square', gates: 3,
      airSpread: true, compartments: 9, density: 0.76,
      weak: ['hogs', 'giants', 'wall_breakers']
    },

    /* ---------------- TH9 ---------------- */
    {
      id: 'th9_crows', th: 9, name: 'Вороны', style: 'crows',
      purpose: 'farm', symmetry: 4, geometry: 'square', gates: 3, wideGate: true,
      deadzone: true, thBand: true, compartments: 6, density: 0.55,
      weak: ['queen_walk', 'lavaloon', 'golems']
    },
    {
      id: 'th9_islands', th: 9, name: 'Острова', style: 'island',
      purpose: 'war', symmetry: 4, geometry: 'square', gates: 3,
      airSpread: true, compartments: 8, density: 0.65,
      weak: ['hogs', 'wall_breakers', 'golems']
    },
    {
      id: 'th9_asym_anti3', th: 9, name: 'Асимметричный анти-3', style: 'anti_3star',
      purpose: 'war', symmetry: 1, geometry: 'square', gates: 3,
      compartments: 6, density: 0.68,
      weak: ['queen_walk', 'lavaloon', 'town_hall_snipe']
    },

    /* ---------------- TH10 ---------------- */
    {
      id: 'th10_anti_miner', th: 10, name: 'Анти-шахтёр', style: 'anti_miner',
      purpose: 'war', symmetry: 2, geometry: 'square', gates: 3, wideGate: true,
      compartments: 9, density: 0.7,
      weak: ['queen_walk', 'lavaloon', 'bowlers']
    },
    {
      id: 'th10_inferno_ring', th: 10, name: 'Кольцо с инферно', style: 'ring',
      purpose: 'hybrid', symmetry: 4, geometry: 'square', gates: 3,
      compartments: 9, density: 0.8,
      weak: ['miners', 'queen_walk', 'hogs']
    },
    {
      id: 'th10_qc_box', th: 10, name: 'Коробка против QC', style: 'anti_queen',
      purpose: 'war', symmetry: 2, geometry: 'square', gates: 3,
      compartments: 9, density: 0.85,
      weak: ['miners', 'lavaloon', 'bowlers']
    }
  ];

  /* План 50 уровней: по 5 на Цитадель. p1 — обучающая, p5 — босс.
     Внутри региона соседние уровни не повторяют архетип. */
  const PLAN = {
    1: [
      { id: 'th1_hut_cluster', role: 'training' },
      { id: 'th1_open_yard', role: 'training' },
      { id: 'th1_hut_cluster', role: 'hybrid' },
      { id: 'th1_open_yard', role: 'trophy' },
      { id: 'th1_hut_cluster', role: 'boss' }
    ],
    2: [
      { id: 'th2_square', role: 'training' },
      { id: 'th2_two_cell', role: 'hybrid' },
      { id: 'th2_square', role: 'trophy' },
      { id: 'th2_two_cell', role: 'hybrid' },
      { id: 'th2_square', role: 'boss' }
    ],
    3: [
      { id: 'th3_box', role: 'training' },
      { id: 'th3_corner_farm', role: 'farm' },
      { id: 'th3_diamond', role: 'trophy' },
      { id: 'th3_box', role: 'hybrid' },
      { id: 'th3_diamond', role: 'boss' }
    ],
    4: [
      { id: 'th4_double_ring', role: 'training' },
      { id: 'th4_anti_giant', role: 'hybrid' },
      { id: 'th4_double_ring', role: 'trophy' },
      { id: 'th4_anti_giant', role: 'war' },
      { id: 'th4_double_ring', role: 'boss' }
    ],
    5: [
      { id: 'th5_ring_farm', role: 'training' },
      { id: 'th5_th_outside', role: 'farm' },
      { id: 'th5_ring_farm', role: 'hybrid' },
      { id: 'th5_th_outside', role: 'farm' },
      { id: 'th5_ring_farm', role: 'boss' }
    ],
    6: [
      { id: 'th6_compact_box', role: 'training' },
      { id: 'th6_sweeper_fan', role: 'hybrid' },
      { id: 'th6_compact_box', role: 'trophy' },
      { id: 'th6_anti_giant_healer', role: 'war' },
      { id: 'th6_sweeper_fan', role: 'boss' }
    ],
    7: [
      { id: 'th7_giant_funnel', role: 'training' },
      { id: 'th7_de_fortress', role: 'farm' },
      { id: 'th7_anti_dragon', role: 'hybrid' },
      { id: 'th7_giant_funnel', role: 'war' },
      { id: 'th7_anti_dragon', role: 'boss' }
    ],
    8: [
      { id: 'th8_star9', role: 'training' },
      { id: 'th8_anti_dragon', role: 'hybrid' },
      { id: 'th8_star9', role: 'trophy' },
      { id: 'th8_anti_hog', role: 'war' },
      { id: 'th8_anti_dragon', role: 'boss' }
    ],
    9: [
      { id: 'th9_islands', role: 'training' },
      { id: 'th9_crows', role: 'farm' },
      { id: 'th9_islands', role: 'hybrid' },
      { id: 'th9_asym_anti3', role: 'war' },
      { id: 'th9_islands', role: 'boss' }
    ],
    10: [
      { id: 'th10_inferno_ring', role: 'training' },
      { id: 'th10_anti_miner', role: 'hybrid' },
      { id: 'th10_inferno_ring', role: 'trophy' },
      { id: 'th10_qc_box', role: 'war' },
      { id: 'th10_anti_miner', role: 'boss' }
    ]
  };

  const byTh = {};
  const byId = {};
  for (let i = 0; i < A.length; i++) {
    const a = A[i];
    byId[a.id] = a;
    if (!byTh[a.th]) byTh[a.th] = [];
    byTh[a.th].push(a);
  }

  function planEntry(th, param) {
    const t = Math.max(1, Math.min(10, th | 0 || 1));
    const p = Math.max(1, Math.min(5, (param | 0) || 1));
    const rows = PLAN[t];
    if (!rows) return null;
    return rows[p - 1] || null;
  }

  function pick(th, param) {
    const e = planEntry(th, param);
    return e ? (byId[e.id] || null) : null;
  }

  function roleFor(th, param) {
    const e = planEntry(th, param);
    return e ? e.role : 'hybrid';
  }

  /* Привязка к уровням кампании: levels.js загружается раньше и не знает
     о раскладках, поэтому проставляем archetypeId/role здесь. */
  function bindLevels() {
    const data = Sky.PveData;
    if (!data || !Array.isArray(data.list)) return;
    for (let i = 0; i < data.list.length; i++) {
      const lv = data.list[i];
      const a = pick(lv.th, lv.params);
      if (a) lv.archetypeId = a.id;
      lv.role = roleFor(lv.th, lv.params);
    }
    data.archetypes = A.map(function (a) { return a.id; });
    data.archetypeCount = A.length;
  }
  bindLevels();

  Sky.PveLayoutData = {
    archetypes: A,
    byTh: byTh,
    byId: byId,
    plan: PLAN,
    pick: pick,
    roleFor: roleFor,
    total: A.length
  };
})();
