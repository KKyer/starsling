/* ============================================================
 * 星弹弓 · 碎晶谷 — WebAudio 现场合成音效（零外部音频资源）
 * 首次鼠标按下时解锁音频上下文；任何失败都静默降级。
 * ============================================================ */
'use strict';

class SFX {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    this.enabled = true;
  }

  /** 必须在用户手势（mousedown）中调用 */
  unlock() {
    if (!this.enabled) return;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? 0.5 : 0;
      this.master.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 0.6);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    } catch (e) {
      this.ctx = null;
    }
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (this.master && this.ctx) {
      try { this.master.gain.setTargetAtTime(this.enabled ? 0.5 : 0, this.ctx.currentTime, 0.02); } catch (e) { /* ignore */ }
    }
  }

  // ---------- 基础合成器 ----------
  tone(o) {
    const c = this.ctx;
    if (!c) return;
    try {
      const t0 = c.currentTime + (o.delay || 0);
      const dur = o.dur || 0.15;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(Math.max(20, o.freq), t0);
      if (o.endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.endFreq), t0 + dur);
      const vol = Math.max(0.0001, o.vol || 0.2);
      const atk = o.attack || 0.006;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + atk);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g); g.connect(this.master);
      osc.start(t0); osc.stop(t0 + dur + 0.03);
    } catch (e) { /* ignore */ }
  }

  noise(o) {
    const c = this.ctx;
    if (!c || !this.noiseBuf) return;
    try {
      const t0 = c.currentTime + (o.delay || 0);
      const dur = o.dur || 0.15;
      const src = c.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const filt = c.createBiquadFilter();
      filt.type = o.filter || 'bandpass';
      filt.frequency.setValueAtTime(Math.max(30, o.freq || 1000), t0);
      if (o.freqEnd) filt.frequency.exponentialRampToValueAtTime(Math.max(30, o.freqEnd), t0 + dur);
      filt.Q.value = o.q || 0.8;
      const g = c.createGain();
      const vol = Math.max(0.0001, o.vol || 0.2);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filt); filt.connect(g); g.connect(this.master);
      src.start(t0, Math.random() * 0.3); src.stop(t0 + dur + 0.03);
    } catch (e) { /* ignore */ }
  }

  /** 播放具名音效；volume 是可选的整体缩放 */
  play(name, volume) {
    if (!this.enabled || !this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    const v = volume === undefined ? 1 : Math.max(0, Math.min(1.5, volume));
    if (v <= 0.02) return;
    switch (name) {
      case 'click':
        this.tone({ freq: 700, endFreq: 940, dur: 0.07, type: 'sine', vol: 0.16 * v });
        break;
      case 'deny':
        this.tone({ freq: 150, endFreq: 110, dur: 0.14, type: 'square', vol: 0.07 * v });
        break;
      case 'launch':
        this.noise({ dur: 0.2, vol: 0.2 * v, filter: 'bandpass', freq: 1100, freqEnd: 320, q: 1.2 });
        this.tone({ freq: 230, endFreq: 90, dur: 0.2, type: 'triangle', vol: 0.22 * v });
        break;
      case 'thud':
        this.tone({ freq: 150, endFreq: 55, dur: 0.14, type: 'sine', vol: 0.34 * v });
        this.noise({ dur: 0.08, vol: 0.14 * v, filter: 'lowpass', freq: 420 });
        break;
      case 'tap':
        this.tone({ freq: 260, endFreq: 170, dur: 0.05, type: 'triangle', vol: 0.1 * v });
        break;
      case 'bounce':
        this.tone({ freq: 320, endFreq: 190, dur: 0.07, type: 'sine', vol: 0.14 * v });
        break;
      case 'rock':
        this.tone({ freq: 120, endFreq: 50, dur: 0.16, type: 'sine', vol: 0.36 * v });
        this.noise({ dur: 0.1, vol: 0.18 * v, filter: 'bandpass', freq: 700, q: 1.5 });
        break;
      case 'glass':
        this.noise({ dur: 0.24, vol: 0.24 * v, filter: 'highpass', freq: 2600 });
        this.tone({ freq: 1900, endFreq: 1700, dur: 0.09, type: 'triangle', vol: 0.1 * v });
        this.tone({ freq: 2650, endFreq: 2500, dur: 0.12, type: 'triangle', vol: 0.09 * v, delay: 0.03 });
        this.tone({ freq: 3300, endFreq: 3100, dur: 0.14, type: 'sine', vol: 0.07 * v, delay: 0.06 });
        break;
      case 'wood':
        this.noise({ dur: 0.16, vol: 0.3 * v, filter: 'bandpass', freq: 760, freqEnd: 420, q: 0.9 });
        this.tone({ freq: 200, endFreq: 95, dur: 0.12, type: 'triangle', vol: 0.2 * v });
        break;
      case 'stone':
        this.noise({ dur: 0.24, vol: 0.32 * v, filter: 'lowpass', freq: 520, freqEnd: 240 });
        this.tone({ freq: 95, endFreq: 45, dur: 0.2, type: 'sine', vol: 0.38 * v });
        break;
      case 'crystalHit':
        this.tone({ freq: 880, endFreq: 700, dur: 0.1, type: 'sine', vol: 0.18 * v });
        this.tone({ freq: 1320, endFreq: 1200, dur: 0.07, type: 'triangle', vol: 0.08 * v });
        break;
      case 'crystalBreak':
        [880, 1174.7, 1568, 2093].forEach((f, i) => {
          this.tone({ freq: f, endFreq: f * 1.02, dur: 0.16, type: i % 2 ? 'triangle' : 'sine', vol: 0.2 * v, delay: i * 0.05 });
        });
        this.noise({ dur: 0.22, vol: 0.14 * v, filter: 'highpass', freq: 4200 });
        break;
      case 'split':
        this.tone({ freq: 420, endFreq: 1300, dur: 0.12, type: 'triangle', vol: 0.16 * v });
        this.noise({ dur: 0.1, vol: 0.12 * v, filter: 'bandpass', freq: 1800, q: 1.2 });
        break;
      case 'star':
        this.tone({ freq: 1318.5, dur: 0.16, type: 'triangle', vol: 0.2 * v });
        this.tone({ freq: 1975.5, dur: 0.12, type: 'sine', vol: 0.1 * v, delay: 0.02 });
        break;
      case 'win':
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
          this.tone({ freq: f, dur: 0.3, type: 'triangle', vol: 0.2 * v, delay: i * 0.11 });
          this.tone({ freq: f / 2, dur: 0.3, type: 'sine', vol: 0.1 * v, delay: i * 0.11 });
        });
        break;
      case 'fail':
        [392, 329.6, 261.6].forEach((f, i) => {
          this.tone({ freq: f, endFreq: f * 0.96, dur: 0.24, type: 'triangle', vol: 0.18 * v, delay: i * 0.17 });
        });
        break;
      case 'boom':
        this.tone({ freq: 130, endFreq: 32, dur: 0.5, type: 'sine', vol: 0.5 * v });
        this.noise({ dur: 0.5, vol: 0.45 * v, filter: 'lowpass', freq: 900, freqEnd: 120 });
        this.noise({ dur: 0.18, vol: 0.2 * v, filter: 'bandpass', freq: 2200, freqEnd: 400 });
        break;
      case 'detonate':
        this.tone({ freq: 1400, endFreq: 600, dur: 0.04, type: 'square', vol: 0.12 * v });
        this.noise({ dur: 0.05, vol: 0.15 * v, filter: 'highpass', freq: 3000 });
        this.tone({ freq: 120, endFreq: 40, dur: 0.35, type: 'sine', vol: 0.4 * v, delay: 0.02 });
        this.noise({ dur: 0.35, vol: 0.3 * v, filter: 'lowpass', freq: 700, freqEnd: 150, delay: 0.02 });
        break;
      case 'shieldHit':
        this.tone({ freq: 980, endFreq: 900, dur: 0.09, type: 'sine', vol: 0.18 * v });
        this.tone({ freq: 1470, dur: 0.07, type: 'triangle', vol: 0.09 * v });
        this.noise({ dur: 0.06, vol: 0.1 * v, filter: 'bandpass', freq: 2600, q: 3 });
        break;
      case 'shieldBreak':
        this.noise({ dur: 0.26, vol: 0.28 * v, filter: 'highpass', freq: 3200 });
        [1320, 1760, 2340, 2960].forEach((f, i) => {
          this.tone({ freq: f, dur: 0.12, type: i % 2 ? 'sine' : 'triangle', vol: 0.12 * v, delay: i * 0.03 });
        });
        this.tone({ freq: 320, endFreq: 140, dur: 0.1, type: 'sine', vol: 0.2 * v });
        break;
      case 'combo':
        this.tone({ freq: 880, endFreq: 1100, dur: 0.07, type: 'triangle', vol: 0.18 * v });
        this.tone({ freq: 1320, endFreq: 1560, dur: 0.09, type: 'triangle', vol: 0.18 * v, delay: 0.06 });
        this.noise({ dur: 0.06, vol: 0.08 * v, filter: 'highpass', freq: 5000 });
        break;
      default:
        break;
    }
  }
}
