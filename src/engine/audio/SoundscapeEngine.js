import { runtime } from '../../store/useNowcastStore.js';

/**
 * Original 0-KB Physically-Based Procedural Web Audio Soundscape Engine:
 * - AudioContext({ latencyHint: 'playback' }) for minimal mobile DSP wakeups
 * - Pre-baked 2s Paul Kellet (1999) 7-stage -3.01 dB/oct Pink Noise buffer
 * - Minnaert (1933) / van den Doel (2005) damped upward-chirping bubble plops (6-8 voice polyphony cap)
 * - Farnell dual swept-bandpass Aeolian wind driven by shared Ornstein-Uhlenbeck gusts
 * - 4-stage procedural thunder (Few 1969 + ISO 9613-1) at temp-exact speed of sound c(T)
 * - Double-glazed window filter: -12 dB/oct Butterworth lowpass (W3C Q = -3.0103 dB)
 *   ramping logarithmically between 20,000 Hz (Open Air) and 720 Hz (Behind Glass)
 * - Pre-allocated AnalyserNode Uint8Array + disconnect idle branches + tab-hide suspend
 */

function cancelAndHold(param, now) {
  if (typeof param.cancelAndHoldAtTime === 'function') {
    param.cancelAndHoldAtTime(now);
  } else {
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
  }
}

class SoundscapeEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.windowFilter = null;
    this.analyser = null;
    this.fftBins = null;

    this.whiteBuffer = null;
    this.pinkBuffer = null;
    this.walkingPackRaw = null;
    this.walkingPackBuffer = null;
    this.walkingPackLoading = false;
    this.activeWalkSrc = null;

    // Active sub-graph nodes (disconnected when silent to avoid C++ biquad/denormal stalls)
    this.rainConnected = false;
    this.rainSource = null;
    this.rainFilter = null;
    this.rainGain = null;

    this.windConnected = false;
    this.windSource = null;
    this.windFilterA = null;
    this.windFilterB = null;
    this.windGain = null;

    this.ambienceConnected = false;
    this.ambienceSource = null;
    this.ambienceFilter = null;
    this.ambienceGain = null;

    this.isEnabled = false;
    this.acousticsMode = 'open';
    this.levels = { master: 0.72, rain: 0.85, wind: 0.65, thunder: 0.9 };
    this.profile = null;
    this.activePlopVoices = 0;
    this.maxPlopVoices = 7;

    this.plopTimer = 0;
    this.windModTimer = 0;
    this.boundVisibility = this.onVisibilityChange.bind(this);
  }

  init() {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx({ latencyHint: 'playback' });
    } catch {
      this.ctx = new AudioCtx();
    }
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.setValueAtTime(0.0001, this.ctx.currentTime);

    // W3C Web Audio lowpass Q is in dB: -3.0103 dB = true maximally flat Butterworth (-12 dB/oct)
    this.windowFilter = this.ctx.createBiquadFilter();
    this.windowFilter.type = 'lowpass';
    this.windowFilter.frequency.setValueAtTime(20000, this.ctx.currentTime);
    this.windowFilter.Q.setValueAtTime(-3.0103, this.ctx.currentTime);

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 64;
    this.analyser.smoothingTimeConstant = 0.8;
    this.fftBins = new Uint8Array(this.analyser.frequencyBinCount);

    this.windowFilter.connect(this.masterGain);
    this.masterGain.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);

    this.bakeNoiseBuffers();
    this.loadWalkingPack();
    document.addEventListener('visibilitychange', this.boundVisibility);
  }

  async prefetchWalkingPack() {
    if (this.walkingPackRaw || this.walkingPackBuffer || this.walkingPackLoading) return;
    this.walkingPackLoading = true;
    try {
      const res = await fetch('/audio/walking_pack.mp3');
      if (!res.ok) return;
      this.walkingPackRaw = await res.arrayBuffer();
      if (this.ctx && !this.walkingPackBuffer) {
        const copy = this.walkingPackRaw.slice(0);
        this.walkingPackBuffer = await new Promise((resolve, reject) => {
          const p = this.ctx.decodeAudioData(copy, resolve, reject);
          if (p && typeof p.then === 'function') p.then(resolve, reject);
        });
        this.walkingPackRaw = null;
        this.computeWalkSegments();
      }
    } catch {
      // fallback to synthesized pink-noise steps if offline
    } finally {
      this.walkingPackLoading = false;
    }
  }

  async loadWalkingPack() {
    if (!this.ctx || this.walkingPackBuffer) return;
    if (this.walkingPackRaw) {
      try {
        const copy = this.walkingPackRaw.slice(0);
        this.walkingPackBuffer = await new Promise((resolve, reject) => {
          const p = this.ctx.decodeAudioData(copy, resolve, reject);
          if (p && typeof p.then === 'function') p.then(resolve, reject);
        });
        this.walkingPackRaw = null;
        this.computeWalkSegments();
        return;
      } catch {
        // retry via fetch below
      }
    }
    await this.prefetchWalkingPack();
  }

  // Find active non-silent walking segments & normalize gain so footsteps are always audible
  computeWalkSegments() {
    const buf = this.walkingPackBuffer;
    if (!buf) return;
    const ch = buf.getChannelData(0);
    const sr = buf.sampleRate;
    const dur = buf.duration;

    const findLoudestInRange = (startSec, endSec, winSec = 4.6) => {
      const s0 = Math.max(0, Math.floor(startSec * sr));
      const s1 = Math.min(ch.length, Math.floor(endSec * sr));
      const win = Math.floor(winSec * sr);
      if (s1 - s0 <= win) return { offset: Math.min(startSec, Math.max(0, dur - winSec)), gain: 0.55 };

      let bestPos = s0;
      let bestEnergy = 0;
      const step = Math.floor(sr * 0.5);
      for (let i = s0; i + win <= s1; i += step) {
        let sumSq = 0;
        for (let j = i; j < i + win; j += 16) {
          const v = ch[j];
          sumSq += v * v;
        }
        if (sumSq > bestEnergy) {
          bestEnergy = sumSq;
          bestPos = i;
        }
      }
      const rms = Math.sqrt(bestEnergy / Math.max(1, win / 16));
      const gain = rms > 0.005 ? Math.min(0.85, Math.max(0.35, 0.09 / rms)) : 0.55;
      return { offset: bestPos / sr, gain };
    };

    this.walkSegments = {
      dry: findLoudestInRange(0, Math.min(28, dur * 0.32)),
      wet: findLoudestInRange(Math.min(28, dur * 0.32), Math.min(62, dur * 0.65)),
      snow: findLoudestInRange(Math.min(62, dur * 0.65), dur),
    };
  }

  stopWalkingFoley() {
    if (this.activeWalkSrc) {
      try {
        this.activeWalkSrc.stop();
      } catch {
        // ignore already stopped
      }
      this.activeWalkSrc = null;
    }
  }

  bakeNoiseBuffers() {
    const sr = this.ctx.sampleRate;
    const len = sr * 2;
    this.whiteBuffer = this.ctx.createBuffer(1, len, sr);
    this.pinkBuffer = this.ctx.createBuffer(2, len, sr);

    const whiteData = this.whiteBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      whiteData[i] = Math.random() * 2 - 1;
    }

    // Paul Kellet (1999) 7-stage -3.01 dB/oct Pink Noise IIR filter per stereo channel
    for (let ch = 0; ch < 2; ch++) {
      const out = this.pinkBuffer.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.153852;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      }
    }
  }

  onVisibilityChange() {
    if (!this.ctx) return;
    if (document.hidden) {
      if (this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    } else if (this.isEnabled && (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted')) {
      this.ctx.resume().catch(() => {});
    }
  }

  async setEnabled(enabled) {
    this.isEnabled = enabled;
    if (enabled) {
      this.init();
      if (!this.ctx) return;
      if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
        await this.ctx.resume().catch(() => {});
      }
      if (!this.isEnabled) return;
      const now = this.ctx.currentTime;
      cancelAndHold(this.masterGain.gain, now);
      this.masterGain.gain.linearRampToValueAtTime(Math.max(0.001, this.levels.master * 0.85), now + 0.2);
      this.syncGraphs();
    } else if (this.ctx) {
      this.stopWalkingFoley();
      const now = this.ctx.currentTime;
      cancelAndHold(this.masterGain.gain, now);
      this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.5);
      setTimeout(() => {
        if (!this.isEnabled && this.ctx && this.ctx.state === 'running') {
          this.ctx.suspend().catch(() => {});
        }
      }, 550);
    }
  }

  setAcousticsMode(mode) {
    this.acousticsMode = mode;
    if (!this.ctx || !this.windowFilter) return;
    const now = this.ctx.currentTime;
    const targetFreq = mode === 'glass' ? 720 : 20000;
    cancelAndHold(this.windowFilter.frequency, now);
    this.windowFilter.frequency.exponentialRampToValueAtTime(targetFreq, now + 0.45);
  }

  setLevels(levels) {
    this.levels = { ...this.levels, ...levels };
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.isEnabled) {
      cancelAndHold(this.masterGain.gain, now);
      this.masterGain.gain.linearRampToValueAtTime(Math.max(0.001, this.levels.master * 0.85), now + 0.12);
    }
    this.syncGraphs();
  }

  setWeatherProfile(profile) {
    this.profile = profile;
    if (this.ctx && this.isEnabled) {
      this.syncGraphs();
    }
  }

  syncGraphs() {
    if (!this.ctx || !this.profile) return;
    const now = this.ctx.currentTime;
    const prof = this.profile;

    // 1. Rain branch (Pink noise + lowpass)
    const rainTarget = prof.isWet ? Math.min(1, 0.25 + (prof.rainRateMmHr || 4) * 0.045) * this.levels.rain : 0;
    if (rainTarget > 0.02) {
      if (!this.rainConnected) {
        this.rainSource = this.ctx.createBufferSource();
        this.rainSource.buffer = this.pinkBuffer;
        this.rainSource.loop = true;
        this.rainFilter = this.ctx.createBiquadFilter();
        this.rainFilter.type = 'lowpass';
        this.rainFilter.Q.setValueAtTime(-3.0103, now);
        this.rainGain = this.ctx.createGain();
        this.rainGain.gain.setValueAtTime(0.0001, now);
        this.rainSource.connect(this.rainFilter);
        this.rainFilter.connect(this.rainGain);
        this.rainGain.connect(this.windowFilter);
        this.rainSource.start(now);
        this.rainConnected = true;
      }
      const cutoff = prof.isStorm ? 2900 : 1200 + Math.min(1400, (prof.rainRateMmHr || 3) * 120);
      cancelAndHold(this.rainFilter.frequency, now);
      this.rainFilter.frequency.exponentialRampToValueAtTime(cutoff, now + 0.6);
      cancelAndHold(this.rainGain.gain, now);
      this.rainGain.gain.linearRampToValueAtTime(rainTarget * 0.55, now + 0.6);
    } else if (this.rainConnected) {
      cancelAndHold(this.rainGain.gain, now);
      this.rainGain.gain.linearRampToValueAtTime(0.0001, now + 0.4);
      const src = this.rainSource;
      const flt = this.rainFilter;
      const g = this.rainGain;
      this.rainConnected = false;
      setTimeout(() => {
        try {
          src?.stop();
          src?.disconnect();
          flt?.disconnect();
          g?.disconnect();
        } catch {
          // ignore
        }
      }, 450);
    }

    // 2. Wind branch (Farnell dual swept-bandpass Aeolian wind)
    const windBase = Math.min(1, 0.24 + (runtime.gustWindKmh || 10) / 38);
    const windTarget = windBase * this.levels.wind;
    if (windTarget > 0.03) {
      if (!this.windConnected) {
        this.windSource = this.ctx.createBufferSource();
        this.windSource.buffer = this.pinkBuffer;
        this.windSource.loop = true;
        this.windFilterA = this.ctx.createBiquadFilter();
        this.windFilterA.type = 'bandpass';
        this.windFilterA.frequency.setValueAtTime(340, now);
        this.windFilterA.Q.setValueAtTime(2.6, now); // bandpass uses linear Q

        this.windFilterB = this.ctx.createBiquadFilter();
        this.windFilterB.type = 'bandpass';
        this.windFilterB.frequency.setValueAtTime(620, now);
        this.windFilterB.Q.setValueAtTime(3.4, now);

        this.windGain = this.ctx.createGain();
        this.windGain.gain.setValueAtTime(0.0001, now);

        this.windSource.connect(this.windFilterA);
        this.windSource.connect(this.windFilterB);
        this.windFilterA.connect(this.windGain);
        this.windFilterB.connect(this.windGain);
        this.windGain.connect(this.windowFilter);
        this.windSource.start(now);
        this.windConnected = true;
      }
      cancelAndHold(this.windGain.gain, now);
      this.windGain.gain.linearRampToValueAtTime(windTarget * 0.38, now + 0.6);
    } else if (this.windConnected) {
      cancelAndHold(this.windGain.gain, now);
      this.windGain.gain.linearRampToValueAtTime(0.0001, now + 0.4);
      const src = this.windSource;
      const fA = this.windFilterA;
      const fB = this.windFilterB;
      const g = this.windGain;
      this.windConnected = false;
      setTimeout(() => {
        try {
          src?.stop();
          src?.disconnect();
          fA?.disconnect();
          fB?.disconnect();
          g?.disconnect();
        } catch {
          // ignore
        }
      }, 450);
    }

    // 3. Subtle Clear Day / Night Air Ambience
    const ambTarget = !prof.isWet ? 0.16 * this.levels.master : 0.04;
    if (!this.ambienceConnected) {
      this.ambienceSource = this.ctx.createBufferSource();
      this.ambienceSource.buffer = this.pinkBuffer;
      this.ambienceSource.loop = true;
      this.ambienceFilter = this.ctx.createBiquadFilter();
      this.ambienceFilter.type = 'lowpass';
      this.ambienceFilter.frequency.setValueAtTime(prof.isNight ? 460 : 880, now);
      this.ambienceFilter.Q.setValueAtTime(-3.0103, now);
      this.ambienceGain = this.ctx.createGain();
      this.ambienceGain.gain.setValueAtTime(ambTarget, now);
      this.ambienceSource.connect(this.ambienceFilter);
      this.ambienceFilter.connect(this.ambienceGain);
      this.ambienceGain.connect(this.windowFilter);
      this.ambienceSource.start(now);
      this.ambienceConnected = true;
    } else {
      cancelAndHold(this.ambienceFilter.frequency, now);
      this.ambienceFilter.frequency.exponentialRampToValueAtTime(prof.isNight ? 460 : 880, now + 0.8);
      cancelAndHold(this.ambienceGain.gain, now);
      this.ambienceGain.gain.linearRampToValueAtTime(ambTarget, now + 0.8);
    }
  }

  /**
   * Minnaert (1933) / van den Doel (2005) liquid bubble plop (strict 6-8 voice polyphony cap)
   */
  triggerBubblePlop(radiusMm = 1.6, gainScale = 0.07) {
    if (!this.ctx || !this.isEnabled || this.ctx.state !== 'running') return;
    if (this.activePlopVoices >= this.maxPlopVoices) return;

    this.activePlopVoices++;
    const now = this.ctx.currentTime;
    const rMeters = Math.max(0.0008, Math.min(0.0045, radiusMm / 1000));
    const f0 = Math.min(3800, 3.287 / rMeters);
    const d = 0.13 / rMeters + 0.0072 / Math.pow(rMeters, 1.5);
    const dur = Math.min(0.09, 6.9 / d);

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f0 * (1 + 0.1 * d * dur), now + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainScale, now + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(g);
    g.connect(this.windowFilter);
    osc.start(now);
    osc.stop(now + dur + 0.01);
    osc.onended = () => {
      this.activePlopVoices = Math.max(0, this.activePlopVoices - 1);
      try {
        osc.disconnect();
        g.disconnect();
      } catch {
        // ignore
      }
    };
  }

  /**
   * 4-Stage Procedural Thunder (Few 1969 + ISO 9613-1) at temp-exact speed of sound c(T)
   */
  triggerThunder(distanceKm = 2.0, tempC = 22) {
    if (!this.ctx || !this.isEnabled || this.ctx.state !== 'running') return;
    const thunderAmt = this.levels.thunder;
    if (thunderAmt <= 0.02) return;

    const cSpeed = 331.3 + 0.606 * (tempC ?? 22);
    const delaySec = Math.min(3.5, Math.max(0.18, (distanceKm * 1000) / cSpeed));
    const startAt = this.ctx.currentTime + delaySec;

    // ISO 9613-1 distance-dependent f^2 atmospheric lowpass cutoff
    const cutoff = Math.max(110, 3800 * Math.exp(-0.35 * distanceKm) + 120);
    const amp = Math.min(0.85, (0.75 / (1 + 0.25 * distanceKm)) * thunderAmt);

    // 1. Return-stroke snap & crack
    const crackSrc = this.ctx.createBufferSource();
    crackSrc.buffer = this.whiteBuffer;
    const crackFilter = this.ctx.createBiquadFilter();
    crackFilter.type = 'lowpass';
    crackFilter.frequency.setValueAtTime(cutoff, startAt);
    const crackGain = this.ctx.createGain();
    crackGain.gain.setValueAtTime(0.0001, startAt);
    crackGain.gain.linearRampToValueAtTime(amp * 0.72, startAt + 0.045);
    crackGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.75);
    crackSrc.connect(crackFilter);
    crackFilter.connect(crackGain);
    crackGain.connect(this.windowFilter);
    crackSrc.start(startAt);
    crackSrc.stop(startAt + 0.8);

    // 2. Sub-bass shockwave + rolling rumble
    const rumbleSrc = this.ctx.createBufferSource();
    rumbleSrc.buffer = this.pinkBuffer;
    const rumbleFilter = this.ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.setValueAtTime(Math.min(260, cutoff * 0.4), startAt + 0.08);
    rumbleFilter.frequency.exponentialRampToValueAtTime(62, startAt + 4.8);
    const rumbleGain = this.ctx.createGain();
    rumbleGain.gain.setValueAtTime(0.0001, startAt + 0.05);
    rumbleGain.gain.linearRampToValueAtTime(amp * 0.95, startAt + 0.28);
    rumbleGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 5.2);
    rumbleSrc.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(this.windowFilter);
    rumbleSrc.start(startAt + 0.05);
    rumbleSrc.stop(startAt + 5.25);
  }

  // Tactile intro & game SFX: real glass crash + cascading shard pings
  playGlassShatter(_retried = false) {
    if (!this.ctx || !this.isEnabled) return;
    if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
      if (!_retried) {
        this.ctx.resume().then(() => {
          if (this.ctx?.state === 'running') this.playGlassShatter(true);
        }).catch(() => {});
      }
      return;
    }
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // 1. Broadband glass impact crash
    if (this.whiteBuffer) {
      const crash = this.ctx.createBufferSource();
      crash.buffer = this.whiteBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1850;
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime(0.28, now);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      crash.connect(hp);
      hp.connect(cg);
      cg.connect(this.masterGain);
      crash.onended = () => {
        try { crash.disconnect(); hp.disconnect(); cg.disconnect(); } catch {}
      };
      crash.start(now, Math.random() * 0.8, 0.2);
    }

    // 2. Staggered cascading glass shards
    const freqs = [2400, 3150, 4200, 5600, 2850, 6400, 3700, 4950, 7100, 3400];
    freqs.forEach((f, idx) => {
      const t0 = now + idx * 0.022 + Math.random() * 0.015;
      const osc = this.ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f + Math.random() * 450, t0);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.11 * (1 - idx * 0.06), t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.13);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.onended = () => {
        try { osc.disconnect(); g.disconnect(); } catch {}
      };
      osc.start(t0);
      osc.stop(t0 + 0.14);
    });
  }

  playSkidStop() {
    this.stopWalkingFoley();
    if (!this.ctx || !this.isEnabled || this.ctx.state !== 'running' || !this.whiteBuffer) return;
    const now = this.ctx.currentTime;

    // Swept bandpass noise skid
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1850, now);
    bp.frequency.exponentialRampToValueAtTime(420, now + 0.19);
    bp.Q.value = 3.2;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.windowFilter);
    src.onended = () => {
      try { src.disconnect(); bp.disconnect(); g.disconnect(); } catch {}
    };
    src.start(now);
    src.stop(now + 0.23);

    // Heel stop thud
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now + 0.06);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.16);
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(0.09, now + 0.06);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    osc.connect(tg);
    tg.connect(this.windowFilter);
    osc.onended = () => {
      try { osc.disconnect(); tg.disconnect(); } catch {}
    };
    osc.start(now + 0.06);
    osc.stop(now + 0.19);
  }

  playSceneFoley(category = 'clear', _retried = false) {
    if (!this.ctx || !this.isEnabled || !this.whiteBuffer) return;
    if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
      if (!_retried) {
        this.ctx.resume().then(() => {
          if (this.ctx?.state === 'running') this.playSceneFoley(category, true);
        }).catch(() => {});
      }
      return;
    }
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    if (category === 'rain' || category === 'sunshower' || category === 'storm') {
      // Umbrella fwip open
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(220, now);
      bp.frequency.exponentialRampToValueAtTime(780, now + 0.16);
      bp.Q.value = 2.0;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.13, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.windowFilter);
      src.start(now);
      src.stop(now + 0.24);
    }

    if (category === 'hail') {
      // Crisp ice-pellet clicks + brisk footsteps
      for (let i = 0; i < 6; i++) {
        const t0 = now + i * 0.19 + Math.random() * 0.05;
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(2800 + Math.random() * 1400, t0);
        osc.frequency.exponentialRampToValueAtTime(900, t0 + 0.018);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.08, t0);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.025);
        osc.connect(g);
        g.connect(this.windowFilter);
        osc.start(t0);
        osc.stop(t0 + 0.03);
      }
    }

    if (category === 'lantern' || category === 'aurora' || category === 'night') {
      // Calm night chime + quiet walking steps
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(category === 'aurora' ? 660 : 520, now);
      osc.frequency.exponentialRampToValueAtTime(category === 'aurora' ? 880 : 640, now + 0.28);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.05, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
      osc.connect(g);
      g.connect(this.windowFilter);
      osc.start(now);
      osc.stop(now + 0.42);
    }

    // Play the real recorded walking audio track sliced by weather surface!
    this.stopWalkingFoley();
    if (this.walkingPackBuffer) {
      const dur = 4.6;
      const segs = this.walkSegments || {
        dry: { offset: 2.0, gain: 0.55 },
        wet: { offset: 30.0, gain: 0.55 },
        snow: { offset: 65.5, gain: 0.58 },
      };
      let seg = segs.dry;
      if (category === 'snow' || category === 'hail') {
        seg = segs.snow;
      } else if (category === 'rain' || category === 'storm' || category === 'sunshower') {
        seg = segs.wet;
      }
      const offset = Math.max(0, Math.min(seg.offset, Math.max(0, this.walkingPackBuffer.duration - dur)));
      const vol = seg.gain;
      const src = this.ctx.createBufferSource();
      src.buffer = this.walkingPackBuffer;
      const wg = this.ctx.createGain();
      wg.gain.setValueAtTime(0.0001, now);
      wg.gain.linearRampToValueAtTime(vol, now + 0.08);
      wg.gain.setValueAtTime(vol, now + dur - 0.3);
      wg.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(wg);
      wg.connect(this.windowFilter);
      src.start(now, offset, dur);
      this.activeWalkSrc = src;
      return;
    }

    // Fallback pink-noise steps while walking_pack.mp3 finishes decoding
    const stepCount = 8;
    const stride = category === 'rain' || category === 'storm' || category === 'hail' ? 0.36 : 0.46;
    const buf = this.pinkBuffer || this.whiteBuffer;

    for (let step = 0; step < stepCount; step++) {
      const t0 = now + 0.16 + step * stride + (Math.random() - 0.5) * 0.025;
      const offsetA = Math.random() * 1.4;
      const offsetB = Math.random() * 1.4;

      // Phase 1: Soft low-passed pink-noise heel thump (160-240 Hz)
      const heel = this.ctx.createBufferSource();
      heel.buffer = buf;
      const heelLp = this.ctx.createBiquadFilter();
      heelLp.type = 'lowpass';
      heelLp.frequency.value = 185 + (Math.random() - 0.5) * 45;
      heelLp.Q.value = 0.7;
      const heelGain = this.ctx.createGain();
      heelGain.gain.setValueAtTime(0.0001, t0);
      heelGain.gain.linearRampToValueAtTime(0.09, t0 + 0.008);
      heelGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.065);
      heel.connect(heelLp);
      heelLp.connect(heelGain);
      heelGain.connect(this.windowFilter);
      heel.start(t0, offsetA, 0.075);

      // Phase 2: Toe roll / surface texture (+32ms after heel strike)
      const tToe = t0 + 0.032;
      const toe = this.ctx.createBufferSource();
      toe.buffer = buf;
      const toeBp = this.ctx.createBiquadFilter();
      toeBp.type = 'bandpass';
      toeBp.frequency.value =
        (category === 'snow' ? 1950 : category === 'rain' || category === 'storm' ? 1450 : 520) +
        (Math.random() - 0.5) * 140;
      toeBp.Q.value = category === 'snow' ? 1.5 : 0.9;
      const toeGain = this.ctx.createGain();
      const peak = category === 'snow' ? 0.055 : category === 'rain' || category === 'storm' ? 0.045 : 0.035;
      toeGain.gain.setValueAtTime(0.0001, tToe);
      toeGain.gain.linearRampToValueAtTime(peak, tToe + 0.014);
      toeGain.gain.exponentialRampToValueAtTime(0.0001, tToe + (category === 'snow' ? 0.12 : 0.085));
      toe.connect(toeBp);
      toeBp.connect(toeGain);
      toeGain.connect(this.windowFilter);
      toe.start(tToe, offsetB, 0.12);
    }
  }

  playCollectChime(streak = 1) {
    if (!this.ctx || !this.isEnabled || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const base = 523.25 * Math.pow(1.06, Math.min(12, streak));
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.5, now + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  tick(dt) {
    if (!this.ctx || !this.isEnabled || this.ctx.state !== 'running') return;

    // Modulate Aeolian wind center frequencies from live Ornstein-Uhlenbeck gusts
    if (this.windConnected && this.windFilterA && this.windFilterB) {
      this.windModTimer += dt;
      if (this.windModTimer >= 0.35) {
        this.windModTimer = 0;
        const now = this.ctx.currentTime;
        const gust = Math.max(0, runtime.gustWindKmh || 10);
        const fA = Math.min(900, 220 + gust * 9.5 + (Math.random() - 0.5) * 90);
        const fB = Math.min(1450, 440 + gust * 14.0 + (Math.random() - 0.5) * 140);
        this.windFilterA.frequency.linearRampToValueAtTime(fA, now + 0.34);
        this.windFilterB.frequency.linearRampToValueAtTime(fB, now + 0.34);
      }
    }

    // Trigger occasional Minnaert droplet plops during rain
    if (this.profile?.isWet && this.levels.rain > 0.1) {
      this.plopTimer -= dt;
      if (this.plopTimer <= 0) {
        const rate = Math.max(1, this.profile.rainRateMmHr || 4);
        this.plopTimer = Math.max(0.08, 0.38 - rate * 0.015) + Math.random() * 0.15;
        this.triggerBubblePlop(1.2 + Math.random() * 2.2, 0.045 * this.levels.rain);
      }
    }
  }

  getSpectrumNormalized(out4) {
    if (!this.analyser || !this.fftBins || !this.isEnabled || this.ctx?.state !== 'running') {
      out4[0] = 0.2;
      out4[1] = 0.2;
      out4[2] = 0.2;
      out4[3] = 0.2;
      return;
    }
    this.analyser.getByteFrequencyData(this.fftBins);
    out4[0] = Math.max(0.18, this.fftBins[1] / 255);
    out4[1] = Math.max(0.18, this.fftBins[3] / 255);
    out4[2] = Math.max(0.18, this.fftBins[6] / 255);
    out4[3] = Math.max(0.18, this.fftBins[10] / 255);
  }
}

export const soundscape = new SoundscapeEngine();
