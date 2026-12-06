// Sound and vibration (Part 3, A9). All sounds are made on the fly with the Web Audio API, so nothing is downloaded.
//  - mallet blows: a knock whose pitch rises as the implant or instrument seats; a sudden change warns of a crack
//  - saw and reamer: continuous sounds while the blade or reamer is in bone, brighter on hard cortex
//  - small clicks (Charnley ratchet, sutures), a warning tone, a soft "done" chime, the clunk of a reduction
// Vibration goes to the hand (or hands) holding the instrument. Volume, vibration strength and mute are settings.

export class Sound {
  constructor(app) {
    this.app = app; this.ctx = null; this.loops = {};
    this.vol = 0.7; this.vib = 1; this.muted = false;
    try { const s = JSON.parse(localStorage.getItem('tha-sound') || 'null'); if (s) { this.vol = s.vol ?? 0.7; this.vib = s.vib ?? 1; this.muted = !!s.muted; } } catch (e) { }
    const unlock = () => this.ensure(true);
    addEventListener('pointerdown', unlock); addEventListener('keydown', unlock);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.stopAll(); });
  }
  save() { try { localStorage.setItem('tha-sound', JSON.stringify({ vol: this.vol, vib: this.vib, muted: this.muted })); } catch (e) { } }
  set(o) { Object.assign(this, o); if (this.master) this.master.gain.value = this.muted ? 0 : this.vol; this.save(); }
  // the audio context may only start after a tap, a key or entering VR
  ensure(resume) {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
      try { this.ctx = new AC(); } catch (e) { return null; }
      this.master = this.ctx.createGain(); this.master.gain.value = this.muted ? 0 : this.vol; this.master.connect(this.ctx.destination);
      const n = this.ctx.sampleRate; const b = this.ctx.createBuffer(1, n, n); const d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; this.noiseBuf = b;
    }
    if (resume && this.ctx.state === 'suspended') this.ctx.resume().catch(() => { });
    return this.ctx;
  }
  get ok() { return !!this.ctx && this.ctx.state === 'running' && !this.muted; }

  // ---------- vibration ----------
  // to the hands holding `it` (an instrument), or to every hand holding something when it is not given
  buzz(strength, ms, it) {
    const vr = this.app.vr; if (!vr || !vr.slots || this.vib <= 0) return;
    for (const s of vr.slots) { const h = vr.hold[s.i]; if (!h) continue; if (it && h.it !== it && !(it === 'mallet' && h.it && h.it.kind === 'mallet')) continue; s.pulse(Math.min(1, strength * this.vib), ms); }
  }
  pulseSlot(s, strength, ms) { if (s && this.vib > 0) s.pulse(Math.min(1, strength * this.vib), ms); }

  // ---------- building blocks ----------
  env(g, t0, a, peak, dec) { g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + dec); }
  noise(t0, dur, type, f, q, peak, dec) {
    const c = this.ctx; const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    const g = c.createGain(); this.env(g, t0, 0.002, peak, dec);
    src.connect(fl); fl.connect(g); g.connect(this.master); src.start(t0, Math.random() * 0.5); src.stop(t0 + dur);
  }
  tone(t0, type, f, peak, dec, f2) {
    const c = this.ctx; const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t0); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dec);
    const g = c.createGain(); this.env(g, t0, 0.003, peak, dec); o.connect(g); g.connect(this.master); o.start(t0); o.stop(t0 + dec + 0.05);
  }

  // ---------- one-shot sounds ----------
  // kind: knock (mallet on an instrument; pitch 0..1 rises as it seats), crack, click, warn, good, clunk, snap
  play(kind, o = {}) {
    if (!this.ensure()) return; if (!this.ok) return;
    const t = this.ctx.currentTime + 0.005, v = o.gain ?? 1;
    if (kind === 'knock') {
      const p = Math.max(0, Math.min(1, o.pitch ?? 0.4)); const ring = 1300 + p * 1700;
      this.noise(t, 0.08, 'bandpass', 1800 + p * 1500, 1.2, 0.5 * v, 0.05);
      this.tone(t, 'sine', ring, 0.18 * v, 0.18 + p * 0.25);             // the metal rings longer as it seats solidly
      this.tone(t, 'sine', ring * 1.51, 0.06 * v, 0.12);
      this.tone(t, 'sine', 140 - p * 40, 0.4 * v * (1 - 0.6 * p), 0.09); // dull thud while it still moves in soft bone
    } else if (kind === 'crack') {
      this.noise(t, 0.12, 'highpass', 2500, 0.7, 0.6 * v, 0.03);
      this.noise(t + 0.03, 0.15, 'bandpass', 900, 2, 0.35 * v, 0.08);
      this.tone(t, 'square', 320, 0.08 * v, 0.06, 180);
    } else if (kind === 'click') {
      this.noise(t, 0.03, 'highpass', 3500, 0.8, 0.25 * v, 0.012);
    } else if (kind === 'warn') {
      this.tone(t, 'triangle', 660, 0.12 * v, 0.14); this.tone(t + 0.16, 'triangle', 495, 0.12 * v, 0.2);
    } else if (kind === 'good') {
      this.tone(t, 'sine', 880, 0.07 * v, 0.3); this.tone(t + 0.07, 'sine', 1320, 0.05 * v, 0.35);
    } else if (kind === 'clunk') {
      this.tone(t, 'sine', 95, 0.5 * v, 0.18, 60); this.noise(t, 0.08, 'lowpass', 600, 0.8, 0.3 * v, 0.06);
    } else if (kind === 'snap') { // a bone piece breaking free
      this.noise(t, 0.06, 'bandpass', 1400, 1.5, 0.45 * v, 0.04); this.tone(t, 'sine', 220, 0.2 * v, 0.08, 120);
    }
  }
  // mallet blow: sound plus a short strong pulse in the hand holding the mallet and the hand holding the instrument
  strike(it, pitch, o = {}) { this.play('knock', { pitch, gain: o.gain }); this.buzz(1, 70, 'mallet'); if (it) this.buzz(0.8, 60, it); }

  // ---------- continuous sounds ----------
  // call every frame while it should sound (kind: saw | ream | buzz); it stops by itself a moment after you stop calling.
  // hard: 0 soft bone .. 1 cortex; below 0 (saw): running free, e.g. through the far cortex (weak vibration, lower note)
  loop(kind, hard = 0, it) {
    const free = hard < 0; hard = Math.max(0, hard);
    if (it && this.vib > 0) { const vr = this.app.vr; if (vr) for (const s of vr.slots) { const h = vr.hold[s.i]; if (h && h.it === it) { s._lt = (s._lt || 0); const now = performance.now(); if (now - s._lt > 90) { s._lt = now; s.pulse((kind === 'saw' ? (free ? 0.05 : 0.35 + 0.35 * hard) : kind === 'ream' ? 0.3 + 0.4 * hard : 0.15) * this.vib, 100); } } } }
    if (!this.ensure() || !this.ok) return;
    let L = this.loops[kind]; const c = this.ctx; const t = c.currentTime;
    if (!L) {
      // sources -> am (the saw's 28 Hz flutter) -> g (on/off envelope) -> master. The flutter must sit before the
      // envelope: wired onto the envelope itself it kept the saw sounding after the envelope went to zero.
      L = this.loops[kind] = { g: c.createGain(), am: c.createGain() }; L.g.gain.value = 0; L.am.gain.value = 1; L.am.connect(L.g); L.g.connect(this.master);
      const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true; const fl = c.createBiquadFilter(); src.connect(fl); fl.connect(L.am); src.start(); L.src = src; L.fl = fl;
      const o = c.createOscillator(); const og = c.createGain(); o.connect(og); og.connect(L.am); o.start(); L.o = o; L.og = og;
      if (kind === 'saw') { fl.type = 'bandpass'; fl.Q.value = 2.5; o.type = 'sawtooth'; og.gain.value = 0.18; L.am.gain.value = 0.65; const lfo = c.createOscillator(); lfo.frequency.value = 28; const lg = c.createGain(); lg.gain.value = 0.35; lfo.connect(lg); lg.connect(L.am.gain); lfo.start(); L.lfo = lfo; }
      if (kind === 'ream') { fl.type = 'lowpass'; fl.Q.value = 1.5; o.type = 'triangle'; og.gain.value = 0.25; }
      if (kind === 'buzz') { fl.type = 'bandpass'; fl.Q.value = 6; fl.frequency.value = 2400; o.type = 'square'; o.frequency.value = 100; og.gain.value = 0.05; }
    }
    if (kind === 'saw') { L.fl.frequency.setTargetAtTime(free ? 1000 : 1600 + hard * 2200, t, 0.03); L.o.frequency.setTargetAtTime(free ? 125 : 150 + hard * 90, t, 0.03); }
    if (kind === 'ream') { L.fl.frequency.setTargetAtTime(500 + hard * 1800, t, 0.05); L.o.frequency.setTargetAtTime(55 + hard * 45, t, 0.05); }
    L.g.gain.setTargetAtTime(kind === 'buzz' ? 0.12 : free ? 0.13 : 0.22, t, 0.02); L.last = performance.now();
  }
  tick() {
    if (!this.ctx) return; const now = performance.now();
    for (const L of Object.values(this.loops)) if (L.last && now - L.last > 120) { L.g.gain.cancelScheduledValues(this.ctx.currentTime); L.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04); L.last = 0; }
  }
  // silence every continuous sound at once (new step, instrument put down, leaving VR, page hidden)
  stopAll() {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    for (const L of Object.values(this.loops)) { L.g.gain.cancelScheduledValues(t); L.g.gain.setValueAtTime(0, t); L.last = 0; }
  }
}
