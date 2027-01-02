class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.reverbSend = null;
    this.ambienceGain = null;
    this.ambienceOsc = null;
    this.ambienceNoise = null;
    this.paTimer = null;
    this.ambienceMode = 'off';
    this.muted = false;
    this.volume = 0.85;
    this.sfxVolume = 1.25;
    this.musicVolume = 0.7;
    this.ambienceEnabled = true;

    // Adaptive Beat-Synced Music Sequencer
    this.musicTimer = null;
    this.musicActive = false;
    this.bpm = 124;
    this.stepIndex = 0;
    this.nextNoteTime = 0;
    this.lastBeatAudioTime = 0;
    this.juiceIntensity = 0; // 0..1 based on killstreak / combat / ultimates
    this.duelBoost = 0; // decays smoothly when combat happens
  }

  ensureCtx() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume * 1.25;

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVolume;
      this.sfxGain.connect(this.masterGain);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicVolume;
      this.musicGain.connect(this.masterGain);

      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -4;
      comp.knee.value = 10;
      comp.ratio.value = 3.2;
      comp.attack.value = 0.001;
      comp.release.value = 0.1;
      this.masterGain.connect(comp);
      comp.connect(this.ctx.destination);

      this.gunBus = this.ctx.createGain();
      this.gunBus.gain.value = 1.15;
      if (typeof this.ctx.createWaveShaper === 'function') {
        const shaper = this.ctx.createWaveShaper();
        const k = 28;
        const nSamples = 1024;
        const curve = new Float32Array(nSamples);
        for (let i = 0; i < nSamples; i++) {
          const x = (i * 2) / nSamples - 1;
          curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
        }
        shaper.curve = curve;
        shaper.oversample = '2x';
        this.gunBus.connect(shaper);
        shaper.connect(this.sfxGain);
      } else {
        this.gunBus.connect(this.sfxGain);
      }

      const irLen = Math.floor(this.ctx.sampleRate * 0.72);
      const irBuf = this.ctx.createBuffer(2, irLen, this.ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = irBuf.getChannelData(ch);
        for (let i = 0; i < irLen; i++) {
          const early = i < 900 && i % 190 === 0 ? 0.55 : 0;
          d[i] = (Math.random() * 2 - 1) * (Math.pow(1 - i / irLen, 2.4) * 0.42 + early);
        }
      }
      const convolver = this.ctx.createConvolver();
      convolver.buffer = irBuf;
      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.36;
      this.reverbSend.connect(convolver);
      convolver.connect(this.sfxGain);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(this.muted ? 0 : this.volume * 1.25, this.ctx.currentTime);
    }
  }

  setSfxVolume(vol) {
    this.sfxVolume = Math.max(0, Math.min(1.5, vol));
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setValueAtTime(this.sfxVolume, this.ctx.currentTime);
    }
  }

  setMusicVolume(vol) {
    this.musicVolume = Math.max(0, Math.min(1, vol));
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setValueAtTime(this.musicVolume, this.ctx.currentTime);
    }
  }

  setAmbienceEnabled(enabled) {
    this.ambienceEnabled = Boolean(enabled);
    if (!this.ambienceEnabled) {
      this.stopAmbienceNodes();
      if (this.ambienceMode === 'game' && !this.muted) {
        this.startMusic();
      }
    } else if (this.ambienceMode !== 'off' && !this.muted) {
      this.startAmbience(this.ambienceMode);
    }
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(muted ? 0 : this.volume * 1.25, this.ctx.currentTime);
    }
    if (muted) {
      this.stopAmbience();
      this.stopMusic();
    } else if (this.ambienceMode !== 'off') {
      this.startAmbience(this.ambienceMode);
      if (this.ambienceMode === 'game') this.startMusic();
    }
  }

  setJuiceIntensity(norm) {
    this.juiceIntensity = Math.max(0, Math.min(1, norm));
  }

  triggerCombatIntensity() {
    this.duelBoost = Math.min(1, this.duelBoost + 0.55);
  }

  /**
   * Returns 0..1 indicating proximity to the beat (1.0 = dead on beat, > 0.55 = Critical Squeeze!).
   */
  getBeatAlignment() {
    if (!this.ctx || !this.musicActive) {
      // Fallback beat grid on performance.now() if muted/unstarted
      const beatSec = 60 / this.bpm;
      const t = (performance.now() / 1000) % beatSec;
      const dist = Math.min(t, beatSec - t);
      return Math.max(0, 1 - dist / 0.14);
    }
    const beatSec = 60 / this.bpm;
    const elapsed = Math.max(0, this.ctx.currentTime - this.lastBeatAudioTime);
    const mod = elapsed % beatSec;
    const dist = Math.min(mod, beatSec - mod);
    return Math.max(0, 1 - dist / 0.135);
  }

  getBeatPulseValue() {
    const beatSec = 60 / this.bpm;
    const time = this.ctx && this.musicActive ? this.ctx.currentTime - this.lastBeatAudioTime : performance.now() / 1000;
    const phase = ((time % beatSec) + beatSec) % beatSec;
    return Math.max(0, 1 - phase / (beatSec * 0.45));
  }

  startMusic() {
    if (this.muted) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;

    this.musicActive = true;
    this.stepIndex = 0;
    this.nextNoteTime = ctx.currentTime + 0.05;
    this.lastBeatAudioTime = this.nextNoteTime;

    clearInterval(this.musicTimer);
    this.musicTimer = setInterval(() => {
      if (!this.musicActive || this.muted || !this.ctx) return;
      this.duelBoost = Math.max(0, this.duelBoost - 0.015);
      const intensity = Math.max(this.juiceIntensity, this.duelBoost);
      this.bpm = Math.round(124 + intensity * 18); // Scales smoothly 124 -> 142 BPM!
      const stepSec = 60 / this.bpm / 4; // 16th note

      while (this.nextNoteTime < this.ctx.currentTime + 0.12) {
        this.scheduleMusicStep(this.stepIndex, this.nextNoteTime, intensity);
        if (this.stepIndex % 4 === 0) {
          this.lastBeatAudioTime = this.nextNoteTime;
        }
        this.nextNoteTime += stepSec;
        this.stepIndex = (this.stepIndex + 1) % 16;
      }
    }, 30);
  }

  stopMusic() {
    this.musicActive = false;
    clearInterval(this.musicTimer);
    this.musicTimer = null;
  }

  scheduleMusicStep(step, time, intensity) {
    if (!this.ctx || !this.masterGain) return;
    const bassNotes = [55, 55, 65.41, 55, 73.42, 55, 82.41, 65.41]; // Funky A1 groove
    const leadNotes = [220, 261.63, 329.63, 392, 440, 392, 329.63, 293.66];

    // 1. Kick on every quarter beat (kept punchy underneath loud gunshots)
    if (step % 4 === 0 || (intensity > 0.55 && step === 14)) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(115, time);
      osc.frequency.exponentialRampToValueAtTime(38, time + 0.11);
      gain.gain.setValueAtTime(0.075 + intensity * 0.04, time);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.12);
      osc.connect(gain);
      gain.connect(this.musicGain || this.masterGain);
      osc.start(time);
      osc.stop(time + 0.13);
    }

    // 2. Groovy Bassline on 8th notes
    if (step % 2 === 0) {
      const freq = bassNotes[(step / 2) % bassNotes.length];
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, time);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(320 + intensity * 450, time);
      gain.gain.setValueAtTime(0.045, time);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.musicGain || this.masterGain);
      osc.start(time);
      osc.stop(time + 0.15);
    }

    // 3. Snare / Clap on beats 4 & 12 when combat/juice ramps up
    if ((step === 4 || step === 12) && intensity > 0.2) {
      this.noiseBurstAt(time, 0.09, 0.03 + intensity * 0.025, 'bandpass', 1850);
    }

    // 4. Crisp Hi-Hat on offbeats (and 16ths when frantic!)
    if (step % 2 === 1 || intensity > 0.65) {
      this.noiseBurstAt(time, 0.03, 0.014 + intensity * 0.015, 'highpass', 5400);
    }

    // 5. Energetic Synth Arp Layer at high juice intensity / duels
    if (intensity > 0.45 && step % 2 === 0) {
      const f = leadNotes[(step / 2) % leadNotes.length] * (intensity > 0.8 ? 2 : 1);
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, time);
      gain.gain.setValueAtTime(0.028 * intensity, time);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.09);
      osc.connect(gain);
      gain.connect(this.musicGain || this.masterGain);
      osc.start(time);
      osc.stop(time + 0.1);
    }
  }

  noiseBurstAt(time, duration, gainPeak, filterType, freqHz) {
    if (!this.ctx || !this.masterGain) return;
    const size = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, size, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < size; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / size);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freqHz;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain || this.masterGain);
    src.start(time);
  }

  startAmbience(mode = 'lobby') {
    this.ambienceMode = mode;
    if (this.muted) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;

    this.stopAmbienceNodes();

    if (this.ambienceEnabled) {
      const ambGain = ctx.createGain();
      ambGain.gain.value = mode === 'game' ? 0.036 : 0.028;
      ambGain.connect(this.sfxGain || this.masterGain);
      this.ambienceGain = ambGain;

      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.025 * white) / 1.025;
        data[i] = lastOut * 2.8;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = mode === 'game' ? 380 : 280;

      noise.connect(filter);
      filter.connect(ambGain);
      noise.start();
      this.ambienceNoise = noise;

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = mode === 'game' ? 60 : 110;
      const oscGain = ctx.createGain();
      oscGain.gain.value = mode === 'game' ? 0.1 : 0.08;
      osc.connect(oscGain);
      oscGain.connect(ambGain);
      osc.start();
      this.ambienceOsc = osc;
    }

    clearInterval(this.paTimer);
    if (mode === 'game') {
      this.startMusic();
      if (this.ambienceEnabled) {
        this.paTimer = setInterval(() => {
          if (!this.muted && this.ambienceMode === 'game' && this.ambienceEnabled) {
            this.tone(784, 784, 0.28, 'sine', 0.026, 0, true);
            this.tone(659, 659, 0.36, 'sine', 0.024, 0.24, true);
          }
        }, 26000);
      }
    } else {
      this.stopMusic();
    }
  }

  stopAmbienceNodes() {
    clearInterval(this.paTimer);
    try { this.ambienceNoise?.stop(); } catch {}
    try { this.ambienceOsc?.stop(); } catch {}
    this.ambienceNoise = null;
    this.ambienceOsc = null;
    this.ambienceGain = null;
  }

  stopAmbience() {
    this.stopAmbienceNodes();
  }

  tone(freqStart, freqEnd, duration, type = 'triangle', gainPeak = 0.14, delay = 0, useReverb = false) {
    const ctx = this.ensureCtx();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.sfxGain || this.masterGain);
    if (useReverb && this.reverbSend) {
      gain.connect(this.reverbSend);
    }
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  noiseBurst(duration, gainPeak = 0.08, filterType = 'highpass', freqHz = 1200, delay = 0, useReverb = false) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const size = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, size, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < size; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / size, 1.5);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freqHz;

    const start = ctx.currentTime + delay;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain || this.masterGain);
    if (useReverb && this.reverbSend) {
      gain.connect(this.reverbSend);
    }
    src.start(start);
  }

  clickCycle() {
    this.tone(440, 700, 0.065, 'triangle', 0.1);
  }

  startClick() {
    this.tone(330, 880, 0.14, 'sawtooth', 0.11, 0, true);
    this.tone(660, 1220, 0.16, 'triangle', 0.12, 0.07, true);
  }

  ballisticNoise(duration, gainPeak, filterType, freqStart, freqEnd, delay = 0, reverbMix = 0.35) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const size = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, size, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < size; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / size, 1.15);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    const start = ctx.currentTime + delay;
    filter.frequency.setValueAtTime(freqStart, start);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(60, freqEnd), start + duration);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(gainPeak, start + 0.0018);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.gunBus || this.masterGain);
    if (this.reverbSend && reverbMix > 0) {
      const send = ctx.createGain();
      send.gain.value = reverbMix;
      gain.connect(send);
      send.connect(this.reverbSend);
    }
    src.start(start);
  }

  ballisticPunch(freqStart, freqEnd, duration, gainPeak, type = 'sine', delay = 0) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.gunBus || this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.015);
  }

  scopeToggle(scoped) {
    this.tone(scoped ? 1150 : 920, scoped ? 1680 : 620, 0.055, 'triangle', 0.11, 0, false);
    this.noiseBurst(0.025, 0.08, 'highpass', 3600, 0, false);
  }

  botShoot(distance = 14) {
    const atten = Math.max(0.06, Math.min(0.45, 1.0 - distance / 34)) * 0.48;
    this.ballisticNoise(0.08, atten, 'bandpass', 3200, 850, 0, 0.45);
    this.ballisticPunch(145, 42, 0.06, atten * 0.7, 'sawtooth', 0);
  }

  shoot(arsenalId = 'rifle', critSqueeze = false) {
    if (critSqueeze) {
      this.ballisticPunch(115, 36, 0.16, 0.45, 'sine', 0);
      this.tone(940, 1420, 0.08, 'triangle', 0.12, 0);
    }
    if (arsenalId === 'watermelon') {
      // Heavy thunderous anti-materiel launcher boom
      this.ballisticPunch(110, 26, 0.24, 0.95, 'sawtooth', 0);
      this.ballisticPunch(68, 22, 0.28, 0.85, 'sine', 0);
      this.ballisticNoise(0.18, 0.92, 'lowpass', 1850, 280, 0, 0.65);
      this.ballisticNoise(0.42, 0.36, 'bandpass', 950, 320, 0.04, 0.8);
    } else if (arsenalId === 'boomerang') {
      // High-velocity supersonic whip + crack
      this.ballisticNoise(0.11, 0.68, 'bandpass', 4200, 1100, 0, 0.4);
      this.ballisticPunch(420, 110, 0.09, 0.48, 'triangle', 0);
    } else if (arsenalId === 'citrus') {
      // Loud pressurized high-bar chamber blast
      this.ballisticPunch(195, 52, 0.11, 0.72, 'sawtooth', 0);
      this.ballisticNoise(0.13, 0.82, 'bandpass', 4800, 1400, 0, 0.45);
      this.ballisticNoise(0.05, 0.55, 'highpass', 3800, 2600, 0, 0.15);
    } else if (arsenalId === 'puree') {
      // Heavy thumper cannon slam
      this.ballisticPunch(165, 42, 0.13, 0.84, 'sawtooth', 0);
      this.ballisticNoise(0.12, 0.78, 'lowpass', 2400, 480, 0, 0.55);
      this.ballisticPunch(1900, 560, 0.032, 0.34, 'triangle', 0.014);
    } else {
      // LOUD realistic CS2/Valorant NATO-style tactical rifle gunshot!
      // Layer 1: Punchy chamber explosion
      this.ballisticPunch(155, 34, 0.095, 0.88, 'sawtooth', 0);
      this.ballisticPunch(92, 28, 0.11, 0.72, 'sine', 0);
      // Layer 2: Supersonic muzzle crack (0-28ms)
      this.ballisticNoise(0.095, 1.05, 'bandpass', 5400, 950, 0, 0.35);
      this.ballisticNoise(0.035, 0.72, 'highpass', 4600, 3200, 0, 0.1);
      // Layer 3: Sharp metallic bolt cycle clack (12ms)
      this.ballisticPunch(2150, 640, 0.032, 0.38, 'triangle', 0.012);
      // Layer 4: Supermarket hall echo tail
      this.ballisticNoise(0.42, 0.32, 'bandpass', 1100, 380, 0.035, 0.85);
    }
  }

  watermelonShatter() {
    this.tone(180, 48, 0.18, 'triangle', 0.22, 0, true);
    this.noiseBurst(0.16, 0.2, 'bandpass', 1350, 0, true);
  }

  grenadeThrow() {
    this.tone(280, 560, 0.11, 'sine', 0.1);
  }

  grenadeCluster() {
    this.tone(140, 38, 0.26, 'sawtooth', 0.24, 0, true);
    this.noiseBurst(0.22, 0.22, 'lowpass', 1800, 0, true);
    this.tone(620, 1280, 0.12, 'triangle', 0.11, 0.04);
  }

  toasterBounce() {
    this.tone(240, 980, 0.22, 'sine', 0.16, 0, true);
    this.tone(520, 1180, 0.15, 'triangle', 0.1, 0.03);
  }

  blenderShred() {
    this.tone(95, 420, 0.35, 'sawtooth', 0.22, 0, true);
    this.noiseBurst(0.32, 0.2, 'bandpass', 1200, 0, true);
  }

  smoothiePickup() {
    this.tone(587, 880, 0.11, 'sine', 0.13, 0);
    this.tone(880, 1174, 0.15, 'triangle', 0.11, 0.07);
  }

  meleeDraw() {
    this.tone(980, 1780, 0.08, 'sine', 0.09, 0, true);
    this.noiseBurst(0.05, 0.07, 'highpass', 3400, 0, true);
  }

  meleeSlash(heavy = false) {
    this.noiseBurst(heavy ? 0.14 : 0.09, heavy ? 0.16 : 0.11, 'bandpass', heavy ? 1100 : 1850, 0, true);
    this.tone(heavy ? 320 : 480, 95, heavy ? 0.14 : 0.09, 'triangle', 0.1);
  }

  meleeHit() {
    this.tone(160, 52, 0.09, 'triangle', 0.22, 0, true);
    this.noiseBurst(0.07, 0.16, 'bandpass', 1100, 0, true);
  }

  // Wet squish foley for body hits
  hit() {
    this.tone(420, 190, 0.055, 'sine', 0.13);
    this.noiseBurst(0.05, 0.11, 'bandpass', 1150);
  }

  // Crisp apple crunch + seed pop for headshots!
  headshot() {
    this.noiseBurst(0.055, 0.18, 'bandpass', 2800, 0, true);
    this.tone(2450, 1850, 0.11, 'sine', 0.2, 0, true);
    this.tone(1200, 420, 0.05, 'triangle', 0.14, 0.01);
  }

  bulletCamStart() {
    this.tone(180, 42, 0.55, 'sine', 0.24, 0, true);
    this.noiseBurst(0.45, 0.09, 'lowpass', 520, 0, true);
  }

  bulletCamImpact() {
    this.tone(150, 36, 0.35, 'triangle', 0.28, 0, true);
    this.tone(2550, 1950, 0.22, 'sine', 0.22, 0, true);
    this.noiseBurst(0.14, 0.18, 'bandpass', 1800, 0, true);
  }

  juiceKill(streak = 1) {
    const scale = [523.25, 659.25, 783.99, 987.77, 1046.5];
    const base = scale[Math.min(streak - 1, scale.length - 1)];
    this.tone(base, base * 1.02, 0.26, 'sine', 0.16, 0, true);
    this.tone(base * 1.5, base * 1.52, 0.3, 'triangle', 0.12, 0.06, true);
    this.noiseBurst(0.11, 0.09, 'lowpass', 1200, 0, true);
  }

  reload() {
    this.tone(420, 260, 0.055, 'square', 0.075, 0);
    this.noiseBurst(0.04, 0.075, 'highpass', 2400, 0.42);
    this.tone(620, 880, 0.07, 'triangle', 0.095, 0.46);
    this.noiseBurst(0.05, 0.085, 'bandpass', 3000, 0.85, true);
  }

  inspect() {
    this.noiseBurst(0.04, 0.05, 'highpass', 2600, 0);
    this.tone(540, 720, 0.07, 'triangle', 0.06, 0.05);
  }

  footstep(pitchScale = 1, heavy = false) {
    this.noiseBurst(heavy ? 0.05 : 0.032, heavy ? 0.09 : 0.05, 'bandpass', (heavy ? 360 : 520) * pitchScale, 0, true);
    this.tone((heavy ? 85 : 110) * pitchScale, 48, heavy ? 0.04 : 0.025, 'sine', heavy ? 0.08 : 0.04);
  }

  slide() {
    this.noiseBurst(0.26, 0.11, 'bandpass', 950, 0, true);
    this.tone(240, 110, 0.22, 'sine', 0.06);
  }

  power() {
    this.tone(380, 820, 0.22, 'sine', 0.14, 0, true);
  }

  peelSlap() {
    this.tone(220, 90, 0.08, 'square', 0.1, 0, true);
    this.noiseBurst(0.06, 0.09, 'highpass', 1000, 0, true);
  }

  slip() {
    this.tone(480, 1450, 0.14, 'sine', 0.14, 0, true);
    this.tone(1450, 260, 0.24, 'sine', 0.14, 0.14, true);
  }

  iphoneFlex() {
    // Classic loud double notification ping!
    this.tone(1174, 1174, 0.11, 'sine', 0.18, 0, true);
    this.tone(1568, 1568, 0.22, 'sine', 0.18, 0.11, true);
    this.noiseBurst(0.035, 0.07, 'highpass', 2500);
  }

  bikeRev() {
    this.tone(110, 320, 0.25, 'sawtooth', 0.12, 0, true);
  }

  boulderRoll() {
    this.tone(140, 62, 0.22, 'triangle', 0.16, 0, true);
    this.noiseBurst(0.12, 0.09, 'lowpass', 450, 0, true);
  }

  stancePop() {
    this.tone(440, 920, 0.11, 'sine', 0.12, 0, true);
  }

  seedPop() {
    this.tone(420, 110, 0.14, 'sawtooth', 0.14, 0, true);
    this.noiseBurst(0.1, 0.12, 'highpass', 1400, 0, true);
  }

  citrusSpritz() {
    this.noiseBurst(0.26, 0.15, 'highpass', 2400, 0, true);
    this.tone(760, 520, 0.14, 'sine', 0.08);
  }
}

export const sfx = new SoundEngine();
