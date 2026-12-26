/* ============================================================
 * 星弹弓 · 碎晶谷 (StarSling) — 游戏主逻辑
 * 状态机：menu(开始) / select(选关) / playing(游玩) / clear(过关) / fail(失败)
 * 输入：纯鼠标（左键拖拽发射 + 点击所有按钮）；无任何键盘依赖。
 * ============================================================ */
'use strict';

(function () {
  // ------------------------------------------------------------
  // 画布与缩放（逻辑坐标固定 1280x720，等比适配窗口并居中）
  // ------------------------------------------------------------
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const W = CFG.W, H = CFG.H, GY = CFG.GROUND_Y;
  const view = { sx: 1, sy: 1 };

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let bw = Math.max(320, Math.round((rect.width || W) * dpr));
    let bh = Math.max(180, Math.round((rect.height || H) * dpr));
    if (bw > 2560) { const k = 2560 / bw; bw = 2560; bh = Math.round(bh * k); }
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    view.sx = canvas.width / W;
    view.sy = canvas.height / H;
  }

  // ------------------------------------------------------------
  // 进度存档（localStorage，不可用时静默降级为内存存档）
  // ------------------------------------------------------------
  function defaultProgress() { return { unlocked: 1, stars: {}, best: {}, muted: false }; }
  let progress = defaultProgress();

  function loadProgress() {
    try {
      const raw = localStorage.getItem(CFG.SAVE_KEY);
      if (!raw) return defaultProgress();
      const d = JSON.parse(raw);
      const p = defaultProgress();
      if (typeof d.unlocked === 'number') p.unlocked = Math.max(1, Math.min(LEVELS.length, Math.floor(d.unlocked)));
      if (d.stars && typeof d.stars === 'object') p.stars = d.stars;
      if (d.best && typeof d.best === 'object') p.best = d.best;
      p.muted = !!d.muted;
      return p;
    } catch (e) { return defaultProgress(); }
  }
  function saveProgress() {
    try { localStorage.setItem(CFG.SAVE_KEY, JSON.stringify(progress)); } catch (e) { /* 忽略 */ }
  }

  // ------------------------------------------------------------
  // 音效与特效
  // ------------------------------------------------------------
  const sfx = new SFX();

  class Effects {
    constructor() { this.particles = []; this.popups = []; this.trails = []; }
    clear() { this.particles.length = 0; this.popups.length = 0; this.trails.length = 0; }
    add(o) {
      if (this.particles.length > 520) return;
      const life = o.life || 0.6;
      this.particles.push(Object.assign({
        shape: 'dot', x: 0, y: 0, vx: 0, vy: 0, g: 0, drag: 0,
        life, maxLife: life, size: 4, rgb: '255,255,255', rot: 0, vr: 0, a0: 1, grow: 0,
      }, o, { maxLife: life }));
    }
    shards(x, y, rgb, n, speed, size) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = speed * (0.35 + Math.random() * 0.85);
        this.add({
          shape: Math.random() < 0.55 ? 'shard' : 'quad',
          x: x + (Math.random() - 0.5) * 12, y: y + (Math.random() - 0.5) * 12,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - speed * 0.35,
          g: 900, drag: 0.5, life: 0.5 + Math.random() * 0.45,
          size: size * (0.6 + Math.random() * 0.8), rgb,
          rot: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 14,
        });
      }
    }
    dust(x, y, n) {
      for (let i = 0; i < n; i++) {
        this.add({
          shape: 'dot', x: x + (Math.random() - 0.5) * 18, y: y + (Math.random() - 0.5) * 8,
          vx: (Math.random() - 0.5) * 80, vy: -20 - Math.random() * 55,
          g: -20, drag: 1.6, life: 0.45 + Math.random() * 0.3,
          size: 3 + Math.random() * 4, rgb: '255,225,210', a0: 0.32, grow: 1.3,
        });
      }
    }
    sparks(x, y, rgb, n, speed) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = speed * (0.4 + Math.random() * 0.8);
        this.add({
          shape: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          g: 420, drag: 1.2, life: 0.22 + Math.random() * 0.22, size: 2.2, rgb,
        });
      }
    }
    ring(x, y, rgb, size) {
      this.add({ shape: 'ring', x, y, life: 0.34, size, rgb });
    }
    popup(text, x, y, color, size) {
      if (this.popups.length > 14) this.popups.shift();
      this.popups.push({ text, x: Math.max(60, Math.min(W - 60, x)), y: Math.max(40, y), color, size, life: 0.95, maxLife: 0.95 });
    }
    update(dt) {
      for (const p of this.particles) {
        p.life -= dt;
        p.vy += p.g * dt;
        if (p.drag) { const d = Math.exp(-p.drag * dt); p.vx *= d; p.vy *= d; }
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.rot += p.vr * dt;
      }
      if (this.particles.length) this.particles = this.particles.filter((p) => p.life > 0);
      for (const p of this.popups) p.life -= dt;
      if (this.popups.length) this.popups = this.popups.filter((p) => p.life > 0);
      for (const tr of this.trails) tr.life -= dt;
      if (this.trails.length) this.trails = this.trails.filter((tr) => tr.life > 0);
    }
  }
  const fx = new Effects();

  // ------------------------------------------------------------
  // 游戏状态
  // ------------------------------------------------------------
  const game = {
    state: 'menu',          // menu | select | playing | clear | fail
    levelIndex: 0,
    world: null,
    ammo: [],               // 剩余弹药类型队列；ammo[0] 为当前已上膛的弹丸
    totalAmmo: 0,
    shotsFired: 0,
    sub: 'aiming',          // aiming | flying | settling | clearWait | failWait
    subT: 0,
    acc: 0,
    modalT: 0,
    clearInfo: null,
    failInfo: null,
    displayScore: 0,
    lastScoreShown: 0,
    scoreBump: 0,
    bannerT: 0,
    shake: 0,
    time: 0,
    pointer: { x: -999, y: -999, inside: false },
  };

  // 瞄准状态
  const aim = { dragging: false, x: CFG.SLING.x, y: CFG.SLING.y };

  // ------------------------------------------------------------
  // UI 热区与按钮
  // ------------------------------------------------------------
  const ui = { build: [], active: [], states: {}, dt: 0 };

  function uiState(id) {
    return ui.states[id] || (ui.states[id] = { hover: 0, press: 0, shake: 0, over: false });
  }

  function pointIn(px, py, b) { return px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h; }

  function uiRegister(id, x, y, w, h, action, opts) {
    opts = opts || {};
    const st = uiState(id);
    const ptr = game.pointer;
    // 热区可外扩 pad 像素，避免按钮悬停放大/卡片上浮时边缘抖动
    const pad = opts.pad || 0;
    const hx = x - pad, hy = y - pad, hw = w + pad * 2, hh = h + pad * 2;
    const over = ptr.inside && pointIn(ptr.x, ptr.y, { x: hx, y: hy, w: hw, h: hh });
    const gateOk = !opts.gate || opts.gate();
    ui.build.push({ id, x: hx, y: hy, w: hw, h: hh, action, disabled: !!opts.disabled, gateOk });
    st.over = over && gateOk;
    return st;
  }

  function handleUIClick() {
    const ptr = game.pointer;
    for (let i = ui.active.length - 1; i >= 0; i--) {
      const b = ui.active[i];
      if (!pointIn(ptr.x, ptr.y, b)) continue;
      if (!b.gateOk) return true;
      const st = uiState(b.id);
      if (b.disabled) { st.shake = 0.45; sfx.play('deny'); return true; }
      st.press = 1;
      sfx.play('click');
      if (b.action) b.action();
      return true;
    }
    return false;
  }

  function drawIcon(c, name, cx, cy, s, color) {
    c.save();
    c.strokeStyle = color;
    c.fillStyle = color;
    c.lineWidth = Math.max(2, s * 0.24);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    if (name === 'retry') {
      c.beginPath();
      c.arc(cx, cy, s * 0.72, -Math.PI * 0.35, Math.PI * 1.25);
      c.stroke();
      c.beginPath();
      const ax = cx + Math.cos(-Math.PI * 0.35) * s * 0.72, ay = cy + Math.sin(-Math.PI * 0.35) * s * 0.72;
      c.moveTo(ax - s * 0.5, ay - s * 0.1);
      c.lineTo(ax + s * 0.12, ay - s * 0.22);
      c.lineTo(ax + s * 0.05, ay + s * 0.45);
      c.closePath();
      c.fill();
    } else if (name === 'sound' || name === 'soundOff') {
      c.beginPath();
      c.moveTo(cx - s * 0.95, cy - s * 0.3);
      c.lineTo(cx - s * 0.5, cy - s * 0.3);
      c.lineTo(cx - s * 0.05, cy - s * 0.72);
      c.lineTo(cx - s * 0.05, cy + s * 0.72);
      c.lineTo(cx - s * 0.5, cy + s * 0.3);
      c.lineTo(cx - s * 0.95, cy + s * 0.3);
      c.closePath();
      c.fill();
      if (name === 'sound') {
        c.lineWidth = Math.max(1.8, s * 0.2);
        c.beginPath(); c.arc(cx + s * 0.02, cy, s * 0.38, -Math.PI * 0.3, Math.PI * 0.3); c.stroke();
        c.beginPath(); c.arc(cx + s * 0.02, cy, s * 0.76, -Math.PI * 0.3, Math.PI * 0.3); c.stroke();
      } else {
        c.beginPath();
        c.moveTo(cx + s * 0.28, cy - s * 0.3); c.lineTo(cx + s * 0.9, cy + s * 0.32);
        c.moveTo(cx + s * 0.9, cy - s * 0.3); c.lineTo(cx + s * 0.28, cy + s * 0.32);
        c.stroke();
      }
    } else if (name === 'grid') {
      const q = s * 0.34;
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
        rr(c, cx - q * 2.05 + i * (q * 2.25), cy - q * 2.05 + j * (q * 2.25), q * 1.85, q * 1.85, q * 0.45);
        c.fill();
      }
    } else if (name === 'play') {
      c.beginPath();
      c.moveTo(cx - s * 0.55, cy - s * 0.75);
      c.lineTo(cx + s * 0.8, cy);
      c.lineTo(cx - s * 0.55, cy + s * 0.75);
      c.closePath();
      c.fill();
    } else if (name === 'back') {
      c.beginPath();
      c.moveTo(cx + s * 0.35, cy - s * 0.65);
      c.lineTo(cx - s * 0.4, cy);
      c.lineTo(cx + s * 0.35, cy + s * 0.65);
      c.stroke();
    } else if (name === 'next') {
      c.beginPath();
      c.moveTo(cx - s * 0.35, cy - s * 0.65);
      c.lineTo(cx + s * 0.4, cy);
      c.lineTo(cx - s * 0.35, cy + s * 0.65);
      c.stroke();
    }
    c.restore();
  }

  function uiButton(id, x, y, w, h, label, action, opts) {
    opts = opts || {};
    if (opts.pad === undefined) opts.pad = 4;
    const st = uiRegister(id, x, y, w, h, action, opts);
    const style = opts.style || 'ghost';
    const hov = st.hover, pr = st.press;
    const scale = 1 + hov * 0.04 - pr * 0.05;
    const r = style === 'hud' ? 14 : Math.max(12, h * 0.3);
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.scale(scale, scale);
    ctx.translate(-w / 2, -h / 2);
    let textColor;
    // 底部投影
    ctx.fillStyle = 'rgba(4,3,16,0.42)';
    rr(ctx, 0, 4, w, h, r); ctx.fill();
    if (style === 'primary') {
      if (hov > 0.02) { ctx.shadowColor = 'rgba(255,130,190,' + (0.6 * hov).toFixed(3) + ')'; ctx.shadowBlur = 24; }
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, hov > 0.5 ? '#ffdb86' : '#ffc861');
      g.addColorStop(1, hov > 0.5 ? '#ff98c8' : '#ff7fb4');
      ctx.fillStyle = g;
      rr(ctx, 0, 0, w, h, r); ctx.fill();
      ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1.6;
      rr(ctx, 1, 1, w - 2, h - 2, Math.max(4, r - 1)); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.26)';
      rr(ctx, 7, 3, w - 14, h * 0.36, r * 0.55); ctx.fill();
      textColor = '#2b1035';
    } else {
      ctx.fillStyle = hov > 0.5 ? 'rgba(48,35,112,0.9)' : 'rgba(20,15,58,0.74)';
      rr(ctx, 0, 0, w, h, r); ctx.fill();
      ctx.strokeStyle = hov > 0.02 ? 'rgba(125,243,255,' + (0.35 + 0.5 * hov).toFixed(3) + ')' : 'rgba(255,255,255,0.2)';
      ctx.lineWidth = 1.6;
      rr(ctx, 0, 0, w, h, r); ctx.stroke();
      textColor = '#f4f0ff';
    }
    // 图标 + 文字
    const fs = opts.fontSize || (style === 'hud' ? 16 : Math.round(h * 0.38));
    ctx.font = fontStr(800, fs);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width;
    const iconW = opts.icon ? fs + 8 : 0;
    let tx = (w - iconW - tw) / 2;
    const cy = h / 2 + 1;
    if (opts.icon) {
      drawIcon(ctx, opts.icon, tx + fs * 0.45, cy - 1, fs * 0.46, textColor);
      tx += iconW;
    }
    ctx.fillStyle = textColor;
    ctx.fillText(label, tx, cy);
    ctx.restore();
  }

  // 字间距文字（居中）
  function spacedText(text, cx, y, spacing, opt) {
    ctx.save();
    ctx.font = fontStr(opt.weight || 700, opt.size || 20);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const chars = Array.from(text);
    let total = 0;
    const ws = chars.map((ch) => { const w = ctx.measureText(ch).width; total += w; return w; });
    total += spacing * (chars.length - 1);
    let x = cx - total / 2;
    for (let i = 0; i < chars.length; i++) {
      if (opt.stroke) {
        ctx.lineJoin = 'round';
        ctx.lineWidth = opt.strokeWidth || 6;
        ctx.strokeStyle = opt.stroke;
        ctx.strokeText(chars[i], x, y);
      }
      ctx.fillStyle = opt.color || '#fff';
      ctx.fillText(chars[i], x, y);
      x += ws[i] + spacing;
    }
    ctx.restore();
  }

  // ------------------------------------------------------------
  // 物理事件 → 音效 / 粒子 / 飘字 / 震屏
  // ------------------------------------------------------------
  function addShake(v) { game.shake = Math.max(game.shake, v); }

  const hooks = {
    launch() {
      sfx.play('launch', 0.9);
      fx.sparks(CFG.SLING.x, CFG.SLING.y, '125,243,255', 6, 170);
      addShake(3);
    },
    projGround(p, impact, x, y) {
      fx.dust(x, y - 4, 4);
      sfx.play('bounce', Math.min(1, impact / 700));
    },
    projRock(p, impact, x, y) {
      fx.sparks(x, y, '255,220,160', 8, 220);
      fx.dust(x, y, 3);
      sfx.play('rock', Math.min(1, impact / 800));
      addShake(2);
    },
    projTap(p, b, impact, cx, cy) {
      fx.sparks(cx, cy, '255,255,255', 3, 120);
    },
    projHitBlock(p, b, impact, cx, cy) {
      const col = b.kind === 'glass' ? '190,250,255' : b.kind === 'stone' ? '205,215,245' : '255,215,160';
      fx.sparks(cx, cy, col, 6, 200);
      fx.dust(cx, cy, 2);
      sfx.play('tap', Math.min(1, impact / 800));
      addShake(Math.min(5, impact / 220));
    },
    blockDestroyed(b, awarded, mult) {
      const cx = b.x, cy = b.y;
      if (b.kind === 'bomb') {
        // 炎晶桶：爆炸主体由 explode 事件负责，这里补充碎片与震动
        fx.shards(cx, cy, '255,150,80', 10, 300, 11);
        addShake(6);
      } else if (b.kind === 'glass') {
        fx.shards(cx, cy, '160,245,255', 16, 360, 10);
        fx.ring(cx, cy, '160,245,255', 18);
        sfx.play('glass');
        addShake(4);
      } else if (b.kind === 'stone') {
        fx.shards(cx, cy, '150,160,205', 14, 300, 12);
        fx.shards(cx, cy, '95,105,150', 10, 260, 9);
        fx.dust(cx, cy, 6);
        sfx.play('stone');
        addShake(6);
      } else {
        fx.shards(cx, cy, '226,160,95', 14, 320, 12);
        fx.shards(cx, cy, '170,105,50', 8, 260, 8);
        fx.dust(cx, cy, 4);
        sfx.play('wood');
        addShake(4);
      }
      fx.popup('+' + awarded, cx, cy - 10, '#ffd98a', 22);
      if (mult > 1) {
        fx.popup('连击 ×' + mult, cx, cy - 38, '#7df3ff', 23);
        sfx.play('combo', 0.75 + mult * 0.08);
      }
    },
    projHitTarget(p, t, rel, cx, cy) {
      fx.sparks(cx, cy, '255,170,235', 10, 260);
      fx.ring(cx, cy, '255,140,225', 10);
      sfx.play('crystalHit', Math.min(1, 0.5 + rel / 900));
      addShake(Math.min(5, rel / 240));
    },
    targetDestroyed(t, awarded, mult) {
      fx.shards(t.x, t.y, '255,120,220', 18, 420, 13);
      fx.shards(t.x, t.y, '255,220,250', 10, 360, 10);
      fx.sparks(t.x, t.y, '255,240,250', 12, 320);
      fx.ring(t.x, t.y, '255,130,225', 26);
      fx.ring(t.x, t.y, '255,255,255', 14);
      sfx.play('crystalBreak');
      addShake(8);
      fx.popup('+' + awarded, t.x, t.y - 16, '#ff9ae6', 30);
      if (mult > 1) {
        fx.popup('连击 ×' + mult, t.x, t.y - 52, '#7df3ff', 26);
        sfx.play('combo', 0.75 + mult * 0.08);
      }
    },
    explode(x, y, radius, kind) {
      fx.ring(x, y, '255,190,90', radius * 0.22);
      fx.ring(x, y, '255,244,210', radius * 0.12);
      fx.sparks(x, y, '255,205,95', 18, 430);
      fx.sparks(x, y, '255,120,55', 10, 300);
      fx.dust(x, y, 7);
      fx.shards(x, y, '255,150,70', 6, 300, 8);
      addShake(12);
      sfx.play('boom', 0.95);
    },
    detonate(p) {
      sfx.play('detonate', 0.9);
      fx.ring(p.x, p.y, '255,232,170', 22);
    },
    shieldHit(t, absorbed, dmg) {
      fx.sparks(t.x, t.y - 4, '150,235,255', 8, 200);
      fx.ring(t.x, t.y, '150,235,255', 12);
      sfx.play('shieldHit', 0.9);
      addShake(2);
    },
    shieldBreak(t) {
      fx.shards(t.x, t.y, '150,235,255', 14, 340, 9);
      fx.ring(t.x, t.y, '190,245,255', 24);
      sfx.play('shieldBreak', 0.95);
      fx.popup('护盾破碎', t.x, t.y - 36, '#9df6ff', 20);
      addShake(4);
    },
    split(p) {
      sfx.play('split', 0.9);
      fx.ring(p.x, p.y, '255,150,230', 12);
      fx.sparks(p.x, p.y, '255,170,235', 8, 200);
      addShake(2);
    },
    blockGround(b, impact, x, y) {
      fx.dust(x, y - 4, 4);
      sfx.play('thud', Math.min(1, impact / 900) * 0.8);
      addShake(Math.min(5, impact / 260));
    },
    blockHitBlock(a, b, impact, cx, cy) {
      fx.dust(cx, cy, 4);
      sfx.play('thud', Math.min(1, impact / 1000) * 0.7);
      addShake(Math.min(4, impact / 320));
    },
    blockHitTarget(b, t, rel, cx, cy) {
      fx.sparks(cx, cy, '255,170,235', 6, 180);
      sfx.play('thud', 0.5);
    },
    targetGround(t, impact, x, y) {
      fx.dust(x, y - 4, 4);
      fx.sparks(x, y - 6, '255,150,230', 5, 150);
      sfx.play('thud', Math.min(1, impact / 800) * 0.7);
      addShake(Math.min(5, impact / 300));
    },
    targetHitBlock(t, b, rel, cx, cy) {
      fx.sparks(cx, cy, '255,170,235', 5, 160);
      sfx.play('tap', 0.6);
    },
    blockRock(b, impact, x, y) {
      sfx.play('rock', 0.6);
      fx.dust(x, y, 3);
    },
  };

  // ------------------------------------------------------------
  // 流程控制
  // ------------------------------------------------------------
  function toggleSound() {
    progress.muted = !progress.muted;
    sfx.setEnabled(!progress.muted);
    saveProgress();
    if (!progress.muted) sfx.play('click');
  }

  function startLevel(i) {
    game.levelIndex = Math.max(0, Math.min(LEVELS.length - 1, i));
    const lv = LEVELS[game.levelIndex];
    game.world = new World(lv, hooks);
    game.ammo = lv.ammo.slice();
    game.totalAmmo = lv.ammo.length;
    game.shotsFired = 0;
    game.sub = 'aiming';
    game.subT = 0;
    game.acc = 0;
    game.state = 'playing';
    game.modalT = 0;
    game.clearInfo = null;
    game.failInfo = null;
    game.displayScore = 0;
    game.lastScoreShown = 0;
    game.scoreBump = 0;
    game.shake = 0;
    game.bannerT = 0;
    aim.dragging = false;
    fx.clear();
  }

  function startNextLevel() {
    let idx = 0;
    for (let i = 0; i < LEVELS.length; i++) {
      if (!(progress.stars[i] > 0)) { idx = i; break; }
      if (i === LEVELS.length - 1) idx = 0;
    }
    idx = Math.min(idx, progress.unlocked - 1, LEVELS.length - 1);
    startLevel(idx);
  }

  function restartLevel() { startLevel(game.levelIndex); }
  function nextLevel() { startLevel(Math.min(game.levelIndex + 1, LEVELS.length - 1)); }
  function gotoMenu() { game.state = 'menu'; game.world = null; game.clearInfo = null; game.failInfo = null; aim.dragging = false; fx.clear(); }
  function gotoSelect() { game.state = 'select'; game.world = null; game.clearInfo = null; game.failInfo = null; aim.dragging = false; confirmResetT = 0; fx.clear(); }

  let confirmResetT = 0;
  function resetProgress() {
    if (confirmResetT > 0) {
      const muted = progress.muted;
      progress = defaultProgress();
      progress.muted = muted;
      saveProgress();
      confirmResetT = 0;
    } else {
      confirmResetT = 3;
    }
  }

  function finishClear() {
    const lv = LEVELS[game.levelIndex];
    const w = game.world;
    const ammoLeft = game.ammo.length;
    const ammoBonus = ammoLeft * 200;
    const total = w.score + ammoBonus;
    let stars = 1;
    if (ammoLeft >= lv.starCuts[0]) stars++;
    if (ammoLeft >= lv.starCuts[1]) stars++;
    const prevBest = progress.best[game.levelIndex] || 0;
    const isNewBest = total > prevBest;
    progress.best[game.levelIndex] = Math.max(prevBest, total);
    progress.stars[game.levelIndex] = Math.max(progress.stars[game.levelIndex] || 0, stars);
    progress.unlocked = Math.max(progress.unlocked, Math.min(LEVELS.length, game.levelIndex + 2));
    saveProgress();
    game.clearInfo = {
      levelIndex: game.levelIndex,
      targetScore: w.targetScore, blockScore: w.blockScore, comboBonus: w.comboBonus,
      targetsKilled: lv.targets.length,
      ammoLeft, ammoBonus, total, stars,
      best: progress.best[game.levelIndex], isNewBest,
      isLast: game.levelIndex === LEVELS.length - 1,
      cuts: lv.starCuts, starSfx: [false, false, false],
    };
    game.state = 'clear';
    game.modalT = 0;
    aim.dragging = false;
    sfx.play('win');
    // 彩带星星
    const cols = ['255,209,102', '255,122,217', '125,243,255', '255,255,255', '255,154,228'];
    for (let i = 0; i < 44; i++) {
      fx.add({
        shape: 'star5', x: 100 + Math.random() * (W - 200), y: -30 - Math.random() * 140,
        vx: (Math.random() - 0.5) * 90, vy: 90 + Math.random() * 150,
        g: 240, drag: 0.3, life: 2.2 + Math.random() * 1.2, size: 6 + Math.random() * 6,
        rgb: cols[i % cols.length], rot: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 6,
      });
    }
  }

  function finishFail() {
    game.failInfo = { remaining: game.world.remainingTargets(), levelIndex: game.levelIndex };
    game.state = 'fail';
    game.modalT = 0;
    aim.dragging = false;
    sfx.play('fail');
  }

  // ------------------------------------------------------------
  // 输入（鼠标）
  // ------------------------------------------------------------
  function evPos(e) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / Math.max(1, r.width) * W, y: (e.clientY - r.top) / Math.max(1, r.height) * H };
  }

  function clampPull(px, py) {
    const S = CFG.SLING;
    const dx = px - S.x, dy = py - S.y;
    const d = Math.hypot(dx, dy);
    if (d > S.maxPull) { const k = S.maxPull / d; return { x: S.x + dx * k, y: S.y + dy * k }; }
    return { x: px, y: py };
  }

  function canGrab(px, py) {
    const S = CFG.SLING;
    const d = Math.hypot(px - S.x, py - S.y);
    return d <= S.grabRadius || (px < 340 && py > 300 && py < 645);
  }

  function onMove(e) {
    const pos = evPos(e);
    game.pointer.x = pos.x; game.pointer.y = pos.y;
    game.pointer.inside = pos.x >= 0 && pos.x <= W && pos.y >= 0 && pos.y <= H;
    if (aim.dragging) {
      const c = clampPull(pos.x, pos.y);
      aim.x = c.x; aim.y = c.y;
    }
  }

  function onDown(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    const pos = evPos(e);
    game.pointer.x = pos.x; game.pointer.y = pos.y; game.pointer.inside = true;
    sfx.unlock();
    if (handleUIClick()) return;
    // 飞行中点击鼠标：空中引爆爆破星弹（纯鼠标技能）
    if (game.state === 'playing' && game.sub === 'flying' && game.world && game.world.detonateAir()) return;
    if (game.state === 'playing' && game.sub === 'aiming' && game.ammo.length > 0 && canGrab(pos.x, pos.y)) {
      const c = clampPull(pos.x, pos.y);
      aim.x = c.x; aim.y = c.y;
      aim.dragging = true;
    }
  }

  function onUp(e) {
    if (e.button !== 0) return;
    if (!aim.dragging) return;
    const S = CFG.SLING;
    const pullX = aim.x - S.x, pullY = aim.y - S.y;
    const len = Math.hypot(pullX, pullY);
    aim.dragging = false;
    if (len < S.minPull || game.state !== 'playing' || game.sub !== 'aiming' || game.ammo.length === 0) return;
    const type = game.ammo.shift();
    game.shotsFired++;
    game.world.launch(type, -pullX * S.power, -pullY * S.power);
    game.sub = 'flying';
    game.subT = 0;
  }

  function bindEvents() {
    canvas.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    canvas.addEventListener('mouseleave', () => { if (!aim.dragging) game.pointer.inside = false; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('blur', () => { aim.dragging = false; });
    window.addEventListener('resize', resize);
  }

  // ------------------------------------------------------------
  // 每帧更新
  // ------------------------------------------------------------
  function updatePlaying(dt) {
    const w = game.world;
    game.subT += dt;
    game.bannerT += dt;
    if (game.sub === 'flying') {
      if (w.remainingTargets() === 0) { game.sub = 'clearWait'; game.subT = 0; }
      else if (w.projectiles.length === 0) { game.sub = 'settling'; game.subT = 0; }
      else if (game.subT > 12) { for (const p of w.projectiles) p.dead = true; }
    } else if (game.sub === 'clearWait') {
      if (game.subT > 0.8) finishClear();
    } else if (game.sub === 'settling') {
      if (w.remainingTargets() === 0) { game.sub = 'clearWait'; game.subT = 0; }
      else if (w.isQuiet() || game.subT > 2.8) {
        if (game.ammo.length === 0) { game.sub = 'failWait'; game.subT = 0; }
        else { game.sub = 'aiming'; game.subT = 0; }
      }
    } else if (game.sub === 'failWait') {
      if (game.subT > 0.5) finishFail();
    }
  }

  function updateCursor() {
    const ptr = game.pointer;
    let want = 'default';
    for (const b of ui.active) {
      if (b.gateOk && ptr.inside && pointIn(ptr.x, ptr.y, b)) { want = 'pointer'; break; }
    }
    if (want === 'default' && game.state === 'playing') {
      if (aim.dragging) want = 'grabbing';
      else if (game.sub === 'aiming' && ptr.inside && canGrab(ptr.x, ptr.y)) want = 'grab';
      else if (game.sub === 'flying' && game.world && game.world.projectiles.some((p) => p.blast && !p.dead)) want = 'crosshair';
    }
    if (canvas.style.cursor !== want) canvas.style.cursor = want;
  }

  function update(dt) {
    game.time += dt;
    ui.dt = dt;
    for (const id in ui.states) {
      const st = ui.states[id];
      st.press = Math.max(0, st.press - dt * 7);
      st.shake = Math.max(0, st.shake - dt * 1.5);
    }
    for (const b of ui.active) {
      const st = uiState(b.id);
      const target = (st.over && !b.disabled) ? 1 : 0;
      st.hover += (target - st.hover) * Math.min(1, dt * 16);
    }
    if (game.state === 'clear' || game.state === 'fail') game.modalT += dt;
    if (confirmResetT > 0) confirmResetT = Math.max(0, confirmResetT - dt);

    // 物理步进（固定步长）
    if (game.world && game.state !== 'menu' && game.state !== 'select') {
      game.acc += dt;
      let steps = 0;
      while (game.acc >= CFG.STEP && steps < 12) {
        game.world.step(CFG.STEP);
        game.acc -= CFG.STEP;
        steps++;
      }
      if (steps >= 12) game.acc = 0;
      for (const p of game.world.projectiles) {
        fx.trails.push({ x: p.x, y: p.y, r: p.r * 0.85, glow: Art.projPalette(p.type).glow, life: 0.3, maxLife: 0.3 });
      }
      if (fx.trails.length > 170) fx.trails.splice(0, fx.trails.length - 170);
    }

    if (game.state === 'playing' && game.world) updatePlaying(dt);

    if (game.state === 'clear' && game.clearInfo) {
      const info = game.clearInfo;
      for (let i = 0; i < info.stars; i++) {
        const pt = 0.35 + i * 0.24 + 0.08;
        if (game.modalT >= pt && !info.starSfx[i]) {
          info.starSfx[i] = true;
          sfx.play('star', 0.95 + i * 0.08);
        }
      }
    }

    fx.update(dt);
    game.shake = Math.max(0, game.shake - dt * 26);

    // 得分滚动
    const targetScore = game.world ? game.world.score : 0;
    if (game.displayScore !== targetScore) {
      const d = targetScore - game.displayScore;
      if (Math.abs(d) < 1.5) game.displayScore = targetScore;
      else game.displayScore += d * Math.min(1, dt * 9);
    }
    if (targetScore > game.lastScoreShown) { game.scoreBump = 1; game.lastScoreShown = targetScore; }
    game.scoreBump = Math.max(0, game.scoreBump - dt * 3.5);

    updateCursor();
  }

  // ============================================================
  // 渲染
  // ============================================================
  function drawSlingAndShot(t) {
    const S = CFG.SLING;
    Art.drawSlingBody(ctx, t);
    const loaded = game.state === 'playing' && game.sub === 'aiming' && game.ammo.length > 0;
    const pulling = loaded && aim.dragging;
    const orbX = pulling ? aim.x : S.x;
    const orbY = pulling ? aim.y : S.y;
    const pullAng = pulling ? Math.atan2(aim.y - S.y, aim.x - S.x) : 0;

    if (loaded) {
      Art.drawBand(ctx, S.tipL, { x: orbX, y: orbY }, false, pulling);
    } else {
      Art.drawBand(ctx, S.tipL, { x: S.x, y: S.y + 8 }, false, false);
    }

    if (game.world) {
      for (const p of game.world.projectiles) {
        Art.drawProjectile(ctx, p.x, p.y, p.type, t);
        if (p.blast && !p.dead) drawBlastHint(p, t);
      }
    }

    if (loaded) {
      if (!pulling) {
        // 待发射提示光环
        const pulse = 0.7 + 0.3 * Math.sin(t * 3.2);
        ctx.strokeStyle = 'rgba(150,245,255,' + (0.5 * pulse).toFixed(3) + ')';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 7]);
        ctx.lineDashOffset = -t * 20;
        ctx.beginPath();
        ctx.arc(orbX, orbY, 32 + 4 * pulse, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      Art.drawPouch(ctx, orbX, orbY, pullAng);
      Art.drawProjectile(ctx, orbX, orbY, game.ammo[0], t);
      Art.drawBand(ctx, S.tipR, { x: orbX, y: orbY }, true, pulling);
      if (pulling) drawAimAssist(t);
    } else {
      Art.drawBand(ctx, S.tipR, { x: S.x, y: S.y + 8 }, true, false);
    }

    // 首次发射前的操作提示气泡
    if (game.state === 'playing' && game.sub === 'aiming' && game.shotsFired === 0 && !aim.dragging) {
      drawHintBubble(t);
    }
  }

  function drawAimAssist(t) {
    const S = CFG.SLING;
    const pullX = aim.x - S.x, pullY = aim.y - S.y;
    const vx = -pullX * S.power, vy = -pullY * S.power;
    const ratio = Math.min(1, Math.hypot(pullX, pullY) / S.maxPull);
    // 预测抛物点（由物理世界计算，自动计入风带加速度）
    const pts = game.world.previewPath(vx, vy);
    for (let i = 0; i < pts.length; i++) {
      const k = 1 - i / 31;
      const rad = 5.4 * k + 1.4;
      const x = pts[i].x, y = pts[i].y;
      ctx.fillStyle = 'rgba(150,245,255,' + (0.14 * k + 0.04).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(x, y, rad + 3.6, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(228,252,255,' + (0.85 * k).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(x, y, rad, 0, TAU); ctx.fill();
    }
    // 力度条
    const bx0 = 36, by0 = 664, bw0 = 248, bh0 = 36;
    rr(ctx, bx0, by0, bw0, bh0, 18);
    ctx.fillStyle = 'rgba(10,8,34,0.68)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.font = fontStr(700, 15);
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255,235,200,0.92)';
    ctx.fillText('力度', bx0 + 16, by0 + bh0 / 2 + 1);
    const bx = bx0 + 62, by = by0 + 11, bw = 168, bh = 14;
    rr(ctx, bx, by, bw, bh, 7);
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fill();
    if (ratio > 0.02) {
      const grad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      grad.addColorStop(0, '#7df3ff');
      grad.addColorStop(0.55, '#ffd166');
      grad.addColorStop(1, '#ff6fa8');
      rr(ctx, bx, by, Math.max(10, bw * ratio), bh, 7);
      ctx.fillStyle = grad; ctx.fill();
    }
    ctx.fillStyle = 'rgba(10,8,34,0.45)';
    for (let i = 1; i < 5; i++) ctx.fillRect(bx + bw * i / 5 - 0.75, by, 1.5, bh);
    const kx = Math.max(bx + 7, Math.min(bx + bw - 7, bx + bw * ratio));
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(kx, by + bh / 2, 6, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(10,8,34,0.6)'; ctx.lineWidth = 2; ctx.stroke();
  }

  /** 爆破星弹飞行中：跟随弹丸的“点击鼠标引爆！”提示 */
  function drawBlastHint(p, t) {
    const pulse = 0.75 + 0.25 * Math.sin(t * 9);
    const label = '点击鼠标引爆！';
    ctx.save();
    ctx.font = fontStr(800, 17);
    const tw = ctx.measureText(label).width;
    const bw = tw + 30, bh = 34;
    const bx = Math.max(12, Math.min(W - bw - 12, p.x - bw / 2));
    const by = Math.max(124, p.y - 68);
    const tailX = Math.max(bx + 16, Math.min(bx + bw - 16, p.x));
    ctx.beginPath();
    ctx.moveTo(tailX - 7, by + bh - 1);
    ctx.lineTo(p.x, by + bh + 12);
    ctx.lineTo(tailX + 7, by + bh - 1);
    ctx.closePath();
    ctx.fillStyle = 'rgba(42,14,10,0.82)';
    ctx.fill();
    rr(ctx, bx, by, bw, bh, 17);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,170,90,' + (0.45 + 0.45 * pulse).toFixed(3) + ')';
    ctx.lineWidth = 2;
    ctx.stroke();
    strokeText(ctx, label, bx + bw / 2, by + bh / 2 + 1, {
      weight: 800, size: 17, align: 'center', baseline: 'middle', color: '#ffd166',
    });
    ctx.restore();
  }

  function drawHintBubble(t) {
    const S = CFG.SLING;
    const pulse = 0.75 + 0.25 * Math.sin(t * 3);
    const bx = S.x + 78, by = S.y - 148, bw = 306, bh = 48;
    rr(ctx, bx, by, bw, bh, 24);
    ctx.fillStyle = 'rgba(12,9,40,0.8)'; ctx.fill();
    ctx.strokeStyle = 'rgba(125,243,255,' + (0.35 + 0.35 * pulse).toFixed(3) + ')';
    ctx.lineWidth = 2; ctx.stroke();
    // 指向弹丸的小尾巴
    ctx.beginPath();
    ctx.moveTo(bx + 20, by + bh - 2);
    ctx.lineTo(bx + 2, by + bh + 22);
    ctx.lineTo(bx + 48, by + bh - 2);
    ctx.closePath();
    ctx.fillStyle = 'rgba(12,9,40,0.8)'; ctx.fill();
    strokeText(ctx, '按住星弹，向后拖拽蓄力', bx + bw / 2, by + bh / 2 + 1, {
      weight: 800, size: 19, align: 'center', baseline: 'middle', color: '#e9fbff',
    });
  }

  function drawWorldLayer(t) {
    const w = game.world;
    if (!w) return;
    Art.drawWindZones(ctx, w.winds, t);
    for (const r of w.rocks) Art.drawRock(ctx, r);
    for (const b of w.blocks) Art.drawBlock(ctx, b, t);
    for (const tg of w.targets) Art.drawTarget(ctx, tg, t);
    drawSlingAndShot(t);
    Art.drawEffects(ctx, fx);
  }

  // ---------------- HUD ----------------
  function drawHUD(t) {
    const lv = LEVELS[game.levelIndex];
    const playing = game.state === 'playing';
    // 左：关卡信息 + 弹药
    rr(ctx, 20, 16, 478, 78, 20);
    ctx.fillStyle = 'rgba(11,8,36,0.62)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.1)'; ctx.lineWidth = 1.5; ctx.stroke();
    strokeText(ctx, '第 ' + (game.levelIndex + 1) + ' 关 · 共 ' + LEVELS.length + ' 关', 42, 39, { weight: 700, size: 14, color: '#ffcf7a' });
    strokeText(ctx, lv.name, 42, 68, { weight: 800, size: 25, color: '#ffffff' });
    // 弹药图标（数量多时自动压缩间距与尺寸）
    const totalAmmo = game.totalAmmo;
    const areaX0 = 290, areaX1 = 488;
    const step = Math.min(31, (areaX1 - areaX0) / Math.max(1, totalAmmo));
    const startX = areaX0 + (areaX1 - areaX0 - step * totalAmmo) / 2 + step / 2;
    const iconScale = totalAmmo > 6 ? 0.5 : 0.6;
    for (let i = 0; i < totalAmmo; i++) {
      const cx = startX + i * step, cy = 55;
      const remain = i < game.ammo.length;
      if (remain) {
        if (i === 0 && playing && game.sub === 'aiming') {
          ctx.strokeStyle = 'rgba(125,243,255,0.85)';
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(cx, cy, 15 * (iconScale / 0.6), 0, TAU); ctx.stroke();
        }
        Art.drawProjectile(ctx, cx, cy, game.ammo[i], t, iconScale);
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.1)';
        ctx.beginPath(); ctx.arc(cx, cy, 9 * (iconScale / 0.6), 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 1.5; ctx.stroke();
      }
    }

    // 右：得分 + 按钮
    rr(ctx, 756, 16, 210, 78, 20);
    ctx.fillStyle = 'rgba(11,8,36,0.62)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.1)'; ctx.lineWidth = 1.5; ctx.stroke();
    strokeText(ctx, '得分', 778, 38, { weight: 700, size: 14, color: '#ffcf7a' });
    ctx.save();
    const bump = 1 + game.scoreBump * 0.22;
    ctx.translate(946, 64);
    ctx.scale(bump, bump);
    strokeText(ctx, String(Math.round(game.displayScore)), 0, 0, { weight: 800, size: 31, align: 'right', baseline: 'middle', color: '#ffffff' });
    ctx.restore();

    if (playing) {
      uiButton('hud-retry', 982, 30, 86, 46, '重玩', restartLevel, { style: 'hud', icon: 'retry' });
      uiButton('hud-sound', 1076, 30, 86, 46, '音效', toggleSound, { style: 'hud', icon: progress.muted ? 'soundOff' : 'sound' });
      uiButton('hud-select', 1170, 30, 86, 46, '选关', gotoSelect, { style: 'hud', icon: 'grid' });
      // 关卡开场提示条（第一次发射前显示数秒）
      if (game.sub === 'aiming' && game.shotsFired === 0 && !aim.dragging && game.bannerT < 6.5) {
        const a = Math.min(1, game.bannerT / 0.35) * Math.min(1, Math.max(0, (6.5 - game.bannerT) / 0.8));
        const txt = '提示：' + lv.brief;
        ctx.save();
        ctx.globalAlpha = a;
        ctx.font = fontStr(700, 17);
        const tw = ctx.measureText(txt).width;
        const bw = tw + 52, bx = 640 - bw / 2, by = 108;
        rr(ctx, bx, by, bw, 42, 21);
        ctx.fillStyle = 'rgba(12,9,40,0.76)'; ctx.fill();
        ctx.strokeStyle = 'rgba(255,209,102,0.38)'; ctx.lineWidth = 1.5; ctx.stroke();
        strokeText(ctx, txt, 640, by + 22, { weight: 700, size: 17, align: 'center', color: '#ffe9c0' });
        ctx.restore();
      }
    }
  }

  // ---------------- 开始界面 ----------------
  function drawMenu(t) {
    // 装饰场景
    const S = CFG.SLING;
    Art.drawBand(ctx, S.tipL, { x: S.x, y: S.y + 8 }, false, false);
    Art.drawSlingBody(ctx, t);
    Art.drawBand(ctx, S.tipR, { x: S.x, y: S.y + 8 }, true, false);
    Art.drawPouch(ctx, S.x, S.y, 0);
    Art.drawProjectile(ctx, S.x, S.y, 'star', t);
    Art.drawMiniCrystal(ctx, 1016, 366 + Math.sin(t * 1.3) * 8, 32, t, false);
    Art.drawMiniCrystal(ctx, 1112, 300 + Math.sin(t * 1.1 + 1) * 8, 22, t, false);
    Art.drawMiniCrystal(ctx, 1158, 424 + Math.sin(t * 1.5 + 2) * 8, 18, t, true);
    Art.drawEffects(ctx, fx);

    // 顶部柔光压暗，提升文字可读性
    const vg = ctx.createLinearGradient(0, 0, 0, H);
    vg.addColorStop(0, 'rgba(8,6,28,0.62)');
    vg.addColorStop(0.55, 'rgba(8,6,28,0.3)');
    vg.addColorStop(1, 'rgba(8,6,28,0.5)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);

    // 标题
    const halo = ctx.createRadialGradient(640, 190, 30, 640, 190, 430);
    halo.addColorStop(0, 'rgba(255,150,210,0.28)');
    halo.addColorStop(1, 'rgba(255,150,210,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(640, 190, 430, 0, TAU); ctx.fill();

    spacedText('STARSLING', 640, 92, 12, { weight: 800, size: 21, color: '#9df6ff', stroke: 'rgba(8,10,40,0.7)', strokeWidth: 5 });
    ctx.save();
    ctx.font = fontStr(900, 108);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 16;
    ctx.strokeStyle = 'rgba(14,8,44,0.88)';
    ctx.strokeText('星弹弓', 640, 178);
    const tg = ctx.createLinearGradient(0, 120, 0, 236);
    tg.addColorStop(0, '#ffffff');
    tg.addColorStop(0.45, '#ffe2a8');
    tg.addColorStop(1, '#ff8fd0');
    ctx.fillStyle = tg;
    ctx.fillText('星弹弓', 640, 178);
    ctx.restore();
    spacedText('碎 晶 谷', 640, 258, 10, { weight: 800, size: 27, color: '#ffe9c0', stroke: 'rgba(20,10,50,0.8)', strokeWidth: 6 });
    strokeText(ctx, '拖拽蓄力 · 松手发射 · 击碎全部幽晶', 640, 304, { weight: 700, size: 19, align: 'center', color: 'rgba(255,255,255,0.88)', stroke: 'rgba(12,8,40,0.6)', strokeWidth: 5 });

    // 玩法提示面板
    const px = 290, py = 340, pw = 700, ph = 96;
    rr(ctx, px, py, pw, ph, 26);
    ctx.fillStyle = 'rgba(12,9,40,0.68)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.13)'; ctx.lineWidth = 1.5; ctx.stroke();
    const steps = [
      ['①', '按住星弹向后拖拽'],
      ['②', '看准轨迹点与力度条'],
      ['③', '松手发射，击碎幽晶'],
    ];
    for (let i = 0; i < 3; i++) {
      const cx = px + pw * (i + 0.5) / 3;
      ctx.fillStyle = 'rgba(255,201,120,0.16)';
      ctx.beginPath(); ctx.arc(cx, py + 32, 17, 0, TAU); ctx.fill();
      strokeText(ctx, steps[i][0], cx, py + 33, { weight: 800, size: 19, align: 'center', color: '#ffd166' });
      strokeText(ctx, steps[i][1], cx, py + 68, { weight: 700, size: 17, align: 'center', color: '#f3efff' });
      if (i < 2) {
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(px + pw * (i + 1) / 3 - 0.75, py + 22, 1.5, ph - 44);
      }
    }

    // 按钮
    const by = 478, bh = 62;
    uiButton('menu-start', 310, by, 260, bh, '开始游戏', startNextLevel, { style: 'primary', icon: 'play', fontSize: 24 });
    uiButton('menu-select', 590, by, 190, bh, '选择关卡', gotoSelect, { icon: 'grid', fontSize: 21 });
    uiButton('menu-sound', 800, by, 170, bh, '音效', toggleSound, { icon: progress.muted ? 'soundOff' : 'sound', fontSize: 21 });

    strokeText(ctx, '原创网页小游戏 · 纯鼠标操作 · 无需联网', 640, 694, { weight: 600, size: 14, align: 'center', color: 'rgba(255,255,255,0.45)' });
  }

  // ---------------- 选关界面 ----------------
  function drawLock(cx, cy, s) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = s * 0.2;
    ctx.beginPath();
    ctx.arc(cx, cy - s * 0.22, s * 0.42, Math.PI, 0);
    ctx.stroke();
    rr(ctx, cx - s * 0.62, cy - s * 0.2, s * 1.24, s * 0.95, s * 0.2);
    ctx.fill();
    ctx.fillStyle = 'rgba(20,14,56,0.9)';
    ctx.beginPath(); ctx.arc(cx, cy + s * 0.2, s * 0.14, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function drawSelect(t) {
    const vg = ctx.createLinearGradient(0, 0, 0, H);
    vg.addColorStop(0, 'rgba(8,6,28,0.78)');
    vg.addColorStop(1, 'rgba(8,6,28,0.64)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);

    const n = LEVELS.length;
    let totalStars = 0;
    for (let i = 0; i < n; i++) totalStars += progress.stars[i] || 0;

    spacedText('选择关卡', 640, 58, 8, { weight: 900, size: 42, color: '#ffffff', stroke: 'rgba(14,8,44,0.85)', strokeWidth: 9 });
    strokeText(ctx, '已获得 ★ ' + totalStars + ' / ' + n * 3 + '　·　少用弹药可获得更多星星', 640, 100, { weight: 600, size: 15, align: 'center', color: 'rgba(255,240,210,0.82)' });

    // 自适应网格：≤5 关单行大卡；6~10 关 5 列两行；11+ 关 6 列两行
    const cols = n <= 5 ? n : (n <= 10 ? 5 : 6);
    const rows = Math.ceil(n / cols);
    const gapX = cols === 6 ? 14 : 18, gapY = 16;
    const gridW = 1152;
    const cw = Math.floor((gridW - (cols - 1) * gapX) / cols);
    const ch = rows === 1 ? 330 : 232;
    const x0 = (W - (cols * cw + (cols - 1) * gapX)) / 2;
    const y0 = rows === 1 ? 146 : 128;
    const compact = ch < 300;

    for (let i = 0; i < n; i++) {
      const lv = LEVELS[i];
      const locked = i >= progress.unlocked;
      const earned = progress.stars[i] || 0;
      const best = progress.best[i] || 0;
      const x = x0 + (i % cols) * (cw + gapX);
      const yBase = y0 + Math.floor(i / cols) * (ch + gapY);
      const id = 'card-' + i;
      const st = uiRegister(id, x, yBase - 8, cw, ch + 8, () => startLevel(i), { disabled: locked });
      const dx = Math.sin(game.time * 55) * 7 * st.shake;
      const dy = -8 * st.hover;
      const cx = x + dx, cy = yBase + dy;

      // 卡片投影与底
      ctx.fillStyle = 'rgba(4,3,16,0.45)';
      rr(ctx, cx, cy + 8, cw, ch, 22); ctx.fill();
      const g = ctx.createLinearGradient(0, cy, 0, cy + ch);
      if (locked) { g.addColorStop(0, 'rgba(30,24,70,0.86)'); g.addColorStop(1, 'rgba(18,13,50,0.92)'); }
      else { g.addColorStop(0, 'rgba(52,38,122,0.92)'); g.addColorStop(1, 'rgba(22,16,62,0.94)'); }
      rr(ctx, cx, cy, cw, ch, 22);
      ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = locked ? 'rgba(255,255,255,0.08)'
        : (st.hover > 0.03 ? 'rgba(125,243,255,' + (0.3 + 0.55 * st.hover).toFixed(3) + ')' : 'rgba(255,255,255,0.16)');
      ctx.lineWidth = 2 + st.hover * 1.5;
      ctx.stroke();

      // 序号与状态
      strokeText(ctx, '第 ' + (i + 1) + ' 关', cx + 16, cy + ch * 0.115, { weight: 700, size: compact ? 12 : 14, color: locked ? 'rgba(255,255,255,0.4)' : '#ffcf7a' });
      strokeText(ctx, (i + 1 < 10 ? '0' : '') + (i + 1), cx + 14, cy + ch * 0.25, { weight: 900, size: compact ? 32 : 44, color: locked ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.95)' });
      const tag = locked ? '未解锁' : (earned > 0 ? '已通关' : '待挑战');
      ctx.font = fontStr(700, compact ? 12 : 13);
      const tw = ctx.measureText(tag).width + (compact ? 16 : 22);
      const tagH = compact ? 22 : 26;
      const tagY = cy + (compact ? 12 : 20);
      rr(ctx, cx + cw - 12 - tw, tagY, tw, tagH, tagH / 2);
      ctx.fillStyle = locked ? 'rgba(255,255,255,0.08)' : (earned > 0 ? 'rgba(255,209,102,0.2)' : 'rgba(125,243,255,0.16)');
      ctx.fill();
      strokeText(ctx, tag, cx + cw - 12 - tw / 2, tagY + tagH / 2 + 1, { weight: 700, size: compact ? 12 : 13, align: 'center', color: locked ? 'rgba(255,255,255,0.5)' : (earned > 0 ? '#ffd166' : '#9df6ff') });

      // 中部小插画：弹丸沿弧线飞向幽晶
      const A0 = { x: cx + cw * 0.14, y: cy + ch * 0.55 };
      const E0 = { x: cx + cw * 0.74, y: cy + ch * 0.45 + Math.sin(t * 1.8 + i) * 3 };
      const C0 = { x: (A0.x + E0.x) / 2, y: Math.min(A0.y, E0.y) - ch * 0.2 };
      for (let k = 1; k <= 5; k++) {
        const tt = k / 6, u = 1 - tt;
        const px = u * u * A0.x + 2 * u * tt * C0.x + tt * tt * E0.x;
        const py = u * u * A0.y + 2 * u * tt * C0.y + tt * tt * E0.y;
        ctx.fillStyle = 'rgba(190,250,255,' + (0.8 - k * 0.1).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(px, py, Math.max(2, (compact ? 3.4 : 4.4) - k * 0.4), 0, TAU); ctx.fill();
      }
      if (locked) {
        drawLock(cx + cw * 0.6, cy + ch * 0.47, compact ? 17 : 26);
      } else {
        Art.drawProjectile(ctx, A0.x, A0.y, 'star', t, compact ? 0.55 : 0.7);
        Art.drawMiniCrystal(ctx, E0.x, E0.y, ch * 0.086, t, false);
      }

      // 关卡名 / 星星 / 最佳成绩
      strokeText(ctx, lv.name, cx + cw / 2, cy + ch * 0.69, { weight: 800, size: compact ? 21 : 25, align: 'center', color: locked ? 'rgba(255,255,255,0.45)' : '#ffffff' });
      const starR = compact ? 13.5 : 19;
      const starGap = starR * 2.45;
      for (let k = 0; k < 3; k++) {
        Art.drawStar(ctx, cx + cw / 2 + (k - 1) * starGap, cy + ch * 0.832, starR, k < earned ? 1 : 0, 0);
      }
      const foot = locked ? '通关上一关后解锁' : (best > 0 ? '最佳 ' + best : '尚未通关');
      strokeText(ctx, foot, cx + cw / 2, cy + ch * 0.94, { weight: 600, size: compact ? 12 : 14, align: 'center', color: 'rgba(255,255,255,0.62)' });
    }

    uiButton('select-back', 48, 642, 150, 50, '返回', gotoMenu, { icon: 'back', fontSize: 20 });
    uiButton('select-reset', W - 48 - 220, 642, 220, 50, confirmResetT > 0 ? '再点一次确认重置' : '重置进度', resetProgress, { fontSize: 17 });
  }

  // ---------------- 过关结算 ----------------
  function drawClearModal(t) {
    const info = game.clearInfo;
    const k = clamp01(game.modalT / 0.28);
    const ease = 1 - Math.pow(1 - k, 3);
    ctx.fillStyle = 'rgba(6,5,22,' + (0.62 * ease).toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);

    const pw = 600, ph = 556, cx = 640, cy = 356;
    ctx.save();
    ctx.globalAlpha = ease;
    ctx.translate(cx, cy + (1 - ease) * 26);
    ctx.scale(0.92 + 0.08 * ease, 0.92 + 0.08 * ease);
    ctx.translate(-cx, -cy);
    const px = cx - pw / 2, py = cy - ph / 2;

    // 面板
    ctx.fillStyle = 'rgba(4,3,16,0.5)';
    rr(ctx, px, py + 12, pw, ph, 32); ctx.fill();
    const g = ctx.createLinearGradient(0, py, 0, py + ph);
    g.addColorStop(0, '#2f2276');
    g.addColorStop(0.5, '#1d1452');
    g.addColorStop(1, '#130e3c');
    rr(ctx, px, py, pw, ph, 32);
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(255,220,160,0.55)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1.5;
    rr(ctx, px + 6, py + 6, pw - 12, ph - 12, 27); ctx.stroke();

    // 标题
    ctx.save();
    ctx.font = fontStr(900, 46);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 9; ctx.strokeStyle = 'rgba(16,8,46,0.85)';
    ctx.strokeText(info.isLast ? '全部通关！' : '过关！', cx, py + 54);
    const tg = ctx.createLinearGradient(0, py + 26, 0, py + 82);
    tg.addColorStop(0, '#ffffff'); tg.addColorStop(0.5, '#ffe2a8'); tg.addColorStop(1, '#ffb0dd');
    ctx.fillStyle = tg;
    ctx.fillText(info.isLast ? '全部通关！' : '过关！', cx, py + 54);
    ctx.restore();
    if (info.isLast) {
      strokeText(ctx, '你击碎了碎晶谷的全部幽晶！', cx, py + 92, { weight: 700, size: 16, align: 'center', color: '#9df6ff' });
    }

    // 星星
    for (let i = 0; i < 3; i++) {
      const earned = i < info.stars;
      const sx = cx + (i - 1) * 94, sy = py + 146;
      if (earned) {
        const pop = clamp01((game.modalT - (0.35 + i * 0.24)) / 0.32);
        const sc = pop <= 0 ? 0.01 : (0.4 + 0.6 * pop + 0.22 * Math.sin(pop * Math.PI));
        ctx.save();
        ctx.translate(sx, sy);
        ctx.scale(sc, sc);
        Art.drawStar(ctx, 0, 0, 36, 1, 0);
        ctx.restore();
        if (pop > 0 && pop < 1) {
          ctx.strokeStyle = 'rgba(255,225,150,' + ((1 - pop) * 0.8).toFixed(3) + ')';
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(sx, sy, 36 + pop * 30, 0, TAU); ctx.stroke();
        }
      } else {
        Art.drawStar(ctx, sx, sy, 32, 0, 0);
      }
    }
    strokeText(ctx, '少用弹药得更多 ★：剩余 ≥' + info.cuts[0] + ' 发 +1★，≥' + info.cuts[1] + ' 发 +1★', cx, py + 196, { weight: 600, size: 14, align: 'center', color: 'rgba(255,255,255,0.55)' });

    // 分数明细
    const rows = [
      ['幽晶 × ' + info.targetsKilled, '+' + info.targetScore],
      ['击碎结构', '+' + info.blockScore],
      ['连击奖励', '+' + (info.comboBonus || 0)],
      ['剩余弹药 ' + info.ammoLeft + ' × 200', '+' + info.ammoBonus],
    ];
    const rowY = py + 226, lx = px + 72, rx = px + pw - 72;
    for (let i = 0; i < rows.length; i++) {
      const yy = rowY + i * 30;
      strokeText(ctx, rows[i][0], lx, yy, { weight: 600, size: 18, color: 'rgba(255,255,255,0.85)' });
      strokeText(ctx, rows[i][1], rx, yy, {
        weight: 800, size: 20, align: 'right',
        color: i === 2 && (info.comboBonus || 0) > 0 ? '#7df3ff' : '#ffe9a8',
      });
    }
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(lx, rowY + 116, rx - lx, 1.5);
    strokeText(ctx, '总分', lx, rowY + 148, { weight: 800, size: 22, color: '#ffffff' });
    strokeText(ctx, String(info.total), rx, rowY + 148, { weight: 900, size: 36, align: 'right', color: '#ffd166' });
    strokeText(ctx, '最佳纪录 ' + info.best + (info.isNewBest ? '　·　新纪录！' : ''), cx, rowY + 186, {
      weight: 700, size: 15, align: 'center', color: info.isNewBest ? '#7df3ff' : 'rgba(255,255,255,0.6)',
    });

    // 按钮
    const gate = () => game.modalT > 0.34;
    const by = py + ph - 86, bh = 56;
    if (!info.isLast) {
      uiButton('clear-retry', 351, by, 170, bh, '重玩本关', restartLevel, { gate, fontSize: 19 });
      uiButton('clear-next', 535, by, 210, bh, '下一关', nextLevel, { style: 'primary', icon: 'next', gate, fontSize: 22 });
      uiButton('clear-select', 759, by, 170, bh, '选择关卡', gotoSelect, { gate, fontSize: 19 });
    } else {
      uiButton('clear-retry', 443, by, 170, bh, '重玩本关', restartLevel, { gate, fontSize: 19 });
      uiButton('clear-select', 627, by, 210, bh, '返回选关', gotoSelect, { style: 'primary', icon: 'grid', gate, fontSize: 22 });
    }
    ctx.restore();
  }

  // ---------------- 失败结算 ----------------
  function drawFailModal(t) {
    const info = game.failInfo;
    const k = clamp01(game.modalT / 0.26);
    const ease = 1 - Math.pow(1 - k, 3);
    ctx.fillStyle = 'rgba(6,5,22,' + (0.58 * ease).toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);

    const pw = 540, ph = 372, cx = 640, cy = 356;
    ctx.save();
    ctx.globalAlpha = ease;
    ctx.translate(cx, cy + (1 - ease) * 24);
    ctx.scale(0.93 + 0.07 * ease, 0.93 + 0.07 * ease);
    ctx.translate(-cx, -cy);
    const px = cx - pw / 2, py = cy - ph / 2;

    ctx.fillStyle = 'rgba(4,3,16,0.5)';
    rr(ctx, px, py + 12, pw, ph, 30); ctx.fill();
    const g = ctx.createLinearGradient(0, py, 0, py + ph);
    g.addColorStop(0, '#31265f');
    g.addColorStop(1, '#151040');
    rr(ctx, px, py, pw, ph, 30);
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(180,170,255,0.4)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    strokeText(ctx, '差一点…', cx, py + 66, { weight: 900, size: 44, align: 'center', color: '#ffffff', stroke: 'rgba(16,8,46,0.85)', strokeWidth: 8 });
    strokeText(ctx, '还剩 ' + info.remaining + ' 颗幽晶没有击碎，再调整一下角度吧', cx, py + 116, { weight: 600, size: 17, align: 'center', color: 'rgba(255,255,255,0.8)' });

    // 小插画：三颗幽晶
    for (let i = 0; i < Math.min(3, info.remaining); i++) {
      const mx = cx + (i - (Math.min(3, info.remaining) - 1) / 2) * 74;
      Art.drawMiniCrystal(ctx, mx, py + 178 + Math.sin(t * 2 + i) * 3, 21, t, false);
    }

    const gate = () => game.modalT > 0.32;
    const by = py + ph - 84, bh = 56;
    uiButton('fail-retry', 438, by, 210, bh, '再试一次', restartLevel, { style: 'primary', icon: 'retry', gate, fontSize: 22 });
    uiButton('fail-select', 662, by, 180, bh, '选择关卡', gotoSelect, { gate, fontSize: 19 });
    ctx.restore();
  }

  // ---------------- 总渲染 ----------------
  function render() {
    ui.build = [];
    const t = game.time;
    ctx.setTransform(view.sx, 0, 0, view.sy, 0, 0);
    ctx.clearRect(0, 0, W, H);
    Art.drawBackground(ctx, t);

    if (game.state === 'menu') {
      drawMenu(t);
    } else if (game.state === 'select') {
      drawSelect(t);
    } else {
      ctx.save();
      if (game.shake > 0.25 && game.state === 'playing') {
        ctx.translate((Math.random() * 2 - 1) * game.shake, (Math.random() * 2 - 1) * game.shake);
      }
      drawWorldLayer(t);
      ctx.restore();
      drawHUD(t);
      if (game.state === 'clear') drawClearModal(t);
      else if (game.state === 'fail') drawFailModal(t);
    }
    ui.active = ui.build;
    ui.build = [];
  }

  // ------------------------------------------------------------
  // 主循环与启动
  // ------------------------------------------------------------
  let lastNow = 0;
  function frame(now) {
    if (!lastNow) lastNow = now;
    let dt = (now - lastNow) / 1000;
    lastNow = now;
    if (dt > 0.1) dt = 0.1;
    if (dt < 0) dt = 0;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }

  function init() {
    Art.init();
    progress = loadProgress();
    try {
      if (new URLSearchParams(window.location.search).has('fresh')) {
        const muted = progress.muted;
        progress = defaultProgress();
        progress.muted = muted;
        saveProgress();
      }
    } catch (e) { /* ignore */ }
    sfx.enabled = !progress.muted;
    resize();
    bindEvents();
    requestAnimationFrame(frame);
  }

  // 供自动测试与调试使用的公开句柄（游戏逻辑本身不依赖它）
  window.StarSling = {
    CFG, LEVELS, World, Art, sfx, fx, hooks, game, aim, ui,
    startLevel, startNextLevel, restartLevel, nextLevel, gotoMenu, gotoSelect, resetProgress, toggleSound,
    get progress() { return progress; },
    getUIRects() { return ui.active.map((b) => ({ id: b.id, x: b.x, y: b.y, w: b.w, h: b.h, disabled: b.disabled })); },
    logicalToClient(x, y) {
      const r = canvas.getBoundingClientRect();
      return { x: r.left + x / W * r.width, y: r.top + y / H * r.height };
    },
    canvasRect() {
      const r = canvas.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height, bw: canvas.width, bh: canvas.height };
    },
  };

  init();
})();
