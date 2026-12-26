/* ============================================================
 * 星弹弓 · 碎晶谷 — 轻量物理世界（与渲染/UI 完全解耦）
 *
 * 设计：
 *  - 结构块与幽晶默认“沉睡”（静止），一旦被撞击或失去支撑就被
 *    唤醒（awake），受重力影响，与地面/其他结构/幽晶/巨岩碰撞。
 *  - 不做真正的刚体堆叠：碰撞用 AABB / 圆 的简化解析，旋转只作
 *    视觉表现；稳定性由“支撑检测”（重心投影落在支撑接触跨度内）决定。
 *  - 所有随机性都由对象 id 决定（确定性），便于自动求解与复现。
 *  - 事件通过 hooks 回调向外抛出（音效/粒子/震屏由游戏层处理）。
 * ============================================================ */
'use strict';

function clampNum(v, a, b) { return v < a ? a : v > b ? b : v; }

/** 圆 vs 轴对齐矩形；返回 {nx, ny, pen}，法线由矩形指向圆心 */
function circleRect(cx, cy, r, rx, ry, rw, rh) {
  const px = clampNum(cx, rx, rx + rw);
  const py = clampNum(cy, ry, ry + rh);
  const dx = cx - px, dy = cy - py;
  const d2 = dx * dx + dy * dy;
  if (d2 > r * r) return null;
  const d = Math.sqrt(d2);
  if (d < 1e-6) {
    // 圆心在矩形内部：沿最小穿透轴推出
    const left = cx - rx, right = rx + rw - cx, top = cy - ry, bottom = ry + rh - cy;
    const m = Math.min(left, right, top, bottom);
    if (m === left) return { nx: -1, ny: 0, pen: left + r };
    if (m === right) return { nx: 1, ny: 0, pen: right + r };
    if (m === top) return { nx: 0, ny: -1, pen: top + r };
    return { nx: 0, ny: 1, pen: bottom + r };
  }
  return { nx: dx / d, ny: dy / d, pen: r - d };
}

class World {
  constructor(level, hooks) {
    this.hooks = hooks || null;
    this.time = 0;
    this.score = 0;
    this.targetScore = 0;
    this.blockScore = 0;
    this.comboBonus = 0;
    this.combo = 0;
    this.nextId = 1;
    this.blocks = [];
    this.targets = [];
    this.rocks = [];
    this.projectiles = [];
    this.winds = (level.winds || []).map((w) => ({ x: w.x, y: w.y, w: w.w, h: w.h, ax: w.ax || 0, ay: w.ay || 0 }));
    this.pendingExplosions = [];

    for (const b of level.blocks) {
      const k = CFG.BLOCK_KINDS[b.kind];
      const id = this.nextId++;
      this.blocks.push({
        id, kind: b.kind, x: b.x, y: b.y, w: b.w, h: b.h,
        vx: 0, vy: 0, angle: 0, av: 0,
        hp: k.hp, maxHp: k.hp, mass: k.mass,
        explosive: !!k.explosive,
        awake: false, sleepT: 0, flash: 0, dead: false,
        seed: (id * 2654435761) >>> 0,
      });
    }
    for (const t of level.targets) {
      const T = CFG.TARGET;
      const id = this.nextId++;
      const sh = t.shield || 0;
      this.targets.push({
        id, x: t.x, y: t.y, r: T.r,
        hp: T.hp, maxHp: T.hp, mass: T.mass,
        shield: sh, maxShield: sh,
        vx: 0, vy: 0, awake: false, sleepT: 0, flash: 0, dead: false,
        phase: (id * 1.7) % 6.283,
      });
    }
    for (const r of (level.rocks || [])) {
      this.rocks.push({ x: r.x, y: r.y, r: r.r });
    }
  }

  emit(name) {
    const f = this.hooks && this.hooks[name];
    if (f) f.apply(null, Array.prototype.slice.call(arguments, 1));
  }

  /** 深拷贝（用于自动求解器的分支搜索） */
  clone() {
    const w = Object.create(World.prototype);
    w.hooks = null;
    w.time = this.time;
    w.score = this.score;
    w.targetScore = this.targetScore;
    w.blockScore = this.blockScore;
    w.comboBonus = this.comboBonus;
    w.combo = this.combo;
    w.nextId = this.nextId;
    w.blocks = this.blocks.map((b) => Object.assign({}, b));
    w.targets = this.targets.map((t) => Object.assign({}, t));
    w.rocks = this.rocks.map((r) => Object.assign({}, r));
    w.projectiles = this.projectiles.map((p) => Object.assign({}, p));
    w.winds = this.winds.map((wd) => Object.assign({}, wd));
    w.pendingExplosions = this.pendingExplosions.map((e) => Object.assign({}, e));
    return w;
  }

  // ---------------- 状态查询 ----------------
  isQuiet() {
    if (this.projectiles.length) return false;
    for (const b of this.blocks) if (b.awake && !b.dead) return false;
    for (const t of this.targets) if (t.awake && !t.dead) return false;
    return true;
  }

  remainingTargets() {
    let n = 0;
    for (const t of this.targets) if (!t.dead) n++;
    return n;
  }

  // ---------------- 发射 ----------------
  launch(type, vx, vy) {
    const P = CFG.PROJ_TYPES[type];
    const p = {
      type, x: CFG.SLING.x, y: CFG.SLING.y, vx, vy,
      r: P.r, mass: P.mass, dmg: P.dmg, rest: P.rest,
      split: !!P.split, splitDone: false,
      blast: !!P.blast, detonate: false,
      life: 0, restT: 0, dead: false,
    };
    this.combo = 0; // 新的一发：连击计数清零
    this.projectiles.push(p);
    this.emit('launch', p);
    return p;
  }

  /** 空中引爆：把仍在飞行的爆破星弹全部标记为立即引爆；返回是否命中目标 */
  detonateAir() {
    let any = false;
    for (const p of this.projectiles) {
      if (!p.dead && p.blast && !p.detonate) { p.detonate = true; any = true; }
    }
    return any;
  }

  /** 记录一次破坏并结算连击倍率，返回 { mult, total } */
  award(base, kind) {
    this.combo += 1;
    const mult = Math.min(this.combo, CFG.PHYS.comboMax || 1);
    const total = base * mult;
    if (kind === 'target') this.targetScore += base;
    else this.blockScore += base;
    this.comboBonus += total - base;
    this.score += total;
    return { mult, total };
  }

  // ---------------- 爆炸 ----------------
  queueExplosion(x, y, kind) {
    const P = CFG.PHYS[kind] || CFG.PHYS.blast;
    this.pendingExplosions.push({
      x, y, kind,
      radius: P.radius, dmgBlock: P.dmgBlock, dmgTarget: P.dmgTarget, power: P.power,
    });
  }

  /** 爆破星弹触发爆炸（命中或空中引爆） */
  detonateBlast(p) {
    p.dead = true;
    this.queueExplosion(p.x, p.y, 'blast');
  }

  processExplosions() {
    let guard = 0;
    while (this.pendingExplosions.length && guard < 32) {
      const ex = this.pendingExplosions.shift();
      guard++;
      this.resolveExplosion(ex);
    }
    if (this.pendingExplosions.length) this.pendingExplosions.length = 0;
  }

  resolveExplosion(ex) {
    const x = ex.x, y = ex.y, radius = ex.radius;
    this.emit('explode', x, y, radius, ex.kind);
    // 结构块
    for (const b of this.blocks) {
      if (b.dead) continue;
      const px = clampNum(x, b.x - b.w / 2, b.x + b.w / 2);
      const py = clampNum(y, b.y - b.h / 2, b.y + b.h / 2);
      const f = 1 - Math.hypot(px - x, py - y) / radius;
      if (f <= 0) continue;
      let dirx = b.x - x, diry = b.y - y;
      const dl = Math.hypot(dirx, diry);
      if (dl < 1e-3) { dirx = 0; diry = -1; } else { dirx /= dl; diry /= dl; }
      const dv = ex.power * f / (0.45 + 0.55 * b.mass);
      if (!b.awake) this.wake(b, dirx * dv, diry * dv);
      else { b.vx += dirx * dv; b.vy += diry * dv; b.sleepT = 0; }
      b.av = clampNum(b.av + ((b.id * 29) % 11 - 5) * 0.22 * f, -3, 3);
      this.damageBlock(b, ex.dmgBlock * f, px, py, 'explosion');
    }
    // 幽晶
    for (const t of this.targets) {
      if (t.dead) continue;
      let dx = t.x - x, dy = t.y - y;
      let d = Math.hypot(dx, dy);
      const f = 1 - d / radius;
      if (f <= 0) continue;
      if (d < 1e-3) { dx = 0; dy = -1; d = 1; }
      const nx = dx / d, ny = dy / d;
      const dv = ex.power * f / (0.45 + 0.55 * t.mass);
      t.vx += nx * dv;
      t.vy += ny * dv - dv * 0.25;
      t.sleepT = 0;
      this.damageTarget(t, ex.dmgTarget * f, 'explosion');
      if (!t.awake && !t.dead) this.wake(t);
    }
  }

  /** 预测弹道（含风带加速度），供瞄准辅助线与调试使用 */
  previewPath(vx, vy, opts) {
    const pts = [];
    const dt = 1 / 120;
    const g = CFG.GRAVITY, GY = CFG.GROUND_Y;
    const maxT = (opts && opts.maxT) || 2.4;
    const every = (opts && opts.every) || 6;
    let x = CFG.SLING.x, y = CFG.SLING.y, px = vx, py = vy;
    let step = 0;
    while (pts.length < 46 && step * dt < maxT) {
      for (const w of this.winds) {
        if (x >= w.x && x <= w.x + w.w && y >= w.y && y <= w.y + w.h) {
          px += w.ax * dt; py += w.ay * dt;
        }
      }
      py += g * dt;
      x += px * dt; y += py * dt;
      step++;
      if (step % every === 0) {
        pts.push({ x, y });
        if (y > GY - 6 || x > CFG.W - 6 || x < -20) break;
      }
    }
    return pts;
  }

  // ---------------- 主步进 ----------------
  step(dt) {
    this.time += dt;
    const g = CFG.GRAVITY;

    // 1) 弹丸
    for (const p of this.projectiles) {
      if (p.dead) continue;
      this.stepProjectile(p, dt, g);
    }

    // 2) 被唤醒的结构与幽晶
    for (const b of this.blocks) if (b.awake && !b.dead) this.stepBlock(b, dt, g);
    for (const t of this.targets) if (t.awake && !t.dead) this.stepTarget(t, dt, g);

    // 3) 支撑检测：沉睡但失去支撑的物体被唤醒
    for (const b of this.blocks) {
      if (b.dead || b.awake) continue;
      if (!this.hasSupport(b)) this.wake(b);
    }
    for (const t of this.targets) {
      if (t.dead || t.awake) continue;
      if (!this.hasSupport(t)) this.wake(t);
    }

    // 4) 闪光衰减与清理
    for (const b of this.blocks) if (b.flash > 0) b.flash = Math.max(0, b.flash - dt * 5);
    for (const t of this.targets) if (t.flash > 0) t.flash = Math.max(0, t.flash - dt * 5);
    if (this.projectiles.some((p) => p.dead)) this.projectiles = this.projectiles.filter((p) => !p.dead);
    if (this.blocks.some((b) => b.dead)) this.blocks = this.blocks.filter((b) => !b.dead);
    if (this.targets.some((t) => t.dead)) this.targets = this.targets.filter((t) => !t.dead);
    // 5) 结算爆炸（可能连锁触发新的爆炸）
    if (this.pendingExplosions.length) this.processExplosions();
    if (this.blocks.some((b) => b.dead)) this.blocks = this.blocks.filter((b) => !b.dead);
    if (this.targets.some((t) => t.dead)) this.targets = this.targets.filter((t) => !t.dead);
  }

  // ---------------- 弹丸 ----------------
  stepProjectile(p, dt, g) {
    const GY = CFG.GROUND_Y;
    p.life += dt;
    // 爆破星弹：被玩家点击后空中引爆
    if (p.blast && p.detonate) {
      this.detonateBlast(p);
      this.emit('detonate', p);
      return;
    }
    p.vy += g * dt;
    // 风带区：对处于区域内的弹丸施加额外加速度
    for (const w of this.winds) {
      if (p.x >= w.x && p.x <= w.x + w.w && p.y >= w.y && p.y <= w.y + w.h) {
        p.vx += w.ax * dt;
        p.vy += w.ay * dt;
      }
    }
    const sp = Math.hypot(p.vx, p.vy);
    if (sp > CFG.PHYS.maxSpeed) { const k = CFG.PHYS.maxSpeed / sp; p.vx *= k; p.vy *= k; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;

    if (p.y > CFG.H + 200 || p.x > CFG.W + 300 || p.x < -300) { p.dead = true; return; }

    // 地面
    if (p.y + p.r > GY) {
      p.y = GY - p.r;
      if (p.vy > 0) {
        const impact = p.vy;
        if (p.blast) { this.detonateBlast(p); return; }
        if (p.split && !p.splitDone) {
          this.splitProjectile(p, 0, -1);
          return;
        }
        p.vy = -p.vy * p.rest;
        p.vx *= 0.84;
        if (impact < 110) p.vy = Math.min(p.vy, 0);
        if (impact > 90) this.emit('projGround', p, impact, p.x, GY);
      }
      p.vx *= Math.exp(-2.2 * dt); // 滚动摩擦
    }

    // 巨岩
    for (const r of this.rocks) {
      const dx = p.x - r.x, dy = p.y - r.y;
      const d = Math.hypot(dx, dy), minD = p.r + r.r;
      if (d >= minD) continue;
      const nx = d > 1e-6 ? dx / d : 0, ny = d > 1e-6 ? dy / d : -1;
      if (p.blast) { this.detonateBlast(p); return; }
      if (p.split && !p.splitDone) { this.splitProjectile(p, nx, ny); return; }
      p.x = r.x + nx * minD; p.y = r.y + ny * minD;
      const vn = p.vx * nx + p.vy * ny;
      if (vn < 0) {
        const e = p.rest * 1.15;
        p.vx -= (1 + e) * vn * nx; p.vy -= (1 + e) * vn * ny;
        if (-vn > 110) this.emit('projRock', p, -vn, p.x - nx * p.r, p.y - ny * p.r);
      }
    }

    // 结构块
    for (const b of this.blocks) {
      if (b.dead || p.dead) continue;
      const hit = circleRect(p.x, p.y, p.r, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h);
      if (hit) this.projHitBlock(p, b, hit);
    }

    // 幽晶
    for (const t of this.targets) {
      if (t.dead || p.dead) continue;
      this.projHitTarget(p, t);
    }

    if (p.dead) return;
    // 静止判定
    const speed = Math.hypot(p.vx, p.vy);
    if (speed < 42) {
      p.restT += dt;
      if (p.restT > 0.4) p.dead = true;
    } else p.restT = 0;
    if (p.life > 6.5) p.dead = true;
  }

  projHitBlock(p, b, hit) {
    const nx = hit.nx, ny = hit.ny;
    if (p.blast) { this.detonateBlast(p); return; }
    if (p.split && !p.splitDone) {
      this.splitProjectile(p, nx, ny);
      return;
    }
    p.x += nx * hit.pen; p.y += ny * hit.pen;
    const vn = p.vx * nx + p.vy * ny;
    if (vn >= 0) return;
    const impact = -vn;
    const e = p.rest;
    p.vx -= (1 + e) * vn * nx;
    p.vy -= (1 + e) * vn * ny;
    // 切向摩擦
    const vn2 = p.vx * nx + p.vy * ny;
    const tx = p.vx - vn2 * nx, ty = p.vy - vn2 * ny;
    p.vx -= tx * 0.08; p.vy -= ty * 0.08;

    const cx = p.x - nx * p.r, cy = p.y - ny * p.r;
    if (impact < CFG.PHYS.minDmgSpeed) {
      this.emit('projTap', p, b, impact, cx, cy);
      return;
    }
    // 冲量传给结构
    const dv = impact * p.mass / (p.mass + b.mass) * 0.9;
    if (!b.awake) this.wake(b, -nx * dv, -ny * dv);
    else { b.vx -= nx * dv; b.vy -= ny * dv; b.sleepT = 0; }
    // 视觉旋转（确定性）
    const rx = cx - b.x, ry = cy - b.y;
    b.av = clampNum(b.av + clampNum((ry * nx - rx * ny) * dv * -0.00012, -2.2, 2.2), -3, 3);

    const dmg = impact * p.mass * p.dmg * CFG.PHYS.dmgBlock * (b.kind === 'glass' ? 1.1 : 1);
    this.emit('projHitBlock', p, b, impact, cx, cy);
    this.damageBlock(b, dmg, cx, cy, 'proj');
  }

  projHitTarget(p, t) {
    const dx = t.x - p.x, dy = t.y - p.y;
    let d = Math.hypot(dx, dy);
    const minD = p.r + t.r;
    if (d >= minD) return;
    let nx, ny;
    if (d < 1e-6) { nx = 1; ny = 0; d = 1e-6; } else { nx = dx / d; ny = dy / d; }
    const pen = minD - d;
    if (p.blast) { this.detonateBlast(p); return; }
    if (p.split && !p.splitDone) { this.splitProjectile(p, nx, ny); return; }

    const kt = p.mass / (p.mass + t.mass);
    p.x -= nx * pen * kt; p.y -= ny * pen * kt;
    t.x += nx * pen * (1 - kt); t.y += ny * pen * (1 - kt);

    const rel = (p.vx - t.vx) * nx + (p.vy - t.vy) * ny;
    if (rel <= 0) return;
    // 轻触（滚动/贴靠）只做弹性分离，不造成伤害也不击飞，避免持续接触累积伤害
    if (rel < CFG.PHYS.minDmgSpeed) {
      const e0 = 0.2;
      p.vx -= (1 + e0) * rel * nx;
      p.vy -= (1 + e0) * rel * ny;
      return;
    }
    const e = 0.25;
    const j = (1 + e) * rel / (1 / p.mass + 1 / t.mass);
    p.vx -= j / p.mass * nx; p.vy -= j / p.mass * ny;
    t.vx += j / t.mass * nx;
    t.vy += j / t.mass * ny - rel * 0.15;   // 额外上抛，击飞更带感
    t.sleepT = 0;

    const cx = p.x + nx * p.r, cy = p.y + ny * p.r;
    this.emit('projHitTarget', p, t, rel, cx, cy);
    const dmg = rel * p.mass * p.dmg * CFG.PHYS.dmgTarget;
    this.damageTarget(t, dmg, 'proj');
    if (!t.awake && !t.dead) this.wake(t);
  }

  splitProjectile(p, nx, ny) {
    p.splitDone = true;
    p.dead = true;
    const T = CFG.PROJ_TYPES.shard;
    const base = Math.atan2(p.vy, p.vx);
    const sp = Math.max(Math.hypot(p.vx, p.vy) * 0.86, 280);
    const offs = [-0.3, 0, 0.3];
    for (const o of offs) {
      const a = base + o;
      this.projectiles.push({
        type: 'shard',
        x: p.x - nx * 5, y: p.y - ny * 5,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 45,
        r: T.r, mass: T.mass, dmg: T.dmg, rest: T.rest,
        split: false, splitDone: true,
        life: p.life, restT: 0, dead: false,
      });
    }
    this.emit('split', p, nx, ny);
  }

  // ---------------- 结构块 ----------------
  stepBlock(b, dt, g) {
    const GY = CFG.GROUND_Y;
    b.vy += g * dt;
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > CFG.PHYS.maxSpeed) { const k = CFG.PHYS.maxSpeed / sp; b.vx *= k; b.vy *= k; }
    b.x += b.vx * dt; b.y += b.vy * dt;
    b.angle += b.av * dt;
    if (b.angle > 0.55) { b.angle = 0.55; b.av = 0; }
    else if (b.angle < -0.55) { b.angle = -0.55; b.av = 0; }
    b.av *= Math.exp(-3 * dt);

    let touching = false;
    const bottom = b.y + b.h / 2;
    if (bottom > GY) {
      b.y = GY - b.h / 2;
      touching = true;
      if (b.vy > 0) {
        const impact = b.vy;
        b.vy = -b.vy * 0.12;
        b.vx *= 0.72;
        if (impact < 130) b.vy = 0;
        if (impact > 150) {
          this.emit('blockGround', b, impact, b.x, GY);
          this.damageBlock(b, impact * b.mass * CFG.PHYS.dmgFall, b.x, GY, 'fall');
        }
      }
    }

    for (const r of this.rocks) this.blockVsRock(b, r);
    for (const o of this.blocks) {
      if (o === b || o.dead || b.dead) continue;
      this.blockVsBlock(b, o);
    }
    for (const t of this.targets) {
      if (t.dead || b.dead) continue;
      this.blockVsTarget(b, t);
    }
    if (b.dead) return;

    if (touching) {
      b.vx *= Math.exp(-7 * dt);
      if (Math.abs(b.vy) < 30) b.angle *= Math.exp(-5 * dt); // 落地后逐渐回正
    }

    if (b.y > CFG.H + 260 || b.x < -300 || b.x > CFG.W + 300) {
      b.dead = true;
      this.emit('blockGone', b);
      return;
    }

    if (Math.hypot(b.vx, b.vy) < 24 && Math.abs(b.av) < 0.6 && this.hasSupport(b)) {
      b.sleepT += dt;
      if (b.sleepT > 0.22) this.sleep(b);
    } else b.sleepT = 0;
  }

  blockVsRock(b, r) {
    const rx = b.x - b.w / 2, ry = b.y - b.h / 2;
    const px = clampNum(r.x, rx, rx + b.w), py = clampNum(r.y, ry, ry + b.h);
    let dx = px - r.x, dy = py - r.y;
    let d = Math.hypot(dx, dy);
    if (d >= r.r) return;
    let nx, ny, pen;
    if (d < 1e-6) {
      // 岩石中心在块内：沿远离方向推出
      let ex = b.x - r.x, ey = b.y - r.y;
      const el = Math.hypot(ex, ey) || 1;
      nx = ex / el; ny = ey / el; pen = r.r + 4;
    } else {
      nx = dx / d; ny = dy / d; pen = r.r - d;
    }
    b.x += nx * pen; b.y += ny * pen;
    const vn = b.vx * nx + b.vy * ny;
    if (vn < 0) {
      b.vx -= 1.2 * vn * nx; b.vy -= 1.2 * vn * ny;
      if (-vn > 170) {
        this.emit('blockRock', b, -vn, b.x - nx * b.w / 2, b.y - ny * b.h / 2);
        this.damageBlock(b, -vn * b.mass * CFG.PHYS.dmgFall, b.x - nx * b.w / 2, b.y - ny * b.h / 2, 'fall');
      }
    }
  }

  blockVsBlock(a, b) {
    const dx = a.x - b.x;
    const ox = (a.w + b.w) / 2 - Math.abs(dx);
    if (ox <= 0) return;
    const dy = a.y - b.y;
    const oy = (a.h + b.h) / 2 - Math.abs(dy);
    if (oy <= 0) return;
    let nx = 0, ny = 0, pen;
    if (ox < oy) { nx = dx >= 0 ? 1 : -1; pen = ox; }
    else { ny = dy >= 0 ? 1 : -1; pen = oy; }
    // n 由 b 指向 a
    if (!b.awake) {
      a.x += nx * pen; a.y += ny * pen;
      const vn = a.vx * nx + a.vy * ny;
      if (vn >= 0) return;
      const impact = -vn;
      const e = 0.1;
      a.vx -= (1 + e) * vn * nx; a.vy -= (1 + e) * vn * ny;
      if (ny !== 0) a.vx *= 0.82; else a.vy *= 0.9;
      if (impact > 150) {
        const cx = a.x - nx * a.w / 2 * Math.abs(nx) - nx * a.h / 2 * Math.abs(ny);
        const cy = a.y - ny * a.h / 2 * Math.abs(ny) - ny * a.w / 2 * Math.abs(nx);
        const dmgA = impact * a.mass * CFG.PHYS.dmgFall;
        const dmgB = impact * a.mass * CFG.PHYS.dmgFall * 0.9;
        this.emit('blockHitBlock', a, b, impact, cx, cy);
        if (impact > CFG.PHYS.wakeSpeed) {
          const k = a.mass / (a.mass + b.mass) * 0.8;
          this.wake(b, -nx * impact * k, -ny * impact * k);
        }
        this.damageBlock(a, dmgA, cx, cy, 'fall');
        if (!b.dead) this.damageBlock(b, dmgB, cx, cy, 'fall');
      }
    } else {
      const ma = a.mass, mb = b.mass, total = ma + mb;
      a.x += nx * pen * (mb / total); a.y += ny * pen * (mb / total);
      b.x -= nx * pen * (ma / total); b.y -= ny * pen * (ma / total);
      const vn = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (vn >= 0) return;
      const impact = -vn;
      const e = 0.12;
      const j = (1 + e) * impact / (1 / ma + 1 / mb);
      a.vx += j / ma * nx; a.vy += j / ma * ny;
      b.vx -= j / mb * nx; b.vy -= j / mb * ny;
      if (impact > 30) { a.sleepT = 0; b.sleepT = 0; }
      if (impact > 160) {
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
        const m = Math.min(ma, mb);
        this.emit('blockHitBlock', a, b, impact, cx, cy);
        this.damageBlock(a, impact * m * CFG.PHYS.dmgFall, cx, cy, 'fall');
        if (!b.dead) this.damageBlock(b, impact * m * CFG.PHYS.dmgFall, cx, cy, 'fall');
      }
    }
  }

  blockVsTarget(b, t) {
    const hit = circleRect(t.x, t.y, t.r, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h);
    if (!hit) return;
    const nx = hit.nx, ny = hit.ny; // 由块指向幽晶
    if (t.awake) {
      const kt = b.mass / (b.mass + t.mass);
      t.x += nx * hit.pen * kt; t.y += ny * hit.pen * kt;
      b.x -= nx * hit.pen * (1 - kt); b.y -= ny * hit.pen * (1 - kt);
    } else {
      t.x += nx * hit.pen; t.y += ny * hit.pen;
    }
    const rel = (b.vx - t.vx) * nx + (b.vy - t.vy) * ny; // 块朝幽晶运动的相对速度
    if (rel <= 0) return;
    const e = 0.2;
    const j = (1 + e) * rel / (1 / b.mass + 1 / t.mass);
    t.vx += j / t.mass * nx; t.vy += j / t.mass * ny;
    b.vx -= (j * (t.awake ? 1 : 0.6) / b.mass) * nx;
    b.vy -= (j * (t.awake ? 1 : 0.6) / b.mass) * ny;
    t.sleepT = 0; b.sleepT = 0;
    if (rel > 70) {
      const cx = t.x - nx * t.r, cy = t.y - ny * t.r;
      this.emit('blockHitTarget', b, t, rel, cx, cy);
      this.damageTarget(t, rel * b.mass * CFG.PHYS.dmgTargetBlock, 'block');
      if (!t.awake && !t.dead) this.wake(t);
    }
  }

  // ---------------- 幽晶 ----------------
  stepTarget(t, dt, g) {
    const GY = CFG.GROUND_Y;
    t.vy += g * dt;
    const sp = Math.hypot(t.vx, t.vy);
    if (sp > CFG.PHYS.maxSpeed) { const k = CFG.PHYS.maxSpeed / sp; t.vx *= k; t.vy *= k; }
    t.x += t.vx * dt; t.y += t.vy * dt;

    let touching = false;
    if (t.y + t.r > GY) {
      t.y = GY - t.r;
      touching = true;
      if (t.vy > 0) {
        const impact = t.vy;
        t.vy = -t.vy * CFG.TARGET.rest;
        t.vx *= 0.8;
        if (impact < 130) t.vy = 0;
        if (impact > 140) {
          this.emit('targetGround', t, impact, t.x, GY);
          this.damageTarget(t, impact * t.mass * CFG.PHYS.dmgTargetFall, 'fall');
          if (t.dead) return;
        }
      }
    }

    // 巨岩
    for (const r of this.rocks) {
      const dx = t.x - r.x, dy = t.y - r.y;
      const d = Math.hypot(dx, dy), minD = t.r + r.r;
      if (d >= minD) continue;
      const nx = d > 1e-6 ? dx / d : 0, ny = d > 1e-6 ? dy / d : -1;
      t.x = r.x + nx * minD; t.y = r.y + ny * minD;
      const vn = t.vx * nx + t.vy * ny;
      if (vn < 0) {
        t.vx -= 1.25 * vn * nx; t.vy -= 1.25 * vn * ny;
        if (-vn > 150) {
          this.emit('targetGround', t, -vn, t.x - nx * t.r, t.y - ny * t.r);
          this.damageTarget(t, -vn * t.mass * CFG.PHYS.dmgTargetFall, 'fall');
          if (t.dead) return;
        }
      }
    }

    // 结构块（休眠块视为静态墙）
    for (const b of this.blocks) {
      if (b.dead) continue;
      const hit = circleRect(t.x, t.y, t.r, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h);
      if (hit) this.targetVsBlock(t, b, hit);
      if (t.dead) return;
    }

    // 其他幽晶
    for (const o of this.targets) {
      if (o === t || o.dead) continue;
      const dx = t.x - o.x, dy = t.y - o.y;
      const d = Math.hypot(dx, dy), minD = t.r + o.r;
      if (d >= minD) continue;
      const nx = d > 1e-6 ? dx / d : 0, ny = d > 1e-6 ? dy / d : -1;
      const pen = minD - d;
      if (o.awake) {
        t.x += nx * pen * 0.5; t.y += ny * pen * 0.5;
        o.x -= nx * pen * 0.5; o.y -= ny * pen * 0.5;
        const rel = (t.vx - o.vx) * nx + (t.vy - o.vy) * ny;
        if (rel < 0) {
          const j = 0.9 * rel / (1 / t.mass + 1 / o.mass);
          t.vx += j / t.mass * nx; t.vy += j / t.mass * ny;
          o.vx -= j / o.mass * nx; o.vy -= j / o.mass * ny;
        }
      } else {
        t.x += nx * pen; t.y += ny * pen;
        const vn = t.vx * nx + t.vy * ny;
        if (vn < 0) {
          t.vx -= 1.2 * vn * nx; t.vy -= 1.2 * vn * ny;
          if (-vn > 150) this.damageTarget(t, -vn * t.mass * CFG.PHYS.dmgTargetFall, 'fall');
          if (-vn > CFG.PHYS.wakeSpeed) this.wake(o, -nx * -vn * 0.4, -ny * -vn * 0.4);
        }
      }
    }

    if (touching) t.vx *= Math.exp(-5 * dt);

    if (t.y > CFG.H + 140 || t.x < -220 || t.x > CFG.W + 280) {
      this.shatterTarget(t, 'off');
      return;
    }

    if (Math.hypot(t.vx, t.vy) < 24 && this.hasSupport(t)) {
      t.sleepT += dt;
      if (t.sleepT > 0.2) this.sleep(t);
    } else t.sleepT = 0;
  }

  targetVsBlock(t, b, hit) {
    const nx = hit.nx, ny = hit.ny; // 由块指向幽晶
    if (b.awake) {
      const kt = b.mass / (b.mass + t.mass);
      t.x += nx * hit.pen * kt; t.y += ny * hit.pen * kt;
      b.x -= nx * hit.pen * (1 - kt); b.y -= ny * hit.pen * (1 - kt);
    } else {
      t.x += nx * hit.pen; t.y += ny * hit.pen;
    }
    const rel = (t.vx - b.vx) * nx + (t.vy - b.vy) * ny; // 幽晶朝块运动
    if (rel <= 0) return;
    const e = 0.25;
    if (b.awake) {
      const j = (1 + e) * rel / (1 / t.mass + 1 / b.mass);
      t.vx -= j / t.mass * nx; t.vy -= j / t.mass * ny;
      b.vx += j / b.mass * nx; b.vy += j / b.mass * ny;
    } else {
      t.vx -= (1 + e) * rel * nx; t.vy -= (1 + e) * rel * ny;
    }
    t.sleepT = 0;
    if (rel > 110) {
      this.emit('targetHitBlock', t, b, rel, t.x - nx * t.r, t.y - ny * t.r);
      this.damageTarget(t, rel * b.mass * CFG.PHYS.dmgTargetBlock, 'block');
      if (!b.awake && rel > CFG.PHYS.wakeSpeed) {
        const k = rel * t.mass / (t.mass + b.mass) * 0.4;
        this.wake(b, nx * k, ny * k);
      }
    }
  }

  // ---------------- 唤醒 / 休眠 / 支撑 ----------------
  wake(body, dvx, dvy) {
    const ax = dvx || 0, ay = dvy || 0;
    if (!body.awake) {
      body.awake = true;
      body.sleepT = 0;
      body.vx += ax + ((body.id * 37) % 13 - 6);
      body.vy += ay;
      if (body.av !== undefined) body.av += ((body.id * 53) % 17 - 8) * 0.06;
      body.flash = Math.max(body.flash || 0, 0.3);
      this.emit('wake', body);
    } else {
      body.vx += ax; body.vy += ay;
      body.sleepT = 0;
    }
  }

  sleep(body) {
    body.awake = false;
    body.vx = 0; body.vy = 0; body.sleepT = 0;
    if (body.av !== undefined) {
      body.av = 0;
      if (Math.abs(body.angle) < 0.16) body.angle = 0;
    }
    this.emit('sleep', body);
  }

  /**
   * 支撑检测：底面贴地，或存在沉睡的支撑体与底面贴合，
   * 且本体中心 x 落在所有支撑接触区间的并集跨度内（类似重心投影）。
   */
  hasSupport(body) {
    const isBlock = body.w !== undefined;
    const hw = isBlock ? body.w / 2 : body.r;
    const bottom = body.y + (isBlock ? body.h / 2 : body.r);
    const GY = CFG.GROUND_Y;
    if (bottom >= GY - 1.5) return true;
    let spanL = Infinity, spanR = -Infinity;
    for (const o of this.blocks) {
      if (o === body || o.dead || o.awake) continue;
      const ohw = o.w / 2;
      const ovL = Math.max(body.x - hw, o.x - ohw);
      const ovR = Math.min(body.x + hw, o.x + ohw);
      if (ovR - ovL <= 6) continue;
      if (Math.abs(bottom - (o.y - o.h / 2)) > 3) continue;
      if (ovL < spanL) spanL = ovL;
      if (ovR > spanR) spanR = ovR;
    }
    for (const t of this.targets) {
      if (t === body || t.dead || t.awake) continue;
      const ovL = Math.max(body.x - hw, t.x - t.r);
      const ovR = Math.min(body.x + hw, t.x + t.r);
      if (ovR - ovL <= 6) continue;
      if (Math.abs(bottom - (t.y - t.r)) > 3) continue;
      if (ovL < spanL) spanL = ovL;
      if (ovR > spanR) spanR = ovR;
    }
    if (spanL === Infinity) return false;
    return body.x >= spanL - 1 && body.x <= spanR + 1;
  }

  // ---------------- 伤害 / 破坏 ----------------
  damageBlock(b, dmg, x, y, cause) {
    if (b.dead) return;
    b.flash = 1;
    b.hp -= dmg;
    this.emit('blockHit', b, dmg, x, y, cause);
    if (b.hp <= 0) {
      b.dead = true;
      b.hp = 0;
      const s = CFG.BLOCK_KINDS[b.kind].score;
      const aw = this.award(s, 'block');
      if (b.explosive) this.queueExplosion(b.x, b.y, 'bomb');
      this.emit('blockDestroyed', b, aw.total, aw.mult, cause);
    }
  }

  damageTarget(t, dmg, cause) {
    if (t.dead) return;
    t.flash = 1;
    let remain = dmg;
    // 护盾先吸收伤害，击穿后溢出部分才会伤到晶核
    if (t.shield > 0) {
      const absorbed = Math.min(t.shield, remain);
      t.shield -= absorbed;
      remain -= absorbed;
      this.emit('shieldHit', t, absorbed, dmg);
      if (t.shield <= 1e-6) {
        t.shield = 0;
        this.emit('shieldBreak', t);
      }
      if (remain <= 0.01) return;
    }
    t.hp -= remain;
    this.emit('targetHit', t, remain, cause);
    if (t.hp <= 0) this.shatterTarget(t, cause);
  }

  shatterTarget(t, cause) {
    if (t.dead) return;
    t.dead = true;
    t.hp = 0;
    const s = CFG.TARGET.score;
    const aw = this.award(s, 'target');
    this.emit('targetDestroyed', t, aw.total, aw.mult, cause);
  }
}
