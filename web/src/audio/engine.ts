import { chordBassMidi, chordMidi, chordStringMidi } from '../music/chords';

function makeKS(ctx: BaseAudioContext, midi: number): { buffer: AudioBuffer; rate: number } {
  const sr = ctx.sampleRate;
  const f = 440 * Math.pow(2, (midi - 69) / 12);
  const N = Math.max(2, Math.round(sr / f));
  const actual = sr / N;
  const rate = f / actual;
  const dur = midi < 52 ? 2.8 : midi < 64 ? 2.3 : 1.9;
  const len = Math.floor(sr * dur);

  const delay = new Float32Array(N);
  let lp = 0;
  let sum = 0;
  const bright = midi < 55 ? 0.72 : 0.6;
  for (let i = 0; i < N; i++) {
    const r = Math.random() * 2 - 1;
    lp = lp * (1 - bright) + r * bright;
    delay[i] = lp;
    sum += lp;
  }
  const mean = sum / N;
  let peak = 0;
  for (let i = 0; i < N; i++) {
    delay[i] -= mean;
    peak = Math.max(peak, Math.abs(delay[i]));
  }
  for (let i = 0; i < N; i++) delay[i] /= peak || 1;

  const out = new Float32Array(len);
  let idx = 0;
  const decay = Math.min(0.9988, Math.max(0.988, 0.9972 - (midi - 40) * 0.00011));
  for (let n = 0; n < len; n++) {
    const cur = delay[idx];
    const next = delay[(idx + 1) % N];
    const v = (cur * 0.58 + next * 0.42) * decay;
    delay[idx] = v;
    out[n] = v;
    idx = (idx + 1) % N;
  }

  let pk = 0;
  for (let n = 0; n < len; n++) pk = Math.max(pk, Math.abs(out[n]));
  const gain = 0.85 / (pk || 1);
  const fade = Math.floor(sr * 0.09);
  const attack = Math.floor(sr * 0.0015);
  for (let n = 0; n < len; n++) {
    let g = gain;
    if (n < attack) g *= n / attack;
    if (n > len - fade) g *= Math.max(0, (len - n) / fade);
    out[n] *= g;
  }
  const buffer = ctx.createBuffer(1, len, sr);
  buffer.copyToChannel(out, 0);
  return { buffer, rate };
}

function makeNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 0.11);
  const buf = ctx.createBuffer(1, len, sr);
  const d = new Float32Array(len);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const env = Math.exp(-i / (sr * 0.022));
    const r = Math.random() * 2 - 1;
    lp = lp * 0.65 + r * 0.35;
    d[i] = lp * env;
  }
  buf.copyToChannel(d, 0);
  return buf;
}

export interface PlayOpts {
  capo?: number;
  accompVol?: number;
  metronomeVol?: number;
}

export class GuitarEngine {
  ctx: AudioContext | null = null;
  private accompOut: GainNode | null = null;
  private metroOut: GainNode | null = null;
  private comp: DynamicsCompressorNode | null = null;
  private notes = new Map<number, { buffer: AudioBuffer; rate: number }>();
  private noise: AudioBuffer | null = null;
  private active = new Set<AudioBufferSourceNode | OscillatorNode>();
  private accompVol = 0.8;
  private metroVol = 0.6;

  ensure(): AudioContext {
    if (!this.ctx) {
      const AC: typeof AudioContext = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC({ latencyHint: 'interactive' });
      this.ctx = ctx;
      this.comp = ctx.createDynamicsCompressor();
      this.comp.threshold.value = -14;
      this.comp.knee.value = 20;
      this.comp.ratio.value = 4;
      this.comp.attack.value = 0.004;
      this.comp.release.value = 0.2;
      this.accompOut = ctx.createGain();
      this.metroOut = ctx.createGain();
      this.accompOut.gain.value = this.accompVol;
      this.metroOut.gain.value = this.metroVol;
      this.accompOut.connect(this.comp);
      this.metroOut.connect(ctx.destination);
      this.comp.connect(ctx.destination);
    }
    // iOS/Safari may report "suspended" or the non-standard "interrupted" after phone calls,
    // app switches or microphone use — always try to resume unless the context is already running.
    if (this.ctx.state !== 'running') {
      try {
        void this.ctx.resume().catch(() => undefined);
      } catch {
        /* noop */
      }
    }
    return this.ctx;
  }

  /** Route Web Audio as media playback on iOS so the hardware silent switch does not mute lessons. */
  preferPlaybackSession() {
    try {
      const nav = navigator as Navigator & { audioSession?: { type?: string } };
      if (nav.audioSession && nav.audioSession.type !== 'playback') {
        nav.audioSession.type = 'playback';
      }
    } catch {
      /* not supported */
    }
  }

  setVolumes(accompVol: number, metronomeVol: number) {
    this.accompVol = Math.max(0, Math.min(1, accompVol));
    this.metroVol = Math.max(0, Math.min(1, metronomeVol));
    if (this.accompOut) this.accompOut.gain.value = this.accompVol;
    if (this.metroOut) this.metroOut.gain.value = this.metroVol;
  }

  private getNote(ctx: AudioContext, midi: number) {
    let n = this.notes.get(midi);
    if (!n) {
      n = makeKS(ctx, midi);
      this.notes.set(midi, n);
    }
    return n;
  }

  private track(src: AudioBufferSourceNode | OscillatorNode) {
    this.active.add(src);
    src.addEventListener('ended', () => {
      this.active.delete(src);
      try {
        src.disconnect();
      } catch {
        /* noop */
      }
    });
  }

  pluck(midi: number, when: number, velocity = 0.75) {
    const ctx = this.ensure();
    const { buffer, rate } = this.getNote(ctx, midi);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = velocity;
    src.connect(g);
    g.connect(this.accompOut as GainNode);
    src.start(Math.max(when, ctx.currentTime + 0.001));
    this.track(src);
  }

  strum(symbol: string, when: number, dir: 'D' | 'U', velocity = 0.85, capo = 0) {
    const ctx = this.ensure();
    const notes = chordMidi(symbol, capo);
    if (!notes.length) return;
    const start = Math.max(when, ctx.currentTime + 0.001);
    if (dir === 'D') {
      notes.forEach((m, i) => {
        const t = start + i * 0.013 + Math.random() * 0.004;
        this.pluck(m, t, velocity * (0.95 - i * 0.025));
      });
    } else {
      const top = notes.slice(-4).reverse();
      top.forEach((m, i) => {
        const t = start + i * 0.009 + Math.random() * 0.003;
        this.pluck(m, t, velocity * 0.62 * (1 - i * 0.04));
      });
    }
  }

  muted(when: number, velocity = 0.5) {
    const ctx = this.ensure();
    if (!this.noise) this.noise = makeNoiseBuffer(ctx);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1100;
    filter.Q.value = 0.9;
    const g = ctx.createGain();
    g.gain.value = velocity * 0.9;
    src.connect(filter);
    filter.connect(g);
    g.connect(this.accompOut as GainNode);
    src.start(Math.max(when, ctx.currentTime + 0.001));
    this.track(src);
  }

  click(when: number, accent = false) {
    const ctx = this.ensure();
    const t = Math.max(when, ctx.currentTime + 0.001);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = accent ? 1700 : 1150;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(accent ? 0.55 : 0.32, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    osc.connect(g);
    g.connect(this.metroOut as GainNode);
    osc.start(t);
    osc.stop(t + 0.07);
    this.track(osc);
  }

  /** Plays one rhythm step token (D/U/d/u/b/p1..p6/P). */
  step(token: string, symbol: string, when: number, capo = 0, velocity = 0.85) {
    switch (token) {
      case 'D':
        this.strum(symbol, when, 'D', velocity, capo);
        break;
      case 'U':
        this.strum(symbol, when, 'U', velocity * 0.8, capo);
        break;
      case 'd':
      case 'u':
        this.muted(when, velocity * 0.7);
        break;
      case 'b': {
        const m = chordBassMidi(symbol, capo);
        if (m !== null) this.pluck(m, when, velocity);
        break;
      }
      case 'P': {
        const bass = chordBassMidi(symbol, capo);
        if (bass !== null) this.pluck(bass, when, velocity);
        for (const s of [1, 2, 3]) {
          const m = chordStringMidi(symbol, s, capo);
          if (m !== null) this.pluck(m, when + 0.018, velocity * 0.75);
        }
        break;
      }
      default: {
        const m = /^p([1-6])$/.exec(token);
        if (m) {
          const midi = chordStringMidi(symbol, Number(m[1]), capo);
          if (midi !== null) this.pluck(midi, when, velocity * 0.9);
        }
      }
    }
  }

  /** Preview a chord (used by diagrams in basics). */
  previewChord(symbol: string, capo = 0) {
    const ctx = this.ensure();
    this.strum(symbol, ctx.currentTime + 0.02, 'D', 0.85, capo);
  }

  previewNote(midi: number) {
    const ctx = this.ensure();
    this.pluck(midi, ctx.currentTime + 0.02, 0.8);
  }

  stopAll() {
    for (const src of this.active) {
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
    }
    this.active.clear();
  }
}

export const engine = new GuitarEngine();
