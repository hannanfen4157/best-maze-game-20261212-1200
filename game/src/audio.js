// audio.js — a tiny synthesized soundscape, no audio files.
//
// Everything is WebAudio oscillators and filtered noise, created lazily on
// the first key press or click (browsers refuse sound before a gesture, and
// the screenshot scenes stay silent).  A soft two-note drone underpins the
// descent; footsteps, pickups, the gate and the win fanfare are short
// envelopes on top.  M toggles mute.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.master = null;
    this.droneNodes = null;
    this.lastStepAt = 0;
  }

  ensure() {
    if (this.ctx || typeof window === 'undefined') return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(this.ctx.destination);
    this.startDrone();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.5;
  }

  startDrone() {
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0.035;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;
    const a = ctx.createOscillator(); a.type = 'sine'; a.frequency.value = 73.42; // D2
    const b = ctx.createOscillator(); b.type = 'sine'; b.frequency.value = 110.0; // A2
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 90;
    lfo.connect(lfoGain); lfoGain.connect(filter.frequency);
    a.connect(filter); b.connect(filter);
    filter.connect(gain); gain.connect(this.master);
    a.start(); b.start(); lfo.start();
    this.droneNodes = { a, b, lfo, gain };
  }

  tone(freq, dur, { type = 'sine', vol = 0.2, slideTo = null, delay = 0 } = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain); gain.connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  noise(dur, { vol = 0.12, freq = 900, delay = 0 } = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass'; filter.frequency.value = freq; filter.Q.value = 0.9;
    const gain = ctx.createGain(); gain.gain.value = vol;
    src.connect(filter); filter.connect(gain); gain.connect(this.master);
    src.start(t0);
  }

  step(sprinting) {
    const now = performance.now();
    if (now - this.lastStepAt < (sprinting ? 210 : 300)) return;
    this.lastStepAt = now;
    this.noise(0.07, { vol: 0.05, freq: 420 + Math.random() * 160 });
  }

  bump() { this.tone(96, 0.09, { type: 'triangle', vol: 0.10, slideTo: 64 }); }

  gem() {
    this.tone(1318.5, 0.16, { type: 'sine', vol: 0.16 });
    this.tone(1975.5, 0.22, { type: 'sine', vol: 0.10, delay: 0.05 });
  }

  shard() {
    [587.3, 880, 1174.7].forEach((f, i) =>
      this.tone(f, 0.34, { type: 'triangle', vol: 0.16, delay: i * 0.09 }));
  }

  oil() {
    this.noise(0.25, { vol: 0.08, freq: 1400 });
    this.tone(392, 0.2, { type: 'sine', vol: 0.10, slideTo: 523.3, delay: 0.04 });
  }

  gateOpen() {
    this.noise(0.9, { vol: 0.16, freq: 240 });
    [196, 261.6, 392, 523.3].forEach((f, i) =>
      this.tone(f, 0.8, { type: 'triangle', vol: 0.14, delay: 0.12 + i * 0.13 }));
  }

  gateLocked() {
    this.tone(174.6, 0.22, { type: 'square', vol: 0.05 });
    this.tone(164.8, 0.3, { type: 'square', vol: 0.05, delay: 0.16 });
  }

  levelWin() {
    [523.3, 659.3, 784, 1046.5, 1318.5].forEach((f, i) =>
      this.tone(f, 0.55, { type: 'triangle', vol: 0.16, delay: i * 0.11 }));
  }

  finalWin() {
    [392, 523.3, 659.3, 784, 1046.5, 784, 1046.5, 1568].forEach((f, i) =>
      this.tone(f, 0.7, { type: 'triangle', vol: 0.16, delay: i * 0.14 }));
    this.noise(1.4, { vol: 0.05, freq: 5200, delay: 0.3 });
  }
}
