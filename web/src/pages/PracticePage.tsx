import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { engine } from '../audio/engine';
import { OnsetDetector, openMic, type MicSession } from '../audio/mic';
import { ChordDiagram, Icon, Modal, Spinner } from '../components/ui';
import { LyricsModal } from '../components/LyricsModal';
import { RhythmStrip } from '../components/RhythmStrip';
import { SyncTrackModal } from '../components/SyncTrackModal';
import { friendlyMicError } from '../components/Tuner';
import {
  TRACK_LABELS,
  deleteTrack,
  formatBytes,
  getTrack,
  listTracks,
  saveTrack,
  updateTrackTiming,
  type LocalTrackMeta,
  type TrackLabel,
} from '../media';
import { chordWordIndex, countLyricLines, mapLyricsToSong } from '../music/lyrics';
import {
  beatToSec,
  buildTimeline,
  chordAtBeat,
  isHitToken,
  lineIndexAtBeat,
  nearestRhythmStep,
  nextChordAfter,
  rhythmBarState,
  sectionAtBeat,
  sliceEvents,
  type PatternStep,
  type SliceEvent,
  type Timeline,
} from '../music/timeline';
import {
  addPractice,
  bumpBestTempo,
  peekSong,
  loadSong,
  showToast,
  updateSettings,
  useApp,
} from '../store';
import type { Song } from '../types';

const MIN_RATE = 0.5;
const MAX_RATE = 1.1;
const clampRate = (r: number) => Math.max(MIN_RATE, Math.min(MAX_RATE, Math.round(r * 100) / 100));
const clampBeat = (b: number) => Math.max(0, b);

interface Sched {
  anchorTime: number;
  anchorBeat: number;
  rangeStart: number;
  rangeEnd: number;
  loop: boolean;
  rate: number;
  nextIterTime: number;
  iterStartOffset: number;
  evIdx: number;
  beatIdx: number;
  done: boolean;
}

interface ListenStats {
  total: number;
  onTime: number;
  early: number;
  late: number;
  sumAbs: number;
  lastKind: '' | 'on' | 'early' | 'late';
  lastMs: number;
  lastAt: number;
}

const EMPTY_STATS: ListenStats = { total: 0, onTime: 0, early: 0, late: 0, sumAbs: 0, lastKind: '', lastMs: 0, lastAt: 0 };

export function PracticePage() {
  const { id = '' } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const app = useApp();
  const settings = app.data.settings;

  const [song, setSong] = useState<Song | null>(() => peekSong(id));
  const [loadError, setLoadError] = useState(false);

  const [scope, setScope] = useState<string>('all');
  const [loopOn, setLoopOn] = useState(false);
  const [rate, setRate] = useState<number>(() => {
    const t = Number(searchParams.get('t'));
    return Number.isFinite(t) && t > 0 ? clampRate(t / 100) : 0.7;
  });
  const [accompOn, setAccompOn] = useState(true);
  const [metroOn, setMetroOn] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [beat, setBeat] = useState(0);
  const [countInLeft, setCountInLeft] = useState(0);
  const [finished, setFinished] = useState(false);
  const [mode, setMode] = useState<'synth' | 'file'>('synth');
  const [tracks, setTracks] = useState<LocalTrackMeta[]>([]);
  const [activeTrackId, setActiveTrackId] = useState<string | null>(null);
  const [trackUrl, setTrackUrl] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<{ file: File; name: string; size: number } | null>(null);
  const [savingTrack, setSavingTrack] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [calibOpen, setCalibOpen] = useState(false);
  const [offsetSec, setOffsetSec] = useState(0);
  const [bpmEff, setBpmEff] = useState(0);
  const [nudgeSec, setNudgeSec] = useState(0);
  const [listenOn, setListenOn] = useState(false);
  const [micState, setMicState] = useState<'off' | 'starting' | 'on' | 'error'>('off');
  const [micError, setMicError] = useState<string | null>(null);
  const [listenStats, setListenStats] = useState<ListenStats>(EMPTY_STATS);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const lyricsBoxRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const schedRef = useRef<Sched | null>(null);
  const eventsRef = useRef<SliceEvent[]>([]);
  const playingRef = useRef(false);
  const pausedBeatRef = useRef(0);
  const attemptStartRef = useRef<number | null>(null);
  const countInRef = useRef(0);
  const micRef = useRef<{ session: MicSession; detector: OnsetDetector } | null>(null);
  const wakeRef = useRef<{ release?: () => Promise<void> } | null>(null);
  const lastLineRef = useRef(-1);
  const offsetUrlRef = useRef<string | null>(null);

  const songRef = useRef<Song | null>(song);
  songRef.current = song;
  const tl = useMemo(() => (song ? buildTimeline(song, scope) : null), [song, scope]);
  const tlRef = useRef<Timeline | null>(tl);
  tlRef.current = tl;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const loopRef = useRef(loopOn);
  loopRef.current = loopOn;
  const rateRef = useRef(rate);
  rateRef.current = rate;
  const accompRef = useRef(accompOn);
  accompRef.current = accompOn;
  const metroRef = useRef(metroOn);
  metroRef.current = metroOn;
  const offsetRef = useRef(offsetSec);
  offsetRef.current = offsetSec;
  const bpmEffRef = useRef(bpmEff);
  bpmEffRef.current = bpmEff;
  const nudgeRef = useRef(nudgeSec);
  nudgeRef.current = nudgeSec;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const storedLyrics = app.data.lyrics[id]?.text ?? '';
  const userLines = useMemo(() => {
    if (!song || !storedLyrics) return null;
    return mapLyricsToSong(song, storedLyrics);
  }, [song, storedLyrics]);

  /* ---------------- load song ---------------- */
  useEffect(() => {
    let alive = true;
    const cached = peekSong(id);
    if (cached) setSong(cached);
    loadSong(id)
      .then((s) => {
        if (alive) setSong(s);
      })
      .catch(() => {
        if (alive && !cached) setLoadError(true);
      });
    return () => {
      alive = false;
    };
  }, [id]);

  /* ---------------- local phonograms (plus / minus / beat) ---------------- */
  useEffect(() => {
    let alive = true;
    listTracks(id)
      .then((list) => {
        if (alive) setTracks(list);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [id]);

  /* ---------------- initial / linked scope from ?s= ---------------- */
  const userChangedScopeRef = useRef(false);
  useEffect(() => {
    if (!song || userChangedScopeRef.current) return;
    const s = searchParams.get('s');
    if (s && s !== scope && song.sections.some((sec) => sec.id === s)) {
      setScope(s);
      setLoopOn(true);
    }
  }, [song, searchParams, scope]);

  /* ---------------- events for the current scope ---------------- */
  useEffect(() => {
    if (!tl) {
      eventsRef.current = [];
      return;
    }
    eventsRef.current = sliceEvents(tl, 0, tl.totalBeats);
    schedRef.current = null;
    pausedBeatRef.current = Math.min(pausedBeatRef.current, tl.totalBeats);
  }, [tl]);

  /* ---------------- helpers ---------------- */
  const beatAtTime = useCallback((t: number): number => {
    const s = schedRef.current;
    const sn = songRef.current;
    if (!s || !sn) return 0;
    if (t <= s.anchorTime) return s.anchorBeat;
    const beatDur = 60 / (sn.bpm * s.rate);
    const raw = s.anchorBeat + (t - s.anchorTime) / beatDur;
    const len = s.rangeEnd - s.rangeStart;
    if (len <= 0) return s.rangeStart;
    if (s.loop) {
      const rel = raw - s.rangeStart;
      return s.rangeStart + (((rel % len) + len) % len);
    }
    return Math.min(raw, s.rangeEnd);
  }, []);

  const getCurrentBeat = useCallback((): number => {
    const sn = songRef.current;
    if (!sn) return 0;
    if (modeRef.current === 'file') {
      const audio = audioElRef.current;
      const s = schedRef.current;
      if (!audio) return 0;
      const effBpm = bpmEffRef.current > 0 ? bpmEffRef.current : sn.bpm;
      let b = Math.max(0, (audio.currentTime - (offsetRef.current + nudgeRef.current)) * (effBpm / 60));
      if (s && s.rangeEnd > 0) {
        if (s.loop) {
          const len = s.rangeEnd - s.rangeStart;
          b = s.rangeStart + ((((b - s.rangeStart) % len) + len) % len);
        } else {
          b = Math.min(b, s.rangeEnd);
        }
      }
      return b;
    }
    const ctx = engine.ctx;
    if (!ctx) return pausedBeatRef.current;
    const s = schedRef.current;
    if (!s) return pausedBeatRef.current;
    if (ctx.currentTime < s.anchorTime) return s.anchorBeat;
    return beatAtTime(ctx.currentTime);
  }, [beatAtTime]);

  const releaseWake = useCallback(() => {
    try {
      void wakeRef.current?.release?.();
    } catch {
      /* noop */
    }
    wakeRef.current = null;
  }, []);

  const requestWake = useCallback(() => {
    try {
      const nav = navigator as Navigator & { wakeLock?: { request: (t: string) => Promise<{ release?: () => Promise<void> }> } };
      if (nav.wakeLock?.request) {
        nav.wakeLock
          .request('screen')
          .then((lock) => {
            wakeRef.current = lock;
          })
          .catch(() => undefined);
      }
    } catch {
      /* noop */
    }
  }, []);

  const stopTimersAndAudio = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    engine.stopAll();
    try {
      audioElRef.current?.pause();
    } catch {
      /* noop */
    }
    releaseWake();
  }, [releaseWake]);

  const recordPractice = useCallback(() => {
    if (attemptStartRef.current !== null) {
      const sec = (Date.now() - attemptStartRef.current) / 1000;
      attemptStartRef.current = null;
      addPractice(sec);
    }
  }, []);

  /* ---------------- finish / stop ---------------- */
  const finishRun = useCallback(() => {
    const sn = songRef.current;
    const s = schedRef.current;
    playingRef.current = false;
    setPlaying(false);
    stopTimersAndAudio();
    if (s) {
      pausedBeatRef.current = s.rangeEnd;
      setBeat(s.rangeEnd);
    }
    setCountInLeft(0);
    countInRef.current = 0;
    setFinished(true);
    recordPractice();
    if (sn) {
      const pct = Math.round(rateRef.current * 100);
      bumpBestTempo(sn.id, pct);
      showToast(s?.loop ? 'Круг замкнулся — продолжаем!' : `Дошёл до конца на ${pct}% темпа. Отличная работа!`, 'success');
    }
  }, [recordPractice, stopTimersAndAudio]);

  const pausePlay = useCallback(
    (keepPosition = true) => {
      if (!playingRef.current) return;
      const b = getCurrentBeat();
      playingRef.current = false;
      setPlaying(false);
      stopTimersAndAudio();
      setCountInLeft(0);
      countInRef.current = 0;
      if (keepPosition) {
        pausedBeatRef.current = b;
        setBeat(b);
      }
      recordPractice();
    },
    [getCurrentBeat, recordPractice, stopTimersAndAudio],
  );

  /* ---------------- synth scheduler ---------------- */
  const schedTick = useCallback(() => {
    const s = schedRef.current;
    const ctx = engine.ctx;
    const sn = songRef.current;
    if (!s || !ctx || !sn || !s.loop && s.done) return;
    const now = ctx.currentTime;
    const horizon = now + 0.26;
    const beatDur = 60 / (sn.bpm * s.rate);
    const evs = eventsRef.current;
    const len = s.rangeEnd - s.rangeStart;
    const iterBeats = Math.round(len);
    let guard = 0;
    while (guard++ < 8) {
      const iterStart = s.nextIterTime;
      while (s.evIdx < evs.length) {
        const ev = evs[s.evIdx];
        if (ev.beat < s.iterStartOffset - 1e-6) {
          s.evIdx++;
          continue;
        }
        const when = iterStart + (ev.beat - s.iterStartOffset) * beatDur;
        if (when > horizon) break;
        if (accompRef.current && when > now - 0.05) {
          engine.step(ev.token, ev.chord, Math.max(when, now + 0.004), sn.capo || 0, 0.8);
        }
        s.evIdx++;
      }
      while (s.beatIdx < iterBeats) {
        if (s.beatIdx < s.iterStartOffset - 1e-6) {
          s.beatIdx++;
          continue;
        }
        const when = iterStart + (s.beatIdx - s.iterStartOffset) * beatDur;
        if (when > horizon) break;
        if (metroRef.current && when > now - 0.05) {
          engine.click(Math.max(when, now + 0.004), s.beatIdx % 4 === 0);
        }
        s.beatIdx++;
      }
      const iterDone = s.evIdx >= evs.length && s.beatIdx >= iterBeats;
      if (!iterDone) break;
      if (!s.loop) {
        s.done = true;
        break;
      }
      s.nextIterTime = iterStart + (len - s.iterStartOffset) * beatDur;
      s.iterStartOffset = 0;
      s.evIdx = 0;
      s.beatIdx = 0;
    }
  }, []);

  /* ---------------- UI tick ---------------- */
  const uiTick = useCallback(() => {
    if (!playingRef.current) return;
    const sn = songRef.current;
    const s = schedRef.current;
    if (!sn || !s) return;

    if (modeRef.current === 'file') {
      const audio = audioElRef.current;
      if (!audio) return;
      const rawSec = audio.currentTime;
      if (s.loop) {
        const effBpm = bpmEffRef.current > 0 ? bpmEffRef.current : sn.bpm;
        const off = offsetRef.current + nudgeRef.current;
        const loopEndSec = (s.rangeEnd * 60) / effBpm + off;
        const loopStartSec = (s.rangeStart * 60) / effBpm + off;
        if (rawSec >= loopEndSec && loopEndSec > loopStartSec) {
          audio.currentTime = Math.max(0, loopStartSec);
        }
      }
      const b = getCurrentBeat();
      if (!s.loop && b >= s.rangeEnd - 1e-6) {
        finishRun();
        return;
      }
      setBeat(b);
      rafRef.current = requestAnimationFrame(uiTick);
      return;
    }

    const ctx = engine.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now < s.anchorTime) {
      const beatDur = 60 / (sn.bpm * s.rate);
      const left = Math.max(0, Math.ceil((s.anchorTime - now) / beatDur - 1e-6));
      if (left !== countInRef.current) {
        countInRef.current = left;
        setCountInLeft(left);
      }
      setBeat(s.anchorBeat);
    } else {
      if (countInRef.current !== 0) {
        countInRef.current = 0;
        setCountInLeft(0);
      }
      const b = beatAtTime(now);
      if (!s.loop && b >= s.rangeEnd - 1e-6) {
        finishRun();
        return;
      }
      setBeat(b);
    }
    rafRef.current = requestAnimationFrame(uiTick);
  }, [beatAtTime, finishRun, getCurrentBeat]);

  /* ---------------- start playback ---------------- */
  const startPlay = useCallback(
    async (fromBeat?: number) => {
      const sn = songRef.current;
      const t = tlRef.current;
      if (!sn || !t) return;
      setFinished(false);

      if (modeRef.current === 'file') {
        const audio = audioElRef.current;
        if (!audio) {
          showToast('Сначала выбери аудиофайл', 'info');
          return;
        }
        const rangeEnd = t.totalBeats;
        let startAt = fromBeat !== undefined ? fromBeat : pausedBeatRef.current;
        if (startAt >= rangeEnd - 0.01 || startAt < 0) startAt = 0;
        try {
          const effBpm = bpmEffRef.current > 0 ? bpmEffRef.current : sn.bpm;
          audio.currentTime = Math.max(0, (startAt * 60) / effBpm + offsetRef.current + nudgeRef.current);
          await audio.play();
        } catch {
          showToast('Не удалось запустить аудиофайл', 'error');
          return;
        }
        schedRef.current = {
          anchorTime: 0,
          anchorBeat: 0,
          rangeStart: 0,
          rangeEnd,
          loop: loopRef.current,
          rate: 1,
          nextIterTime: 0,
          iterStartOffset: 0,
          evIdx: 0,
          beatIdx: 0,
          done: false,
        };
        attemptStartRef.current = Date.now();
        playingRef.current = true;
        setListenStats(EMPTY_STATS);
        setPlaying(true);
        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
        rafRef.current = requestAnimationFrame(uiTick);
        requestWake();
        return;
      }

      const ctx = engine.ensure();
      engine.preferPlaybackSession();
      engine.setVolumes(settingsRef.current.accompVol ?? 0.8, settingsRef.current.metronomeVol ?? 0.6);
      if (ctx.state !== 'running') {
        try {
          await Promise.race([ctx.resume(), new Promise((resolve) => setTimeout(resolve, 500))]);
        } catch {
          /* noop */
        }
        if ((ctx.state as string) !== 'running') {
          setPlaying(false);
          showToast('Звук ещё не включился — нажми «Играть» ещё раз (на iPhone проверь переключатель «Без звука»)', 'info');
          return;
        }
      }
      const rangeEnd = t.totalBeats;
      let startAt = fromBeat !== undefined ? fromBeat : pausedBeatRef.current;
      if (startAt >= rangeEnd - 0.01 || startAt < 0) startAt = 0;
      const beatDur = 60 / (sn.bpm * rateRef.current);
      const wantCountIn = fromBeat === undefined && (settingsRef.current.countIn ?? true);
      const countInBeats = wantCountIn ? 4 : 0;
      const t0 = ctx.currentTime + 0.09 + countInBeats * beatDur;
      if (countInBeats > 0 && metroRef.current) {
        for (let i = 0; i < countInBeats; i++) {
          engine.click(t0 - (countInBeats - i) * beatDur, i === 0);
        }
      }
      const evs = eventsRef.current;
      let evIdx = 0;
      while (evIdx < evs.length && evs[evIdx].beat < startAt - 1e-6) evIdx++;
      schedRef.current = {
        anchorTime: t0,
        anchorBeat: startAt,
        rangeStart: 0,
        rangeEnd,
        loop: loopRef.current,
        rate: rateRef.current,
        nextIterTime: t0,
        iterStartOffset: startAt,
        evIdx,
        beatIdx: Math.ceil(startAt - 1e-6),
        done: false,
      };
      attemptStartRef.current = Date.now();
      playingRef.current = true;
      countInRef.current = countInBeats;
      setCountInLeft(countInBeats);
      setListenStats(EMPTY_STATS);
      setBeat(startAt);
      setPlaying(true);
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      timerRef.current = window.setInterval(schedTick, 45);
      schedTick();
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(uiTick);
      requestWake();
    },
    [requestWake, schedTick, uiTick],
  );

  const togglePlay = useCallback(() => {
    if (playingRef.current) {
      pausePlay(true);
    } else {
      void startPlay();
    }
  }, [pausePlay, startPlay]);

  const restartFromScopeStart = useCallback(() => {
    if (playingRef.current) pausePlay(false);
    pausedBeatRef.current = 0;
    setBeat(0);
    setFinished(false);
    window.setTimeout(() => {
      void startPlay(0);
    }, 30);
  }, [pausePlay, startPlay]);

  /* ---------------- changing controls ---------------- */
  const hardStop = useCallback(() => {
    playingRef.current = false;
    setPlaying(false);
    stopTimersAndAudio();
    setCountInLeft(0);
    countInRef.current = 0;
    recordPractice();
  }, [recordPractice, stopTimersAndAudio]);

  const changeScope = useCallback(
    (next: string) => {
      if (next === scope) return;
      userChangedScopeRef.current = true;
      hardStop();
      pausedBeatRef.current = 0;
      lastLineRef.current = -1;
      setBeat(0);
      setFinished(false);
      setListenStats(EMPTY_STATS);
      setScope(next);
      const shouldLoop = next !== 'all';
      setLoopOn(shouldLoop);
      loopRef.current = shouldLoop;
    },
    [hardStop, scope],
  );

  const changeRate = useCallback(
    (v: number) => {
      const r = clampRate(v);
      if (playingRef.current) pausePlay(true);
      setRate(r);
      rateRef.current = r;
    },
    [pausePlay],
  );

  const toggleLoop = useCallback(() => {
    const next = !loopRef.current;
    loopRef.current = next;
    setLoopOn(next);
    if (schedRef.current) schedRef.current.loop = next;
  }, []);

  const resetPosition = useCallback(() => {
    hardStop();
    pausedBeatRef.current = 0;
    lastLineRef.current = -1;
    setBeat(0);
    setFinished(false);
    setListenStats(EMPTY_STATS);
  }, [hardStop]);

  const selectSynth = useCallback(() => {
    if (modeRef.current === 'synth') return;
    resetPosition();
    if (audioElRef.current) audioElRef.current.pause();
    if (offsetUrlRef.current) {
      URL.revokeObjectURL(offsetUrlRef.current);
      offsetUrlRef.current = null;
    }
    setTrackUrl(null);
    setActiveTrackId(null);
    setMode('synth');
    modeRef.current = 'synth';
    setOffsetSec(0);
    offsetRef.current = 0;
    setBpmEff(0);
    bpmEffRef.current = 0;
    setNudgeSec(0);
    nudgeRef.current = 0;
    setCalibOpen(false);
  }, [resetPosition]);

  const selectTrack = useCallback(
    async (track: LocalTrackMeta) => {
      resetPosition();
      try {
        const rec = await getTrack(track.id);
        if (!rec) {
          showToast('Запись не найдена в памяти устройства', 'error');
          return;
        }
        if (audioElRef.current) audioElRef.current.pause();
        if (offsetUrlRef.current) URL.revokeObjectURL(offsetUrlRef.current);
        const url = URL.createObjectURL(rec.blob);
        offsetUrlRef.current = url;
        setTrackUrl(url);
        setActiveTrackId(track.id);
        setOffsetSec(rec.offsetSec || 0);
        offsetRef.current = rec.offsetSec || 0;
        setBpmEff(rec.bpmEff || 0);
        bpmEffRef.current = rec.bpmEff || 0;
        setNudgeSec(rec.nudgeSec || 0);
        nudgeRef.current = rec.nudgeSec || 0;
        setMode('file');
        modeRef.current = 'file';
      } catch {
        showToast('Не удалось открыть запись', 'error');
      }
    },
    [resetPosition],
  );

  const onPickFile = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPendingFile({ file, name: file.name, size: file.size });
  }, []);

  const confirmPendingFile = useCallback(
    async (label: TrackLabel) => {
      if (!pendingFile || !songRef.current || savingTrack) return;
      setSavingTrack(true);
      try {
        const meta = await saveTrack(songRef.current.id, label, pendingFile.file);
        setTracks((prev) => [...prev.filter((t) => t.id !== meta.id), meta].sort((a, b) => a.createdAt - b.createdAt));
        setPendingFile(null);
        showToast(`Запись «${TRACK_LABELS[label].short}» сохранена на устройстве. Если строки не совпадают с записью — нажми «Калибровка…» внизу и отметь строки A и B.`, 'success');
        await selectTrack(meta);
      } catch {
        showToast('Не удалось сохранить файл в памяти устройства', 'error');
      } finally {
        setSavingTrack(false);
      }
    },
    [pendingFile, savingTrack, selectTrack],
  );

  const removeTrack = useCallback(
    async (track: LocalTrackMeta) => {
      try {
        await deleteTrack(track.id);
      } catch {
        /* ignore */
      }
      setTracks((prev) => prev.filter((t) => t.id !== track.id));
      if (activeTrackId === track.id) selectSynth();
      showToast(`Запись «${TRACK_LABELS[track.label].short}» удалена с устройства`, 'info');
    },
    [activeTrackId, selectSynth],
  );

  const changeNudge = useCallback(
    (v: number) => {
      if (playingRef.current) pausePlay(true);
      nudgeRef.current = v;
      setNudgeSec(v);
      if (activeTrackId) void updateTrackTiming(activeTrackId, { nudgeSec: v }).catch(() => undefined);
    },
    [activeTrackId, pausePlay],
  );

  const applyCalibration = useCallback(
    (meta: LocalTrackMeta) => {
      setTracks((prev) => prev.map((t) => (t.id === meta.id ? meta : t)));
      if (activeTrackId === meta.id) {
        hardStop();
        pausedBeatRef.current = 0;
        setBeat(0);
        setFinished(false);
        setListenStats(EMPTY_STATS);
        const base = meta.offsetSec || 0;
        const be = meta.bpmEff || 0;
        const nu = meta.nudgeSec || 0;
        offsetRef.current = base;
        setOffsetSec(base);
        bpmEffRef.current = be;
        setBpmEff(be);
        nudgeRef.current = nu;
        setNudgeSec(nu);
      }
    },
    [activeTrackId, hardStop],
  );

  /* ---------------- mic listening ---------------- */
  const onOnsetRef = useRef<(audioTime: number) => void>(() => undefined);
  onOnsetRef.current = (audioTime: number) => {
    if (!playingRef.current) return;
    const t = tlRef.current;
    const sn = songRef.current;
    if (!t || !sn) return;
    let b: number;
    if (modeRef.current === 'file') {
      b = getCurrentBeat();
    } else {
      const s = schedRef.current;
      if (!s || audioTime < s.anchorTime) return;
      b = beatAtTime(audioTime);
    }
    const near = nearestRhythmStep(t, b, isHitToken);
    if (!near) return;
    const beatMs = 60000 / (sn.bpm * rateRef.current);
    const deltaMs = near.deltaBeats * beatMs;
    const tolerance = Math.max(160, beatMs * 0.45);
    if (Math.abs(deltaMs) > tolerance) return;
    const kind: ListenStats['lastKind'] = Math.abs(deltaMs) <= 80 ? 'on' : deltaMs < 0 ? 'early' : 'late';
    setListenStats((prev) => ({
      total: prev.total + 1,
      onTime: prev.onTime + (kind === 'on' ? 1 : 0),
      early: prev.early + (kind === 'early' ? 1 : 0),
      late: prev.late + (kind === 'late' ? 1 : 0),
      sumAbs: prev.sumAbs + Math.abs(deltaMs),
      lastKind: kind,
      lastMs: Math.round(deltaMs),
      lastAt: Date.now(),
    }));
  };

  const disableMic = useCallback(() => {
    const m = micRef.current;
    if (m) {
      m.detector.stop();
      m.session.stop();
      micRef.current = null;
    }
    setMicState('off');
    setListenOn(false);
  }, []);

  const toggleListen = useCallback(async () => {
    if (listenOn) {
      disableMic();
      showToast('Прослушивание выключено', 'info');
      return;
    }
    if (micState === 'starting') return;
    setMicError(null);
    setMicState('starting');
    try {
      engine.ensure();
      const session = await openMic(engine.ctx ?? undefined);
      const detector = new OnsetDetector(session, (time) => onOnsetRef.current(time));
      micRef.current = { session, detector };
      detector.start();
      setMicState('on');
      setListenOn(true);
      setListenStats(EMPTY_STATS);
      if (sessionStreamIsSpeakerRisk()) {
        showToast('Надень наушники: аккомпанемент не должен попадать в микрофон', 'info');
      }
    } catch (e) {
      setMicState('error');
      setMicError(e instanceof Error ? friendlyMicError(e) : 'Не удалось включить микрофон');
      setListenOn(false);
      showToast('Микрофон недоступен — занимаемся без прослушивания', 'error');
    }
  }, [disableMic, listenOn, micState]);

  /* ---------------- effects ---------------- */
  useEffect(() => {
    window.scrollTo(0, 0);
    return () => {
      playingRef.current = false;
      stopTimersAndAudio();
      const m = micRef.current;
      if (m) {
        m.detector.stop();
        m.session.stop();
        micRef.current = null;
      }
      if (offsetUrlRef.current) URL.revokeObjectURL(offsetUrlRef.current);
    };
  }, [stopTimersAndAudio]);

  // auto-scroll active lyric line
  const activeLineIdx = tl ? lineIndexAtBeat(tl, beat) : -1;
  useEffect(() => {
    if (activeLineIdx < 0) return;
    if (lastLineRef.current === activeLineIdx) return;
    lastLineRef.current = activeLineIdx;
    const box = lyricsBoxRef.current;
    if (!box) return;
    const el = box.querySelector(`[data-line="${activeLineIdx}"]`) as HTMLElement | null;
    if (el) {
      const target = el.offsetTop - box.clientHeight * 0.38 + el.clientHeight * 0.5;
      try {
        box.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
      } catch {
        box.scrollTop = Math.max(0, target);
      }
    }
  }, [activeLineIdx]);

  // Keep playing safely paused when tempo / scope changes invalidates the chart
  useEffect(() => {
    if (!playingRef.current) return;
    if (activeLineIdx < 0 && tl && beat >= tl.totalBeats - 0.01) return;
  }, [tl, beat, activeLineIdx]);

  /* ---------------- render ---------------- */
  if (loadError && !song) {
    return (
      <div className="practice-fallback">
        <div className="empty-card">
          <h3>Не удалось загрузить песню</h3>
          <p>Проверь соединение с интернетом и попробуй ещё раз.</p>
          <button className="btn btn-primary" onClick={() => navigate(`/song/${id}`)}>
            К песне
          </button>
        </div>
      </div>
    );
  }
  if (!song || !tl) {
    return (
      <div className="practice-fallback">
        <Spinner label="Готовим сцену…" />
      </div>
    );
  }

  const chordInfo = chordAtBeat(tl, beat);
  const currentChord = chordInfo?.chord ?? tl.chords[0]?.chord ?? '';
  const nextChord = nextChordAfter(tl, beat);
  const activeSection = sectionAtBeat(tl, beat);
  const rhythmState = rhythmBarState(tl, beat);
  const beatInBar = Math.floor(beat + 1e-6) % 4;
  const rangeEnd = tl.totalBeats;
  const ratePct = Math.round(rate * 100);
  const currentBpm = mode === 'file' ? Math.round(bpmEff > 0 ? bpmEff : song.bpm) : Math.round(song.bpm * rate);
  const activeTrack = tracks.find((t) => t.id === activeTrackId) ?? null;
  const calibrated = mode === 'file' && (bpmEff > 0 || Math.abs(offsetSec) > 0.05);
  const showCountdown = countInLeft > 0 && mode === 'synth';
  const hitAcc = listenStats.total ? Math.round((listenStats.onTime / listenStats.total) * 100) : 0;
  const avgAbs = listenStats.total ? Math.round(listenStats.sumAbs / listenStats.total) : 0;
  const curLine = activeLineIdx >= 0 ? tl.lines[activeLineIdx] : null;
  const lineProgress = curLine ? Math.max(0, Math.min(1, (beat - curLine.startBeat) / curLine.beats)) : 0;
  const effectiveLoop = scope !== 'all' ? loopOn : loopOn;

  const renderLine = (ln: (typeof tl.lines)[number], isCurrent: boolean, isPast: boolean) => {
    const lineChordActive = (cBeatAbs: number) => chordInfo != null && Math.abs(cBeatAbs - chordInfo.beat) < 1e-6;
    let content: React.ReactNode;
    if (ln.text) {
      const userText = ln.lyricIndex >= 0 && userLines ? userLines[ln.lyricIndex] : '';
      if (userText) {
        const words = userText.split(/\s+/).filter(Boolean);
        const nodes: React.ReactNode[] = [];
        let ci = 0;
        const chordNodes = ln.chords.map((c, idx) => ({ ...c, idx, w: chordWordIndex(c.beat, ln.beats, words.length) }));
        for (let wi = 0; wi < words.length; wi++) {
          for (const c of chordNodes) {
            if (c.w === wi) {
              nodes.push(
                <span key={'c' + c.idx} className={'kchord' + (lineChordActive(ln.startBeat + c.beat) ? ' active' : '')}>
                  {c.chord}
                </span>,
              );
            }
          }
          nodes.push(
            <span key={'w' + wi} className="kword">
              {words[wi]}
            </span>,
          );
          nodes.push(' ');
        }
        // chords that landed on the last word or beyond
        for (const c of chordNodes) {
          if (c.w >= words.length) {
            ci++;
            nodes.push(
              <span key={'ce' + c.idx} className={'kchord' + (lineChordActive(ln.startBeat + c.beat) ? ' active' : '')}>
                {c.chord}
              </span>,
            );
          }
        }
        void ci;
        content = <span className="kline-text">{nodes}</span>;
      } else {
        content = (
          <span className="kline-text kline-cue">
            <span className="kline-chords">
              {ln.chords.map((c, idx) => (
                <span key={idx} className={'kchord' + (lineChordActive(ln.startBeat + c.beat) ? ' active' : '')}>
                  {c.chord}
                </span>
              ))}
            </span>
            <span className="kcue-text">{ln.text}</span>
          </span>
        );
      }
    } else {
      content = (
        <span className="kline-text kline-inst">
          <span className="kinst-label">{ln.label || 'Проигрыш'}</span>
          <span className="kline-chords">
            {ln.chords.map((c, idx) => (
              <span key={idx} className={'kchord' + (lineChordActive(ln.startBeat + c.beat) ? ' active' : '')}>
                {c.chord}
              </span>
            ))}
          </span>
        </span>
      );
    }
    return (
      <div key={ln.id} data-line={ln.index} className={'kline' + (isCurrent ? ' current' : '') + (isPast ? ' past' : '') + (ln.text ? '' : ' kline-instrumental')}>
        {content}
        {isCurrent && <span className="kline-progress" style={{ width: `${Math.round(lineProgress * 100)}%` }} />}
      </div>
    );
  };

  const hint = userLines
    ? null
    : 'В караоке пока короткие подсказки. Полный текст можно вставить на странице песни — он сохранится в аккаунте.';

  const lastHitFresh = listenStats.lastKind !== '' && Date.now() - listenStats.lastAt < 1600;

  return (
    <div className="practice">
      <header className="practice-top">
        <button className="icon-btn" onClick={() => navigate(`/song/${song.id}`)} aria-label="Назад к песне">
          <Icon name="chevronLeft" size={24} />
        </button>
        <div className="practice-title">
          <span>{song.artist}</span>
          <b>{song.title}</b>
        </div>
        <div className="practice-top-right">
          <span className={'practice-tempo-badge' + (mode === 'synth' && rate < 0.95 ? ' slow' : '')}>{currentBpm} bpm</span>
        </div>
      </header>

      <div className="practice-stage">
        <aside className="practice-now">
          <div className="now-head">
            <div className="now-chord-name">
              <b>{currentChord || '—'}</b>
              <span>
                {nextChord ? (
                  <>
                    далее <em>{nextChord.chord}</em>
                  </>
                ) : (
                  'финал'
                )}
              </span>
            </div>
            <ChordDiagram symbol={currentChord} size={112} active className="now-diagram" />
          </div>

          <div className="now-rhythm">
            <div className="now-rhythm-head">
              <span>{rhythmState.rhythm?.name || 'Ритм'}</span>
              <span className="now-section-name">{showCountdown ? 'Приготовься!' : activeSection?.title || ''}</span>
            </div>
            {rhythmState.rhythm && <RhythmStrip rhythm={rhythmState.rhythm} activeIdx={rhythmState.activeIdx} small />}
            <div className="beat-dots" aria-hidden="true">
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className={i === beatInBar && playing ? 'dot on' : 'dot'} />
              ))}
            </div>
          </div>

          {showCountdown && (
            <div className="countdown-badge" aria-live="polite">
              <b>{countInLeft}</b>
              <span>отсчёт перед стартом</span>
            </div>
          )}

          {listenOn && (
            <div className="listen-panel">
              <div className="listen-head">
                <Icon name="headphones" size={16} />
                <span>Слушаю ритм</span>
                {listenStats.total > 0 && <b>{hitAcc}%</b>}
              </div>
              {listenStats.total === 0 ? (
                <div className="listen-empty">Играй — покажу, попадаешь ли ты в долю</div>
              ) : (
                <>
                  <div className="listen-live">
                    {lastHitFresh ? (
                      listenStats.lastKind === 'on' ? (
                        <span className="hit hit-on">в точку!</span>
                      ) : listenStats.lastKind === 'early' ? (
                        <span className="hit hit-early">рано на {Math.abs(listenStats.lastMs)} мс</span>
                      ) : (
                        <span className="hit hit-late">поздно на {listenStats.lastMs} мс</span>
                      )
                    ) : (
                      <span className="hit hit-idle">слушаю…</span>
                    )}
                  </div>
                  <div className="listen-stats">
                    <span className="good">вовремя {listenStats.onTime}</span>
                    <span>рано {listenStats.early}</span>
                    <span>поздно {listenStats.late}</span>
                    <span>среднее отклонение {avgAbs} мс</span>
                  </div>
                </>
              )}
            </div>
          )}
          {micError && <div className="listen-error">{micError}</div>}
        </aside>

        <section className="practice-lyrics-wrap">
          <div className="scope-chips" role="tablist" aria-label="Что играем">
            <button className={'scope-chip' + (scope === 'all' ? ' active' : '')} onClick={() => changeScope('all')}>
              Вся песня
            </button>
            {song.sections.map((s) => (
              <button key={s.id} className={'scope-chip' + (scope === s.id ? ' active' : '')} onClick={() => changeScope(s.id)}>
                {s.title}
              </button>
            ))}
          </div>
          <div className="lyrics-hint">
            <span>{userLines ? 'Текст синхронизирован с аккаунтом' : `В караоке короткие подсказки. Вставь свой текст песни (${countLyricLines(song)} строк) — сохранится в аккаунте.`}</span>
            <button className="link-btn small" onClick={() => setLyricsOpen(true)}>
              <Icon name="edit" size={13} /> {userLines ? 'Изменить текст' : 'Вставить текст'}
            </button>
          </div>
          <div className="lyrics-scroll" ref={lyricsBoxRef}>
            {tl.lines.map((ln) => {
              const isCurrent = ln.index === activeLineIdx;
              const isPast = activeLineIdx >= 0 ? ln.index < activeLineIdx : finished && (beat >= ln.endBeat - 1e-6);
              return renderLine(ln, isCurrent, isPast);
            })}
            <div className="lyrics-end">
              {finished && !playing ? 'Конец! Можно переиграть на другом темпе или выбрать секцию посложнее.' : '\u00A0'}
            </div>
          </div>
        </section>
      </div>

      <footer className="practice-controls">
        <div className="controls-main">
          <button className="tr-btn" onClick={restartFromScopeStart} aria-label="Начать заново" title="Начать заново">
            <Icon name="restart" size={22} />
          </button>
          <button className="play-btn" onClick={togglePlay} aria-label={playing ? 'Пауза' : 'Играть'}>
            <Icon name={playing ? 'pause' : 'play'} size={30} />
          </button>
          <button className={'tr-btn' + (effectiveLoop ? ' active' : '')} onClick={toggleLoop} aria-label="Зациклить" title={effectiveLoop ? 'Зацикливание включено' : 'Зациклить'}>
            <Icon name="loop" size={22} />
          </button>

          <div className="tempo-box">
            {mode === 'synth' ? (
              <>
                <div className="tempo-top">
                  <span>Темп</span>
                  <b>{ratePct}%</b>
                </div>
                <input type="range" min={MIN_RATE} max={MAX_RATE} step={0.05} value={rate} onChange={(e) => changeRate(Number(e.target.value))} aria-label="Темп" />
              </>
            ) : (
              <>
                <div className="tempo-top">
                  <span>Сдвиг караоке</span>
                  <span className="tempo-top-right">
                    <button
                      className={'calib-btn' + (calibrated ? ' on' : '')}
                      onClick={() => {
                        if (playingRef.current) pausePlay(true);
                        setCalibOpen(true);
                      }}
                      title="Подогнать караоке под начало и темп записи"
                    >
                      <Icon name="tuner" size={13} /> {calibrated ? `Калибровка ${currentBpm} bpm` : 'Калибровка…'}
                    </button>
                    <b>
                      {nudgeSec > 0 ? '+' : ''}
                      {nudgeSec.toFixed(1)} с
                    </b>
                  </span>
                </div>
                <input
                  type="range"
                  min={-5}
                  max={5}
                  step={0.05}
                  value={nudgeSec}
                  onChange={(e) => changeNudge(Number(e.target.value))}
                  aria-label="Точный сдвиг караоке относительно трека"
                />
              </>
            )}
          </div>
        </div>

        <div className="controls-options">
          <button className={'opt-chip' + (mode === 'synth' ? ' on' : '')} onClick={selectSynth} title="Синтезированный аккомпанемент и метроном">
            <Icon name="music" size={15} /> Синтез
          </button>
          {tracks.map((t) => (
            <span key={t.id} className={'track-chip' + (activeTrackId === t.id ? ' on' : '')}>
              <button
                className="track-chip-main"
                onClick={() => (activeTrackId === t.id ? selectSynth() : void selectTrack(t))}
                title={`${TRACK_LABELS[t.label].full} · ${t.name}`}
              >
                {TRACK_LABELS[t.label].short}
                <i>{t.name.length > 16 ? t.name.slice(0, 15) + '…' : t.name}</i>
              </button>
              <button className="track-chip-x" onClick={() => void removeTrack(t)} aria-label={`Удалить запись ${TRACK_LABELS[t.label].short}`} title="Удалить запись с устройства">
                <Icon name="close" size={12} />
              </button>
            </span>
          ))}
          <button className="opt-chip add-track" onClick={() => fileInputRef.current?.click()} title="Добавить свою фонограмму: плюс, минус или бит. Файл останется на этом устройстве">
            <Icon name="upload" size={15} /> + Плюс / минус / бит
          </button>
          {mode === 'synth' && (
            <>
              <button className={'opt-chip' + (accompOn ? ' on' : '')} onClick={() => setAccompOn((v) => !v)} title="Звук синтезированной гитары">
                Гитара
              </button>
              <button className={'opt-chip' + (metroOn ? ' on' : '')} onClick={() => setMetroOn((v) => !v)} title="Метроном">
                <Icon name="metronome" size={15} /> Метроном
              </button>
              <button className={'opt-chip' + ((settings.countIn ?? true) ? ' on' : '')} onClick={() => updateSettings({ countIn: !(settings.countIn ?? true) })} title="Отсчёт перед началом">
                Отсчёт
              </button>
            </>
          )}
          <button className={'opt-chip' + (listenOn ? ' on listen' : '')} onClick={() => void toggleListen()} title="Слушать микрофон в наушниках: ритм и попадание в долю">
            <Icon name="headphones" size={15} /> {micState === 'starting' ? 'Включаю микрофон…' : listenOn ? 'Прослушивание вкл.' : 'Слушать в наушниках'}
          </button>
        </div>
        <input ref={fileInputRef} type="file" accept="audio/*" className="visually-hidden" onChange={onPickFile} aria-label="Аудиофайл" />
      </footer>

      {trackUrl && (
        <audio
          ref={audioElRef}
          src={trackUrl}
          preload="auto"
          playsInline
          onEnded={() => (playingRef.current && !loopRef.current && modeRef.current === 'file' ? finishRun() : undefined)}
        />
      )}

      {pendingFile && (
        <Modal title="Что это за запись?" onClose={() => setPendingFile(null)}>
          <p className="modal-hint">
            <b>{pendingFile.name}</b> · {formatBytes(pendingFile.size)}
            <br />
            Файл сохранится только в памяти этого устройства (не загружается на сервер) и будет доступен для этой песни в любой момент — в том числе офлайн.
          </p>
          <div className="track-pick-list">
            {(Object.keys(TRACK_LABELS) as TrackLabel[]).map((l) => (
              <button key={l} className="track-pick" disabled={savingTrack} onClick={() => void confirmPendingFile(l)}>
                <b>{TRACK_LABELS[l].full}</b>
                <span>{TRACK_LABELS[l].hint}</span>
              </button>
            ))}
          </div>
          <div className="modal-actions">
            <span className="flex-1" />
            <button className="btn btn-ghost" onClick={() => setPendingFile(null)}>
              Отмена
            </button>
          </div>
        </Modal>
      )}

      {lyricsOpen && <LyricsModal song={song} onClose={() => setLyricsOpen(false)} />}

      {calibOpen && activeTrack && trackUrl && mode === 'file' && (
        <SyncTrackModal
          song={song}
          track={activeTrack}
          audioElRef={audioElRef}
          onClose={() => {
            audioElRef.current?.pause();
            setCalibOpen(false);
          }}
          onSaved={applyCalibration}
        />
      )}
    </div>
  );
}

function sessionStreamIsSpeakerRisk(): boolean {
  // We cannot know if headphones are plugged in; only nudge on touch devices where speakers are the default.
  return typeof navigator !== 'undefined' && /iPhone|iPad|Android/i.test(navigator.userAgent);
}

void (null as unknown as PatternStep);
