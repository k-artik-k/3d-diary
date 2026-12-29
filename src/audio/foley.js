// Pure procedural Web Audio foley — strictly ambient & diegetic, NO voice/narration.
// Includes room draft, leather creak, cascading paper snaps, quill ticks, candle crackle & ink rise whisper.

class FoleyEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.roomGain = null;
    this.muted = false;
    this.initialized = false;
    this.lastScratchAt = 0;
    this.lastCrackleAt = 0;
  }

  unlock() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.78;
    this.master.connect(this.ctx.destination);

    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * 3.5);
    this.noiseBuffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.032 * white) / 1.032;
      data[i] = last * 2.9;
    }

    const roomSrc = this.ctx.createBufferSource();
    roomSrc.buffer = this.noiseBuffer;
    roomSrc.loop = true;

    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 175;

    this.roomGain = this.ctx.createGain();
    this.roomGain.gain.value = 0.055;

    roomSrc.connect(lowpass);
    lowpass.connect(this.roomGain);
    this.roomGain.connect(this.master);
    roomSrc.start();

    this.initialized = true;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.78, this.ctx.currentTime, 0.06);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  playCandleCrackle() {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const nowMs = performance.now();
    if (nowMs - this.lastCrackleAt < 900) return;
    this.lastCrackleAt = nowMs;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.Q.value = 5.5;
    hp.frequency.value = 3400 + Math.random() * 2200;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.022 + Math.random() * 0.016, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);

    src.connect(hp);
    hp.connect(g);
    g.connect(this.master);
    src.start(now, Math.random() * 2.8, 0.035);
  }

  playLeatherCreak(isOpen = true) {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 3.2;
    bp.frequency.setValueAtTime(isOpen ? 200 : 310, now);
    bp.frequency.exponentialRampToValueAtTime(isOpen ? 450 : 140, now + 0.44);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.11);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    src.start(now, Math.random() * 1.5, 0.65);

    if (!isOpen) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(88, now + 0.42);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.64);
      const tg = this.ctx.createGain();
      tg.gain.setValueAtTime(0.0001, now + 0.41);
      tg.gain.linearRampToValueAtTime(0.22, now + 0.43);
      tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.68);
      osc.connect(tg);
      tg.connect(this.master);
      osc.start(now + 0.41);
      osc.stop(now + 0.7);
    }
  }

  playPageSheetFlip(intensity = 1.0, isFinal = false) {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const jitter = 0.86 + Math.random() * 0.28;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.45;
    bp.frequency.setValueAtTime(680 * jitter, now);
    bp.frequency.exponentialRampToValueAtTime(2450 * jitter, now + 0.085);
    bp.frequency.exponentialRampToValueAtTime(520 * jitter, now + 0.24);

    const g = this.ctx.createGain();
    const peak = Math.min(0.26, 0.14 * intensity);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.055);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.27);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    src.start(now, Math.random() * 2.2, 0.3);

    const snap = this.ctx.createBufferSource();
    snap.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2600 * jitter, now + 0.04);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.0001, now + 0.04);
    sg.gain.linearRampToValueAtTime(0.065 * intensity, now + 0.062);
    sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    snap.connect(hp);
    hp.connect(sg);
    sg.connect(this.master);
    snap.start(now + 0.04, Math.random() * 2.6, 0.09);

    if (isFinal) {
      const thud = this.ctx.createOscillator();
      thud.type = 'triangle';
      thud.frequency.setValueAtTime(115, now + 0.16);
      thud.frequency.exponentialRampToValueAtTime(48, now + 0.28);
      const tg = this.ctx.createGain();
      tg.gain.setValueAtTime(0.0001, now + 0.155);
      tg.gain.linearRampToValueAtTime(0.11 * intensity, now + 0.172);
      tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.31);
      thud.connect(tg);
      tg.connect(this.master);
      thud.start(now + 0.155);
      thud.stop(now + 0.33);
    }
  }

  playQuillScratch(soft = false) {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const nowMs = performance.now();
    if (nowMs - this.lastScratchAt < 40) return;
    this.lastScratchAt = nowMs;

    const now = this.ctx.currentTime;
    const dur = 0.03 + Math.random() * 0.026;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2.9 + Math.random() * 1.8;
    bp.frequency.setValueAtTime(2150 + Math.random() * 1600, now);
    bp.frequency.linearRampToValueAtTime(1550 + Math.random() * 1200, now + dur);

    const g = this.ctx.createGain();
    const peak = soft ? 0.03 : 0.052;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.007);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    src.start(now, Math.random() * 2.5, dur + 0.02);
  }

  playInkDip() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(510, now);
    osc.frequency.exponentialRampToValueAtTime(195, now + 0.095);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.048, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);

    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  playFadeWhisper() {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.Q.value = 1.9;
    lp.frequency.setValueAtTime(420, now);
    lp.frequency.exponentialRampToValueAtTime(155, now + 2.0);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.055, now + 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);

    src.connect(lp);
    lp.connect(g);
    g.connect(this.master);
    src.start(now, Math.random(), 2.3);
  }

  playInkRiseWhisper() {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2.6;
    bp.frequency.setValueAtTime(280, now);
    bp.frequency.exponentialRampToValueAtTime(920, now + 1.4);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.036, now + 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.6);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    src.start(now, Math.random(), 1.7);
  }
}

export const foley = new FoleyEngine();
