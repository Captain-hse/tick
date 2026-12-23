import type { Player } from '../types';

const MUTE_STORAGE_KEY = 'ttt3d_sound_muted';

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as Window & { webkitAudioContext?: AudioContextCtor };
  return window.AudioContext ?? w.webkitAudioContext ?? null;
}

function readPersistedMute(): boolean {
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writePersistedMute(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // Ignore storage errors in restricted browsing modes
  }
}

function jitter(center: number, spread: number): number {
  return center * (1 + (Math.random() * 2 - 1) * spread);
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted: boolean;

  constructor() {
    this.muted = readPersistedMute();
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Ignore autoplay resume errors until next user gesture
      });
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    writePersistedMute(muted);
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.88, now, 0.015);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public playMove(player: Player): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    if (player === 'X') {
      this.playTitaniumThud(ctx);
    } else {
      this.playPorcelainClick(ctx);
    }
  }

  public playThreat(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + 0.005;
    // Subtle chess-like two-tone alert (D5 -> A5)
    this.playChamberTone(ctx, now, 587.33, 0.14, 0.075, 'triangle', 0.3);
    this.playChamberTone(ctx, now + 0.095, 880.0, 0.22, 0.068, 'sine', 0.35);
  }

  public playVictory(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + 0.01;
    // Warm chamber Dmaj9 arpeggiated chord
    const notes = [293.66, 369.99, 440.0, 554.37, 659.25];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.055;
      this.playChamberTone(ctx, start, freq, 1.35, 0.072 - idx * 0.006, 'triangle', 0.55);
      this.playChamberTone(ctx, start, freq * 2, 0.65, 0.018, 'sine', 0.5);
    });
  }

  public playDraw(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + 0.01;
    this.playChamberTone(ctx, now, 440.0, 0.38, 0.065, 'sine', 0.4);
    this.playChamberTone(ctx, now + 0.16, 329.63, 0.55, 0.06, 'triangle', 0.45);
  }

  public playSwap(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + 0.005;
    this.playShortTap(ctx, now, 340, 210, 0.055, 0.12);
    this.playShortTap(ctx, now + 0.075, 460, 310, 0.065, 0.13);
  }

  public playUndo(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + 0.004;
    this.playShortTap(ctx, now, 280, 165, 0.06, 0.11);
  }

  public playUiTick(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(jitter(1650, 0.04), now);
    osc.frequency.exponentialRampToValueAtTime(720, now + 0.018);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.038, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);

    osc.connect(gain);
    this.connectToOutput(gain, 0.05);

    osc.start(now);
    osc.stop(now + 0.024);
  }

  private playTitaniumThud(ctx: AudioContext): void {
    const now = ctx.currentTime + 0.002;

    // 1. Dense low-mid marble impact body
    const bodyOsc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    const bodyFilter = ctx.createBiquadFilter();
    bodyOsc.type = 'triangle';
    bodyOsc.frequency.setValueAtTime(jitter(172, 0.04), now);
    bodyOsc.frequency.exponentialRampToValueAtTime(jitter(74, 0.04), now + 0.075);

    bodyFilter.type = 'lowpass';
    bodyFilter.frequency.setValueAtTime(jitter(520, 0.08), now);

    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.linearRampToValueAtTime(0.34, now + 0.003);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

    bodyOsc.connect(bodyFilter);
    bodyFilter.connect(bodyGain);
    this.connectToOutput(bodyGain, 0.18);

    bodyOsc.start(now);
    bodyOsc.stop(now + 0.12);

    // 2. Contact transient (marble stone slap)
    this.playFilteredNoiseBurst(ctx, now, jitter(980, 0.1), 1.4, 0.028, 0.16, 0.12);

    // 3. Muted titanium metallic overtone
    const metalOsc1 = ctx.createOscillator();
    const metalOsc2 = ctx.createOscillator();
    const metalFilter = ctx.createBiquadFilter();
    const metalGain = ctx.createGain();

    metalOsc1.type = 'sine';
    metalOsc2.type = 'sine';
    const baseMetal = jitter(1140, 0.035);
    metalOsc1.frequency.setValueAtTime(baseMetal, now);
    metalOsc2.frequency.setValueAtTime(baseMetal * 1.54, now);

    metalFilter.type = 'bandpass';
    metalFilter.frequency.setValueAtTime(jitter(1420, 0.06), now);
    metalFilter.Q.setValueAtTime(2.6, now);

    metalGain.gain.setValueAtTime(0.0001, now);
    metalGain.gain.linearRampToValueAtTime(0.042, now + 0.003);
    metalGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);

    metalOsc1.connect(metalFilter);
    metalOsc2.connect(metalFilter);
    metalFilter.connect(metalGain);
    this.connectToOutput(metalGain, 0.28);

    metalOsc1.start(now);
    metalOsc2.start(now);
    metalOsc1.stop(now + 0.095);
    metalOsc2.stop(now + 0.095);
  }

  private playPorcelainClick(ctx: AudioContext): void {
    const now = ctx.currentTime + 0.002;

    // 1. Rounded hollow ceramic/wood-like thud
    const bodyOsc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    const bodyFilter = ctx.createBiquadFilter();

    bodyOsc.type = 'sine';
    bodyOsc.frequency.setValueAtTime(jitter(258, 0.045), now);
    bodyOsc.frequency.exponentialRampToValueAtTime(jitter(118, 0.04), now + 0.058);

    bodyFilter.type = 'lowpass';
    bodyFilter.frequency.setValueAtTime(jitter(840, 0.08), now);

    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.linearRampToValueAtTime(0.28, now + 0.0025);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);

    bodyOsc.connect(bodyFilter);
    bodyFilter.connect(bodyGain);
    this.connectToOutput(bodyGain, 0.16);

    bodyOsc.start(now);
    bodyOsc.stop(now + 0.095);

    // 2. Crisp porcelain glaze click transient
    const clickOsc = ctx.createOscillator();
    const clickGain = ctx.createGain();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(jitter(2480, 0.05), now);
    clickOsc.frequency.exponentialRampToValueAtTime(jitter(1280, 0.05), now + 0.022);

    clickGain.gain.setValueAtTime(0.0001, now);
    clickGain.gain.linearRampToValueAtTime(0.068, now + 0.0015);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

    clickOsc.connect(clickGain);
    this.connectToOutput(clickGain, 0.22);

    clickOsc.start(now);
    clickOsc.stop(now + 0.038);

    // 3. Soft ceramic micro-tap noise
    this.playFilteredNoiseBurst(ctx, now, jitter(2150, 0.09), 2.0, 0.018, 0.11, 0.15);
  }

  private playFilteredNoiseBurst(
    ctx: AudioContext,
    startTime: number,
    freq: number,
    q: number,
    duration: number,
    peakGain: number,
    reverbSend: number,
  ): void {
    if (!this.noiseBuffer) return;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, startTime);
    filter.Q.setValueAtTime(q, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    this.connectToOutput(gain, reverbSend);

    src.start(startTime);
    src.stop(startTime + duration + 0.01);
  }

  private playShortTap(
    ctx: AudioContext,
    startTime: number,
    startFreq: number,
    endFreq: number,
    duration: number,
    peakGain: number,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(jitter(startFreq, 0.03), startTime);
    osc.frequency.exponentialRampToValueAtTime(jitter(endFreq, 0.03), startTime + duration);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    this.connectToOutput(gain, 0.18);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }

  private playChamberTone(
    ctx: AudioContext,
    startTime: number,
    freq: number,
    duration: number,
    peakGain: number,
    type: OscillatorType,
    reverbSend: number,
  ): void {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(2800, freq * 3.2), startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(420, freq * 1.3), startTime + duration);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filter);
    filter.connect(gain);
    this.connectToOutput(gain, reverbSend);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private connectToOutput(node: AudioNode, reverbSend = 0.16): void {
    if (!this.ctx || !this.dryGain || !this.wetGain) return;
    node.connect(this.dryGain);
    if (reverbSend > 0 && this.reverbNode) {
      const send = this.ctx.createGain();
      send.gain.value = reverbSend;
      node.connect(send);
      send.connect(this.reverbNode);
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;

    const ctx = new Ctor();
    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0 : 0.88;
    masterGain.connect(ctx.destination);

    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.92;
    dryGain.connect(masterGain);

    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.24;
    wetGain.connect(masterGain);

    const reverbNode = ctx.createConvolver();
    reverbNode.buffer = this.createStudioImpulse(ctx, 0.44, 2.8);
    reverbNode.connect(wetGain);

    this.ctx = ctx;
    this.masterGain = masterGain;
    this.dryGain = dryGain;
    this.wetGain = wetGain;
    this.reverbNode = reverbNode;
    this.noiseBuffer = this.createNoiseBuffer(ctx, 0.12);

    return ctx;
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private createStudioImpulse(
    ctx: AudioContext,
    durationSec: number,
    decayPower: number,
  ): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decayPower);
        const white = Math.random() * 2 - 1;
        // One-pole lowpass damping for warm studio stone reflections
        lp = lp * 0.72 + white * 0.28;
        data[i] = lp * env;
      }
    }
    return impulse;
  }
}
