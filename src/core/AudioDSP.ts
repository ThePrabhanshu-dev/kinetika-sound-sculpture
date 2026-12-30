import { clamp, dbToLinear, MATERIALS, MAX_VOICES } from './Constants';
import { delaySeconds, degreeToMidi } from './MusicTheory';
import type { CameraBasis, CollisionAudioEvent, DelaySubdivision, MusicalScaleId, SculptureDocument } from './types';

const VOICE_SCALE = 0.3;

interface Voice {
  id: number;
  startTime: number;
  energy: number;
  tau: number;
  voiceGain: GainNode;
  nodes: AudioNode[];
  oscillators: OscillatorNode[];
  cleanupTimer: number;
  stolen: boolean;
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Procedural modal synthesis engine.
 *
 * [collision event] -> filtered noise exciter + parallel modal partials
 *   -> voice gain -> distance lowpass -> stereo panner
 *   -> dry + tempo ping-pong delay + algorithmic convolution reverb
 *   -> compressor/limiter -> master gain -> output / recorder / analyser.
 */
export class AudioDSP {
  private ctx: AudioContext | null = null;
  private enabled = false;
  private volume = 0.78;

  private masterSum: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private dryBus: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private reverbReturn: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private delaySend: GainNode | null = null;
  private delayReturn: GainNode | null = null;
  private delayL: DelayNode | null = null;
  private delayR: DelayNode | null = null;
  private rollingGain: GainNode | null = null;
  private rollingFilter: BiquadFilterNode | null = null;
  private rollingSource: AudioBufferSourceNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private voices: Voice[] = [];
  private voiceSerial = 0;
  private irBuiltDecay = -1;
  private irTimer = 0;

  private rootMidi = 60;
  private scaleId: MusicalScaleId = 'pentatonic_major';
  private bpm = 100;
  private reverbMix = 0.3;
  private reverbDecay = 3.2;
  private delayMix = 0.2;
  private delaySubdivision: DelaySubdivision = '1/8d';

  private camera: CameraBasis = { rightX: 1, rightZ: 0, camX: 0, camZ: 14, camY: 7 };
  private rollingVelocity = 0;
  private lastRollingAt = -1e9;
  private disposed = false;

  setDocument(doc: SculptureDocument): void {
    this.rootMidi = doc.rootMidi;
    this.scaleId = doc.scale;
    this.bpm = doc.bpm;
    this.reverbMix = clamp(doc.reverbMix, 0, 1);
    this.delayMix = clamp(doc.delayMix, 0, 0.7);
    this.delaySubdivision = doc.delaySubdivision;
    if (Math.abs(doc.reverbDecaySec - this.reverbDecay) > 0.001) {
      this.reverbDecay = clamp(doc.reverbDecaySec, 0.5, 8);
      if (this.ctx && Math.abs(this.reverbDecay - this.irBuiltDecay) > 0.04) {
        window.clearTimeout(this.irTimer);
        this.irTimer = window.setTimeout(() => this.rebuildIR(), 140);
      }
    }
    this.applyMixParameters();
  }

  setCameraBasis(basis: CameraBasis): void {
    this.camera = basis;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  getContext(): AudioContext | null {
    return this.ctx;
  }

  getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  getRecordStream(): MediaStream | null {
    return this.recordDest?.stream ?? null;
  }

  getSampleRate(): number {
    return this.ctx?.sampleRate ?? 48000;
  }

  getActiveVoices(): number {
    return this.voices.length;
  }

  async setEnabled(enabled: boolean): Promise<void> {
    this.enabled = enabled;
    if (enabled) {
      if (!this.ctx) this.createGraph();
      if (!this.ctx) return;
      try {
        await this.ctx.resume();
      } catch {
        /* browser may still keep the context suspended until the next gesture */
      }
      this.applyMixParameters();
      this.rampMaster(this.volume, 0.08);
      if (Math.abs(this.reverbDecay - this.irBuiltDecay) > 0.04) this.rebuildIR();
    } else if (this.ctx && this.masterGain) {
      this.rampMaster(0, 0.08);
    }
  }

  setVolume(volume: number): void {
    this.volume = clamp(volume, 0, 1);
    if (this.enabled) this.rampMaster(this.volume, 0.08);
  }

  private rampMaster(value: number, seconds: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const gain = this.masterGain.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(value, now + seconds);
  }

  // ---------------------------------------------------------------------------
  // Graph construction
  // ---------------------------------------------------------------------------

  private createGraph(): void {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    try {
      this.ctx = new Ctor({ latencyHint: 'interactive' });
    } catch {
      this.ctx = null;
      return;
    }
    const ctx = this.ctx;

    this.masterSum = ctx.createGain();
    this.masterSum.gain.value = 0.82;

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -6;
    this.compressor.knee.value = 12;
    this.compressor.ratio.value = 10;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.14;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0;

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.72;

    this.masterSum.connect(this.compressor);
    this.compressor.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);
    this.masterGain.connect(this.analyser);

    try {
      this.recordDest = ctx.createMediaStreamDestination();
      this.masterGain.connect(this.recordDest);
    } catch {
      this.recordDest = null;
    }

    this.dryBus = ctx.createGain();
    this.dryBus.gain.value = 0.92;
    this.dryBus.connect(this.masterSum);

    // Reverb send / convolution bus
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.62;
    this.convolver = ctx.createConvolver();
    this.convolver.normalize = false;
    this.reverbReturn = ctx.createGain();
    this.reverbReturn.gain.value = 0;
    this.reverbSend.connect(this.convolver);
    this.convolver.connect(this.reverbReturn);
    this.reverbReturn.connect(this.masterSum);

    // Tempo-synced ping-pong delay: mono send -> delay L -> delay R -> feedback.
    this.delaySend = ctx.createGain();
    this.delaySend.gain.value = 0.8;
    const delayMono = ctx.createGain();
    delayMono.channelCount = 1;
    delayMono.channelCountMode = 'explicit';
    delayMono.channelInterpretation = 'speakers';
    this.delaySend.connect(delayMono);

    this.delayL = ctx.createDelay(3.4);
    this.delayR = ctx.createDelay(3.4);
    const crossLR = ctx.createGain();
    crossLR.gain.value = 0.56;
    const crossRL = ctx.createGain();
    crossRL.gain.value = 0.42;
    const panL = ctx.createStereoPanner();
    panL.pan.value = -0.62;
    const panR = ctx.createStereoPanner();
    panR.pan.value = 0.62;
    this.delayReturn = ctx.createGain();
    this.delayReturn.gain.value = 0;
    delayMono.connect(this.delayL);
    this.delayL.connect(crossLR);
    crossLR.connect(this.delayR);
    this.delayR.connect(crossRL);
    crossRL.connect(this.delayL);
    this.delayL.connect(panL);
    this.delayR.connect(panR);
    panL.connect(this.delayReturn);
    panR.connect(this.delayReturn);
    this.delayReturn.connect(this.masterSum);

    // Continuous rolling-friction bus.
    this.noiseBuffer = this.createNoiseBuffer(ctx, 1.0);
    this.rollingSource = ctx.createBufferSource();
    this.rollingSource.buffer = this.noiseBuffer;
    this.rollingSource.loop = true;
    this.rollingFilter = ctx.createBiquadFilter();
    this.rollingFilter.type = 'bandpass';
    this.rollingFilter.frequency.value = 480;
    this.rollingFilter.Q.value = 1.35;
    const rollingTop = ctx.createBiquadFilter();
    rollingTop.type = 'lowpass';
    rollingTop.frequency.value = 2400;
    this.rollingGain = ctx.createGain();
    this.rollingGain.gain.value = 0;
    this.rollingSource.connect(this.rollingFilter);
    this.rollingFilter.connect(rollingTop);
    rollingTop.connect(this.rollingGain);
    this.rollingGain.connect(this.masterSum);
    try {
      this.rollingSource.start();
    } catch {
      /* noop */
    }

    this.irBuiltDecay = -1;
    this.rebuildIR();
    this.applyMixParameters();
  }

  private createNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    const random = rng(9173);
    for (let i = 0; i < length; i += 1) data[i] = random() * 2 - 1;
    return buffer;
  }

  private applyMixParameters(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.reverbReturn) {
      this.reverbReturn.gain.cancelScheduledValues(now);
      this.reverbReturn.gain.setTargetAtTime(this.reverbMix * 0.95, now, 0.04);
    }
    if (this.delayReturn) {
      this.delayReturn.gain.cancelScheduledValues(now);
      this.delayReturn.gain.setTargetAtTime(this.delayMix * 0.92, now, 0.04);
    }
    const d = clamp(delaySeconds(this.bpm, this.delaySubdivision), 0.04, 3.0);
    this.delayL?.delayTime.setTargetAtTime(d, now, 0.03);
    this.delayR?.delayTime.setTargetAtTime(d, now, 0.03);
  }

  private rebuildIR(): void {
    if (!this.ctx || !this.convolver) return;
    const ctx = this.ctx;
    const seconds = clamp(this.reverbDecay, 0.5, 8);
    const sr = ctx.sampleRate;
    const preDelay = Math.floor(sr * 0.012);
    const length = preDelay + Math.floor(sr * seconds);
    const buffer = ctx.createBuffer(2, length, sr);
    const reflections = [0.013, 0.024, 0.038, 0.057, 0.079, 0.109, 0.149];
    const reflectionGains = [0.72, 0.54, 0.47, 0.38, 0.3, 0.23, 0.16];

    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(channel);
      const random = rng(1931 + channel * 97);
      let low = 0;
      let low2 = 0;
      let sumSq = 0;
      for (let i = 0; i < length; i += 1) {
        if (i < preDelay) {
          data[i] = 0;
          continue;
        }
        const t = (i - preDelay) / sr;
        const env = Math.exp((-6.9078 * t) / seconds);
        const white = random() * 2 - 1;
        low += 0.3 * (white - low);
        low2 += 0.08 * (low - low2);
        const diffuse = (low - low2 * 0.6) * env * 0.62;
        // Velvet-noise grain gives a stone/timber gallery a tactile high end.
        const grainy = random() < 1900 / sr ? (random() < 0.5 ? -1 : 1) * env * 0.34 : 0;
        const fadeIn = Math.min(1, t / 0.02);
        const value = (diffuse + grainy) * fadeIn;
        data[i] = value;
        sumSq += value * value;
      }
      for (let r = 0; r < reflections.length; r += 1) {
        const offset = Math.floor(sr * (reflections[r] ?? 0) * (channel === 0 ? 1 : 1.037));
        const index = preDelay + offset;
        if (index < length) {
          data[index] = (data[index] ?? 0) + (reflectionGains[r] ?? 0.3) * (r % 2 === 0 ? 1 : -1) * 0.75;
        }
      }
      // Normalise by L2 energy so wet level stays stable across decay lengths.
      const norm = 1 / Math.sqrt(Math.max(sumSq, 1e-6));
      for (let i = 0; i < length; i += 1) data[i] = (data[i] ?? 0) * norm * 0.95;
    }

    this.convolver.buffer = buffer;
    this.irBuiltDecay = seconds;
  }

  // ---------------------------------------------------------------------------
  // Collision -> sound
  // ---------------------------------------------------------------------------

  handleEvents(events: CollisionAudioEvent[], nowMs: number): void {
    for (let i = 0; i < events.length; i += 1) {
      const event = events[i];
      if (!event) continue;
      if (
        (event.partType === 'brass_rail' || event.partType === 'helical_ramp' || event.partType === 'funnel_vortex') &&
        event.tangentSpeed > 0.4
      ) {
        if (nowMs - this.lastRollingAt > 400 || event.tangentSpeed > this.rollingVelocity) {
          this.rollingVelocity = Math.max(this.rollingVelocity, event.tangentSpeed);
          this.lastRollingAt = nowMs;
        }
      }
      if (!this.enabled || !this.ctx) continue;
      this.triggerVoice(event);
    }
  }

  private computePan(event: CollisionAudioEvent): { pan: number; distance: number } {
    if (event.panOverride !== undefined) {
      const dx = event.worldPos.x - this.camera.camX;
      const dy = event.worldPos.y - this.camera.camY;
      const dz = event.worldPos.z - this.camera.camZ;
      return { pan: clamp(event.panOverride, -1, 1), distance: Math.hypot(dx, dy, dz) };
    }
    const dx = event.worldPos.x - this.camera.camX;
    const dy = event.worldPos.y - this.camera.camY;
    const dz = event.worldPos.z - this.camera.camZ;
    const horizontal = Math.max(0.1, Math.hypot(dx, dz));
    const pan = clamp(((dx * this.camera.rightX + dz * this.camera.rightZ) / Math.max(3.5, horizontal)) * 0.94, -0.94, 0.94);
    return { pan, distance: Math.hypot(dx, dy, dz) };
  }

  private triggerVoice(event: CollisionAudioEvent): void {
    const ctx = this.ctx;
    if (!ctx || !this.dryBus || !this.reverbSend || !this.delaySend) return;
    const material = MATERIALS[event.materialB];
    const velocity = clamp(event.normalImpulse / 4.5, 0, 1);
    const amplitude = Math.pow(velocity, 0.72) * dbToLinear(event.gainDb);
    if (amplitude < 0.0015) return;

    const midi = degreeToMidi(this.rootMidi, this.scaleId, event.scaleDegree, event.octaveOffset);
    const f0 = 440 * Math.pow(2, (midi - 69) / 12);
    const { pan, distance } = this.computePan(event);
    const airCutoff = clamp(18000 * Math.pow(1800 / 18000, clamp(distance / 32, 0, 1)), 1800, 18000);
    const distanceGain = clamp(1 / (1 + Math.max(0, distance - 4) * 0.03), 0.38, 1);

    const now = ctx.currentTime + 0.006;
    if (this.voices.length >= MAX_VOICES) this.stealVoice(now);

    this.voiceSerial += 1;
    const voiceGain = ctx.createGain();
    const peak = amplitude * VOICE_SCALE * distanceGain;
    voiceGain.gain.setValueAtTime(0, now);
    voiceGain.gain.linearRampToValueAtTime(peak, now + 0.004);

    const distanceFilter = ctx.createBiquadFilter();
    distanceFilter.type = 'lowpass';
    distanceFilter.frequency.value = airCutoff;
    distanceFilter.Q.value = 0.4;

    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;

    voiceGain.connect(distanceFilter);
    distanceFilter.connect(panner);
    panner.connect(this.dryBus);
    panner.connect(this.reverbSend);
    panner.connect(this.delaySend);

    const nodes: AudioNode[] = [voiceGain, distanceFilter, panner];
    const oscillators: OscillatorNode[] = [];
    let longestDecay = 0.12;
    let weightedTau = 0;
    let weightSum = 0;

    const partialCount = Math.min(5, material.modalRatios.length);
    for (let i = 0; i < partialCount; i += 1) {
      const ratio = material.modalRatios[i] ?? 1;
      const frequency = f0 * ratio;
      if (frequency < 24 || frequency > 17500) continue;
      const baseGain = material.modalGains[i] ?? 0.2;
      const decay = clamp(material.modalDecays[i] ?? 0.5, 0.05, 7.5);
      const timbreTilt = i === 0 ? 1 : Math.pow(velocity, 0.13 * i);
      const partialGainValue = baseGain * timbreTilt;
      const tau = decay / 6.9078;
      const osc = ctx.createOscillator();
      osc.type = i === 0 && (material.id === 'rubber' || material.id === 'wood') ? 'triangle' : 'sine';
      osc.frequency.value = frequency;
      osc.detune.value = (i === 0 ? 0 : (i % 2 === 0 ? 1 : -1) * 1.8);
      const partialGain = ctx.createGain();
      partialGain.gain.setValueAtTime(0, now);
      partialGain.gain.linearRampToValueAtTime(partialGainValue, now + 0.002 + i * 0.0004);
      partialGain.gain.setTargetAtTime(0, now + 0.002 + i * 0.0004, tau);
      osc.connect(partialGain);
      partialGain.connect(voiceGain);
      osc.start(now);
      osc.stop(now + 0.006 + decay + 0.08);
      oscillators.push(osc);
      nodes.push(partialGain);
      longestDecay = Math.max(longestDecay, decay);
      weightedTau += tau * baseGain;
      weightSum += baseGain;
    }

    // Short filtered noise exciter; brighter with impact velocity.
    if (this.noiseBuffer) {
      const source = ctx.createBufferSource();
      source.buffer = this.noiseBuffer;
      const exciterFilter = ctx.createBiquadFilter();
      exciterFilter.type = 'lowpass';
      const cutoff = clamp(material.brightnessHz * (0.32 + 0.68 * velocity), 420, 15500);
      exciterFilter.frequency.setValueAtTime(cutoff * 1.6, now);
      exciterFilter.frequency.exponentialRampToValueAtTime(Math.max(300, cutoff * 0.55), now + 0.024);
      exciterFilter.Q.value = 0.8;
      const exciterGain = ctx.createGain();
      const exciterDuration = 0.004 + 0.014 * velocity;
      const exciterLevel = (0.11 + 0.14 * velocity) * (event.materialA === 'steel' ? 1.15 : 1);
      exciterGain.gain.setValueAtTime(0, now);
      exciterGain.gain.linearRampToValueAtTime(exciterLevel, now + 0.001);
      exciterGain.gain.exponentialRampToValueAtTime(0.0001, now + exciterDuration);
      source.connect(exciterFilter);
      exciterFilter.connect(exciterGain);
      exciterGain.connect(voiceGain);
      source.start(now, Math.random() * 0.8);
      source.stop(now + 0.06);
      nodes.push(source, exciterFilter, exciterGain);
    }

    const voice: Voice = {
      id: this.voiceSerial,
      startTime: now,
      energy: peak * Math.max(0.4, material.modalGains[0] ?? 1),
      tau: Math.max(0.03, weightedTau / Math.max(0.01, weightSum)),
      voiceGain,
      nodes,
      oscillators,
      cleanupTimer: 0,
      stolen: false,
    };
    voice.cleanupTimer = window.setTimeout(() => this.finishVoice(voice), (longestDecay + 0.16) * 1000);
    this.voices.push(voice);
  }

  private stealVoice(now: number): void {
    if (!this.ctx) return;
    let quietest: Voice | null = null;
    let quietestScore = Number.POSITIVE_INFINITY;
    for (const voice of this.voices) {
      const age = Math.max(0, now - voice.startTime);
      const residual = voice.energy * Math.exp(-age / voice.tau);
      // Quietest wins; a tiny age bonus makes ties go to the older voice.
      const score = residual - age * 0.0002;
      if (score < quietestScore) {
        quietestScore = score;
        quietest = voice;
      }
    }
    if (quietest) this.fadeOutVoice(quietest, now, 0.006);
  }

  private fadeOutVoice(voice: Voice, now: number, fadeSeconds: number): void {
    if (!this.ctx || voice.stolen) return;
    voice.stolen = true;
    const gain = voice.voiceGain.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(0, now + fadeSeconds);
    for (const osc of voice.oscillators) {
      try {
        osc.stop(now + fadeSeconds + 0.004);
      } catch {
        /* already stopped */
      }
    }
    this.voices = this.voices.filter((entry) => entry !== voice);
    window.clearTimeout(voice.cleanupTimer);
    voice.cleanupTimer = window.setTimeout(() => this.finishVoice(voice), (fadeSeconds + 0.03) * 1000);
  }

  private finishVoice(voice: Voice): void {
    window.clearTimeout(voice.cleanupTimer);
    this.voices = this.voices.filter((entry) => entry !== voice);
    for (const osc of voice.oscillators) {
      try {
        osc.stop();
      } catch {
        /* already stopped */
      }
    }
    for (const node of voice.nodes) {
      try {
        node.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    voice.nodes = [];
    voice.oscillators = [];
  }

  /** Call once per animation frame. Drives the quiet rolling-friction bus. */
  update(): void {
    if (!this.ctx || !this.rollingGain || !this.rollingFilter) return;
    const now = this.ctx.currentTime;
    const wall = performance.now();
    const active = this.enabled && wall - this.lastRollingAt < 190;
    const target = active ? Math.min(0.03, 0.004 + this.rollingVelocity * 0.0045) : 0;
    this.rollingGain.gain.setTargetAtTime(target, now, 0.055);
    this.rollingFilter.frequency.setTargetAtTime(340 + clamp(this.rollingVelocity, 0, 10) * 68, now, 0.09);
    this.rollingVelocity *= 0.94;
  }

  /** Reads the current post-master peak in dBFS from the analyser. */
  measurePeakDbfs(buffer: Float32Array): number {
    if (!this.analyser || !this.enabled) return -90;
    this.analyser.getFloatTimeDomainData(buffer);
    let peak = 0;
    for (let i = 0; i < buffer.length; i += 1) {
      const v = Math.abs(buffer[i] ?? 0);
      if (v > peak) peak = v;
    }
    if (peak < 1e-5) return -90;
    return Math.max(-90, Math.min(0, 20 * Math.log10(peak)));
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.clearTimeout(this.irTimer);
    for (const voice of Array.from(this.voices)) this.finishVoice(voice);
    this.voices = [];
    try {
      this.rollingSource?.stop();
    } catch {
      /* noop */
    }
    try {
      this.rollingSource?.disconnect();
      this.masterSum?.disconnect();
      this.compressor?.disconnect();
      this.masterGain?.disconnect();
      this.analyser?.disconnect();
      this.convolver?.disconnect();
      this.delayReturn?.disconnect();
      this.recordDest?.disconnect();
    } catch {
      /* noop */
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.masterSum = null;
    this.masterGain = null;
    this.compressor = null;
    this.analyser = null;
    this.convolver = null;
    this.rollingGain = null;
    this.rollingSource = null;
    this.recordDest = null;
  }
}
