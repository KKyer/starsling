/* ============================================================
 * 星弹弓 · 碎晶谷 — 美术与渲染原语（全部 Canvas 2D 手绘，无图片资源）
 * 主题：暮色星空下的“碎晶谷”——发光星弹、暮石、晶玻与幽晶。
 * ============================================================ */
'use strict';

const TAU = Math.PI * 2;
const FONT_STACK = '"Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Segoe UI", system-ui, sans-serif';

function fontStr(weight, size) { return weight + ' ' + size + 'px ' + FONT_STACK; }

/** 圆角矩形路径 */
function rr(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 五角星路径（顶点朝上） */
function star5Path(ctx, cx, cy, R, r, rot) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? R : r;
    const a = (rot || 0) + i * Math.PI / 5 - Math.PI / 2;
    const x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function makeRng(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

/** 带描边的文字 */
function strokeText(ctx, text, x, y, opt) {
  ctx.save();
  ctx.font = fontStr(opt.weight || 700, opt.size || 20);
  ctx.textAlign = opt.align || 'left';
  ctx.textBaseline = opt.baseline || 'middle';
  if (opt.stroke) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = opt.strokeWidth || 5;
    ctx.strokeStyle = opt.stroke;
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = opt.color || '#fff';
  ctx.fillText(text, x, y);
  ctx.restore();
}

const Art = {
  bg: null,

  init() {
    const rng = makeRng(20261226);
    const stars = [];
    for (let i = 0; i < 170; i++) {
      stars.push({ x: rng() * CFG.W, y: rng() * 500, r: 0.5 + rng() * 1.4, ph: rng() * TAU, sp: 0.4 + rng() * 1.6, big: false });
    }
    for (let i = 0; i < 14; i++) {
      stars.push({ x: rng() * CFG.W, y: 16 + rng() * 330, r: 5 + rng() * 5, ph: rng() * TAU, sp: 0.5 + rng() * 0.9, big: true });
    }
    const ridge = (base, amp1, f1, p1, amp2, f2, p2, step) => {
      const pts = [];
      for (let x = -24; x <= CFG.W + 24; x += step) {
        pts.push({ x, y: base + Math.sin(x * f1 + p1) * amp1 + Math.sin(x * f2 + p2) * amp2 });
      }
      return pts;
    };
    const farRidge = ridge(470, 34, 0.0042, 1.2, 18, 0.011, 2.4, 32);
    const midRidge = ridge(530, 24, 0.0058, 3.1, 13, 0.016, 0.6, 28);
    const spires = [];
    for (let i = 0; i < 9; i++) {
      const x = 90 + i * 132 + (rng() - 0.5) * 60;
      spires.push({
        x, h: 44 + rng() * 68, w: 16 + rng() * 18, lean: (rng() - 0.5) * 14, glow: rng() > 0.35,
        base: 548 + Math.sin(x * 0.0058 + 3.1) * 24,
      });
    }
    const clouds = [];
    for (let i = 0; i < 7; i++) {
      clouds.push({ x: rng() * CFG.W, y: 360 + rng() * 150, w: 180 + rng() * 280, h: 10 + rng() * 14, a: 0.05 + rng() * 0.07 });
    }
    const motes = [];
    for (let i = 0; i < 30; i++) {
      motes.push({ x: rng() * CFG.W, y: rng() * 620, r: 1 + rng() * 1.8, sp: 8 + rng() * 16, ph: rng() * TAU, amp: 10 + rng() * 22 });
    }
    const decor = [];
    for (const x of [46, 96, 344, 412, 486, 556, 1218, 1262]) {
      decor.push({ x, h: 16 + rng() * 28, w: 8 + rng() * 8, lean: (rng() - 0.5) * 8 });
    }
    const specks = [];
    for (let i = 0; i < 26; i++) {
      specks.push({ x: rng() * CFG.W, y: CFG.GROUND_Y + 14 + rng() * 78, r: 0.8 + rng() * 1.6, a: 0.12 + rng() * 0.26 });
    }
    this.bg = { stars, farRidge, midRidge, spires, clouds, motes, decor, specks };
  },

  // ================= 背景 =================
  drawPlanet(ctx, x, y) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.32);
    const gl = ctx.createRadialGradient(0, 0, 40, 0, 0, 190);
    gl.addColorStop(0, 'rgba(255,205,160,0.26)');
    gl.addColorStop(1, 'rgba(255,205,160,0)');
    ctx.fillStyle = gl;
    ctx.beginPath(); ctx.arc(0, 0, 190, 0, TAU); ctx.fill();
    // 星环（后半）
    ctx.strokeStyle = 'rgba(255,200,170,0.36)';
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.ellipse(0, 0, 112, 24, 0, 0, TAU); ctx.stroke();
    // 行星
    const pg = ctx.createRadialGradient(-22, -24, 6, 0, 0, 62);
    pg.addColorStop(0, '#fff3dd');
    pg.addColorStop(0.55, '#ffcf9a');
    pg.addColorStop(1, '#e88e78');
    ctx.fillStyle = pg;
    ctx.beginPath(); ctx.arc(0, 0, 62, 0, TAU); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.arc(0, 0, 62, 0, TAU); ctx.clip();
    ctx.fillStyle = 'rgba(214,120,110,0.26)';
    ctx.beginPath(); ctx.ellipse(-10, 24, 72, 12, -0.2, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath(); ctx.ellipse(-16, -20, 62, 9, -0.2, 0, TAU); ctx.fill();
    ctx.restore();
    // 星环（前半）
    ctx.save();
    ctx.beginPath(); ctx.rect(-140, 0, 280, 82); ctx.clip();
    ctx.strokeStyle = 'rgba(255,214,180,0.72)';
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.ellipse(0, 0, 112, 24, 0, 0, TAU); ctx.stroke();
    ctx.restore();
    ctx.restore();
  },

  fillRidge(ctx, pts, topColor, bottomColor, topY, bottomY) {
    const g = ctx.createLinearGradient(0, topY, 0, bottomY);
    g.addColorStop(0, topColor);
    g.addColorStop(1, bottomColor);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, bottomY);
    for (const p of pts) ctx.lineTo(p.x, p.y);
    ctx.lineTo(pts[pts.length - 1].x, bottomY);
    ctx.closePath();
    ctx.fill();
  },

  drawBackground(ctx, t) {
    const W = CFG.W, H = CFG.H, GY = CFG.GROUND_Y, bg = this.bg;
    // 天空渐变
    const sky = ctx.createLinearGradient(0, 0, 0, GY + 10);
    sky.addColorStop(0, '#080723');
    sky.addColorStop(0.3, '#1a1450');
    sky.addColorStop(0.55, '#4d2678');
    sky.addColorStop(0.76, '#a83f7e');
    sky.addColorStop(0.92, '#f07d6b');
    sky.addColorStop(1, '#ffb070');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, GY + 12);

    // 星星
    for (const s of bg.stars) {
      const tw = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * s.sp + s.ph));
      if (s.big) {
        const R = s.r * (0.75 + 0.35 * tw);
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.fillStyle = 'rgba(255,240,220,' + (tw * 0.3).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(0, 0, R * 1.7, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,246,230,' + (tw * 0.95).toFixed(3) + ')';
        ctx.beginPath();
        ctx.moveTo(0, -R * 1.55);
        ctx.quadraticCurveTo(R * 0.13, -R * 0.13, R * 1.55, 0);
        ctx.quadraticCurveTo(R * 0.13, R * 0.13, 0, R * 1.55);
        ctx.quadraticCurveTo(-R * 0.13, R * 0.13, -R * 1.55, 0);
        ctx.quadraticCurveTo(-R * 0.13, -R * 0.13, 0, -R * 1.55);
        ctx.fill();
        ctx.restore();
      } else {
        ctx.fillStyle = 'rgba(228,238,255,' + (tw * 0.85).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, TAU); ctx.fill();
      }
    }

    // 行星
    this.drawPlanet(ctx, 1052, 132);

    // 云带
    for (const c of bg.clouds) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(1, c.h / c.w);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, c.w / 2);
      g.addColorStop(0, 'rgba(255,190,210,' + c.a.toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,190,210,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, c.w / 2, 0, TAU); ctx.fill();
      ctx.restore();
    }

    // 远山与近山
    this.fillRidge(ctx, bg.farRidge, '#5b3390', '#3a2170', 420, 640);
    // 山脊上的晶刺剪影
    for (const s of bg.spires) {
      const bx = s.x, by = s.base + 32, tipX = bx + s.lean, tipY = by - s.h;
      const g = ctx.createLinearGradient(bx - s.w, by, tipX, tipY);
      g.addColorStop(0, '#22134e');
      g.addColorStop(1, '#55319c');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(bx - s.w / 2, by);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(bx + s.w / 2, by);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(190,150,255,0.16)';
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(bx + s.w / 2, by);
      ctx.closePath();
      ctx.fill();
      if (s.glow) {
        const a = 0.35 + 0.3 * Math.sin(t * 1.7 + s.x * 0.05);
        ctx.fillStyle = 'rgba(140,240,255,' + a.toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(tipX, tipY, 4, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(140,240,255,' + (a * 0.25).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(tipX, tipY, 11, 0, TAU); ctx.fill();
      }
    }
    this.fillRidge(ctx, bg.midRidge, '#2a1858', '#1b1042', 470, 640);

    // 地面
    const gg = ctx.createLinearGradient(0, GY, 0, H);
    gg.addColorStop(0, '#2e1b60');
    gg.addColorStop(0.22, '#1e1244');
    gg.addColorStop(1, '#0b0723');
    ctx.fillStyle = gg;
    ctx.fillRect(0, GY, W, H - GY + 2);

    // 地平线暖光与描边
    const hg = ctx.createLinearGradient(0, GY - 28, 0, GY);
    hg.addColorStop(0, 'rgba(255,150,110,0)');
    hg.addColorStop(1, 'rgba(255,160,120,0.26)');
    ctx.fillStyle = hg;
    ctx.fillRect(0, GY - 28, W, 28);
    const rim = ctx.createLinearGradient(0, 0, W, 0);
    rim.addColorStop(0, 'rgba(255,190,140,0.5)');
    rim.addColorStop(0.5, 'rgba(255,170,195,0.9)');
    rim.addColorStop(1, 'rgba(190,200,255,0.5)');
    ctx.fillStyle = rim;
    ctx.fillRect(0, GY - 2, W, 3);

    // 地面光点
    for (const s of bg.specks) {
      ctx.fillStyle = 'rgba(200,180,255,' + s.a.toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, TAU); ctx.fill();
    }

    // 地面边缘的小晶簇剪影
    for (const d of bg.decor) {
      const bx = d.x, by = GY + 3, tipX = bx + d.lean, tipY = by - d.h;
      ctx.fillStyle = '#150d38';
      ctx.beginPath();
      ctx.moveTo(bx - d.w / 2, by);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(bx + d.w / 2, by);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(190,160,255,0.3)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tipX, tipY); ctx.stroke();
    }

    // 漂浮的星尘微光
    for (const m of bg.motes) {
      const y = GY - ((m.y + t * m.sp) % GY);
      const x = m.x + Math.sin(t * 0.6 + m.ph) * m.amp;
      const a = 0.18 + 0.18 * Math.sin(t * 1.8 + m.ph);
      ctx.fillStyle = 'rgba(170,240,255,' + Math.max(0, a).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(x, y, m.r, 0, TAU); ctx.fill();
    }
  },

  // ================= 弹弓 =================
  drawSlingBody(ctx, t) {
    const S = CFG.SLING, GY = CFG.GROUND_Y;
    const bx = S.x, by = GY;
    ctx.fillStyle = 'rgba(5,3,20,0.45)';
    ctx.beginPath(); ctx.ellipse(bx + 4, by + 5, 54, 11, 0, 0, TAU); ctx.fill();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx, 476);
      ctx.quadraticCurveTo(bx - 6, 440, S.tipL.x, S.tipL.y);
      ctx.moveTo(bx, 476);
      ctx.quadraticCurveTo(bx + 6, 440, S.tipR.x, S.tipR.y);
    };
    ctx.strokeStyle = '#170d30';
    ctx.lineWidth = 22;
    path(); ctx.stroke();
    const grad = ctx.createLinearGradient(0, 400, 0, GY);
    grad.addColorStop(0, '#a273ea');
    grad.addColorStop(0.42, '#61409e');
    grad.addColorStop(1, '#2d1a54');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 15;
    path(); ctx.stroke();
    // 高光
    ctx.strokeStyle = 'rgba(255,210,245,0.26)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(bx - 4, by - 16);
    ctx.lineTo(bx - 4, 482);
    ctx.quadraticCurveTo(bx - 10, 446, S.tipL.x - 4, S.tipL.y + 12);
    ctx.stroke();
    // 发光符文
    for (const ry of [566, 530, 500]) {
      const a = 0.55 + 0.35 * Math.sin(t * 2.4 + ry * 0.11);
      ctx.fillStyle = 'rgba(125,243,255,' + (a * 0.3).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(bx, ry, 10, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(190,250,255,' + a.toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(bx, ry, 3.4, 0, TAU); ctx.fill();
    }
    // 叉尖晶石
    this.drawTipGem(ctx, S.tipL.x, S.tipL.y, t);
    this.drawTipGem(ctx, S.tipR.x, S.tipR.y, t);
  },

  drawTipGem(ctx, x, y, t) {
    const pulse = 0.75 + 0.25 * Math.sin(t * 3 + x);
    ctx.save();
    ctx.translate(x, y - 2);
    ctx.fillStyle = 'rgba(125,243,255,' + (0.25 * pulse).toFixed(3) + ')';
    ctx.beginPath(); ctx.arc(0, 0, 18, 0, TAU); ctx.fill();
    const g = ctx.createLinearGradient(-8, -12, 8, 12);
    g.addColorStop(0, '#e8fdff');
    g.addColorStop(0.5, '#7df3ff');
    g.addColorStop(1, '#2a8fd0');
    ctx.fillStyle = g;
    ctx.strokeStyle = 'rgba(230,252,255,0.8)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -14); ctx.lineTo(9, 0); ctx.lineTo(0, 13); ctx.lineTo(-9, 0);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  },

  drawBand(ctx, from, to, front, taut) {
    ctx.lineCap = 'round';
    const sag = taut ? 0 : 5;
    const mx = (from.x + to.x) / 2, my = (from.y + to.y) / 2 + sag;
    const stroke = (w, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.quadraticCurveTo(mx, my, to.x, to.y);
      ctx.stroke();
    };
    stroke(9, '#2b0f3c');
    stroke(5, front ? '#ff74c8' : '#c2469a');
    stroke(1.6, front ? 'rgba(255,220,245,0.75)' : 'rgba(255,200,235,0.35)');
  },

  drawPouch(ctx, x, y, ang) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    rr(ctx, -5, -22, 10, 44, 5);
    ctx.fillStyle = 'rgba(36,16,58,0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,140,210,0.55)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  },

  // ================= 弹丸 =================
  projPalette(type) {
    switch (type) {
      case 'heavy': return { hi: '#fff7e0', mid: '#ffb347', lo: '#b85f12', glow: '255,179,71', rim: 'rgba(110,55,8,0.6)' };
      case 'burst': return { hi: '#fff0fb', mid: '#ff7ad9', lo: '#a82a90', glow: '255,122,217', rim: 'rgba(110,18,92,0.55)' };
      case 'shard': return { hi: '#fff0fb', mid: '#ff9ae4', lo: '#b23a9a', glow: '255,154,228', rim: 'rgba(110,18,92,0.55)' };
      case 'blast': return { hi: '#fff7e6', mid: '#ff8a3d', lo: '#c2281c', glow: '255,140,70', rim: 'rgba(110,25,8,0.6)' };
      default: return { hi: '#ffffff', mid: '#7df3ff', lo: '#1d86c4', glow: '125,243,255', rim: 'rgba(18,70,120,0.6)' };
    }
  },

  drawSparkle4(ctx, x, y, R, rot, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = color;
    const k = 0.18;
    ctx.beginPath();
    ctx.moveTo(0, -R);
    ctx.quadraticCurveTo(R * k, -R * k, R, 0);
    ctx.quadraticCurveTo(R * k, R * k, 0, R);
    ctx.quadraticCurveTo(-R * k, R * k, -R, 0);
    ctx.quadraticCurveTo(-R * k, -R * k, 0, -R);
    ctx.fill();
    ctx.restore();
  },

  drawProjectile(ctx, x, y, type, t, rScale) {
    const P = CFG.PROJ_TYPES[type] || CFG.PROJ_TYPES.star;
    const r = P.r * (rScale || 1);
    const pal = this.projPalette(type);
    // 光晕
    const gl = ctx.createRadialGradient(x, y, r * 0.3, x, y, r * 2.5);
    gl.addColorStop(0, 'rgba(' + pal.glow + ',0.4)');
    gl.addColorStop(1, 'rgba(' + pal.glow + ',0)');
    ctx.fillStyle = gl;
    ctx.beginPath(); ctx.arc(x, y, r * 2.5, 0, TAU); ctx.fill();
    // 球体
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.08, x, y, r);
    g.addColorStop(0, pal.hi);
    g.addColorStop(0.42, pal.mid);
    g.addColorStop(1, pal.lo);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    ctx.strokeStyle = pal.rim;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // 类型纹饰
    if (type === 'heavy') {
      ctx.strokeStyle = 'rgba(110,50,5,0.38)';
      ctx.lineWidth = Math.max(2, r * 0.15);
      ctx.beginPath(); ctx.arc(x, y, r * 0.66, 0, TAU); ctx.stroke();
      this.drawSparkle4(ctx, x, y, r * 0.5, t * 0.8, 'rgba(255,250,232,0.92)');
    } else if (type === 'burst') {
      for (let i = 0; i < 3; i++) {
        const a = t * 2.2 + i * TAU / 3;
        ctx.fillStyle = 'rgba(255,242,252,0.95)';
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * r * 0.45, y + Math.sin(a) * r * 0.45, r * 0.18, 0, TAU);
        ctx.fill();
      }
    } else if (type === 'star') {
      this.drawSparkle4(ctx, x, y, r * 0.62, t * 1.4, 'rgba(255,255,255,0.92)');
    } else if (type === 'blast') {
      // 爆破星弹：脉动尖刺环 + 明亮核心
      const pulse = 0.5 + 0.5 * Math.sin(t * 9);
      ctx.strokeStyle = 'rgba(255,236,190,' + (0.65 + 0.3 * pulse).toFixed(3) + ')';
      ctx.lineWidth = Math.max(1.6, r * 0.12);
      ctx.lineCap = 'round';
      for (let i = 0; i < 8; i++) {
        const a = t * 1.6 + i * TAU / 8;
        const r0 = r * 0.72, r1 = r * (0.98 + 0.2 * pulse);
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
        ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,250,235,' + (0.7 + 0.3 * pulse).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(x, y, r * 0.3, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(150,30,10,0.5)';
      ctx.lineWidth = Math.max(1.4, r * 0.1);
      ctx.beginPath(); ctx.arc(x, y, r * 0.62, 0, TAU); ctx.stroke();
    } else {
      this.drawSparkle4(ctx, x, y, r * 0.55, t * 2.5, 'rgba(255,255,255,0.85)');
    }
    // 高光
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.ellipse(x - r * 0.36, y - r * 0.42, r * 0.24, r * 0.15, -0.6, 0, TAU);
    ctx.fill();
  },

  // ================= 结构块 =================
  drawBlock(ctx, b, t) {
    t = t || 0;
    ctx.save();
    ctx.translate(b.x, b.y);
    if (b.angle) ctx.rotate(b.angle);
    const w = b.w, h = b.h, x = -w / 2, y = -h / 2;
    const rad = Math.min(6, Math.min(w, h) * 0.24);
    const vertical = h > w;

    if (b.kind === 'plank') {
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, '#f2b97e');
      g.addColorStop(0.5, '#d4914f');
      g.addColorStop(1, '#a9672f');
      ctx.fillStyle = g;
      rr(ctx, x, y, w, h, rad); ctx.fill();
      ctx.strokeStyle = '#5d3517';
      ctx.lineWidth = 2;
      rr(ctx, x, y, w, h, rad); ctx.stroke();
      // 木纹
      ctx.strokeStyle = 'rgba(120,66,26,0.5)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 1; i <= 2; i++) {
        if (!vertical) {
          const yy = y + h * (i / 3);
          ctx.moveTo(x + 5, yy); ctx.lineTo(x + w - 5, yy);
        } else {
          const xx = x + w * (i / 3);
          ctx.moveTo(xx, y + 5); ctx.lineTo(xx, y + h - 5);
        }
      }
      ctx.stroke();
      // 高光边
      ctx.strokeStyle = 'rgba(255,236,205,0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      if (!vertical) { ctx.moveTo(x + rad, y + 2.4); ctx.lineTo(x + w - rad, y + 2.4); }
      else { ctx.moveTo(x + 2.4, y + rad); ctx.lineTo(x + 2.4, y + h - rad); }
      ctx.stroke();
      // 铆钉
      if (Math.max(w, h) > 60) {
        ctx.fillStyle = '#5d3517';
        for (const k of [-0.34, 0, 0.34]) {
          const px = vertical ? 0 : k * w;
          const py = vertical ? k * h : 0;
          ctx.beginPath(); ctx.arc(px, py, 2.2, 0, TAU); ctx.fill();
        }
      }
    } else if (b.kind === 'stone') {
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, '#a6b1db');
      g.addColorStop(0.5, '#7682b3');
      g.addColorStop(1, '#4f5a8c');
      ctx.fillStyle = g;
      rr(ctx, x, y, w, h, rad); ctx.fill();
      ctx.strokeStyle = '#2b3159';
      ctx.lineWidth = 2;
      rr(ctx, x, y, w, h, rad); ctx.stroke();
      // 砖缝
      ctx.strokeStyle = 'rgba(38,44,86,0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (!vertical) {
        ctx.moveTo(x + 2, 0); ctx.lineTo(x + w - 2, 0);
        ctx.moveTo(x + w * 0.3, y + 2); ctx.lineTo(x + w * 0.3, 0);
        ctx.moveTo(x + w * 0.7, 0); ctx.lineTo(x + w * 0.7, y + h - 2);
      } else {
        ctx.moveTo(x, 0); ctx.lineTo(x + w, 0);
        ctx.moveTo(x + 2, y + h * 0.3); ctx.lineTo(0, y + h * 0.3);
        ctx.moveTo(0, y + h * 0.7); ctx.lineTo(x + w - 2, y + h * 0.7);
      }
      ctx.stroke();
      // 斑点
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      for (let i = 0; i < 3; i++) {
        const px = x + 5 + ((b.seed >> (i * 4)) % 89) / 89 * (w - 10);
        const py = y + 5 + ((b.seed >> (i * 4 + 2)) % 83) / 83 * (h - 10);
        ctx.beginPath(); ctx.arc(px, py, 1.3, 0, TAU); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(228,238,255,0.4)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      if (!vertical) { ctx.moveTo(x + rad, y + 2.4); ctx.lineTo(x + w - rad, y + 2.4); }
      else { ctx.moveTo(x + 2.4, y + rad); ctx.lineTo(x + 2.4, y + h - rad); }
      ctx.stroke();
    } else if (b.kind === 'bomb') {
      // 炎晶桶：暗红桶身 + 脉动发光的炎晶核心 + 引信火花
      const pulse = 0.7 + 0.3 * Math.sin(t * 7 + (b.seed % 100) * 0.06);
      const R = Math.max(w, h) * 1.15;
      const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, R);
      halo.addColorStop(0, 'rgba(255,140,60,' + (0.36 * pulse).toFixed(3) + ')');
      halo.addColorStop(1, 'rgba(255,140,60,0)');
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, '#70303f');
      g.addColorStop(0.5, '#4a1c2c');
      g.addColorStop(1, '#2c0f1d');
      ctx.fillStyle = g;
      rr(ctx, x, y, w, h, rad); ctx.fill();
      ctx.strokeStyle = '#ff9a4d';
      ctx.lineWidth = 2;
      rr(ctx, x, y, w, h, rad); ctx.stroke();
      ctx.fillStyle = 'rgba(18,7,16,0.55)';
      rr(ctx, x + 2, y + h * 0.1, w - 4, Math.max(4, h * 0.09), 3); ctx.fill();
      rr(ctx, x + 2, y + h * 0.81, w - 4, Math.max(4, h * 0.09), 3); ctx.fill();
      // 中央炎晶（菱形）
      const cs = Math.min(w, h) * 0.27;
      ctx.save();
      ctx.rotate(Math.PI / 4);
      const eg = ctx.createLinearGradient(-cs, -cs, cs, cs);
      eg.addColorStop(0, '#fff6d8');
      eg.addColorStop(0.45, '#ffb347');
      eg.addColorStop(1, '#ff4b2b');
      ctx.fillStyle = eg;
      rr(ctx, -cs, -cs, cs * 2, cs * 2, cs * 0.32); ctx.fill();
      ctx.strokeStyle = 'rgba(255,240,210,0.85)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = 'rgba(255,250,225,' + (0.45 + 0.55 * pulse).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(0, 0, cs * 0.42, 0, TAU); ctx.fill();
      // 引信火花
      for (let k = 0; k < 3; k++) {
        const a = t * 9 + k * 2.1 + (b.seed % 50) * 0.1;
        const sx = Math.cos(a) * w * 0.24;
        const sy = y - 4 - Math.abs(Math.sin(a * 1.3)) * 7;
        ctx.fillStyle = 'rgba(255,224,130,' + (0.35 + 0.6 * (0.5 + 0.5 * Math.sin(a * 2))).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(sx, sy, 2, 0, TAU); ctx.fill();
      }
    } else {
      // 晶玻片
      rr(ctx, x, y, w, h, rad);
      ctx.fillStyle = 'rgba(120,235,255,0.2)';
      ctx.fill();
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, 'rgba(200,250,255,0.5)');
      g.addColorStop(0.5, 'rgba(120,235,255,0.14)');
      g.addColorStop(1, 'rgba(90,180,255,0.4)');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.save();
      rr(ctx, x, y, w, h, rad); ctx.clip();
      ctx.fillStyle = 'rgba(255,255,255,0.26)';
      ctx.beginPath();
      ctx.moveTo(x + w * 0.2, y); ctx.lineTo(x + w * 0.42, y);
      ctx.lineTo(x + w * 0.1, y + h); ctx.lineTo(x - w * 0.12, y + h);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.moveTo(x + w * 0.6, y); ctx.lineTo(x + w * 0.7, y);
      ctx.lineTo(x + w * 0.38, y + h); ctx.lineTo(x + w * 0.28, y + h);
      ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = '#9df6ff';
      ctx.lineWidth = 2;
      rr(ctx, x, y, w, h, rad); ctx.stroke();
      ctx.strokeStyle = 'rgba(230,253,255,0.55)';
      ctx.lineWidth = 1.3;
      rr(ctx, x + 3, y + 3, w - 6, h - 6, Math.max(1, rad - 2)); ctx.stroke();
    }

    // 裂纹（随损伤加深）
    const dmg = 1 - b.hp / b.maxHp;
    if (dmg > 0.25) this.drawCracks(ctx, b, w, h, dmg);

    // 受击白闪
    if (b.flash > 0) {
      ctx.fillStyle = 'rgba(255,255,255,' + Math.min(0.85, b.flash * 0.8).toFixed(3) + ')';
      rr(ctx, x, y, w, h, rad); ctx.fill();
    }
    ctx.restore();
  },

  drawCracks(ctx, b, w, h, dmg) {
    const count = dmg > 0.7 ? 3 : dmg > 0.45 ? 2 : 1;
    const rng = makeRng((b.seed ^ 0x9e3779b9) >>> 0);
    ctx.strokeStyle = b.kind === 'glass' ? 'rgba(255,255,255,0.85)'
      : b.kind === 'bomb' ? 'rgba(255,245,218,0.9)'
        : 'rgba(22,14,46,0.62)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const edge = i % 2 === 0 ? 1 : -1;
      let px = (rng() - 0.5) * w * 0.7;
      let py = edge * (h / 2 - 1);
      ctx.moveTo(px, py);
      for (let k = 0; k < 3; k++) {
        px += (rng() - 0.5) * w * 0.45;
        py += -edge * h * (0.16 + rng() * 0.18);
        px = Math.max(-w / 2 + 2, Math.min(w / 2 - 2, px));
        ctx.lineTo(px, py);
      }
    }
    ctx.stroke();
  },

  // ================= 幽晶（目标） =================
  targetPoly() {
    return [[0, -1.12], [0.86, -0.58], [0.98, 0.18], [0.46, 1.05], [-0.5, 1.02], [-0.98, 0.12], [-0.84, -0.62]];
  },

  drawTarget(ctx, t, time) {
    const bob = t.awake ? 0 : Math.sin(time * 2.1 + t.phase) * 2.6;
    const cx = t.x, cy = t.y + bob, r = t.r;
    // 光晕
    const gl = ctx.createRadialGradient(cx, cy, r * 0.3, cx, cy, r * 2.3);
    gl.addColorStop(0, 'rgba(255,95,208,0.3)');
    gl.addColorStop(1, 'rgba(255,95,208,0)');
    ctx.fillStyle = gl;
    ctx.beginPath(); ctx.arc(cx, cy, r * 2.3, 0, TAU); ctx.fill();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(t.phase * 0.35 + (t.awake ? 0 : Math.sin(time * 1.3 + t.phase) * 0.06));
    const pts = this.targetPoly();
    const poly = () => {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const X = pts[i][0] * r, Y = pts[i][1] * r;
        if (i === 0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y);
      }
      ctx.closePath();
    };
    poly();
    const g = ctx.createLinearGradient(-r, -r, r, r);
    g.addColorStop(0, '#ffe1f7');
    g.addColorStop(0.4, '#ff6fd4');
    g.addColorStop(1, '#8f2596');
    ctx.fillStyle = g;
    ctx.fill();

    // 切面
    ctx.save();
    ctx.clip();
    const facet = (a, b2, c) => {
      ctx.beginPath();
      ctx.moveTo(pts[a][0] * r, pts[a][1] * r);
      ctx.lineTo(pts[b2][0] * r, pts[b2][1] * r);
      ctx.lineTo(pts[c][0] * r, pts[c][1] * r);
      ctx.closePath();
      ctx.fill();
    };
    ctx.fillStyle = 'rgba(255,255,255,0.34)';
    facet(6, 0, 1);
    ctx.fillStyle = 'rgba(80,10,110,0.28)';
    facet(2, 3, 4);
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    facet(1, 2, 3);
    ctx.fillStyle = 'rgba(110,16,130,0.26)';
    facet(4, 5, 6);
    // 发光晶核
    const pulse = 0.82 + 0.18 * Math.sin(time * 3 + t.phase);
    const core = ctx.createRadialGradient(-r * 0.08, -r * 0.1, 0, -r * 0.08, -r * 0.1, r * 0.56);
    core.addColorStop(0, 'rgba(255,255,255,' + (0.95 * pulse).toFixed(3) + ')');
    core.addColorStop(0.45, 'rgba(255,170,235,0.7)');
    core.addColorStop(1, 'rgba(255,120,220,0)');
    ctx.fillStyle = core;
    ctx.beginPath(); ctx.arc(-r * 0.08, -r * 0.1, r * 0.56, 0, TAU); ctx.fill();
    // 内部裂纹
    const dmg = 1 - t.hp / t.maxHp;
    if (dmg > 0.3) {
      const rng = makeRng((t.id * 2654435761 + 77) >>> 0);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      const n = dmg > 0.6 ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const a = rng() * TAU;
        let px = Math.cos(a) * r * 0.15, py = Math.sin(a) * r * 0.15;
        ctx.moveTo(px, py);
        for (let k = 0; k < 3; k++) {
          const a2 = a + (rng() - 0.5) * 0.9;
          px += Math.cos(a2) * r * 0.28; py += Math.sin(a2) * r * 0.28;
          ctx.lineTo(px, py);
        }
      }
      ctx.stroke();
    }
    ctx.restore();

    // 描边与高光
    poly();
    ctx.strokeStyle = 'rgba(255,232,250,0.9)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.ellipse(-r * 0.36, -r * 0.46, r * 0.14, r * 0.08, -0.6, 0, TAU); ctx.fill();

    // 受击白闪
    if (t.flash > 0) {
      poly();
      ctx.fillStyle = 'rgba(255,255,255,' + Math.min(0.85, t.flash * 0.8).toFixed(3) + ')';
      ctx.fill();
    }
    ctx.restore();

    // 护盾泡：先破盾，再伤晶核
    if (t.maxShield > 0 && t.shield > 0) {
      const ratio = t.shield / t.maxShield;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(time * 0.35 + t.phase);
      const R = r + 11;
      const hex = (rad) => {
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = i * Math.PI / 3;
          const X = Math.cos(a) * rad, Y = Math.sin(a) * rad;
          if (i === 0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y);
        }
        ctx.closePath();
      };
      hex(R);
      const sg = ctx.createLinearGradient(-R, -R, R, R);
      sg.addColorStop(0, 'rgba(170,245,255,' + (0.2 + 0.2 * ratio).toFixed(3) + ')');
      sg.addColorStop(1, 'rgba(150,140,255,' + (0.14 + 0.16 * ratio).toFixed(3) + ')');
      ctx.fillStyle = sg;
      ctx.fill();
      ctx.strokeStyle = 'rgba(170,246,255,' + (0.42 + 0.48 * ratio).toFixed(3) + ')';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      hex(R - 5);
      ctx.strokeStyle = 'rgba(205,250,255,' + (0.18 + 0.3 * ratio).toFixed(3) + ')';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      if (ratio < 0.6) {
        ctx.strokeStyle = 'rgba(235,252,255,' + Math.min(0.95, 0.55 + (0.6 - ratio)).toFixed(3) + ')';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-R * 0.5, -R * 0.35); ctx.lineTo(-R * 0.12, -R * 0.1);
        ctx.lineTo(-R * 0.3, R * 0.25); ctx.lineTo(R * 0.05, R * 0.42);
        ctx.moveTo(R * 0.45, -R * 0.4); ctx.lineTo(R * 0.15, -R * 0.05); ctx.lineTo(R * 0.4, R * 0.2);
        ctx.stroke();
      }
      if (t.flash > 0) {
        hex(R);
        ctx.fillStyle = 'rgba(255,255,255,' + Math.min(0.6, t.flash * 0.6).toFixed(3) + ')';
        ctx.fill();
      }
      ctx.restore();
    }
  },

  // ================= 风带区 =================
  drawWindZones(ctx, winds, t) {
    if (!winds || !winds.length) return;
    for (const w of winds) {
      const mag = Math.hypot(w.ax, w.ay);
      if (mag < 1) continue;
      const dx = w.ax / mag, dy = w.ay / mag;
      const updraft = w.ay < -60;
      const col = updraft ? '255,214,140' : '150,235,255';
      const cx = w.x + w.w / 2, cy = w.y + w.h / 2;
      const half = (w.w * Math.abs(dx) + w.h * Math.abs(dy)) / 2;
      ctx.save();
      const g = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
      g.addColorStop(0, 'rgba(' + col + ',0.015)');
      g.addColorStop(0.55, 'rgba(' + col + ',0.085)');
      g.addColorStop(1, 'rgba(' + col + ',0.025)');
      rr(ctx, w.x, w.y, w.w, w.h, 28);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.setLineDash([10, 10]);
      ctx.lineDashOffset = -t * 26;
      ctx.strokeStyle = 'rgba(' + col + ',0.3)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([]);
      // 沿风向流动的风线 + 箭头
      const rng = makeRng((w.x * 131 + w.y * 17 + w.w * 7 + w.h) >>> 0);
      const n = Math.max(9, Math.floor((w.w * w.h) / 8500));
      const travel = w.w * Math.abs(dx) + w.h * Math.abs(dy);
      ctx.lineCap = 'round';
      for (let i = 0; i < n; i++) {
        const sx = w.x + w.w * rng();
        const sy = w.y + w.h * rng();
        const ph = rng(), spd = 0.22 + rng() * 0.3, len = 24 + rng() * 30;
        const p = (t * spd + ph) % 1;
        const off = (p - 0.5) * travel;
        const x = sx + dx * off, y = sy + dy * off;
        if (x < w.x + 4 || x > w.x + w.w - 4 || y < w.y + 4 || y > w.y + w.h - 4) continue;
        const a = Math.sin(p * Math.PI) * 0.62;
        ctx.strokeStyle = 'rgba(' + col + ',' + a.toFixed(3) + ')';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + dx * len, y + dy * len);
        ctx.stroke();
        const tx = x + dx * len, ty = y + dy * len;
        ctx.beginPath();
        ctx.moveTo(tx - dx * 9 - dy * 6, ty - dy * 9 + dx * 6);
        ctx.lineTo(tx, ty);
        ctx.lineTo(tx - dx * 9 + dy * 6, ty - dy * 9 - dx * 6);
        ctx.stroke();
      }
      ctx.restore();
    }
  },

  /** 装饰/卡片用的小幽晶 */
  drawMiniCrystal(ctx, x, y, s, time, hue) {
    const gl = ctx.createRadialGradient(x, y, s * 0.3, x, y, s * 2.1);
    gl.addColorStop(0, hue ? 'rgba(125,243,255,0.3)' : 'rgba(255,95,208,0.3)');
    gl.addColorStop(1, hue ? 'rgba(125,243,255,0)' : 'rgba(255,95,208,0)');
    ctx.fillStyle = gl;
    ctx.beginPath(); ctx.arc(x, y, s * 2.1, 0, TAU); ctx.fill();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.sin(time * 1.2 + x * 0.05) * 0.12);
    const pts = this.targetPoly();
    const poly = () => {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const X = pts[i][0] * s, Y = pts[i][1] * s;
        if (i === 0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y);
      }
      ctx.closePath();
    };
    poly();
    const g = ctx.createLinearGradient(-s, -s, s, s);
    if (hue) { g.addColorStop(0, '#e0fdff'); g.addColorStop(0.4, '#6ee9ff'); g.addColorStop(1, '#1977b8'); }
    else { g.addColorStop(0, '#ffe1f7'); g.addColorStop(0.4, '#ff6fd4'); g.addColorStop(1, '#8f2596'); }
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,236,252,0.85)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath(); ctx.arc(-s * 0.15, -s * 0.2, s * 0.26, 0, TAU); ctx.fill();
    ctx.restore();
  },

  // ================= 巨岩 =================
  drawRock(ctx, r) {
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.fillStyle = 'rgba(5,3,20,0.4)';
    ctx.beginPath(); ctx.ellipse(0, r.r * 0.98, r.r * 0.96, r.r * 0.15, 0, 0, TAU); ctx.fill();
    const g = ctx.createRadialGradient(-r.r * 0.35, -r.r * 0.4, r.r * 0.1, 0, 0, r.r);
    g.addColorStop(0, '#857eb4');
    g.addColorStop(0.55, '#544e80');
    g.addColorStop(1, '#2f2a58');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, r.r, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#1b1740';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.save();
    ctx.beginPath(); ctx.arc(0, 0, r.r - 2, 0, TAU); ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.beginPath();
    ctx.moveTo(-r.r, -r.r * 0.2); ctx.lineTo(-r.r * 0.2, -r.r);
    ctx.lineTo(r.r * 0.1, -r.r * 0.1); ctx.lineTo(-r.r * 0.4, r.r * 0.2);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath();
    ctx.moveTo(r.r, r.r * 0.2); ctx.lineTo(r.r * 0.3, r.r);
    ctx.lineTo(0, r.r * 0.2); ctx.lineTo(r.r * 0.3, -r.r * 0.1);
    ctx.closePath(); ctx.fill();
    // 发光矿脉
    ctx.strokeStyle = 'rgba(125,243,255,0.42)';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r.r * 0.52, -r.r * 0.08);
    ctx.lineTo(-r.r * 0.14, r.r * 0.1);
    ctx.lineTo(r.r * 0.06, -r.r * 0.12);
    ctx.lineTo(r.r * 0.44, r.r * 0.06);
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = 'rgba(200,205,255,0.32)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, r.r - 5, -2.5, -1.1); ctx.stroke();
    ctx.restore();
  },

  // ================= 评分星 =================
  drawStar(ctx, cx, cy, R, fill, rot) {
    ctx.save();
    ctx.translate(cx, cy);
    if (rot) ctx.rotate(rot);
    star5Path(ctx, 0, 0, R, R * 0.46, 0);
    ctx.fillStyle = 'rgba(12,8,36,0.55)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2;
    ctx.stroke();
    if (fill > 0) {
      ctx.save();
      ctx.globalAlpha = clamp01(fill);
      const g = ctx.createLinearGradient(0, -R, 0, R);
      g.addColorStop(0, '#fff3bf');
      g.addColorStop(0.5, '#ffd166');
      g.addColorStop(1, '#f79e2c');
      ctx.fillStyle = g;
      star5Path(ctx, 0, 0, R, R * 0.46, 0);
      ctx.fill();
      ctx.strokeStyle = '#b8721a';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.ellipse(-R * 0.2, -R * 0.3, R * 0.16, R * 0.09, -0.6, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  },

  // ================= 特效（粒子 / 飘字 / 拖尾） =================
  drawEffects(ctx, fx) {
    // 拖尾
    for (const tr of fx.trails) {
      const a = clamp01(tr.life / tr.maxLife);
      ctx.fillStyle = 'rgba(' + tr.glow + ',' + (a * 0.42).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, tr.r * (0.35 + 0.65 * a), 0, TAU);
      ctx.fill();
    }
    // 粒子
    for (const p of fx.particles) {
      const a = clamp01(p.life / p.maxLife);
      if (p.shape === 'ring') {
        const k = 1 - a;
        ctx.strokeStyle = 'rgba(' + p.rgb + ',' + (a * 0.85).toFixed(3) + ')';
        ctx.lineWidth = p.size * (0.35 + 0.65 * a);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 + k * 3.4), 0, TAU);
        ctx.stroke();
      } else if (p.shape === 'spark') {
        ctx.strokeStyle = 'rgba(' + p.rgb + ',' + a.toFixed(3) + ')';
        ctx.lineWidth = p.size;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.045, p.y - p.vy * 0.045);
        ctx.stroke();
      } else if (p.shape === 'shard') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = 'rgba(' + p.rgb + ',' + a.toFixed(3) + ')';
        ctx.beginPath();
        ctx.moveTo(0, -p.size);
        ctx.lineTo(p.size * 0.82, p.size * 0.7);
        ctx.lineTo(-p.size * 0.72, p.size * 0.58);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else if (p.shape === 'quad') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = 'rgba(' + p.rgb + ',' + a.toFixed(3) + ')';
        ctx.fillRect(-p.size * 0.45, -p.size * 0.8, p.size * 0.9, p.size * 1.6);
        ctx.restore();
      } else if (p.shape === 'star5') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = 'rgba(' + p.rgb + ',' + a.toFixed(3) + ')';
        star5Path(ctx, 0, 0, p.size, p.size * 0.46, 0);
        ctx.fill();
        ctx.restore();
      } else {
        ctx.fillStyle = 'rgba(' + p.rgb + ',' + (a * (p.a0 || 1)).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (p.grow ? (1 + (1 - a) * p.grow) : 1), 0, TAU);
        ctx.fill();
      }
    }
    // 飘字
    for (const pop of fx.popups) {
      const k = 1 - pop.life / pop.maxLife;
      const a = clamp01(pop.life / (pop.maxLife * 0.4));
      const yy = pop.y - k * 48;
      const sc = 0.7 + 0.3 * Math.min(1, k * 6);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(pop.x, yy);
      ctx.scale(sc, sc);
      strokeText(ctx, pop.text, 0, 0, {
        weight: 800, size: pop.size || 26, align: 'center', baseline: 'middle',
        color: pop.color || '#ffe9a8', stroke: 'rgba(10,7,30,0.8)', strokeWidth: 5,
      });
      ctx.restore();
    }
  },
};
