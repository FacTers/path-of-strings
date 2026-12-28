import { useEffect, useRef, useState } from 'react';
import { detectPitch, openMic, type MicSession, type PitchResult } from '../audio/mic';

export const STANDARD_TUNING = [
  { label: 'E', num: 6, midi: 40, hz: 82.41, name: '6-я, толстая' },
  { label: 'A', num: 5, midi: 45, hz: 110.0, name: '5-я' },
  { label: 'D', num: 4, midi: 50, hz: 146.83, name: '4-я' },
  { label: 'G', num: 3, midi: 55, hz: 196.0, name: '3-я' },
  { label: 'B', num: 2, midi: 59, hz: 246.94, name: '2-я' },
  { label: 'e', num: 1, midi: 64, hz: 329.63, name: '1-я, тонкая' },
];

export function noteLabel(midi: number): string {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return names[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
}

export function Tuner({ compact = false }: { compact?: boolean }) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pitch, setPitch] = useState<PitchResult | null>(null);
  const [level, setLevel] = useState(0);
  const sessionRef = useRef<MicSession | null>(null);
  const timerRef = useRef<number | null>(null);
  const bufRef = useRef<Float32Array<ArrayBuffer> | null>(null);

  const stop = () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
    sessionRef.current?.stop();
    sessionRef.current = null;
    setListening(false);
    setPitch(null);
    setLevel(0);
  };

  const start = async () => {
    setError(null);
    try {
      const session = await openMic();
      sessionRef.current = session;
      bufRef.current = new Float32Array(session.analyser.fftSize);
      setListening(true);
      timerRef.current = window.setInterval(() => {
        const s = sessionRef.current;
        const buf = bufRef.current;
        if (!s || !buf) return;
        s.analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 14));
        const res = detectPitch(buf, s.ctx.sampleRate);
        setPitch((prev) => {
          if (res) return res;
          // keep the last reading for a moment so the needle doesn't flicker
          return prev && prev.clarity > 0.5 ? prev : null;
        });
      }, 110);
    } catch (e) {
      setError(e instanceof Error ? friendlyMicError(e) : 'Не удалось получить доступ к микрофону');
      stop();
    }
  };

  useEffect(() => () => stop(), []);

  const nearestString = pitch ? STANDARD_TUNING.reduce((a, b) => (Math.abs(b.midi - pitch.midi) < Math.abs(a.midi - pitch.midi) ? b : a), STANDARD_TUNING[0]) : null;
  const inTune = pitch ? Math.abs(pitch.cents) <= 5 : false;
  const cents = pitch ? Math.max(-50, Math.min(50, pitch.cents)) : 0;

  return (
    <div className={'tuner' + (compact ? ' tuner-compact' : '')}>
      {!listening ? (
        <div className="tuner-idle">
          <div className="tuner-idle-icon">
            <span className="tuner-mic-ring" />
          </div>
          <p className="tuner-hint">
            Включи микрофон и дёрни струну — покажу ноту и насколько она мимо. Лучше играть в наушниках или в тишине.
          </p>
          <button className="btn btn-primary" onClick={() => void start()}>
            Включить тюнер
          </button>
          {error && <div className="form-error">{error}</div>}
        </div>
      ) : (
        <>
          <div className="tuner-display">
            <div className={'tuner-note' + (inTune ? ' in-tune' : '')}>{pitch ? noteLabel(pitch.midi) : '—'}</div>
            <div className="tuner-status">
              {pitch
                ? inTune
                  ? 'Точно! Струна настроена'
                  : pitch.cents < 0
                    ? `Ниже на ${Math.abs(pitch.cents)} центов — подтяни колок`
                    : `Выше на ${pitch.cents} центов — ослабь колок`
                : 'Дёрни струну…'}
            </div>
          </div>
          <div className="tuner-meter" aria-hidden="true">
            <div className="tuner-meter-track" />
            <div className="tuner-meter-center" />
            {pitch && <div className={'tuner-meter-needle' + (inTune ? ' ok' : '')} style={{ left: `${50 + cents}%` }} />}
          </div>
          <div className="tuner-readout">
            <span>{pitch ? `${pitch.hz.toFixed(1)} Гц` : '— Гц'}</span>
            <span>{nearestString ? `Похоже на ${nearestString.num}-ю струну (${nearestString.label})` : 'Струна не определена'}</span>
            <span className="tuner-level">
              <span style={{ width: `${Math.round(level * 100)}%` }} />
            </span>
          </div>
          <div className="tuner-strings">
            {STANDARD_TUNING.map((s) => (
              <div key={s.num} className={'tuner-string' + (nearestString?.num === s.num && pitch ? ' active' : '')}>
                <b>{s.label}</b>
                <span>{s.hz.toFixed(0)} Гц</span>
              </div>
            ))}
          </div>
          <button className="btn btn-ghost" onClick={stop}>
            Выключить тюнер
          </button>
        </>
      )}
    </div>
  );
}

export function friendlyMicError(e: Error): string {
  const name = e.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Доступ к микрофону запрещён. Разреши микрофон в настройках браузера.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Микрофон не найден.';
  if (name === 'NotReadableError') return 'Микрофон занят другим приложением.';
  return e.message || 'Не удалось включить микрофон';
}
