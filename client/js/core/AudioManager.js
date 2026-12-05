// STRIKEGRID - client/js/core/AudioManager.js
// Procedural SFX (WebAudio) - no binary assets, tiny footprint (spec 22).

export class AudioManager {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return true;
  }

  // Autoplay policies (Firefox/Chrome) leave an AudioContext "suspended"
  // when it is created outside a user gesture — and our first sound often
  // fires from a WebSocket event (round start), i.e. exactly that. The
  // context then stays silent until some later gesture happens to call
  // ensure() again, which players experience as "no sound until I reload".
  // Creating/resuming it during real gestures fixes this permanently: the
  // capture-phase listeners run inside the gesture, so the context exists
  // and runs by the time gameplay needs it, and they detach once running.
  attachUnlock() {
    if (this.unlockBound) return;
    this.unlockBound = true;
    const unlock = () => {
      this.ensure();
      if (this.ctx && this.ctx.state === 'running') {
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('keydown', unlock, true);
      }
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
  }

  noiseBuffer(dur = 0.3) {
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    return buf;
  }

  shot(category = 'rifle', distance = 0) {
    if (!this.enabled || !this.ensure()) return;
    const t = this.ctx.currentTime;
    const vol = Math.max(0.05, 1 - distance / 60);
    // body: filtered noise burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer(0.18);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = category === 'shotgun' ? 900 : category === 'sniper' ? 600 : 1600;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.7 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t);
    // crack: short square blip
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(category === 'sniper' ? 240 : 420, t);
    osc.frequency.exponentialRampToValueAtTime(60, t + 0.08);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.25 * vol, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(og).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  impact() {
    if (!this.enabled || !this.ensure()) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer(0.08);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 2000;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.25, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t);
  }

  explosion() {
    if (!this.enabled || !this.ensure()) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer(0.8);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(700, t);
    filter.frequency.exponentialRampToValueAtTime(80, t + 0.7);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.75);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t);
  }

  beep(freq = 880, dur = 0.08, vol = 0.2) {
    if (!this.enabled || !this.ensure()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  reload() { this.beep(520, 0.1, 0.15); setTimeout(() => this.beep(660, 0.1, 0.15), 160); }
  kill() { this.beep(1040, 0.12, 0.3); setTimeout(() => this.beep(1560, 0.15, 0.3), 110); }
  hit() { this.beep(340, 0.05, 0.22); }
  roundStart() { this.beep(440, 0.1, 0.25); setTimeout(() => this.beep(660, 0.14, 0.25), 150); }
  ui() { this.beep(700, 0.05, 0.12); }
}

export const audio = new AudioManager();
