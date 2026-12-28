import { useEffect, useRef, useState } from 'react';
import { engine } from '../audio/engine';
import { useApp } from '../store';
import type { Rhythm } from '../types';
import { RhythmStrip } from './RhythmStrip';
import { Icon } from './ui';

interface Props {
  rhythm: Rhythm;
  chordOptions: string[];
  defaultChord: string;
  capo?: number;
  baseBpm?: number;
  note?: string;
}

export function PatternTrainer({ rhythm, chordOptions, defaultChord, capo = 0, baseBpm = 96, note }: Props) {
  const settings = useApp().data.settings;
  const [chord, setChord] = useState(defaultChord);
  const [rate, setRate] = useState(0.75);
  const [playing, setPlaying] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const ref = useRef({ chord: defaultChord, rate: 0.75, active: false, timer: 0, raf: 0 });

  useEffect(() => {
    engine.setVolumes(settings.accompVol ?? 0.8, settings.metronomeVol ?? 0.6);
  }, [settings.accompVol, settings.metronomeVol]);

  const stop = () => {
    const r = ref.current;
    r.active = false;
    window.clearInterval(r.timer);
    cancelAnimationFrame(r.raf);
    engine.stopAll();
    setPlaying(false);
    setActiveIdx(-1);
  };

  const start = () => {
    const ctx = engine.ensure();
    const r = ref.current;
    r.active = true;
    setPlaying(true);
    const steps = rhythm.steps;
    const totalSteps = steps.length;
    const totalBeats = rhythm.bars * 4;
    const t0 = ctx.currentTime + 0.12;
    let nextLoop = t0;
    let step = 0;
    let beat = 0;
    r.timer = window.setInterval(() => {
      if (!r.active) return;
      const now = ctx.currentTime;
      const horizon = now + 0.22;
      const stepDur = 60 / (baseBpm * r.rate) / rhythm.res;
      const beatDur = 60 / (baseBpm * r.rate);
      let guard = 0;
      while (nextLoop < horizon && guard++ < 8) {
        while (step < totalSteps) {
          const when = nextLoop + step * stepDur;
          if (when > horizon) break;
          const tok = steps[step];
          if (tok !== '-' && when > now - 0.03) engine.step(tok, r.chord, Math.max(when, now + 0.004), capo, 0.8);
          step++;
        }
        while (beat < totalBeats) {
          const when = nextLoop + beat * beatDur;
          if (when > horizon) break;
          if (when > now - 0.03) engine.click(Math.max(when, now + 0.004), beat % 4 === 0);
          beat++;
        }
        if (step >= totalSteps && beat >= totalBeats) {
          step = 0;
          beat = 0;
          nextLoop += totalBeats * beatDur;
        } else break;
      }
    }, 50);
    const ui = () => {
      if (!r.active) return;
      const stepDur = 60 / (baseBpm * r.rate) / rhythm.res;
      const el = ctx.currentTime - t0;
      if (el < 0) setActiveIdx(-1);
      else setActiveIdx(Math.floor(el / stepDur + 1e-6) % totalSteps);
      r.raf = requestAnimationFrame(ui);
    };
    r.raf = requestAnimationFrame(ui);
  };

  useEffect(() => () => stop(), []);

  const changeRate = (v: number) => {
    setRate(v);
    ref.current.rate = v;
    if (ref.current.active) {
      stop();
      window.setTimeout(() => start(), 40);
    }
  };

  const changeChord = (c: string) => {
    setChord(c);
    ref.current.chord = c;
  };

  return (
    <div className="trainer">
      <div className="trainer-head">
        <div>
          <div className="trainer-title">{rhythm.name}</div>
          {note && <div className="trainer-note">{note}</div>}
        </div>
        <button className={'btn ' + (playing ? 'btn-ghost' : 'btn-primary') + ' btn-round'} onClick={() => (playing ? stop() : start())} aria-label={playing ? 'Остановить' : 'Играть'}>
          <Icon name={playing ? 'pause' : 'play'} size={22} />
          <span>{playing ? 'Стоп' : 'Играть'}</span>
        </button>
      </div>

      <RhythmStrip rhythm={rhythm} activeIdx={activeIdx} />

      <div className="trainer-row">
        <div className="chip-row">
          {chordOptions.map((c) => (
            <button key={c} className={'chip' + (chord === c ? ' chip-active' : '')} onClick={() => changeChord(c)}>
              {c}
            </button>
          ))}
        </div>
        <label className="tempo-inline">
          <span>Темп {Math.round(baseBpm * rate)}</span>
          <input type="range" min={0.5} max={1.1} step={0.05} value={rate} onChange={(e) => changeRate(Number(e.target.value))} />
          <b>{Math.round(rate * 100)}%</b>
        </label>
      </div>
    </div>
  );
}
