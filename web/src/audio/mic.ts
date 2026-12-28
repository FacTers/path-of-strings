export interface MicSession {
  ctx: AudioContext;
  stream: MediaStream;
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  ownsContext: boolean;
  stop(): void;
}

function makeAudioContext(): AudioContext {
  const AC: typeof AudioContext = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  return new AC();
}

/** Opens the microphone and wires it to an AnalyserNode (never to the speakers). */
export async function openMic(sharedCtx?: AudioContext): Promise<MicSession> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Микрофон недоступен в этом браузере');
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      autoGainControl: false,
      noiseSuppression: false,
    } as MediaTrackConstraints,
    video: false,
  });
  const ctx = sharedCtx ?? makeAudioContext();
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      /* noop */
    }
  }
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0;
  source.connect(analyser);
  return {
    ctx,
    stream,
    source,
    analyser,
    ownsContext: !sharedCtx,
    stop() {
      try {
        source.disconnect();
      } catch {
        /* noop */
      }
      stream.getTracks().forEach((t) => t.stop());
      if (!sharedCtx) {
        void ctx.close().catch(() => undefined);
      }
    },
  };
}

/**
 * Energy-based onset detector for strummed attacks.
 * Calls `onOnset` with the estimated AudioContext time of the attack.
 */
export class OnsetDetector {
  private buf: Float32Array<ArrayBuffer>;
  private raf = 0;
  private noise = 0.006;
  private lastOnset = -10;
  private armed = true;
  private running = false;
  private lastTime = 0;

  constructor(private session: MicSession, private onOnset: (audioTime: number) => void) {
    this.buf = new Float32Array(session.analyser.fftSize);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.noise = 0.006;
    this.armed = true;
    this.lastOnset = -10;
    const loop = () => {
      if (!this.running) return;
      const s = this.session;
      s.analyser.getFloatTimeDomainData(this.buf);
      let sum = 0;
      for (let i = 0; i < this.buf.length; i++) sum += this.buf[i] * this.buf[i];
      const rms = Math.sqrt(sum / this.buf.length);
      const t = s.ctx.currentTime;
      const threshold = Math.max(0.016, this.noise * 3.2);
      if (rms < this.noise * 1.8) {
        this.noise = this.noise * 0.97 + rms * 0.03;
      }
      if (rms > threshold && this.armed && t - this.lastOnset > 0.11) {
        this.armed = false;
        this.lastOnset = t;
        this.lastTime = Math.max(0, t - 0.018);
        this.onOnset(this.lastTime);
      } else if (rms < threshold * 0.55) {
        this.armed = true;
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }
}

export interface PitchResult {
  hz: number;
  clarity: number;
  midi: number;
  cents: number;
}

/** Simple autocorrelation pitch detector, good for single notes / tuning. */
export function detectPitch(buf: Float32Array<ArrayBuffer>, sampleRate: number): PitchResult | null {
  const n = buf.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += buf[i];
  mean /= n;
  let energy = 0;
  for (let i = 0; i < n; i++) {
    const v = buf[i] - mean;
    energy += v * v;
  }
  const rms = Math.sqrt(energy / n);
  if (rms < 0.006) return null;

  const minLag = Math.max(2, Math.floor(sampleRate / 1300));
  const maxLag = Math.min(n - 2, Math.floor(sampleRate / 65));
  const corr = new Float32Array(maxLag + 1);
  let best = -1;
  let bestLag = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0;
    let e1 = 0;
    let e2 = 0;
    for (let i = 0; i < n - lag; i++) {
      const a = buf[i] - mean;
      const b = buf[i + lag] - mean;
      s += a * b;
      e1 += a * a;
      e2 += b * b;
    }
    const c = s / Math.sqrt((e1 * e2) || 1);
    corr[lag] = c;
    if (c > best) {
      best = c;
      bestLag = lag;
    }
  }
  if (best < 0.45 || bestLag < 0) return null;
  // Prefer the first strong local maximum (avoids octave-down errors).
  let chosen = bestLag;
  for (let lag = minLag + 1; lag < maxLag; lag++) {
    if (corr[lag] >= corr[lag - 1] && corr[lag] >= corr[lag + 1] && corr[lag] > best * 0.88) {
      chosen = lag;
      break;
    }
  }
  // Parabolic interpolation around the chosen lag.
  let refined = chosen;
  if (chosen > minLag && chosen < maxLag) {
    const y0 = corr[chosen - 1];
    const y1 = corr[chosen];
    const y2 = corr[chosen + 1];
    const denom = y0 - 2 * y1 + y2;
    if (Math.abs(denom) > 1e-6) {
      refined = chosen + (0.5 * (y0 - y2)) / denom;
    }
  }
  const hz = sampleRate / refined;
  if (!isFinite(hz) || hz < 60 || hz > 1400) return null;
  const midiExact = 69 + 12 * Math.log2(hz / 440);
  const midi = Math.round(midiExact);
  return { hz, clarity: corr[chosen] ?? best, midi, cents: Math.round((midiExact - midi) * 100) };
}
