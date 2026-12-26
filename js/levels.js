/* ============================================================
 * 星弹弓 · 碎晶谷 — 关卡数据（全部为原创设计）
 * 坐标：x 向右、y 向下；GROUND_Y = 620 为地面线。
 * 结构块与目标均以“底边 + 中心 x”摆放，便于稳定堆叠。
 * ============================================================ */
'use strict';

const _blk = (cx, bottom, w, h, kind) => ({ x: cx, y: bottom - h / 2, w, h, kind });
const _tgt = (cx, bottom) => ({ x: cx, y: bottom - CFG.TARGET.r, r: CFG.TARGET.r });
const _rock = (cx, bottom, r) => ({ x: cx, y: bottom - r, r });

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
      _tgt(975, GY),            // 前墙后
      _tgt(1060, GY - 114),     // 木屋内
      _tgt(1060, GY - 188),     // 木屋顶上
      _tgt(1178, GY),           // 高台后
    ],
    rocks: [
      _rock(640, GY, 58),
    ],
  },
];
