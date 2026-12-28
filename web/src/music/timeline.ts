import type { Rhythm, Song, SongLine, SongSection } from '../types';

export interface TimelineLine extends SongLine {
  startBeat: number;
  endBeat: number;
  sectionIndex: number;
  sectionId: string;
  sectionTitle: string;
  index: number; // index within the timeline
  lyricIndex: number; // index among lyric-bearing lines (-1 for instrumental)
}

export interface TimelineSection {
  index: number;
  def: SongSection;
  id: string;
  title: string;
  kind: string;
  rhythmKey: string;
  rhythm: Rhythm;
  startBeat: number;
  endBeat: number;
  lines: TimelineLine[];
  note?: string;
}

export interface TimelineChord {
  beat: number;
  chord: string;
  lineIndex: number;
}

export interface Timeline {
  song: Song;
  scope: string; // 'all' or section id
  bpm: number;
  beatsPerBar: number;
  totalBeats: number;
  sections: TimelineSection[];
  lines: TimelineLine[];
  chords: TimelineChord[];
  lyricLineCount: number;
}

export function buildTimeline(song: Song, scope: string = 'all'): Timeline {
  const beatsPerBar = song.timeSignature?.[0] || 4;
  const sections: TimelineSection[] = [];
  const lines: TimelineLine[] = [];
  const chords: TimelineChord[] = [];
  let beat = 0;
  let lyricIndex = 0;

  song.sections.forEach((secDef, sectionIndex) => {
    if (scope !== 'all' && secDef.id !== scope) return;
    const rhythmKey = secDef.rhythm && song.rhythms[secDef.rhythm] ? secDef.rhythm : song.defaultRhythm;
    const rhythm = song.rhythms[rhythmKey] || song.rhythms[song.defaultRhythm];
    const startBeat = beat;
    const tLines: TimelineLine[] = [];
    for (const line of secDef.lines) {
      const hasLyrics = !!(line.text && line.text.trim().length);
      const tl: TimelineLine = {
        ...line,
        startBeat: beat,
        endBeat: beat + line.beats,
        sectionIndex,
        sectionId: secDef.id,
        sectionTitle: secDef.title,
        index: lines.length,
        lyricIndex: hasLyrics ? lyricIndex++ : -1,
      };
      tLines.push(tl);
      lines.push(tl);
      for (const c of line.chords) {
        chords.push({ beat: beat + c.beat, chord: c.chord, lineIndex: tl.index });
      }
      beat += line.beats;
    }
    // sort chords inside section by beat (lines are sequential so it's already sorted)
    sections.push({
      index: sections.length,
      def: secDef,
      id: secDef.id,
      title: secDef.title,
      kind: secDef.kind,
      rhythmKey,
      rhythm,
      startBeat,
      endBeat: beat,
      lines: tLines,
      note: secDef.note,
    });
  });

  chords.sort((a, b) => a.beat - b.beat);
  return {
    song,
    scope,
    bpm: song.bpm,
    beatsPerBar,
    totalBeats: beat,
    sections,
    lines,
    chords,
    lyricLineCount: lyricIndex,
  };
}

/** Beat → seconds at a given tempo rate (1 = original tempo). */
export function beatToSec(beat: number, bpm: number, rate = 1): number {
  return (beat * 60) / (bpm * rate);
}

export function secToBeat(sec: number, bpm: number, rate = 1): number {
  return (sec * bpm * rate) / 60;
}

export function chordAtBeat(tl: Timeline, beat: number): { chord: string; index: number; beat: number } | null {
  let lo = 0;
  let hi = tl.chords.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (tl.chords[mid].beat <= beat + 1e-6) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (found < 0) return null;
  const c = tl.chords[found];
  return { chord: c.chord, index: found, beat: c.beat };
}

export function nextChordAfter(tl: Timeline, beat: number): TimelineChord | null {
  for (const c of tl.chords) {
    if (c.beat > beat + 1e-6) return c;
  }
  return null;
}

export function lineIndexAtBeat(tl: Timeline, beat: number): number {
  // binary search over lines
  let lo = 0;
  let hi = tl.lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const ln = tl.lines[mid];
    if (beat >= ln.startBeat - 1e-6) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (ans >= 0 && beat >= tl.lines[ans].endBeat) {
    // In the gap between line end and next start? lines are contiguous, so only past the very end.
    if (ans === tl.lines.length - 1) return -1;
  }
  return ans;
}

export function sectionAtBeat(tl: Timeline, beat: number): TimelineSection | null {
  for (const s of tl.sections) {
    if (beat >= s.startBeat - 1e-6 && beat < s.endBeat - 1e-6) return s;
  }
  if (tl.sections.length && beat >= tl.sections[tl.sections.length - 1].endBeat - 1e-6) {
    return tl.sections[tl.sections.length - 1];
  }
  return tl.sections[0] ?? null;
}

export interface PatternStep {
  token: string;
  beat: number; // timeline beat of this step within `section` (unrolled, may exceed section if wrapped? no — within current bar iteration)
  sectionIndex: number;
  stepIndexInPattern: number; // 0..steps.length-1
  barIndex: number; // bar index inside section
}

/** Active rhythm step for the given timeline beat (null when outside). */
export function currentStep(tl: Timeline, beat: number): PatternStep | null {
  const sec = sectionAtBeat(tl, beat);
  if (!sec) return null;
  const rhythm = sec.rhythm;
  const stepDur = 1 / rhythm.res;
  const rel = beat - sec.startBeat;
  if (rel < -1e-6) return null;
  const k = Math.floor(rel / stepDur + 1e-6); // absolute step index inside section
  const len = rhythm.steps.length;
  const idx = ((k % len) + len) % len;
  return {
    token: rhythm.steps[idx],
    beat: sec.startBeat + k * stepDur,
    sectionIndex: sec.index,
    stepIndexInPattern: idx,
    barIndex: Math.floor((k * stepDur) / tl.beatsPerBar),
  };
}

/** For a visual rhythm strip: which pattern cells belong to the current bar, with active index. */
export function rhythmBarState(tl: Timeline, beat: number): { section: TimelineSection | null; rhythm: Rhythm | null; activeIdx: number; barInSection: number } {
  const sec = sectionAtBeat(tl, beat);
  if (!sec) return { section: null, rhythm: null, activeIdx: -1, barInSection: 0 };
  const rhythm = sec.rhythm;
  const rel = Math.max(0, beat - sec.startBeat);
  const barBeats = tl.beatsPerBar;
  const barPos = rel % (rhythm.bars * barBeats);
  const stepDur = 1 / rhythm.res;
  const idx = Math.floor(barPos / stepDur + 1e-6) % rhythm.steps.length;
  return { section: sec, rhythm, activeIdx: idx, barInSection: Math.floor(rel / barBeats) };
}

/** All strum-step events for a timeline slice, relative to `startBeat`. */
export interface SliceEvent {
  beat: number; // relative to slice start
  token: string;
  chord: string;
  sectionIndex: number;
}

export function sliceEvents(tl: Timeline, startBeat: number, endBeat: number, sections = tl.sections): SliceEvent[] {
  const events: SliceEvent[] = [];
  for (const sec of sections) {
    const rhythm = sec.rhythm;
    const len = rhythm.steps.length;
    const stepDur = 1 / rhythm.res;
    const secLen = sec.endBeat - sec.startBeat;
    const count = Math.floor(secLen / stepDur + 1e-6);
    for (let k = 0; k < count; k++) {
      const token = rhythm.steps[k % len];
      if (token === '-') continue;
      const absBeat = sec.startBeat + k * stepDur;
      if (absBeat < startBeat - 1e-6 || absBeat >= endBeat - 1e-6) continue;
      const ch = chordAtBeat(tl, absBeat);
      if (!ch) continue;
      events.push({ beat: absBeat - startBeat, token, chord: ch.chord, sectionIndex: sec.index });
    }
  }
  return events;
}

/** Nearest strum/pluck grid step for a mic-detected onset given its timeline beat. */
export function nearestRhythmStep(
  tl: Timeline,
  beat: number,
  acceptTokens: (token: string) => boolean,
): { token: string; stepBeat: number; deltaBeats: number } | null {
  const sec = sectionAtBeat(tl, beat);
  if (!sec) return null;
  const rhythm = sec.rhythm;
  const stepDur = 1 / rhythm.res;
  const len = rhythm.steps.length;
  const k = Math.round((beat - sec.startBeat) / stepDur);
  // Check a couple of neighbour steps in case the closest one is a rest.
  let best: { token: string; stepBeat: number; deltaBeats: number } | null = null;
  for (const dk of [0, -1, 1, -2, 2]) {
    const kk = k + dk;
    const beatAt = sec.startBeat + kk * stepDur;
    if (beatAt < sec.startBeat - 1e-6 || beatAt >= sec.endBeat - 1e-6) continue;
    const token = rhythm.steps[((kk % len) + len) % len];
    if (!acceptTokens(token)) continue;
    const delta = beat - beatAt;
    if (!best || Math.abs(delta) < Math.abs(best.deltaBeats)) best = { token, stepBeat: beatAt, deltaBeats: delta };
  }
  return best;
}

export const isStrumToken = (t: string) => t === 'D' || t === 'U' || t === 'd' || t === 'u';
export const isPluckToken = (t: string) => t === 'b' || t === 'P' || /^p[1-6]$/.test(t);
export const isHitToken = (t: string) => t !== '-' && t !== '';
