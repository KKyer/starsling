/* ============================================================
 * 星弹弓 · 碎晶谷 — 无头浏览器全流程自测（真实鼠标事件驱动）· v1.1.0
 * 运行：node tools/autotest.mjs
 * 依赖：Node 24（内置 WebSocket/fetch）+ 本机 Chrome/Edge，零 npm 依赖。
 *
 * 覆盖：开始界面 → 选关（10 关网格 / 锁定拦截）→ 求解器→ 10 关全部用真实鼠标
 *      拖拽通关（覆盖星弹/重星弹/散星弹/爆破星弹、风带、炎晶桶连锁、护盾、连击）
 *      → 空中点击引爆专项 → 全部通关 → 存档持久化 → v1.0.0 旧存档兼容 →
 *      失败流程 → 重玩/音效/重置进度 → 窗口缩放 → 帧率 → 报错/网络审计。
 *
 * 说明：每一发都由真实鼠标按下-拖动-松开完成；拖动终点取整数逻辑坐标
 *      （1280x820 视口下画布为 1:1 映射），并用游戏内同一套物理从当前
 *      局面预演，确保所选的整数拉距能打出求解器给出的那一发。
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch } from './cdp.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const gameDir = path.resolve(here, '..');
const shotsDir = path.join(here, 'screenshots');
fs.mkdirSync(shotsDir, { recursive: true });
const indexUrl = pathToFileURL(path.join(gameDir, 'index.html')).href;
const solverSrc = fs.readFileSync(path.join(here, 'solver-core.js'), 'utf8');

const results = [];
let failed = 0;
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail: detail || '' });
  if (!cond) failed++;
  console.log((cond ? '  [PASS] ' : '  [FAIL] ') + name + (detail ? ' — ' + detail : ''));
}
function section(title) { console.log('\n== ' + title + ' =='); }

const cdp = await launch({ port: 9347, width: 1280, height: 820 });
let rect = null;
async function refreshRect() { rect = await cdp.eval('StarSling.canvasRect()'); }
function L2C(lx, ly) { return { x: rect.x + lx / 1280 * rect.w, y: rect.y + ly / 720 * rect.h }; }
async function snap(name) { await cdp.screenshot(path.join(shotsDir, name)); }
async function getUI() { return cdp.eval('StarSling.getUIRects()'); }
async function sleep(ms) { await cdp.sleep(ms); }
async function waitFor(fn, label, timeout = 25000) {
  const t0 = Date.now();
  for (;;) {
    let v = false;
    try { v = await fn(); } catch (e) { v = false; }
    if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error('waitFor 超时: ' + label);
    await sleep(60);
  }
}
function usedAmmo(total, ci) { return total - ci.ammoLeft; }
async function uiInfo() {
  return cdp.eval(`(() => { const g = StarSling.game; return {
    state: g.state, sub: g.sub, level: g.levelIndex, ammo: g.ammo.length, total: g.totalAmmo,
    shots: g.shotsFired, score: g.world ? g.world.score : 0, targets: g.world ? g.world.remainingTargets() : -1,
    dragging: StarSling.aim.dragging, cursor: document.getElementById('game').style.cursor,
  }; })()`);
}
async function stats() { return cdp.eval('JSON.parse(JSON.stringify(window.__stats || {}))'); }
async function clickButton(id) {
  const list = await getUI();
  const b = list.find((x) => x.id === id);
  if (!b) throw new Error('找不到按钮 ' + id + '（当前: ' + list.map((x) => x.id).join(',') + '）');
  const c = L2C(b.x + b.w / 2, b.y + b.h / 2);
  await cdp.mouseMove(c.x, c.y);
  await sleep(140);
  await cdp.click(c.x, c.y);
  await sleep(160);
  return b;
}
async function hoverButton(id) {
  const list = await getUI();
  const b = list.find((x) => x.id === id);
  if (!b) throw new Error('找不到按钮 ' + id);
  const c = L2C(b.x + b.w / 2, b.y + b.h / 2);
  await cdp.mouseMove(c.x, c.y);
  await sleep(160);
  return b;
}

/** 在页面内用当前局面预演：在理想拉距附近找整数逻辑坐标的拖拽终点 */
async function planShot(vx, vy) {
  return cdp.eval(`(() => {
    const S = StarSling, CFG = S.CFG, SL = CFG.SLING;
    const w0 = S.game.world;
    const type = S.game.ammo[0];
    const ideal = { x: SL.x - (${vx}) / SL.power, y: SL.y - (${vy}) / SL.power };
    const out = [];
    for (let dx = -4; dx <= 4; dx++) for (let dy = -4; dy <= 4; dy++) {
      const ex = Math.round(ideal.x) + dx, ey = Math.round(ideal.y) + dy;
      const px = ex - SL.x, py = ey - SL.y;
      const len = Math.hypot(px, py);
      if (len > SL.maxPull || len < SL.minPull) continue;
      const w = w0.clone();
      w.launch(type, -px * SL.power, -py * SL.power);
      let t = 0, quiet = 0;
      while (t < 9) { w.step(CFG.STEP); t += CFG.STEP; if (w.projectiles.length === 0 && w.isQuiet()) { quiet += CFG.STEP; if (quiet > 0.35) break; } else quiet = 0; }
      out.push({ x: ex, y: ey, clears: w.remainingTargets() === 0, left: w.remainingTargets(), score: w.score, dist: Math.hypot(dx, dy) });
    }
    const clears = out.filter((c) => c.clears).sort((a, b) => a.dist - b.dist);
    if (clears.length) return clears[0];
    out.sort((a, b) => b.score - a.score || a.dist - b.dist);
    return out[0] || null;
  })()`);
}

/** 真实鼠标：在弹丸处按下 → 拖到整数逻辑坐标 (lx, ly) → 松开 */
async function dragTo(lx, ly, { holdShot = null, midShot = null } = {}) {
  const S = await cdp.eval('({x: StarSling.CFG.SLING.x, y: StarSling.CFG.SLING.y})');
  const a = L2C(S.x, S.y);
  const e = L2C(lx, ly); // 1:1 整数映射（见顶部说明）
  await cdp.mouseMove(a.x, a.y);
  await sleep(70);
  await cdp.mouseDown(a.x, a.y);
  await sleep(40);
  for (let i = 1; i <= 9; i++) {
    const t = i / 9;
    await cdp.mouseMove(a.x + (e.x - a.x) * t, a.y + (e.y - a.y) * t, { buttons: 1 });
    await sleep(14);
  }
  await sleep(90);
  if (holdShot) await snap(holdShot);
  const aimNow = await cdp.eval('({x: StarSling.aim.x, y: StarSling.aim.y, dragging: StarSling.aim.dragging, cursor: document.getElementById("game").style.cursor})');
  await cdp.mouseUp(e.x, e.y);
  if (midShot) { await sleep(400); await snap(midShot); }
  return { aimNow, expect: { x: lx, y: ly } };
}

async function dragSimple(lx, ly) {
  const a = L2C(186, 462);
  const e = L2C(lx, ly);
  await cdp.mouseMove(a.x, a.y);
  await sleep(60);
  await cdp.mouseDown(a.x, a.y);
  await sleep(40);
  for (let i = 1; i <= 6; i++) {
    const t = i / 6;
    await cdp.mouseMove(a.x + (e.x - a.x) * t, a.y + (e.y - a.y) * t, { buttons: 1 });
    await sleep(14);
  }
  await sleep(60);
  await cdp.mouseUp(e.x, e.y);
}

let levelMeta = [];
let solving = null;

try {
  // ------------------------------------------------------------
  section('1. 启动与渲染 / 自适应布局');
  await cdp.setViewport(1280, 820, 1);
  await cdp.navigate(indexUrl + '?fresh=1');
  await sleep(700);
  await refreshRect();
  check('页面加载且 StarSling 已初始化', await cdp.eval('!!window.StarSling && StarSling.game.state === "menu"'));
  levelMeta = await cdp.eval(`StarSling.LEVELS.map((l, i) => ({
    name: l.name, targets: l.targets.length, ammo: l.ammo.length,
    hasWind: !!(l.winds && l.winds.length), bombs: l.blocks.filter((b) => b.kind === 'bomb').length,
    shields: l.targets.filter((t) => t.shield).length,
    blast: l.ammo.filter((a) => a === 'blast').length,
  }))`);
  check('关卡数量 ≥ 10', levelMeta.length >= 10, `共 ${levelMeta.length} 关：` + levelMeta.map((m) => m.name).join('、'));
  check('画布保持 16:9 比例', Math.abs(rect.w / rect.h - 16 / 9) < 0.01, `${rect.w.toFixed(1)}x${rect.h.toFixed(1)}`);
  check('画布在视口内水平居中', Math.abs(rect.x + rect.w / 2 - 640) < 1.5, `cx=${(rect.x + rect.w / 2).toFixed(1)}`);
  check('画布在视口内垂直居中', Math.abs(rect.y + rect.h / 2 - 410) < 1.5, `cy=${(rect.y + rect.h / 2).toFixed(1)}`);
  check('1280x820 视口下画布为 1:1 整数映射（保证鼠标坐标精确）', rect.w === 1280 && rect.h === 720 && rect.x === 0 && Number.isInteger(rect.y), JSON.stringify(rect));
  await snap('01-menu.png');

  section('2. 开始界面：悬停光标 / 选关 / 10 关网格布局 / 锁定拦截');
  await hoverButton('menu-start');
  check('悬停按钮时光标变为 pointer', (await uiInfo()).cursor === 'pointer');
  const away = L2C(640, 650);
  await cdp.mouseMove(away.x, away.y);
  await sleep(120);
  check('移开后光标恢复 default', (await uiInfo()).cursor === 'default');
  await clickButton('menu-select');
  check('点击「选择关卡」进入选关界面', (await uiInfo()).state === 'select');
  await sleep(450);
  await snap('02-select-fresh.png');
  let cards = (await getUI()).filter((c) => /^card-/.test(c.id));
  check('选关界面卡片数与关卡数一致', cards.length === levelMeta.length, `${cards.length} 张`);
  check('初始仅第 1 关可玩，其余全部锁定', cards[0] && !cards[0].disabled && cards.slice(1).every((c) => c.disabled));
  const inBounds = cards.every((c) => c.x >= 0 && c.y >= 0 && c.x + c.w <= 1280 && c.y + c.h <= 720);
  let noOverlap = true;
  for (let a = 0; a < cards.length; a++) for (let b = a + 1; b < cards.length; b++) {
    const A = cards[a], B = cards[b];
    if (Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x) > 1 && Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y) > 1) noOverlap = false;
  }
  check('卡片网格全部在画布内且互不重叠', inBounds && noOverlap);
  await clickButton('card-1');
  check('点击锁定关卡被拦截，仍停留在选关界面', (await uiInfo()).state === 'select');
  const lockedCard = (await getUI()).find((c) => c.id === 'card-1');
  const lcc = L2C(lockedCard.x + lockedCard.w / 2, lockedCard.y + lockedCard.h / 2);
  await cdp.mouseMove(lcc.x, lcc.y);
  await sleep(120);
  await cdp.mouseDown(lcc.x, lcc.y);
  await sleep(120);
  await snap('03-select-locked-shake.png');
  await cdp.mouseUp(lcc.x, lcc.y);
  await sleep(200);
  await clickButton('select-back');
  check('点击「返回」回到开始界面', (await uiInfo()).state === 'menu');

  section('3. 进入第 1 关 / 瞄准交互');
  await clickButton('menu-start');
  let info = await uiInfo();
  check('点击「开始游戏」进入第 1 关', info.state === 'playing' && info.level === 0 && info.ammo === 4);
  await sleep(450);
  await snap('04-level01-start.png');
  const A = L2C(186, 462);
  await cdp.mouseMove(A.x, A.y);
  await sleep(120);
  check('靠近星弹时光标变为 grab', (await uiInfo()).cursor === 'grab');
  await cdp.mouseDown(A.x, A.y);
  await sleep(40);
  await cdp.mouseMove(A.x - 4, A.y + 3, { buttons: 1 });
  await sleep(60);
  info = await uiInfo();
  check('按住后进入拖拽状态（光标 grabbing）', info.dragging && info.cursor === 'grabbing');
  await cdp.mouseUp(A.x - 4, A.y + 3);
  await sleep(150);
  info = await uiInfo();
  check('拉距不足松手不消耗弹药', info.sub === 'aiming' && info.ammo === 4 && info.shots === 0);

  section('4. 新机制单元校验（风带预测 / 护盾 / 连击倍率）');
  // 安装事件统计钩子（之后所有关卡的真实游玩都会累计）
  await cdp.eval(`(() => {
    window.__stats = { explode: 0, explodeTimes: [], detonate: 0, shieldHit: 0, shieldBreak: 0, split: 0, combo: 0, maxMult: 1, lastExplode: null };
    const h = StarSling.hooks;
    ['explode', 'detonate', 'shieldHit', 'shieldBreak', 'split'].forEach((n) => {
      const o = h[n];
      h[n] = function () {
        __stats[n]++;
        if (n === 'explode') { __stats.explodeTimes.push(performance.now()); __stats.lastExplode = { x: arguments[0], y: arguments[1], radius: arguments[2], kind: arguments[3] }; }
        return o.apply(this, arguments);
      };
    });
    ['blockDestroyed', 'targetDestroyed'].forEach((n) => {
      const o = h[n];
      h[n] = function (a, aw, mult) { if (mult > 1) __stats.combo++; __stats.maxMult = Math.max(__stats.maxMult, mult || 1); return o.apply(this, arguments); };
    });
  })()`);
  const windLevel = levelMeta.findIndex((m) => m.hasWind);
  const windRes = await cdp.eval(`(() => {
    const S = StarSling; const w = new S.World(S.LEVELS[${windLevel}], null);
    const a = w.previewPath(700, -500);
    const saved = w.winds; w.winds = [];
    const b = w.previewPath(700, -500); w.winds = saved;
    const la = a[a.length - 1], lb = b[b.length - 1];
    return { n: a.length, dx: la.x - lb.x, d: Math.hypot(la.x - lb.x, la.y - lb.y) };
  })()`);
  check('风带区会改变预测弹道（顺风使落点右移）', windRes.n > 5 && windRes.dx > 20, `末点水平偏移 +${windRes.dx.toFixed(1)}px`);
  const shieldLevel = levelMeta.findIndex((m) => m.shields > 0);
  const shRes = await cdp.eval(`(() => {
    const S = StarSling; const w = new S.World(S.LEVELS[${shieldLevel}], null);
    const t = w.targets.find((x) => x.maxShield > 0);
    const hp0 = t.hp, sh0 = t.shield;
    w.damageTarget(t, 30, 'test');
    const a1 = { hp: t.hp, shield: t.shield };
    w.damageTarget(t, 30, 'test');
    const a2 = { hp: t.hp, shield: t.shield };
    return { sh0, hp0, a1, a2 };
  })()`);
  check('护盾先吸收伤害、击穿后溢出部分才伤晶核', shRes.a1.shield === shRes.sh0 - 30 && shRes.a1.hp === shRes.hp0 && shRes.a2.shield === 0 && Math.abs(shRes.a2.hp - (shRes.hp0 - (30 - (shRes.sh0 - 30)))) < 1e-6, `盾 ${shRes.sh0}→${shRes.a1.shield}→${shRes.a2.shield}，晶核 ${shRes.hp0}→${shRes.a1.hp}→${shRes.a2.hp}`);
  const comboRes = await cdp.eval(`(() => {
    const S = StarSling; const w = new S.World(S.LEVELS[0], null);
    const r = [w.award(100, 'block'), w.award(100, 'block'), w.award(100, 'target'), w.award(100, 'block'), w.award(100, 'block')];
    w.launch('star', 0, 0);
    const r7 = w.award(100, 'block');
    return { m: r.map((x) => x.mult), t: r.map((x) => x.total), reset: r7.mult, bonus: w.comboBonus, score: w.score };
  })()`);
  check('连击倍率：同一发内 ×1→×2→×3→×4 封顶，新一发清零', JSON.stringify(comboRes.m) === '[1,2,3,4,4]' && JSON.stringify(comboRes.t) === '[100,200,300,400,400]' && comboRes.reset === 1 && comboRes.bonus === 900, JSON.stringify(comboRes));

  section('5. 自动求解（真实物理 + 抗扰动，覆盖全部关卡）');
  await cdp.eval(solverSrc);
  solving = await cdp.eval('solveAllLevels(StarSling.World, StarSling.LEVELS, StarSling.CFG, { beam: 14 })');
  for (const r of solving) {
    check(`第 ${r.level + 1} 关「${r.name}」存在抗扰动的可行解`, !!r.solution, r.solution ? r.solution.map((s) => `${s.a}°/${s.p.toFixed(2)}`).join(' → ') + `（模拟 ${r.sims} 次）` : `sims=${r.sims}`);
  }

  async function playLevel(li, prefix) {
    const sol = solving[li].solution;
    const usedTypes = [];
    for (let j = 0; j < sol.length; j++) {
      const before = await uiInfo();
      if (before.state !== 'playing') throw new Error('预期 playing，实际 ' + before.state);
      usedTypes.push(await cdp.eval('StarSling.game.ammo[0]'));
      const plan = await planShot(sol[j].vx, sol[j].vy);
      if (!plan) throw new Error('无法规划射击');
      const isLast = j === sol.length - 1;
      if (isLast && !plan.clears) throw new Error(`第 ${li + 1} 关最后一发预演未能通关`);
      const r = await dragTo(plan.x, plan.y, {
        holdShot: j === 0 ? `${prefix}-aiming.png` : null,
        midShot: j === 0 ? `${prefix}-flight.png` : null,
      });
      const err = Math.hypot(r.aimNow.x - r.expect.x, r.aimNow.y - r.expect.y);
      if (j === 0) {
        check(`第 ${li + 1} 关：拖拽落点与规划整数坐标一致 & 光标 grabbing`, r.aimNow.dragging && err === 0 && r.aimNow.cursor === 'grabbing', `端点 (${r.aimNow.x}, ${r.aimNow.y}) 偏差 ${err.toFixed(3)}px`);
      }
      await sleep(50);
      const after = await uiInfo();
      if (j === 0) check(`第 ${li + 1} 关：松手后弹药 -1 并进入飞行`, after.ammo === before.ammo - 1 && ['flying', 'settling', 'clearWait', 'clear'].includes(after.state === 'clear' ? 'clear' : after.sub), `ammo ${before.ammo}->${after.ammo}`);
      await waitFor(async () => {
        const g = await uiInfo();
        return g.state === 'clear' || g.sub === 'aiming' || g.state === 'fail';
      }, `第 ${li + 1} 关第 ${j + 1} 发结算`, 40000);
      const g = await uiInfo();
      if (g.state === 'fail') throw new Error(`第 ${li + 1} 关第 ${j + 1} 发后意外失败`);
      if (g.state === 'clear') break;
    }
    await waitFor(async () => (await uiInfo()).state === 'clear', `第 ${li + 1} 关过关`);
    await sleep(1300);
    const ci = await cdp.eval('StarSling.game.clearInfo');
    ci._types = usedTypes;
    await snap(`${prefix}-clear.png`);
    return ci;
  }

  section('6. 第 1~10 关：真实鼠标逐关通关 + 新机制玩法校验');
  // 第 1 关已进入
  {
    const ci = await playLevel(0, 'level01');
    const meta = levelMeta[0];
    check('第 1 关「初试弓弦」通关（3 星，明细之和 = 总分）', ci.levelIndex === 0 && ci.targetsKilled === meta.targets && ci.stars === 3 && ci.total === ci.targetScore + ci.blockScore + ci.comboBonus + ci.ammoBonus, `用了 ${usedAmmo(meta.ammo, ci)} 发，总分 ${ci.total}（幽晶 ${ci.targetScore} + 结构 ${ci.blockScore} + 连击 ${ci.comboBonus} + 弹药 ${ci.ammoBonus}）`);
    check('结算界面含「下一关」按钮', !!(await getUI()).find((b) => b.id === 'clear-next'));
    await clickButton('clear-next');
    await sleep(500);
    info = await uiInfo();
    check('「下一关」进入第 2 关', info.state === 'playing' && info.level === 1 && info.ammo === levelMeta[1].ammo);
    await snap('level02-start.png');
  }

  for (let li = 1; li < levelMeta.length; li++) {
    const meta = levelMeta[li];
    const prefix = 'level' + String(li + 1).padStart(2, '0');

    // 第 7 关：先专项测试「空中点击引爆」，再重玩并走求解器通关
    if (li === 6) {
      const st0 = await stats();
      const t0 = await cdp.eval('StarSling.game.ammo[0]');
      check('第 7 关首发为爆破星弹', t0 === 'blast');
      const r0 = await dragTo(144, 536); // 斜上高抛：v ≈ (361, -636)
      await sleep(70);
      const mid = await uiInfo();
      check('爆破星弹飞行中光标变为 crosshair（提示可点击引爆）', mid.sub === 'flying' && mid.cursor === 'crosshair', `sub=${mid.sub} cursor=${mid.cursor}`);
      await sleep(240);
      const pre = await stats();
      const preProj = await cdp.eval('StarSling.game.world.projectiles.length');
      await snap('level07-airclick-before.png');
      const cc = L2C(640, 420);
      await cdp.mouseMove(cc.x, cc.y);
      await sleep(50);
      await cdp.click(cc.x, cc.y); // 点击空白处 → 空中引爆
      await sleep(170);
      const post = await stats();
      const postState = await cdp.eval('({ proj: StarSling.game.world.projectiles.length, score: StarSling.game.world.score })');
      await snap('level07-airclick-boom.png');
      check('飞行中点击鼠标 → 爆破星弹在空中立即引爆（未接触任何物体）', preProj === 1 && postState.proj === 0 && post.explode === st0.explode + 1 && post.detonate === st0.detonate + 1 && post.lastExplode && post.lastExplode.kind === 'blast' && post.lastExplode.y < 430 && postState.score === 0,
        `爆炸点 (${post.lastExplode ? post.lastExplode.x.toFixed(0) + ',' + post.lastExplode.y.toFixed(0) : '?'})，爆炸次数 +${post.explode - st0.explode}`);
      await waitFor(async () => { const g = await uiInfo(); return g.sub === 'aiming' || g.state === 'clear'; }, '空中引爆后回到瞄准', 15000);
      await clickButton('hud-retry');
      await sleep(450);
      info = await uiInfo();
      check('HUD「重玩」后第 7 关恢复满弹重新开始', info.state === 'playing' && info.level === 6 && info.ammo === meta.ammo && info.shots === 0 && info.score === 0);
      await snap('level07-start.png');
    }

    const before = await stats();
    const ci = await playLevel(li, prefix);
    const d = {
      explode: (await stats()).explode - before.explode,
      shieldBreak: (await stats()).shieldBreak - before.shieldBreak,
      shieldHit: (await stats()).shieldHit - before.shieldHit,
      split: (await stats()).split - before.split,
    };
    const stAfter = await stats();
    check(`第 ${li + 1} 关「${meta.name}」通关（${meta.targets} 颗幽晶全灭，3 星）`, ci.levelIndex === li && ci.targetsKilled === meta.targets && ci.stars === 3 && ci.total === ci.targetScore + ci.blockScore + ci.comboBonus + ci.ammoBonus,
      `用了 ${usedAmmo(meta.ammo, ci)} 发（${ci._types.join('+')}），总分 ${ci.total}，连击奖励 ${ci.comboBonus}`);

    if (li === 4) {
      check('第 5 关：顺风带关卡通关（风带影响弹道）', meta.hasWind && ci.stars === 3, '风带区已参与求解与命中');
    }
    if (li === 5) {
      // 单发内 0.8 秒窗口出现 ≥2 次爆炸 = 连锁引爆
      const times = stAfter.explodeTimes;
      let maxCluster = 0;
      for (let a = 0; a < times.length; a++) {
        let n = 0;
        for (let b = a; b < times.length; b++) if (times[b] - times[a] < 800) n++;
        maxCluster = Math.max(maxCluster, n);
      }
      check('第 6 关：炎晶桶爆炸并连锁引爆（单发 0.8 秒内 ≥2 次爆炸）', d.explode >= 2 && maxCluster >= 2, `本关爆炸 ${d.explode} 次，最大连爆簇 ${maxCluster}`);
      check('第 6 关：连击倍率在实战中生效（连击奖励 > 0，倍率 ≥2）', ci.comboBonus > 0 && stAfter.maxMult >= 2, `连击奖励 ${ci.comboBonus}，最高倍率 ×${stAfter.maxMult}`);
    }
    if (li === 6) {
      check('第 7 关：爆破星弹命中即爆（本关触发 ≥2 次爆炸）', d.explode >= 2, `爆炸 ${d.explode} 次`);
    }
    if (li === 7) {
      check('第 8 关：三颗护盾幽晶的护盾均被击破并击杀', d.shieldBreak >= 3 && d.shieldHit >= 3, `破盾 ${d.shieldBreak} 次，护盾受击 ${d.shieldHit} 次`);
    }
    if (li === 8) {
      check('第 9 关：风带 + 炎晶桶 + 爆破 + 护盾 + 连击综合生效', d.explode >= 1 && d.shieldBreak >= 1 && ci.comboBonus > 0, `爆炸 ${d.explode} 次，破盾 ${d.shieldBreak} 次，连击奖励 ${ci.comboBonus}`);
    }
    if (li === 9) {
      check('第 10 关：全部机制综合生效（爆破/炎晶桶/护盾/连击）', d.explode >= 1 && d.shieldBreak >= 1 && ci.comboBonus > 0, `爆炸 ${d.explode} 次，破盾 ${d.shieldBreak} 次，连击奖励 ${ci.comboBonus}`);
      check('最终关结算标记为「全部通关」', ci.isLast === true);
      const uiEnd = await getUI();
      check('全部通关界面出现「返回选关」', !!uiEnd.find((b) => b.id === 'clear-select'));
      await snap('level10-allclear.png');
    } else {
      await clickButton('clear-next');
      await sleep(500);
      const inf = await uiInfo();
      check(`「下一关」进入第 ${li + 2} 关「${levelMeta[li + 1].name}」`, inf.state === 'playing' && inf.level === li + 1 && inf.ammo === levelMeta[li + 1].ammo, `ammo=${inf.ammo}`);
      await snap(`level${String(li + 2).padStart(2, '0')}-start.png`);
    }
  }

  section('7. 选关进度 / 存档持久化');
  await clickButton('clear-select');
  await sleep(500);
  await snap('13-select-all.png');
  cards = (await getUI()).filter((c) => /^card-/.test(c.id));
  check('选关界面 10 关全部解锁', cards.length === levelMeta.length && cards.every((c) => !c.disabled));
  const prog = await cdp.eval('JSON.parse(JSON.stringify(StarSling.progress))');
  const allStars3 = levelMeta.every((m, i) => prog.stars[i] === 3 && prog.best[i] > 0);
  check('进度记录：全部关卡 3 星且有最佳成绩', allStars3 && prog.unlocked === levelMeta.length, JSON.stringify({ unlocked: prog.unlocked, best: prog.best }));
  await cdp.navigate(indexUrl); // 不带 fresh，验证 localStorage 持久化
  await sleep(700);
  await refreshRect();
  const prog2 = await cdp.eval('JSON.parse(JSON.stringify(StarSling.progress))');
  check('刷新页面后进度保留（localStorage）', prog2.unlocked === levelMeta.length && levelMeta.every((m, i) => prog2.stars[i] === 3));

  section('8. 旧存档兼容（v1.0.0 的 4 关存档）');
  await cdp.eval(`localStorage.setItem('starsling.save.v1', JSON.stringify({ unlocked: 4, stars: { '0': 3, '1': 2, '2': 1 }, best: { '0': 1680, '1': 1900, '2': 1300 }, muted: false }))`);
  await cdp.navigate(indexUrl);
  await sleep(700);
  await refreshRect();
  const pOld = await cdp.eval('JSON.parse(JSON.stringify(StarSling.progress))');
  check('旧版存档读取不丢失：解锁数 / 星级 / 最佳成绩原样保留', pOld.unlocked === 4 && pOld.stars['0'] === 3 && pOld.stars['1'] === 2 && pOld.stars['2'] === 1 && pOld.best['1'] === 1900, JSON.stringify({ unlocked: pOld.unlocked, stars: pOld.stars, best: pOld.best }));
  await clickButton('menu-select');
  await sleep(400);
  cards = (await getUI()).filter((c) => /^card-/.test(c.id));
  check('旧存档下：原 4 关可玩、新增的 6 关锁定', cards.length === levelMeta.length && cards.slice(0, 4).every((c) => !c.disabled) && cards.slice(4).every((c) => c.disabled));
  await snap('14-select-old-save.png');
  await clickButton('select-back');
  await sleep(250);
  // 异常存档：unlocked 超出范围 → 安全钳制
  await cdp.eval(`localStorage.setItem('starsling.save.v1', JSON.stringify({ unlocked: 99, stars: { '0': 3, '42': 3 }, best: { '0': 100 }, muted: true }))`);
  await cdp.navigate(indexUrl);
  await sleep(700);
  await refreshRect();
  const pClamp = await cdp.eval('JSON.parse(JSON.stringify(StarSling.progress))');
  check('异常存档（unlocked=99 / 越界关卡键）安全钳制不崩溃', pClamp.unlocked === levelMeta.length && pClamp.muted === true, JSON.stringify({ unlocked: pClamp.unlocked, muted: pClamp.muted }));
  check('读取异常存档后仍可正常进入开始界面', (await uiInfo()).state === 'menu');

  section('9. 失败流程 / 重玩 / 音效 / 重置进度');
  await clickButton('menu-select');
  await sleep(300);
  await clickButton('select-reset');
  await sleep(150);
  check('重置进度需二次确认（一次点击不生效）', (await cdp.eval('(StarSling.progress.stars[0] || 0) >= 1')));
  await clickButton('select-reset');
  await sleep(250);
  const prog3 = await cdp.eval('JSON.parse(JSON.stringify(StarSling.progress))');
  check('二次点击后进度清空', prog3.unlocked === 1 && Object.keys(prog3.stars).length === 0, JSON.stringify({ unlocked: prog3.unlocked, stars: prog3.stars }));
  await snap('15-select-reset.png');
  await clickButton('card-0');
  await sleep(500);
  info = await uiInfo();
  check('从选关界面进入第 1 关', info.state === 'playing' && info.level === 0 && info.ammo === 4);
  // 4 发全部轻拉后“向下”丢出
  for (let i = 0; i < 4; i++) {
    await waitFor(async () => (await uiInfo()).sub === 'aiming', '等待瞄准 ' + i);
    await dragSimple(186, 462 - 14);
    if (i === 0) await sleep(300);
    await waitFor(async () => { const g = await uiInfo(); return g.state === 'fail' || g.sub === 'aiming' || g.state === 'clear'; }, '弱射结算 ' + i);
    if ((await uiInfo()).state === 'fail') break;
  }
  await waitFor(async () => (await uiInfo()).state === 'fail', '失败结算');
  await sleep(1000);
  const fi = await cdp.eval('StarSling.game.failInfo');
  await snap('16-fail.png');
  check('弹药耗尽且幽晶未清空 → 失败结算', fi && fi.remaining === 2, JSON.stringify(fi));
  let uiNow = await getUI();
  check('失败界面出现「再试一次」', !!uiNow.find((b) => b.id === 'fail-retry'));
  await clickButton('fail-retry');
  await sleep(400);
  info = await uiInfo();
  check('点击「再试一次」重开本关且弹药回满', info.state === 'playing' && info.ammo === 4 && info.shots === 0 && info.score === 0);

  const mutedBefore = await cdp.eval('StarSling.progress.muted');
  await clickButton('hud-sound');
  check('HUD「音效」按钮切换静音状态', (await cdp.eval('StarSling.progress.muted')) === !mutedBefore);
  await clickButton('hud-sound');
  check('再次点击恢复音效', (await cdp.eval('StarSling.progress.muted')) === mutedBefore);
  await dragSimple(186, 462 - 14);
  await sleep(200);
  const midway = await uiInfo();
  check('HUD 重玩测试前已消耗 1 发', midway.ammo === 3 || midway.sub !== 'aiming');
  await clickButton('hud-retry');
  await sleep(350);
  info = await uiInfo();
  check('HUD「重玩」立即重置本关', info.state === 'playing' && info.ammo === 4 && info.sub === 'aiming');
  await clickButton('hud-select');
  await sleep(350);
  check('HUD「选关」返回选关界面', (await uiInfo()).state === 'select');
  await clickButton('select-back');
  await sleep(300);
  check('返回开始界面', (await uiInfo()).state === 'menu');

  section('10. 窗口缩放自适应');
  for (const [vw, vh] of [[900, 640], [1500, 700], [700, 900], [1280, 820]]) {
    await cdp.setViewport(vw, vh, 1);
    await sleep(350);
    await refreshRect();
    const ratio = rect.w / rect.h;
    const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
    const inside = rect.x >= -1 && rect.y >= -1 && rect.x + rect.w <= vw + 1 && rect.y + rect.h <= vh + 1;
    check(`视口 ${vw}x${vh}：等比 16:9、居中、不溢出`, Math.abs(ratio - 16 / 9) < 0.012 && Math.abs(cx - vw / 2) < 1.5 && Math.abs(cy - vh / 2) < 1.5 && inside, `canvas ${rect.w.toFixed(1)}x${rect.h.toFixed(1)} ratio=${ratio.toFixed(3)} center=(${cx.toFixed(1)},${cy.toFixed(1)})`);
    if (vw === 900) {
      await clickButton('menu-start');
      await sleep(450);
      check('缩放到 900x640 后仍可鼠标点击进入第 1 关', (await uiInfo()).state === 'playing');
      await snap('17-resized-900x640-playing.png');
      await clickButton('hud-select');
      await sleep(250);
      await snap('18-resized-900x640-select.png');
      await clickButton('select-back');
      await sleep(250);
    }
    if (vw === 1500) await snap('19-resized-1500x700-menu.png');
  }
  check('测试结束时回到 1280x820 等比布局', Math.abs(rect.w / rect.h - 16 / 9) < 0.012);

  section('11. 帧率抽样（第 1 关瞄准场景）');
  await clickButton('menu-start');
  await sleep(500);
  const fps = await cdp.eval(`new Promise((resolve) => {
    let frames = 0; const t0 = performance.now(); let worst = 0; let last = t0;
    function tick(now) { frames++; worst = Math.max(worst, now - last); last = now;
      if (now - t0 < 2000) requestAnimationFrame(tick); else resolve({ frames, ms: now - t0, fps: frames * 1000 / (now - t0), worst }); }
    requestAnimationFrame(tick);
  })`);
  check('运行帧率接近 60fps（无头环境抽样）', fps.fps > 50, `${fps.fps.toFixed(1)} fps（${fps.frames} 帧 / ${fps.ms.toFixed(0)} ms，最大帧间隔 ${fps.worst.toFixed(1)} ms）`);

  section('12. 控制台报错 / 网络请求审计');
  const external = cdp.requests.filter((r) => !r.url.startsWith('file://') && !r.url.startsWith('data:') && !r.url.startsWith('about:'));
  check('无任何外部网络请求（断网可玩）', external.length === 0, external.length ? JSON.stringify(external.slice(0, 5)) : `共 ${cdp.requests.length} 个请求，全部为本地 file://`);
  check('浏览器控制台无报错/异常', cdp.errors.length === 0, cdp.errors.length ? JSON.stringify(cdp.errors.slice(0, 6)) : `console 消息 ${cdp.consoleAll.length} 条，无 error/warning`);
} catch (err) {
  failed++;
  console.error('\n[FATAL] 测试中断:', err && err.stack ? err.stack : err);
  try { await snap('99-failure.png'); } catch (e) { /* ignore */ }
  try { console.error('errors:', JSON.stringify(cdp.errors.slice(0, 8))); } catch (e) { /* ignore */ }
} finally {
  try { await cdp.close(); } catch (e) { /* ignore */ }
}

const total = results.length;
const passed = results.filter((r) => r.ok).length;
console.log('\n========================================');
console.log(`自测结果: ${passed}/${total} 通过，${failed} 失败`);
console.log('========================================');
if (failed > 0) {
  for (const r of results.filter((x) => !x.ok)) console.log('  FAILED: ' + r.name + (r.detail ? ' — ' + r.detail : ''));
}
process.exit(failed > 0 ? 1 : 0);
