/* Процедурные звуки на WebAudio — без файлов */
(function () {
  window.Sky = window.Sky || {};

  const A = {
    ctx: null,
    master: null,
    enabled: true,
    musicOn: true,
    _noise: null,

    ensure() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return this.ctx;
      }
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.28;
        this.master.connect(this.ctx.destination);
        const len = this.ctx.sampleRate * 0.4;
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this._noise = buf;
        return this.ctx;
      } catch (e) {
        return null;
      }
    },

    tone(freq, dur, type, gain, slideTo) {
      const ctx = this.ensure();
      if (!ctx || !this.enabled) return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain == null ? 0.3 : gain, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g);
      g.connect(this.master);
      o.start(t);
      o.stop(t + dur + 0.02);
    },

    noise(dur, gain, filterFreq, type) {
      const ctx = this.ensure();
      if (!ctx || !this.enabled || !this._noise) return;
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this._noise;
      const f = ctx.createBiquadFilter();
      f.type = type || 'lowpass';
      f.frequency.value = filterFreq || 900;
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain == null ? 0.3 : gain, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(f);
      f.connect(g);
      g.connect(this.master);
      src.start(t);
      src.stop(t + dur + 0.02);
    },

    play(name) {
      if (!this.enabled) return;
      if (Sky.State && Sky.State.game && Sky.State.game.settings && Sky.State.game.settings.sound === false) return;
      switch (name) {
        case 'click':
          this.tone(520, 0.07, 'square', 0.12, 700);
          break;
        case 'open':
          this.tone(420, 0.09, 'sine', 0.16, 620);
          break;
        case 'coin':
          this.tone(880, 0.08, 'triangle', 0.18, 1320);
          setTimeout(() => this.tone(1180, 0.1, 'triangle', 0.14, 1560), 60);
          break;
        case 'build':
          this.noise(0.18, 0.25, 700);
          this.tone(180, 0.16, 'square', 0.14, 120);
          break;
        case 'upgrade':
          this.tone(440, 0.1, 'triangle', 0.18, 660);
          setTimeout(() => this.tone(660, 0.12, 'triangle', 0.16, 880), 90);
          setTimeout(() => this.tone(880, 0.18, 'triangle', 0.14, 1100), 190);
          break;
        case 'deploy':
          this.tone(300, 0.12, 'sine', 0.18, 500);
          break;
        case 'shoot':
          this.noise(0.06, 0.12, 2200, 'highpass');
          break;
        case 'boom':
          this.noise(0.3, 0.35, 500);
          this.tone(90, 0.25, 'sine', 0.25, 40);
          break;
        case 'hit':
          this.noise(0.08, 0.18, 1400, 'bandpass');
          break;
        case 'win':
          [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, 0.22, 'triangle', 0.2), i * 110));
          break;
        case 'lose':
          [392, 330, 262].forEach((f, i) => setTimeout(() => this.tone(f, 0.28, 'sine', 0.18), i * 150));
          break;
        case 'error':
          this.tone(180, 0.16, 'sawtooth', 0.14, 120);
          break;
        case 'star':
          this.tone(1046, 0.12, 'triangle', 0.18, 1568);
          break;
        default:
          this.tone(500, 0.06, 'sine', 0.1);
      }
    }
  };

  Sky.Audio = A;
})();
