/* ============================================================
 * 星弹弓 · 碎晶谷 — 无头浏览器全流程自测（真实鼠标事件驱动）
 * 运行：node tools/autotest.mjs
 * 依赖：Node 24（内置 WebSocket/fetch）+ 本机 Chrome/Edge，零 npm 依赖。
 *
 * 流程：开始界面 → 选关(含锁定拦截) → 4 关真实拖拽通关 → 全部通关 →
 *       存档持久化 → 失败流程 → 重玩/音效/重置进度 → 窗口缩放 → FPS → 报错/网络检查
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

// 简单射击（用于失败流程的弱射）：目标逻辑坐标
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

try {
  // ------------------------------------------------------------
  section('1. 启动与渲染 / 自适应布局');
  await cdp.setViewport(1280, 820, 1);
  await cdp.navigate(indexUrl + '?fresh=1');
  await sleep(700);
  await refreshRect();
  check('页面加载且 StarSling 已初始化', await cdp.eval('!!window.StarSling && StarSling.game.state === "menu"'));
  check('画布保持 16:9 比例', Math.abs(rect.w / rect.h - 16 / 9) < 0.01, `${rect.w.toFixed(1)}x${rect.h.toFixed(1)}`);
  check('画布在视口内水平居中', Math.abs(rect.x + rect.w / 2 - 640) < 1.5, `cx=${(rect.x + rect.w / 2).toFixed(1)}`);
  check('画布在视口内垂直居中', Math.abs(rect.y + rect.h / 2 - 410) < 1.5, `cy=${(rect.y + rect.h / 2).toFixed(1)}`);
  check('1280x820 视口下画布为 1:1 整数映射（保证鼠标坐标精确）', rect.w === 1280 && rect.h === 720 && rect.x === 0 && Number.isInteger(rect.y), JSON.stringify(rect));
  await snap('01-menu.png');

  section('2. 开始界面：悬停光标 / 选关 / 锁定拦截');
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
  let cards = await getUI();
  check('选关界面：第 1 关可选，其余锁定', !!cards.find((c) => c.id === 'card-0' && !c.disabled) && cards.filter((c) => /^card-/.test(c.id) && c.disabled).length === 3);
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
  await snap('04-level1-start.png');

  const A = L2C(186, 462);
  await cdp.mouseMove(A.x, A.y);
  await sleep(120);
  check('靠近星弹时光标变为 grab', (await uiInfo()).cursor === 'grab');

  // 拖拽蓄力后小拉距松手 → 取消发射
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

  section('4. 自动求解（真实物理 + 鲁棒性验证）');
  await cdp.eval(solverSrc);
  const solving = await cdp.eval('solveAllLevels(StarSling.World, StarSling.LEVELS, StarSling.CFG, { beam: 14 })');
  for (const r of solving) {
    check(`第 ${r.level + 1} 关「${r.name}」存在抗扰动的可行解`, !!r.solution, r.solution ? r.solution.map((s) => `${s.a}°/${s.p.toFixed(2)}`).join(' → ') + `（模拟 ${r.sims} 次）` : `sims=${r.sims}`);
  }

  async function playLevel(li, snapPrefix) {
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
        holdShot: j === 0 ? `${snapPrefix}-aiming.png` : null,
        midShot: j === 0 ? `${snapPrefix}-flight.png` : null,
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
      }, `第 ${li + 1} 关第 ${j + 1} 发结算`);
      const g = await uiInfo();
      if (g.state === 'fail') throw new Error(`第 ${li + 1} 关第 ${j + 1} 发后意外失败`);
      if (g.state === 'clear') break;
    }
    await waitFor(async () => (await uiInfo()).state === 'clear', `第 ${li + 1} 关过关`);
    await sleep(1300);
    const ci = await cdp.eval('StarSling.game.clearInfo');
    ci._types = usedTypes;
    await snap(`${snapPrefix}-clear.png`);
    return ci;
  }

  section('5. 第 1 关：真实鼠标通关 + 结算界面');
  let ci = await playLevel(0, '05-level1');
  check('第 1 关过关结算数据完整（3 星，总分为各项之和）', ci && ci.total > 0 && ci.stars === 3 && ci.ammoLeft >= 1 && ci.total === ci.targetScore + ci.blockScore + ci.ammoBonus, `stars=${ci.stars} total=${ci.total}（幽晶 ${ci.targetScore} + 结构 ${ci.blockScore} + 弹药奖励 ${ci.ammoBonus}），用了 ${usedAmmo(4, ci)} 发`);
  let ui = await getUI();
  check('过关界面出现「下一关」按钮', !!ui.find((b) => b.id === 'clear-next'));
  await clickButton('clear-next');
  await sleep(500);
  info = await uiInfo();
  check('点击「下一关」进入第 2 关', info.state === 'playing' && info.level === 1 && info.ammo === 4);
  await snap('06-level2-start.png');

  section('6. 第 2~4 关：连续通关');
  ci = await playLevel(1, '07-level2');
  check('第 2 关通关（双晶塔 3 颗幽晶）', ci.levelIndex === 1 && ci.targetsKilled === 3, `stars=${ci.stars} total=${ci.total} 用了 ${usedAmmo(4, ci)} 发（${ci._types.join('+')}）`);
  await clickButton('clear-next');
  await sleep(500);
  check('进入第 3 关', (await uiInfo()).level === 2 && (await uiInfo()).state === 'playing');
  await snap('08-level3-start.png');
  // 监听散星弹分裂事件
  await cdp.eval('window.__splits = 0; (function(){ const o = StarSling.hooks.split; StarSling.hooks.split = function(){ window.__splits++; return o.apply(this, arguments); }; })()');
  ci = await playLevel(2, '09-level3');
  check('第 3 关通关（巨岩/晶桥 3 颗幽晶）', ci.levelIndex === 2 && ci.targetsKilled === 3, `stars=${ci.stars} total=${ci.total} 用了 ${usedAmmo(5, ci)} 发（${ci._types.join('+')}）`);
  const splits = await cdp.eval('window.__splits');
  if (ci._types.includes('burst')) check('散星弹命中后分裂为 3 枚星屑', splits > 0, `分裂触发 ${splits} 次`);
  await clickButton('clear-next');
  await sleep(500);
  check('进入第 4 关', (await uiInfo()).level === 3 && (await uiInfo()).state === 'playing');
  await snap('10-level4-start.png');
  ci = await playLevel(3, '11-level4');
  check('第 4 关通关（晶谷要塞 4 颗幽晶）', ci.levelIndex === 3 && ci.targetsKilled === 4, `stars=${ci.stars} total=${ci.total} 用了 ${usedAmmo(6, ci)} 发（${ci._types.join('+')}）`);
  check('最终关结算标记为「全部通关」', ci.isLast === true);
  ui = await getUI();
  check('全部通关界面出现「返回选关」', !!ui.find((b) => b.id === 'clear-select'));

  section('7. 选关进度 / 存档持久化');
  await clickButton('clear-select');
  await sleep(500);
  await snap('12-select-all.png');
  cards = await getUI();
  check('选关界面 4 关全部解锁', cards.filter((c) => /^card-/.test(c.id) && !c.disabled).length === 4);
  const prog = await cdp.eval('JSON.parse(JSON.stringify(StarSling.progress))');
  check('进度记录：4 关均有星级与最佳成绩', [0, 1, 2, 3].every((i) => prog.stars[i] >= 1 && prog.best[i] > 0), JSON.stringify({ stars: prog.stars, best: prog.best, unlocked: prog.unlocked }));
  await cdp.navigate(indexUrl); // 不带 fresh，验证 localStorage 持久化
  await sleep(700);
  await refreshRect();
  const prog2 = await cdp.eval('JSON.parse(JSON.stringify(StarSling.progress))');
  check('刷新页面后进度保留（localStorage）', prog2.unlocked === 4 && [0, 1, 2, 3].every((i) => prog2.stars[i] >= 1));
  await snap('13-menu-with-progress.png');

  section('8. 失败流程 / 重玩 / 音效 / 重置进度');
  await clickButton('menu-select');
  await sleep(300);
  await clickButton('card-0');
  await sleep(500);
  info = await uiInfo();
  check('从选关界面进入第 1 关', info.state === 'playing' && info.level === 0 && info.ammo === 4);
  // 4 发全部轻拉后“向下”丢出（拉点向上 14px → 速度向下 ~120px/s，落在弹弓脚边）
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
  await snap('14-fail.png');
  check('弹药耗尽且幽晶未清空 → 失败结算', fi && fi.remaining === 2, JSON.stringify(fi));
  ui = await getUI();
  check('失败界面出现「再试一次」', !!ui.find((b) => b.id === 'fail-retry'));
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
  await clickButton('select-reset');
  await sleep(150);
  check('重置进度需二次确认（一次点击不生效）', (await cdp.eval('(StarSling.progress.stars[0] || 0) >= 1')));
  await clickButton('select-reset');
  await sleep(250);
  const prog3 = await cdp.eval('JSON.parse(JSON.stringify(StarSling.progress))');
  check('二次点击后进度清空', prog3.unlocked === 1 && Object.keys(prog3.stars).length === 0, JSON.stringify({ unlocked: prog3.unlocked, stars: prog3.stars }));
  await snap('15-select-reset.png');
  await clickButton('select-back');
  await sleep(300);
  check('返回开始界面', (await uiInfo()).state === 'menu');

  section('9. 窗口缩放自适应');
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
      await snap('16-resized-900x640-playing.png');
      await clickButton('hud-select');
      await sleep(250);
      await clickButton('select-back');
      await sleep(250);
    }
    if (vw === 1500) await snap('17-resized-1500x700-menu.png');
  }
  check('测试结束时回到 1280x820 等比布局', Math.abs(rect.w / rect.h - 16 / 9) < 0.012);

  section('10. 帧率抽样（第 1 关瞄准场景）');
  await clickButton('menu-start');
  await sleep(500);
  const fps = await cdp.eval(`new Promise((resolve) => {
    let frames = 0; const t0 = performance.now(); let worst = 0; let last = t0;
    function tick(now) { frames++; worst = Math.max(worst, now - last); last = now;
      if (now - t0 < 2000) requestAnimationFrame(tick); else resolve({ frames, ms: now - t0, fps: frames * 1000 / (now - t0), worst }); }
    requestAnimationFrame(tick);
  })`);
  check('运行帧率接近 60fps（无头环境抽样）', fps.fps > 50, `${fps.fps.toFixed(1)} fps（${fps.frames} 帧 / ${fps.ms.toFixed(0)} ms，最大帧间隔 ${fps.worst.toFixed(1)} ms）`);

  section('11. 控制台报错 / 网络请求审计');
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
