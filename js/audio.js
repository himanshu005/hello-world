const MUTE_STORAGE_KEY = 'snake3d_muted';

function readStorage(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage failures (e.g. private browsing restrictions).
  }
}

/**
 * Procedural Web Audio API synthesizer for Snake 3D.
 * Zero external audio assets; unlocks safely on first user gesture.
 */
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.noiseBuffer = null;
    this.muted = readStorage(MUTE_STORAGE_KEY) === '1';
    this.lastTurnAt = 0;
  }

  isMuted() {
    return this.muted;
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setMuted(nextMuted) {
    this.muted = Boolean(nextMuted);
    writeStorage(MUTE_STORAGE_KEY, this.muted ? '1' : '0');
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.015);
    }
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;

      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.72;
        this.masterGain.connect(this.ctx.destination);
        this.noiseBuffer = this._createNoiseBuffer(0.35);
      } catch {
        this.ctx = null;
        return false;
      }
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  _canPlay() {
    if (this.muted) return false;
    if (!this.ctx) return false;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx.state === 'running';
  }

  _createNoiseBuffer(durationSec) {
    const sampleRate = this.ctx.sampleRate;
    const frameCount = Math.floor(sampleRate * durationSec);
    const buffer = this.ctx.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frameCount; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  _playTone({
    type = 'sine',
    freq = 440,
    endFreq = null,
    duration = 0.12,
    delay = 0,
    gain = 0.16,
    attack = 0.006,
  }) {
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain, now + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(env);
    env.connect(this.masterGain);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playClick() {
    if (!this._canPlay()) return;
    this._playTone({
      type: 'triangle',
      freq: 520,
      endFreq: 420,
      duration: 0.045,
      gain: 0.08,
      attack: 0.003,
    });
  }

  playStart() {
    if (!this._canPlay()) return;
    this._playTone({ type: 'triangle', freq: 330, duration: 0.14, delay: 0, gain: 0.13 });
    this._playTone({ type: 'triangle', freq: 440, duration: 0.16, delay: 0.07, gain: 0.14 });
    this._playTone({ type: 'sine', freq: 659.25, duration: 0.24, delay: 0.14, gain: 0.12 });
  }

  playTurn() {
    if (!this._canPlay()) return;
    const nowMs = performance.now();
    if (nowMs - this.lastTurnAt < 45) return;
    this.lastTurnAt = nowMs;

    const jitter = (Math.random() - 0.5) * 26;
    this._playTone({
      type: 'sine',
      freq: 255 + jitter,
      endFreq: 310 + jitter,
      duration: 0.042,
      gain: 0.055,
      attack: 0.004,
    });
  }

  playEat(comboIndex = 0) {
    if (!this._canPlay()) return;
    const semitoneBoost = Math.min(8, comboIndex % 9);
    const pitchScale = Math.pow(2, semitoneBoost / 12);

    this._playTone({
      type: 'triangle',
      freq: 460 * pitchScale,
      endFreq: 690 * pitchScale,
      duration: 0.11,
      gain: 0.16,
      attack: 0.005,
    });
    this._playTone({
      type: 'sine',
      freq: 920 * pitchScale,
      endFreq: 1040 * pitchScale,
      duration: 0.13,
      delay: 0.035,
      gain: 0.09,
      attack: 0.005,
    });
  }

  playBonus() {
    if (!this._canPlay()) return;
    const notes = [587.33, 739.99, 880, 1174.66];
    notes.forEach((freq, idx) => {
      this._playTone({
        type: idx % 2 === 0 ? 'triangle' : 'sine',
        freq,
        duration: idx === notes.length - 1 ? 0.34 : 0.16,
        delay: idx * 0.055,
        gain: 0.13,
        attack: 0.006,
      });
    });
  }

  playLevelUp() {
    if (!this._canPlay()) return;
    const notes = [392, 523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      this._playTone({
        type: 'triangle',
        freq,
        duration: idx === notes.length - 1 ? 0.32 : 0.14,
        delay: idx * 0.075,
        gain: 0.14,
        attack: 0.008,
      });
    });
  }

  playCrash() {
    if (!this._canPlay()) return;
    // Deep impact thud
    this._playTone({
      type: 'sawtooth',
      freq: 150,
      endFreq: 42,
      duration: 0.34,
      gain: 0.2,
      attack: 0.004,
    });
    this._playTone({
      type: 'sine',
      freq: 110,
      endFreq: 38,
      duration: 0.4,
      gain: 0.24,
      attack: 0.005,
    });

    // Filtered noise burst for tactile crunch
    if (this.noiseBuffer) {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400, now);
      filter.frequency.exponentialRampToValueAtTime(180, now + 0.26);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.18, now + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

      src.connect(filter);
      filter.connect(env);
      env.connect(this.masterGain);

      src.start(now);
      src.stop(now + 0.3);
    }
  }
}
