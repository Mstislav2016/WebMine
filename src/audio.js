// Procedural WebAudio sound engine for Black Mesa (no external audio assets)
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.ambientGain = null;
    this.noiseBuf = null;
    this.muted = false;
    this.voiceEnabled = true;
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);

    // reusable white noise buffer
    const len = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    this.startAmbient();
  }

  startAmbient() {
    if (!this.ctx) return;
    const g = this.ctx.createGain();
    g.gain.value = 0.05;
    g.connect(this.master);
    this.ambientGain = g;

    // Deep ventilation hum
    for (const [f, amp] of [[55, 0.5], [110, 0.22], [165, 0.08]]) {
      const o = this.ctx.createOscillator();
      o.type = 'sine'; o.frequency.value = f;
      const og = this.ctx.createGain(); og.gain.value = amp;
      o.connect(og); og.connect(g); o.start();
    }
    // Air handling hiss
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuf; n.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.7;
    const ng = this.ctx.createGain(); ng.gain.value = 0.08;
    n.connect(f); f.connect(ng); ng.connect(g); n.start();
  }

  setAmbient(level) {
    if (this.ambientGain && this.ctx) {
      this.ambientGain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.4);
    }
  }

  noise(dur, vol, filterFreq = 1200, type = 'lowpass', q = 1) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.setValueAtTime(filterFreq, t); f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + dur + 0.02);
  }

  tone(freq, freq2, dur, vol, type = 'sine') {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, freq2), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  play(name, vol = 1) {
    if (!this.ctx || this.muted) return;
    switch (name) {
      case 'step':
        this.noise(0.09, 0.10 * vol, 650, 'bandpass', 1.2);
        this.tone(95, 45, 0.07, 0.05 * vol, 'triangle');
        break;
      case 'grate':
        this.noise(0.08, 0.11 * vol, 1800, 'bandpass', 2.0);
        this.tone(220, 110, 0.06, 0.04 * vol, 'square');
        break;
      case 'crowbar':
        this.noise(0.16, 0.13 * vol, 900, 'bandpass', 1.5);
        this.tone(180, 70, 0.14, 0.06 * vol, 'sawtooth');
        break;
      case 'hit':
        this.noise(0.13, 0.28 * vol, 800, 'lowpass');
        this.tone(160, 50, 0.12, 0.20 * vol, 'triangle');
        break;
      case 'pistol':
        this.noise(0.20, 0.45 * vol, 1400, 'lowpass');
        this.tone(240, 55, 0.14, 0.32 * vol, 'sawtooth');
        break;
      case 'shotgun':
        this.noise(0.42, 0.65 * vol, 900, 'lowpass');
        this.tone(150, 35, 0.30, 0.48 * vol, 'sawtooth');
        break;
      case 'mp5':
        this.noise(0.11, 0.30 * vol, 2200, 'lowpass');
        this.tone(320, 80, 0.08, 0.22 * vol, 'square');
        break;
      case 'rpg':
        this.noise(0.55, 0.55 * vol, 700, 'lowpass');
        this.tone(180, 42, 0.45, 0.35 * vol, 'sawtooth');
        break;
      case 'explosion':
        this.noise(1.25, 0.85 * vol, 420, 'lowpass');
        this.tone(90, 22, 0.9, 0.65 * vol, 'sawtooth');
        break;
      case 'reload':
        this.tone(620, 380, 0.05, 0.09 * vol, 'square');
        setTimeout(() => this.tone(440, 700, 0.05, 0.08 * vol, 'square'), 180);
        break;
      case 'beep':
        this.tone(880, 880, 0.07, 0.09 * vol, 'sine');
        break;
      case 'hev':
        this.tone(520, 680, 0.09, 0.11 * vol, 'sine');
        setTimeout(() => this.tone(680, 520, 0.09, 0.09 * vol, 'sine'), 110);
        break;
      case 'pickup':
        this.tone(440, 660, 0.08, 0.10 * vol, 'triangle');
        setTimeout(() => this.tone(660, 990, 0.11, 0.09 * vol, 'triangle'), 75);
        break;
      case 'button':
        this.tone(300, 140, 0.09, 0.12 * vol, 'square');
        this.noise(0.07, 0.08 * vol, 1200);
        break;
      case 'door':
        this.noise(0.9, 0.16 * vol, 360, 'lowpass');
        this.tone(70, 45, 0.8, 0.08 * vol, 'sawtooth');
        break;
      case 'headcrab':
        this.tone(1600, 520, 0.28, 0.14 * vol, 'sawtooth');
        this.noise(0.22, 0.09 * vol, 2600, 'bandpass', 3);
        break;
      case 'zombie':
        this.tone(120, 70, 0.7, 0.18 * vol, 'sawtooth');
        this.noise(0.5, 0.07 * vol, 350, 'bandpass', 2);
        break;
      case 'houndeye':
        this.tone(220, 880, 0.22, 0.16 * vol, 'sawtooth');
        setTimeout(() => this.tone(140, 50, 0.35, 0.28 * vol, 'sine'), 200);
        break;
      case 'splat':
        this.noise(0.22, 0.25 * vol, 600, 'lowpass');
        this.tone(140, 40, 0.18, 0.12 * vol, 'triangle');
        break;
      case 'hurt':
        this.tone(180, 90, 0.18, 0.22 * vol, 'sawtooth');
        this.noise(0.12, 0.14 * vol, 500, 'lowpass');
        break;
      case 'alarm':
        this.tone(660, 440, 0.45, 0.14 * vol, 'square');
        break;
      case 'cascade':
        this.noise(2.2, 0.7 * vol, 1100, 'bandpass', 0.6);
        this.tone(60, 240, 2.0, 0.35 * vol, 'sawtooth');
        this.tone(880, 110, 1.6, 0.22 * vol, 'sawtooth');
        break;
      case 'portal':
        this.tone(90, 180, 1.4, 0.20 * vol, 'sine');
        this.tone(270, 90, 1.4, 0.12 * vol, 'triangle');
        break;
      case 'spark':
        this.noise(0.14, 0.12 * vol, 4000, 'highpass');
        break;
      case 'drip':
        this.tone(1200, 620, 0.09, 0.06 * vol, 'sine');
        break;
      case 'flashlight':
        this.tone(900, 400, 0.04, 0.07 * vol, 'square');
        break;
      case 'tram':
        this.noise(0.5, 0.10 * vol, 160, 'lowpass');
        break;
      default: break;
    }
  }

  speak(text, speaker = 'HEV') {
    if (!this.voiceEnabled || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      u.rate = speaker === 'G-MAN' ? 0.86 : 1.02;
      u.pitch = speaker === 'G-MAN' ? 0.62 : 0.72;
      u.volume = 0.75;
      const voices = window.speechSynthesis.getVoices();
      const v = voices.find(x => x.lang.startsWith('en'));
      if (v) u.voice = v;
      window.speechSynthesis.speak(u);
    } catch (_) { /* speech unavailable */ }
  }
}
