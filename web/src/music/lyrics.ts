import type { Song } from '../types';

const SECTION_MARKER = /^\s*(\[.*\]|\(.*\)|(куплет|припев|вступление|проигрыш|бридж|кода|соло|финал|предприпев|пред-припев|рефрен|рефрэн|интро|аутро|intro|verse|chorus|bridge|solo|outro|pre-chorus|prechorus|куплет\s*\d*|припев\s*\d*|x\s*\d+|2\s*раза|повтор)\s*[:\-–—]*\s*(\d+\s*(раз[а]?)?)?)\s*$/i;

export function isSectionMarkerLine(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  if (SECTION_MARKER.test(t)) return true;
  return false;
}

/** Splits user-pasted lyrics into clean lines (one line = one karaoke line). */
export function parseLyricsText(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter((l) => l.length > 0 && !isSectionMarkerLine(l));
}

export function countLyricLines(song: Song): number {
  let n = 0;
  for (const s of song.sections) {
    for (const l of s.lines) {
      if (l.text && l.text.trim()) n++;
    }
  }
  return n;
}

/** Assigns parsed lyrics lines to the karaoke lines of a song (by order). */
export function mapLyricsToSong(song: Song, text: string): string[] {
  const total = countLyricLines(song);
  const parsed = parseLyricsText(text);
  const out = new Array<string>(total);
  for (let i = 0; i < total; i++) out[i] = parsed[i] ?? '';
  return out;
}

/** Word index inside a lyric line where a chord should be displayed. */
export function chordWordIndex(beat: number, beats: number, wordCount: number): number {
  if (wordCount <= 0) return 0;
  const f = beats > 0 ? beat / beats : 0;
  const idx = Math.round(f * wordCount);
  return Math.max(0, Math.min(wordCount - 1, idx));
}
