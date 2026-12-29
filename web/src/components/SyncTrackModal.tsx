import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { updateTrackTiming, type LocalTrackMeta } from '../media';
import { buildTimeline } from '../music/timeline';
import { showToast } from '../store';
import type { Song } from '../types';
import { Icon, Modal } from './ui';

export function fmtClock(sec: number): string {
  let s = Number.isFinite(sec) && sec > 0 ? sec : 0;
  const m = Math.floor(s / 60);
  s -= m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

interface Props {
  song: Song;
  track: LocalTrackMeta;
  /** The single persistent <audio> element of the practice screen (already unlocked by user gestures). */
  audioElRef: RefObject<HTMLAudioElement | null>;
  onClose: () => void;
  onSaved: (meta: LocalTrackMeta) => void;
}

/**
 * Двухточечная синхронизация караоке с записью пользователя:
 * якорь A — момент, когда звучит выбранная строка, якорь B — более поздняя строка.
 * По двум якорям вычисляются эффективный темп записи и сдвиг начала.
 */
export function SyncTrackModal({ song, track, audioElRef, onClose, onSaved }: Props) {
  const tl = useMemo(() => buildTimeline(song, 'all'), [song]);
  const vocal = useMemo(() => tl.lines.filter((l) => l.text && l.lyricIndex >= 0), [tl]);
  const [lineA, setLineA] = useState<number>(vocal[0]?.index ?? 0);
  const [lineB, setLineB] = useState<number>(vocal[Math.max(0, vocal.length - 1)]?.index ?? 0);
  const [tA, setTA] = useState<number | null>(null);
  const [tB, setTB] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const a = audioElRef.current;
    if (!a) return;
    const onTime = () => {
      if (mountedRef.current) setTime(a.currentTime);
    };
    const onMeta = () => {
      if (mountedRef.current) setDur(Number.isFinite(a.duration) ? a.duration : 0);
    };
    const onPlay = () => {
      if (mountedRef.current) setPlaying(true);
    };
    const onPause = () => {
      if (mountedRef.current) setPlaying(false);
    };
    a.addEventListener('timeupdate', onTime);
    a.addEventListener('loadedmetadata', onMeta);
    a.addEventListener('durationchange', onMeta);
    a.addEventListener('play', onPlay);
    a.addEventListener('pause', onPause);
    a.addEventListener('ended', onPause);
    setTime(a.currentTime);
    if (a.readyState >= 1 && Number.isFinite(a.duration)) setDur(a.duration);
    return () => {
      mountedRef.current = false;
      a.pause();
      a.removeEventListener('timeupdate', onTime);
      a.removeEventListener('loadedmetadata', onMeta);
      a.removeEventListener('durationchange', onMeta);
      a.removeEventListener('play', onPlay);
      a.removeEventListener('pause', onPause);
      a.removeEventListener('ended', onPause);
    };
  }, [audioElRef]);

  const playAudio = () => {
    const a = audioElRef.current;
    if (!a) return;
    setError(null);
    try {
      a.muted = false;
      a.volume = 1;
    } catch {
      /* noop */
    }
    // Call play() synchronously inside the tap/click so iOS Safari treats it as a user gesture.
    let p: Promise<void> | undefined;
    try {
      p = a.play();
    } catch {
      setError('Не удалось запустить трек. Нажми «Играть» ещё раз.');
      return;
    }
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        if (!mountedRef.current) return;
        try {
          a.load();
        } catch {
          /* noop */
        }
        setPlaying(false);
        setError('Трек не запустился. Нажми «Играть» ещё раз (на iPhone проверь, что не включён переключатель «Без звука» и громкость не на нуле).');
      });
    }
  };

  const togglePlay = () => {
    const a = audioElRef.current;
    if (!a) return;
    if (a.paused) playAudio();
    else a.pause();
  };

  const seek = (v: number) => {
    const a = audioElRef.current;
    if (!a) return;
    try {
      a.currentTime = v;
    } catch {
      /* noop */
    }
    setTime(v);
  };

  const capture = (which: 'A' | 'B') => {
    const a = audioElRef.current;
    if (!a) return;
    if (a.paused) {
      setError('Сначала включи трек кнопкой «Играть», а в нужный момент жми «Строка началась!».');
      return;
    }
    const t = a.currentTime;
    a.pause();
    setError(null);
    if (which === 'A') setTA(t);
    else setTB(t);
  };

  const apply = async () => {
    const a = vocal.find((l) => l.index === lineA);
    const b = vocal.find((l) => l.index === lineB);
    if (!a || tA === null) {
      setError('Сначала отметь якорь A: включи трек и нажми «Строка A началась!» в момент, когда зазвучит выбранная строка.');
      return;
    }
    let bpmEff: number;
    if (tB !== null) {
      if (!b) {
        setError('Выбери строку для якоря B.');
        return;
      }
      const dt = tB - tA;
      const db = b.startBeat - a.startBeat;
      if (dt < 1) {
        setError('Якорь B должен быть позже якоря A хотя бы на секунду.');
        return;
      }
      if (db <= 0) {
        setError('Для якоря B выбери строку, которая идёт в песне позже строки A.');
        return;
      }
      bpmEff = (db * 60) / dt;
      const ratio = bpmEff / song.bpm;
      if (ratio < 0.6 || ratio > 1.6) {
        setError(`Получился темп ${bpmEff.toFixed(1)} bpm, а в схеме ${song.bpm} bpm. Проверь, что якоря поставлены на выбранных строках.`);
        return;
      }
    } else {
      bpmEff = track.bpmEff && track.bpmEff > 0 ? track.bpmEff : song.bpm;
    }
    const offsetSec = tA - (a.startBeat * 60) / bpmEff;
    if (offsetSec < -30) {
      setError('Якорь указывает на слишком раннее начало — проверь, что выбрана правильная строка A.');
      return;
    }
    setSaving(true);
    try {
      const updated = await updateTrackTiming(track.id, { offsetSec, bpmEff, nudgeSec: 0 });
      const meta: LocalTrackMeta = updated ?? { ...track, offsetSec, bpmEff, nudgeSec: 0 };
      onSaved(meta);
      showToast(`Синхронизировано: строка A звучит с ${fmtClock(tA)}, темп ${bpmEff.toFixed(1)} bpm`, 'success');
      onClose();
    } catch {
      setError('Не удалось сохранить калибровку.');
    } finally {
      setSaving(false);
    }
  };

  const resetCalibration = async () => {
    try {
      const updated = await updateTrackTiming(track.id, { offsetSec: 0, bpmEff: 0, nudgeSec: 0 });
      const meta: LocalTrackMeta = updated ?? { ...track, offsetSec: 0, bpmEff: 0, nudgeSec: 0 };
      onSaved(meta);
      setTA(null);
      setTB(null);
      setError(null);
      showToast('Калибровка сброшена: снова действует схема песни', 'info');
    } catch {
      setError('Не удалось сбросить калибровку.');
    }
  };

  const renderAnchor = (which: 'A' | 'B') => {
    const isA = which === 'A';
    const lineVal = isA ? lineA : lineB;
    const captured = isA ? tA : tB;
    const setLine = isA ? setLineA : setLineB;
    const setCaptured = isA ? setTA : setTB;
    return (
      <div className={'sync-anchor' + (captured !== null ? ' done' : '')}>
        <div className="sync-anchor-head">
          <b>Якорь {which}</b>
          <span>{captured !== null ? `поймано на ${fmtClock(captured)}` : 'не отмечен'}</span>
        </div>
        <label className="sync-line-select">
          <span>{isA ? 'Первая строка, с которой начинается пение:' : 'Более поздняя строка (лучше ближе к концу песни):'}</span>
          <select
            value={lineVal}
            onChange={(e) => {
              setLine(Number(e.target.value));
              setCaptured(null);
            }}
          >
            {vocal.map((l, i) => (
              <option key={l.id} value={l.index}>
                {i + 1}. {l.text}
              </option>
            ))}
          </select>
        </label>
        <button className="btn btn-soft sync-capture" onClick={() => capture(which)}>
          <Icon name="hand" size={18} /> Строка {which} началась!
        </button>
      </div>
    );
  };

  const progressMax = dur > 0 ? dur : Math.max(100, time + 1);

  return (
    <Modal title="Синхронизация с треком" onClose={onClose} wide>
      <p className="modal-hint">
        Запись может начинаться с длинного вступления или идти в другом темпе, чем схема. Включи трек, поймай момент, когда зазвучит строка <b>A</b>, и нажми кнопку. Потом так же поймай строку <b>B</b> ближе к концу — приложение подстроит и начало, и темп. Если отметить только A, подстроится только начало.
      </p>

      <div className="sync-player">
        <button className="sync-play" onClick={togglePlay} aria-label={playing ? 'Пауза' : 'Играть'}>
          <Icon name={playing ? 'pause' : 'play'} size={22} />
        </button>
        <div className="sync-progress">
          <input type="range" min={0} max={progressMax} step={0.1} value={Math.min(time, progressMax)} onChange={(e) => seek(Number(e.target.value))} aria-label="Позиция в треке" />
          <div className="sync-time">
            <span>{fmtClock(time)}</span>
            <span>{dur ? fmtClock(dur) : '—'}</span>
          </div>
        </div>
      </div>

      {error && <div className="form-error sync-error">{error}</div>}

      {renderAnchor('A')}
      {renderAnchor('B')}

      <div className="modal-actions">
        <button className="link-btn small" onClick={() => void resetCalibration()}>
          Сбросить калибровку
        </button>
        <span className="flex-1" />
        <button className="btn btn-ghost" onClick={onClose}>
          Отмена
        </button>
        <button className="btn btn-primary" disabled={saving || tA === null} onClick={() => void apply()}>
          {saving ? 'Сохраняем…' : tB !== null ? 'Применить (A + B)' : 'Применить (только A)'}
        </button>
      </div>
      <p className="modal-fine">
        После калибровки точную подстройку можно сделать ползунком «Сдвиг караоке» на экране практики (±5 с). Если строки расходятся только к концу песни — поставь якорь B ближе к концу. Если пение ещё не начиналось, а строка A на экране уже подсвечена — это нормально: до первой вокальной строки просто горит вступление.
      </p>
    </Modal>
  );
}
