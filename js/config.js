/* ============================================================
 * 星弹弓 · 碎晶谷 (StarSling) — 全局配置
 * 逻辑坐标固定为 1280 x 720，画布按窗口等比缩放并居中。
 * ============================================================ */
'use strict';

const CFG = {
  W: 1280,
  H: 720,
  GROUND_Y: 620,
  GRAVITY: 1300,        // px / s^2
  STEP: 1 / 240,        // 物理固定步长（秒）

  // 弹弓几何与发射参数
  SLING: {
    x: 186, y: 462,     // 弹丸静止时的锚点（弹兜位置）
    maxPull: 132,       // 最大拉距（像素）
    minPull: 10,        // 小于该拉距视为取消发射
    power: 8.6,         // 发射速度 = 拉距 * power （最大约 1135 px/s）
    grabRadius: 130,    // 抓取弹丸的容差半径
    tipL: { x: 150, y: 406 },  // 左叉尖
    tipR: { x: 222, y: 406 },  // 右叉尖
  },

  // 可破坏结构类型
  BLOCK_KINDS: {
    plank: { hp: 55,  mass: 1.0,  score: 80,  rest: 0.15, label: '星木板' },
    stone: { hp: 115, mass: 2.3,  score: 120, rest: 0.1,  label: '暮石砖' },
    glass: { hp: 20,  mass: 0.55, score: 60,  rest: 0.12, label: '晶玻片' },
  },

  // 目标：幽晶
  TARGET: { hp: 60, mass: 1.2, r: 26, score: 500, rest: 0.25 },

  // 弹丸类型
  PROJ_TYPES: {
    star:  { r: 14, mass: 1.0,  dmg: 1.0, rest: 0.38, split: false, name: '星弹' },
    heavy: { r: 19, mass: 1.8,  dmg: 1.1, rest: 0.2,  split: false, name: '重星弹' },
    burst: { r: 13, mass: 0.8,  dmg: 1.0, rest: 0.4,  split: true,  name: '散星弹' },
    shard: { r: 8,  mass: 0.45, dmg: 0.8, rest: 0.42, split: false, name: '星屑' },
  },

  // 伤害与物理系数
  PHYS: {
    dmgBlock: 0.075,       // 弹丸 -> 结构
    dmgTarget: 0.11,       // 弹丸 -> 幽晶
    dmgTargetBlock: 0.075, // 落石 -> 幽晶
    dmgFall: 0.06,         // 结构坠落/互撞
    dmgTargetFall: 0.1,    // 幽晶坠落/撞地
    minDmgSpeed: 110,      // 低于此法向速度不造成伤害
    wakeSpeed: 140,        // 低于此法向速度不震醒沉睡结构
    maxSpeed: 2600,        // 速度上限，防止数值失控
  },

  SAVE_KEY: 'starsling.save.v1',
};
