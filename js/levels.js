/* ============================================================
 * 星弹弓 · 碎晶谷 — 关卡数据（全部为原创设计）
 * 坐标：x 向右、y 向下；GROUND_Y = 620 为地面线。
 * 结构块与目标均以“底边 + 中心 x”摆放，便于稳定堆叠。
 * ============================================================ */
'use strict';

const _blk = (cx, bottom, w, h, kind) => ({ x: cx, y: bottom - h / 2, w, h, kind });
const _tgt = (cx, bottom) => ({ x: cx, y: bottom - CFG.TARGET.r, r: CFG.TARGET.r });
const _tgtS = (cx, bottom, shield) => ({ x: cx, y: bottom - CFG.TARGET.r, r: CFG.TARGET.r, shield });
const _rock = (cx, bottom, r) => ({ x: cx, y: bottom - r, r });
const _wind = (x, y, w, h, ax, ay) => ({ x, y, w, h, ax, ay: ay || 0 });

const GY = CFG.GROUND_Y;

const LEVELS = [
  // ---------------- 第 1 关：初试弓弦 ----------------
  {
    name: '初试弓弦',
    brief: '先打中地面的幽晶，再试试屋顶上那颗。',
    ammo: ['star', 'star', 'star', 'star'],
    starCuts: [1, 2],   // 剩余弹药 >=1 得第 2 星，>=2 得第 3 星
    blocks: [
      _blk(945, GY, 24, 110, 'plank'),
      _blk(1015, GY, 24, 110, 'plank'),
      _blk(980, GY - 110, 130, 24, 'plank'),
      _blk(878, GY, 34, 34, 'glass'),
    ],
    targets: [
      _tgt(762, GY),
      _tgt(980, GY - 134),
    ],
    rocks: [],
  },

  // ---------------- 第 2 关：双晶塔 ----------------
  {
    name: '双晶塔',
    brief: '木塔一碰就散；石塔需要重星弹才砸得动。',
    ammo: ['star', 'star', 'heavy', 'heavy'],
    starCuts: [1, 2],
    blocks: [
      // 左侧木塔
      _blk(770, GY, 22, 100, 'plank'),
      _blk(830, GY, 22, 100, 'plank'),
      _blk(800, GY - 100, 110, 22, 'plank'),
      // 右侧石塔
      _blk(1008, GY, 30, 120, 'stone'),
      _blk(1072, GY, 30, 120, 'stone'),
      _blk(1040, GY - 120, 140, 26, 'stone'),
    ],
    targets: [
      _tgt(800, GY - 122),
      _tgt(920, GY),
      _tgt(1040, GY - 146),
    ],
    rocks: [],
  },

  // ---------------- 第 3 关：巨岩与晶桥 ----------------
  {
    name: '巨岩与晶桥',
    brief: '巨岩挡住了直线，试试把散星弹打在岩石上弹开，或把桥轰塌。',
    ammo: ['star', 'burst', 'star', 'heavy', 'star'],
    starCuts: [1, 2],
    blocks: [
      _blk(800, GY, 22, 80, 'glass'),
      _blk(950, GY, 28, 160, 'stone'),
      _blk(1080, GY, 28, 160, 'stone'),
      _blk(1015, GY - 160, 170, 22, 'plank'),
    ],
    targets: [
      _tgt(840, GY),
      _tgt(1015, GY - 182),   // 桥面上的幽晶
      _tgt(1015, GY),         // 桥下的幽晶
    ],
    rocks: [
      _rock(690, GY, 72),
    ],
  },

  // ---------------- 第 4 关：晶谷要塞 ----------------
  {
    name: '晶谷要塞',
    brief: '先拆前墙，再收拾高台上的小屋，最后别忘了躲在平台后面的那颗。',
    ammo: ['star', 'heavy', 'burst', 'star', 'heavy', 'burst'],
    starCuts: [1, 2],
    blocks: [
      // 前墙（两层暮石砖 + 顶部晶玻片）
      _blk(900, GY, 34, 100, 'stone'),
      _blk(900, GY - 100, 34, 100, 'stone'),
      _blk(900, GY - 200, 30, 30, 'glass'),
      // 高台
      _blk(1010, GY, 24, 90, 'stone'),
      _blk(1110, GY, 24, 90, 'stone'),
      _blk(1060, GY - 90, 150, 24, 'stone'),
      // 高台上的木屋
      _blk(1020, GY - 114, 16, 56, 'plank'),
      _blk(1100, GY - 114, 16, 56, 'plank'),
      _blk(1060, GY - 170, 110, 18, 'plank'),
    ],
    targets: [
      _tgt(968, GY),            // 前墙后
      _tgt(1060, GY - 114),     // 木屋内
      _tgt(1060, GY - 188),     // 木屋顶上
      _tgt(1178, GY),           // 高台后
    ],
    rocks: [
      _rock(640, GY, 58),
    ],
  },

  // ================= v1.1.0 新增关卡 =================

  // ---------------- 第 5 关：风起之时（新机制：风带区） ----------------
  {
    name: '风起之时',
    brief: '新机制「风带」：气流会吹偏弹道，留意预测轨迹的变化。',
    ammo: ['star', 'star', 'star', 'heavy'],
    starCuts: [1, 2],
    blocks: [
      _blk(890, GY, 60, 60, 'plank'),          // 星木箱
      _blk(1000, GY, 26, 110, 'stone'),
      _blk(1080, GY, 26, 110, 'stone'),
      _blk(1040, GY - 110, 130, 22, 'plank'),  // 屋顶
    ],
    targets: [
      _tgt(760, GY),
      _tgt(890, GY - 60),                      // 木箱上
      _tgt(1040, GY - 132),                    // 屋顶上
    ],
    rocks: [],
    winds: [
      _wind(360, 110, 520, 360, 480, 0),       // 顺风带
    ],
  },

  // ---------------- 第 6 关：炎晶桶（新机制：爆炸物·连锁引爆） ----------------
  {
    name: '炎晶桶',
    brief: '新机制「炎晶桶」：受击即爆！引爆一只，点燃一串。',
    ammo: ['star', 'star', 'star', 'star'],
    starCuts: [1, 2],
    blocks: [
      _blk(880, GY, 110, 90, 'stone'),         // 石台
      _blk(880, GY - 90, 44, 56, 'bomb'),      // 石台上的炎晶桶
      _blk(990, GY, 44, 56, 'bomb'),           // 地面炎晶桶 ×2
      _blk(1100, GY, 44, 56, 'bomb'),
      _blk(1045, GY - 56, 174, 22, 'plank'),   // 架在两只桶上的屋顶
    ],
    targets: [
      _tgt(880, GY - 146),                     // 炎晶桶顶上
      _tgt(1045, GY - 78),                     // 屋顶上
      _tgt(1045, GY),                          // 屋顶下
    ],
    rocks: [],
  },

  // ---------------- 第 7 关：爆破新星（新机制：爆破星弹 + 空中点击引爆） ----------------
  {
    name: '爆破新星',
    brief: '新弹种「爆破星弹」：命中即范围爆炸；飞行中点击鼠标可空中引爆！',
    ammo: ['blast', 'star', 'blast', 'star', 'star'],
    starCuts: [1, 2],
    blocks: [
      _blk(850, GY, 30, 140, 'stone'),         // 左石墙
      _blk(1010, GY, 30, 140, 'stone'),        // 右石墙
    ],
    targets: [
      _tgt(902, GY),                           // 石墙凹槽内 ×2
      _tgt(958, GY),
      _tgt(1080, GY),                          // 右墙后
    ],
    rocks: [],
  },

  // ---------------- 第 8 关：护盾幽晶（新机制：护盾） ----------------
  {
    name: '护盾幽晶',
    brief: '新目标「护盾幽晶」：先打破护盾，才能伤到晶核；重星弹破盾最有效。',
    ammo: ['star', 'heavy', 'star', 'heavy', 'star'],
    starCuts: [1, 2],
    blocks: [
      _blk(900, GY, 22, 100, 'plank'),
      _blk(960, GY, 22, 100, 'plank'),
      _blk(930, GY - 100, 110, 22, 'plank'),   // 木塔屋顶
      _blk(1065, GY, 130, 80, 'stone'),        // 石台
    ],
    targets: [
      _tgtS(790, GY, 55),
      _tgtS(930, GY - 122, 55),
      _tgtS(1065, GY - 80, 55),
    ],
    rocks: [],
  },

  // ---------------- 第 9 关：风火回廊（风带 + 炎晶桶 + 爆破 + 连击） ----------------
  {
    name: '风火回廊',
    brief: '上升气流会托起抛物线；一发内连续破坏触发连击倍率（最高 ×4）！',
    ammo: ['blast', 'star', 'blast', 'heavy', 'star'],
    starCuts: [1, 2],
    blocks: [
      _blk(790, GY, 34, 100, 'stone'),
      _blk(790, GY - 100, 34, 100, 'stone'),   // 高石墙
      _blk(850, GY, 44, 56, 'bomb'),
      _blk(970, GY, 44, 56, 'bomb'),
      _blk(910, GY - 56, 170, 22, 'plank'),    // 架在两桶上的屋顶
      _blk(1040, GY, 26, 90, 'stone'),         // 右前方矮墙
    ],
    targets: [
      _tgt(705, GY),                           // 高墙前
      _tgt(910, GY - 78),                      // 屋顶上
      _tgt(910, GY),                           // 屋顶下、两桶之间
      _tgtS(1110, GY, 45),                     // 右后护盾幽晶
    ],
    rocks: [],
    winds: [
      _wind(520, 110, 190, 330, 0, -520),      // 上升气流
    ],
  },

  // ---------------- 第 10 关：碎晶谷之巅（全部机制综合） ----------------
  {
    name: '碎晶谷之巅',
    brief: '最终试炼：风带、炎晶桶、爆破星弹、护盾幽晶全部登场，稳扎稳打！',
    ammo: ['blast', 'heavy', 'star', 'blast', 'heavy', 'star'],
    starCuts: [1, 2],
    blocks: [
      // 左侧木塔（内藏炎晶桶 + 幽晶）
      _blk(735, GY, 22, 90, 'plank'),
      _blk(875, GY, 22, 90, 'plank'),
      _blk(805, GY - 90, 152, 22, 'plank'),
      _blk(772, GY, 44, 56, 'bomb'),
      // 右侧石堡
      _blk(980, GY, 26, 100, 'stone'),
      _blk(1100, GY, 26, 100, 'stone'),
      _blk(1040, GY - 100, 160, 24, 'stone'),  // 石台
      _blk(985, GY - 124, 44, 56, 'bomb'),     // 石台上的炎晶桶
    ],
    targets: [
      _tgt(831, GY),                           // 左塔内
      _tgt(805, GY - 112),                     // 左塔屋顶
      _tgt(915, GY),                           // 两建筑之间
      _tgtS(1060, GY - 124, 50),               // 石台上的护盾幽晶
      _tgt(1165, GY),                          // 石堡后
    ],
    rocks: [
      _rock(610, GY, 50),
    ],
    winds: [
      _wind(430, 100, 330, 300, 360, 0),       // 顺风带
    ],
  },
];
