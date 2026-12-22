/* Sound effects and music, synthesised with Web Audio. */
"use strict";

const Snd = {
  on: true,
  start() {
    if (this.ac) { this.ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ac = new AC();
    this.out = this.ac.createGain();
    this.out.gain.value = this.on ? 0.5 : 0;
    this.out.connect(this.ac.destination);
    const len = this.ac.sampleRate;
    this.noise = this.ac.createBuffer(1, len, len);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // Low drone under everything
    const lp = this.ac.createBiquadFilter();
    lp.frequency.value = 170;
    const g = this.ac.createGain();
    g.gain.value = 0.09;
    [55, 55.4, 82.4].forEach((f) => {
      const o = this.ac.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = f;
      o.connect(lp);
      o.start();
    });
    lp.connect(g).connect(this.out);
    this.echo = this.ac.createDelay(1);
    this.echo.delayTime.value = 0.42;
    const fb = this.ac.createGain();
    fb.gain.value = 0.45;
    this.echo.connect(fb).connect(this.echo);
    this.echo.connect(this.out);
    this.next = 0;
  },
  toggle() {
    this.on = !this.on;
    if (this.out) this.out.gain.value = this.on ? 0.5 : 0;
    return this.on;
  },
  tone(f0, f1, dur, vol, type = "square", when = 0, echo = false) {
    if (!this.ac || !this.on) return;
    const t = this.ac.currentTime + when;
    const o = this.ac.createOscillator();
    const g = this.ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.out);
    if (echo) g.connect(this.echo);
    o.start(t);
    o.stop(t + dur + 0.02);
  },
  hiss(freq, dur, vol, when = 0, q = 1) {
    if (!this.ac || !this.on) return;
    const t = this.ac.currentTime + when;
    const s = this.ac.createBufferSource();
    s.buffer = this.noise;
    const f = this.ac.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.ac.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random() * 0.4, dur);
  },
  music(dt, danger) {
    if (!this.ac || !this.on) return;
    this.next -= dt;
    if (this.next > 0) return;
    const scale = [110, 130.8, 146.8, 155.6, 164.8, 220, 261.6, 311.1];
    const f = scale[Math.floor(Math.random() * scale.length)];
    this.tone(f, f, 1.6, 0.07, "triangle", 0, true);
    if (Math.random() < 0.4) this.tone(f * 1.5, f * 1.5, 1.3, 0.04, "triangle", 0.42, true);
    this.next = danger ? 0.5 + Math.random() * 0.5 : 1.8 + Math.random() * 3;
    if (danger) this.tone(55, 40, 0.25, 0.2, "sine");
  },
  play(k) {
    const s = {
      step: () => this.hiss(240, 0.09, 0.35),
      bump: () => this.tone(90, 50, 0.12, 0.25, "sine"),
      swing: () => this.hiss(1300, 0.14, 0.3, 0, 0.6),
      hit: () => { this.hiss(700, 0.12, 0.6); this.tone(190, 60, 0.12, 0.25); },
      kill: () => { this.tone(300, 40, 0.4, 0.22, "sawtooth"); this.hiss(400, 0.35, 0.4); },
      hurt: () => { this.tone(150, 70, 0.22, 0.3, "sawtooth"); this.hiss(500, 0.12, 0.4); },
      block: () => { this.tone(900, 700, 0.12, 0.15, "triangle"); this.hiss(2600, 0.1, 0.3); },
      door: () => { for (let i = 0; i < 5; i++) this.hiss(180 + i * 25, 0.1, 0.5, i * 0.08); },
      gate: () => { for (let i = 0; i < 8; i++) this.hiss(1500, 0.05, 0.35, i * 0.07, 4); this.tone(70, 55, 0.7, 0.25, "sawtooth"); },
      secret: () => [392, 466, 587, 784].forEach((f, i) => this.tone(f, f, 0.25, 0.12, "square", i * 0.1, true)),
      item: () => { this.tone(660, 660, 0.07, 0.12); this.tone(990, 990, 0.14, 0.12, "square", 0.07); },
      drink: () => [300, 380, 480].forEach((f, i) => this.tone(f, f * 1.3, 0.09, 0.18, "sine", i * 0.1)),
      equip: () => { this.hiss(3000, 0.08, 0.3); this.tone(520, 480, 0.1, 0.12, "triangle", 0.04); },
      feu: () => { this.hiss(500, 0.4, 0.6, 0, 0.5); this.tone(220, 90, 0.35, 0.15, "sawtooth"); },
      givre: () => [1500, 1900, 2400].forEach((f, i) => this.tone(f, f * 0.7, 0.2, 0.08, "triangle", i * 0.04, true)),
      soin: () => [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, 0.3, 0.1, "triangle", i * 0.07, true)),
      ombre: () => this.tone(420, 110, 0.4, 0.14, "sawtooth"),
      boom: () => { this.hiss(200, 0.3, 0.7, 0, 0.5); this.tone(120, 40, 0.3, 0.3, "sine"); },
      spike: () => { this.hiss(3500, 0.08, 0.5, 0, 3); this.tone(800, 1200, 0.06, 0.1); },
      level: () => [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, 0.22, 0.14, "square", i * 0.09, true)),
      wake: () => this.tone(95, 60, 0.35, 0.18, "sawtooth"),
      stairs: () => [0, 1, 2, 3].forEach((i) => this.hiss(260 - i * 30, 0.12, 0.45, i * 0.17)),
      dead: () => [220, 196, 174, 110].forEach((f, i) => this.tone(f, f * 0.98, 0.5, 0.18, "sawtooth", i * 0.3, true)),
      win: () => [262, 330, 392, 523, 392, 523, 659, 784].forEach((f, i) => this.tone(f, f, 0.35, 0.14, "square", i * 0.14, true)),
    }[k];
    if (s) s();
  },
};
