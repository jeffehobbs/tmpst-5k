// audio.js — procedural breakbeat-hardcore soundtrack + SFX via WebAudio.
// No audio assets: everything is synthesized. The kick clock drives the
// audio-reactive visuals through getPulse().

const MINOR = [0, 2, 3, 5, 7, 8, 10, 12];

// 16-step patterns. Values: semitone offset from root, null = rest.
// acc marks accents (brighter filter, louder).
const BASS_PATTERNS = [
  { n: [0, null, 0, 12, null, 0, null, 7, 0, null, 3, null, 5, null, 7, 10], acc: [1,0,0,1,0,0,1,0,1,0,0,1,0,0,1,0] },
  { n: [0, 0, null, 0, 12, null, 0, null, 0, 0, null, 3, 5, null, 7, null], acc: [1,0,1,0,1,0,0,1,1,0,1,0,1,0,1,0] },
  { n: [0, null, 12, null, 0, null, 10, null, 0, null, 7, null, 5, null, 3, null], acc: [1,0,1,0,1,0,1,0,1,0,1,0,1,0,1,0] },
  { n: [0, null, null, 12, null, 7, null, 0, 3, null, null, 5, null, 10, null, 12], acc: [1,0,0,1,0,1,0,1,1,0,0,1,0,1,0,1] },
];

const CHORDS = [
  [0, 3, 7, 12],   // minor
  [-2, 2, 5, 9],   // major-ish shift
  [5, 8, 12, 17],  // fourth
  [3, 7, 10, 15],  // seventh color
];

const ARP_NOTES = [12, 15, 19, 22, 24, 22, 19, 15];

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.started = false;
    this.muted = false;
    this.wave = 1;
    this.bpm = 168;
    this.step = 0;
    this.nextStepTime = 0;
    this.timer = null;
    this.lastKick = -10;
    this.patternIdx = 0;
    this.rootOffset = 0;
  }

  // Must be called from a user gesture.
  start() {
    if (this.started) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const c = this.ctx;

    this.comp = c.createDynamicsCompressor();
    this.comp.threshold.value = -14;
    this.comp.knee.value = 8;
    this.comp.ratio.value = 5;
    this.comp.attack.value = 0.003;
    this.comp.release.value = 0.18;
    this.master = c.createGain();
    this.master.gain.value = 0.85;
    this.master.connect(this.comp);
    this.comp.connect(c.destination);

    this.musicBus = c.createGain();
    this.musicBus.gain.value = 0.5;
    this.musicBus.connect(this.master);
    this.sfxBus = c.createGain();
    this.sfxBus.gain.value = 0.9;
    this.sfxBus.connect(this.master);

    // dotted-eighth delay for arps/stabs — the rave echo.
    this.delay = c.createDelay(1.5);
    this.delay.delayTime.value = (60 / this.bpm) * 0.75;
    this.delayFb = c.createGain();
    this.delayFb.gain.value = 0.36;
    this.delayFilter = c.createBiquadFilter();
    this.delayFilter.type = 'lowpass';
    this.delayFilter.frequency.value = 2600;
    this.delay.connect(this.delayFilter);
    this.delayFilter.connect(this.delayFb);
    this.delayFb.connect(this.delay);
    this.delaySend = c.createGain();
    this.delaySend.gain.value = 0.5;
    this.delaySend.connect(this.delay);
    this.delayFilter.connect(this.musicBus);

    // white noise buffer
    const nb = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = nb;

    this.started = true;
    this.nextStepTime = c.currentTime + 0.1;
    this.timer = setInterval(() => this._schedule(), 25);
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.05);
  }

  setWave(n) {
    this.wave = n;
    this.patternIdx = (n - 1) % BASS_PATTERNS.length;
    this.rootOffset = [0, 0, 3, -2, 5, 7][(n - 1) % 6];
    this.bpm = Math.min(178, 166 + n * 2);
    if (this.delay) this.delay.delayTime.setTargetAtTime((60 / this.bpm) * 0.75, this.ctx.currentTime, 0.2);
  }

  // 0..1 kick envelope for visuals.
  getPulse() {
    if (!this.started) return 0;
    const dt = this.ctx.currentTime - this.lastKick;
    if (dt < 0 || dt > 1) return 0;
    return Math.exp(-dt * 6.5);
  }

  _freq(semis) {
    return 55 * Math.pow(2, (this.rootOffset + semis) / 12);
  }

  _schedule() {
    const c = this.ctx;
    if (!c) return;
    const stepDur = 60 / this.bpm / 4;
    while (this.nextStepTime < c.currentTime + 0.14) {
      this._playStep(this.step, this.nextStepTime, stepDur);
      this.nextStepTime += stepDur;
      this.step = (this.step + 1) % 64; // 4 bars of 16
    }
  }

  _playStep(step, t, stepDur) {
    const s16 = step % 16;
    const bar = Math.floor(step / 16);
    const pat = BASS_PATTERNS[this.patternIdx];

    // kick — four on the floor
    if (s16 % 4 === 0 || (s16 === 14 && bar % 2 === 1)) {
      this._kick(t);
      this.lastKick = Math.max(this.lastKick, t);
    }
    // clap on 2 & 4
    if (s16 === 4 || s16 === 12) this._clap(t);
    // hats
    if (s16 % 2 === 0) this._hat(t, false, s16 % 4 === 2 ? 0.22 : 0.13);
    if (s16 === 14 && bar % 2 === 1) this._hat(t, true, 0.16);
    // acid bass
    const note = pat.n[s16];
    if (note !== null && note !== undefined) {
      this._bass(t, note + (bar === 3 && s16 > 11 ? 12 : 0), pat.acc[s16], stepDur);
    }
    // stab chords every 2 bars
    if (s16 === 6 && bar % 2 === 0) this._stab(t, CHORDS[bar % CHORDS.length], stepDur);
    if (s16 === 10 && bar % 4 === 3) this._stab(t, CHORDS[(bar + 1) % CHORDS.length], stepDur);
    // sparkle arp in later waves
    if (this.wave >= 3 && s16 % 2 === 1) {
      const an = ARP_NOTES[(step >> 1) % ARP_NOTES.length];
      this._arp(t, an + (bar % 2) * 12);
    }
  }

  // ---- voices -------------------------------------------------------------
  _env(g, t, peak, dur) {
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  }

  _kick(t) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(165, t);
    o.frequency.exponentialRampToValueAtTime(43, t + 0.11);
    const g = c.createGain();
    this._env(g, t, 1.0, 0.3);
    o.connect(g); g.connect(this.musicBus);
    o.start(t); o.stop(t + 0.32);
    // click
    const n = c.createBufferSource(); n.buffer = this.noiseBuf;
    const nf = c.createBiquadFilter(); nf.type = 'highpass'; nf.frequency.value = 1200;
    const ng = c.createGain(); this._env(ng, t, 0.25, 0.02);
    n.connect(nf); nf.connect(ng); ng.connect(this.musicBus);
    n.start(t); n.stop(t + 0.03);
  }

  _clap(t) {
    const c = this.ctx;
    for (let i = 0; i < 3; i++) {
      const n = c.createBufferSource(); n.buffer = this.noiseBuf;
      n.playbackRate.value = 0.9 + Math.random() * 0.2;
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1600; f.Q.value = 1.2;
      const g = c.createGain();
      const tt = t + i * 0.013;
      this._env(g, tt, i === 2 ? 0.5 : 0.22, i === 2 ? 0.22 : 0.03);
      n.connect(f); f.connect(g); g.connect(this.musicBus);
      n.start(tt); n.stop(tt + 0.25);
    }
  }

  _hat(t, open, vol) {
    const c = this.ctx;
    const n = c.createBufferSource(); n.buffer = this.noiseBuf;
    n.playbackRate.value = 1.4;
    const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7600;
    const g = c.createGain();
    this._env(g, t, vol, open ? 0.14 : 0.035);
    n.connect(f); f.connect(g); g.connect(this.musicBus);
    n.start(t); n.stop(t + (open ? 0.16 : 0.05));
  }

  _bass(t, semis, acc, stepDur) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = this._freq(semis);
    const f = c.createBiquadFilter();
    f.type = 'lowpass'; f.Q.value = 13;
    const peak = acc ? 900 + Math.min(12, this.wave) * 160 : 480;
    f.frequency.setValueAtTime(peak, t);
    f.frequency.exponentialRampToValueAtTime(130, t + stepDur * 1.6);
    const g = c.createGain();
    this._env(g, t, acc ? 0.42 : 0.3, stepDur * 1.8);
    o.connect(f); f.connect(g); g.connect(this.musicBus);
    o.start(t); o.stop(t + stepDur * 2);
  }

  _stab(t, chord, stepDur) {
    const c = this.ctx;
    const f = c.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 2400; f.Q.value = 2;
    const g = c.createGain();
    this._env(g, t, 0.14, stepDur * 3);
    f.connect(g); g.connect(this.musicBus); g.connect(this.delaySend);
    for (const semis of chord) {
      for (const det of [-7, 7]) {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = this._freq(semis) * 2;
        o.detune.value = det;
        o.connect(f);
        o.start(t); o.stop(t + stepDur * 3.2);
      }
    }
  }

  _arp(t, semis) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = 'square';
    o.frequency.value = this._freq(semis) * 4;
    const g = c.createGain();
    this._env(g, t, 0.05, 0.09);
    o.connect(g); g.connect(this.musicBus); g.connect(this.delaySend);
    o.start(t); o.stop(t + 0.1);
  }

  // ---- SFX ----------------------------------------------------------------
  laser() {
    if (!this.started || this.muted) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(920 + Math.random() * 160, t);
    o.frequency.exponentialRampToValueAtTime(190, t + 0.09);
    const g = c.createGain();
    this._env(g, t, 0.16, 0.1);
    o.connect(g); g.connect(this.sfxBus);
    o.start(t); o.stop(t + 0.12);
  }

  enemyShoot() {
    if (!this.started || this.muted) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(340, t);
    o.frequency.exponentialRampToValueAtTime(85, t + 0.16);
    const g = c.createGain();
    this._env(g, t, 0.1, 0.18);
    o.connect(g); g.connect(this.sfxBus);
    o.start(t); o.stop(t + 0.2);
  }

  explode(size = 1) {
    if (!this.started || this.muted) return;
    const c = this.ctx, t = c.currentTime;
    const n = c.createBufferSource(); n.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(3200 * size, t);
    f.frequency.exponentialRampToValueAtTime(90, t + 0.35 * size);
    const g = c.createGain();
    this._env(g, t, 0.4 * Math.min(1.4, size), 0.4 * size);
    n.connect(f); f.connect(g); g.connect(this.sfxBus);
    n.start(t); n.stop(t + 0.5 * size);
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(32, t + 0.3);
    const og = c.createGain();
    this._env(og, t, 0.5 * size, 0.32);
    o.connect(og); og.connect(this.sfxBus);
    o.start(t); o.stop(t + 0.35);
  }

  playerDeath() {
    if (!this.started || this.muted) return;
    this.explode(1.5);
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(600, t);
    o.frequency.exponentialRampToValueAtTime(50, t + 0.8);
    const g = c.createGain();
    this._env(g, t, 0.3, 0.85);
    o.connect(g); g.connect(this.sfxBus);
    o.start(t); o.stop(t + 0.9);
  }

  zap() {
    if (!this.started || this.muted) return;
    const c = this.ctx, t = c.currentTime;
    const n = c.createBufferSource(); n.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(200, t);
    f.frequency.exponentialRampToValueAtTime(6000, t + 0.25);
    f.frequency.exponentialRampToValueAtTime(120, t + 0.9);
    const g = c.createGain();
    this._env(g, t, 0.7, 0.95);
    n.connect(f); f.connect(g); g.connect(this.sfxBus);
    n.start(t); n.stop(t + 1);
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(200, t);
    o.frequency.exponentialRampToValueAtTime(28, t + 0.7);
    const og = c.createGain();
    this._env(og, t, 0.8, 0.75);
    o.connect(og); og.connect(this.sfxBus);
    o.start(t); o.stop(t + 0.8);
  }

  powerup() {
    if (!this.started || this.muted) return;
    const c = this.ctx, t = c.currentTime;
    [0, 4, 7, 12].forEach((s, i) => {
      const o = c.createOscillator();
      o.type = 'square';
      o.frequency.value = this._freq(s + 12) * 2;
      const g = c.createGain();
      const tt = t + i * 0.06;
      this._env(g, tt, 0.14, 0.14);
      o.connect(g); g.connect(this.sfxBus);
      o.start(tt); o.stop(tt + 0.16);
    });
  }

  warp() {
    if (!this.started || this.muted) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(180, t);
    o.frequency.exponentialRampToValueAtTime(2400, t + 0.55);
    const g = c.createGain();
    this._env(g, t, 0.22, 0.6);
    o.connect(g); g.connect(this.sfxBus);
    o.start(t); o.stop(t + 0.65);
  }

  extraLife() {
    if (!this.started || this.muted) return;
    const c = this.ctx, t = c.currentTime;
    [0, 5, 9, 12, 17].forEach((s, i) => {
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.value = this._freq(s + 24) * 2;
      const g = c.createGain();
      const tt = t + i * 0.09;
      this._env(g, tt, 0.2, 0.3);
      o.connect(g); g.connect(this.sfxBus);
      o.start(tt); o.stop(tt + 0.32);
    });
  }
}