/* 星弹弓 — 自动求解器核心（纯逻辑，可在 Node vm 或浏览器页面中运行）
 * 用真实的 World 物理做束搜索(beam search)，为每一关找出能在弹药限制内
 * 击碎全部幽晶的发射序列（速度向量）。用于验证关卡可解性与自测回放。
 *
 * 鲁棒性：默认对每个“能通关”的候选解，再用 ±6 px/s 的速度扰动重放验证
 * （等价于真实鼠标 ~0.7px 的取整误差），只有全部扰动下都能通关才接受，
 * 避免自动测试依赖“毫米级”的临界射击。
 */
function sigOfWorld(w) {
  const ts = w.targets.map((t) => Math.round(t.hp / 8) + '.' + Math.round((t.shield || 0) / 8)).sort().join(',');
  const bs = w.blocks.map((b) => b.kind[0] + Math.round(b.x / 48) + ':' + Math.round(b.y / 48)).sort().join(',');
  return ts + '|' + bs + '|' + w.score;
}

function solveAllLevels(World, LEVELS, CFG, opts) {
  opts = opts || {};
  const SL = CFG.SLING;
  const maxSpeed = SL.maxPull * SL.power;
  const STEP = CFG.STEP;
  const beamW = opts.beam || 14;
  const maxT = opts.maxT || 8;
  // 名义 + 8 个方向 × 7 px/s 的速度扰动（覆盖真实鼠标 ~0.8px 的取整误差）
  const PERTURB = opts.noRobust ? [[0, 0]] : (() => {
    const list = [[0, 0]];
    for (let k = 0; k < 8; k++) list.push([Math.cos(k * Math.PI / 4) * 7, Math.sin(k * Math.PI / 4) * 7]);
    return list;
  })();

  function simulate(world) {
    let t = 0;
    let quietT = 0;
    while (t < maxT) {
      world.step(STEP);
      t += STEP;
      if (world.projectiles.length === 0 && world.isQuiet()) {
        quietT += STEP;
        if (quietT > 0.35) break;
      } else quietT = 0;
    }
  }

  function runShot(world, type, vx, vy) {
    const w = world.clone();
    w.launch(type, vx, vy);
    simulate(w);
    return w;
  }

  function candidates(density) {
    const list = [];
    const aStep = density === 'fine' ? 2 : 3;
    const pStep = density === 'fine' ? 0.05 : 0.09;
    for (let a = 6; a <= 84.001; a += aStep) {
      for (let p0 = 0.26; p0 <= 1.0001; p0 += pStep) {
        const p = Math.min(1, p0);
        const sp = maxSpeed * p;
        const rad = a * Math.PI / 180;
        list.push({ a, p, vx: Math.cos(rad) * sp, vy: -Math.sin(rad) * sp });
      }
    }
    return list;
  }

  // 粗略预筛：数值积分弹道（含风区）是否靠近任何存活目标/结构，否则视为无效射击
  function plausible(world, c) {
    const g = CFG.GRAVITY;
    const GY = CFG.GROUND_Y;
    const winds = world.winds || [];
    const dt = 0.04;
    let x = SL.x, y = SL.y, vx = c.vx, vy = c.vy;
    for (let i = 0; i < 60; i++) {
      for (const w of winds) {
        if (w.x <= x && x <= w.x + w.w && w.y <= y && y <= w.y + w.h) {
          vx += w.ax * dt;
          vy += w.ay * dt;
        }
      }
      vy += g * dt;
      x += vx * dt;
      y += vy * dt;
      if (y > GY - 4 || x > CFG.W + 40) break;
      for (const t2 of world.targets) {
        const dx = x - t2.x, dy = y - t2.y;
        if (dx * dx + dy * dy < 95 * 95) return true;
      }
      for (const b of world.blocks) {
        const hw = b.w / 2 + 45, hh = b.h / 2 + 45;
        if (Math.abs(x - b.x) < hw && Math.abs(y - b.y) < hh) return true;
      }
    }
    return false;
  }

  const results = [];
  for (let li = 0; li < LEVELS.length; li++) {
    const lv = LEVELS[li];
    const base = new World(lv, null);
    let beam = [{ world: base, shots: [] }];
    let solution = null;
    let sims = 0;
    for (let depth = 0; depth < lv.ammo.length && !solution; depth++) {
      const type = lv.ammo[depth];
      const cands = candidates(depth === 0 ? 'fine' : 'coarse');
      const next = [];
      for (const node of beam) {
        for (const c of cands) {
          if (!opts.noPrefilter && !plausible(node.world, c)) continue;
          const w = runShot(node.world, type, c.vx, c.vy);
          sims++;
          if (w.remainingTargets() === 0) {
            // 鲁棒性验证：速度受扰后仍需全部通关
            let robust = true;
            for (let k = 1; k < PERTURB.length && robust; k++) {
              const wp = runShot(node.world, type, c.vx + PERTURB[k][0], c.vy + PERTURB[k][1]);
              sims++;
              if (wp.remainingTargets() !== 0) robust = false;
            }
            if (robust) { solution = node.shots.concat([c]); break; }
            continue; // 临界解不采用
          }
          let tDmg = 0, alive = 0;
          for (const t of w.targets) { if (t.dead) continue; alive++; tDmg += (t.maxHp - t.hp) + ((t.maxShield || 0) - (t.shield || 0)); }
          const val = -alive * 1e7 + w.score * 100 + tDmg * 25;
          next.push({ world: w, shots: node.shots.concat([c]), val, sig: sigOfWorld(w) });
        }
        if (solution) break;
      }
      if (solution) break;
      next.sort((x, y) => y.val - x.val);
      const seen = new Set();
      const pruned = [];
      for (const n of next) {
        if (seen.has(n.sig)) continue;
        seen.add(n.sig);
        pruned.push(n);
        if (pruned.length >= beamW) break;
      }
      beam = pruned;
    }
    results.push({ level: li, name: lv.name, solution, sims });
  }
  return results;
}
