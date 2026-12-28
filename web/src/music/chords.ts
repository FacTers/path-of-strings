// Chord parsing + guitar voicings for diagrams and the synth.
// Frets are stored from the low E string (index 0) to the high e string (index 5).
// null = muted string, 0 = open string, otherwise absolute fret number.

export interface Voicing {
  frets: (number | null)[];
  baseFret: number; // 1 = nut shown
  barre: [number, number] | null; // string index range (inclusive) at baseFret
}

const PC: Record<string, number> = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6,
  G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, H: 11, 'H#': 0, Cb: 11, Fb: 4,
};

const OPEN_VOICINGS: Record<string, (number | null)[]> = {
  C: [null, 3, 2, 0, 1, 0],
  Cmaj7: [null, 3, 2, 0, 0, 0],
  Cadd9: [null, 3, 2, 0, 3, 3],
  C7: [null, 3, 2, 3, 1, 0],
  C5: [null, 3, 5, 5, null, null],
  'C#m': [null, 4, 6, 6, 5, 4],
  D: [null, null, 0, 2, 3, 2],
  Dm: [null, null, 0, 2, 3, 1],
  D7: [null, null, 0, 2, 1, 2],
  Dm7: [null, null, 0, 2, 1, 1],
  Dsus4: [null, null, 0, 2, 3, 3],
  Dsus2: [null, null, 0, 2, 3, 0],
  D5: [null, null, 0, 2, 3, null],
  Dmaj7: [null, null, 0, 2, 2, 2],
  E: [0, 2, 2, 1, 0, 0],
  Em: [0, 2, 2, 0, 0, 0],
  E7: [0, 2, 0, 1, 0, 0],
  Em7: [0, 2, 2, 0, 3, 0],
  Esus4: [0, 2, 2, 2, 0, 0],
  E5: [0, 2, 2, null, null, null],
  Emaj7: [0, 2, 1, 1, 0, 0],
  F: [1, 3, 3, 2, 1, 1],
  Fmaj7: [null, null, 3, 2, 1, 0],
  Fm: [1, 3, 3, 1, 1, 1],
  F5: [1, 3, 3, null, null, null],
  'F#': [2, 4, 4, 3, 2, 2],
  'F#m': [2, 4, 4, 2, 2, 2],
  'F#7': [2, 4, 2, 3, 2, 2],
  'F#5': [2, 4, 4, null, null, null],
  'F#m7': [2, 4, 2, 2, 2, 2],
  G: [3, 2, 0, 0, 0, 3],
  G7: [3, 2, 0, 0, 0, 1],
  Gm: [3, 5, 5, 3, 3, 3],
  Gm7: [3, 5, 3, 3, 3, 3],
  G5: [3, 5, 5, null, null, null],
  Gmaj7: [3, 2, 0, 0, 0, 2],
  'G#m': [4, 6, 6, 4, 4, 4],
  'G#7': [4, 6, 4, 5, 4, 4],
  'G#': [4, 6, 6, 5, 4, 4],
  A: [null, 0, 2, 2, 2, 0],
  Am: [null, 0, 2, 2, 1, 0],
  A7: [null, 0, 2, 0, 2, 0],
  Am7: [null, 0, 2, 0, 1, 0],
  Amaj7: [null, 0, 2, 1, 2, 0],
  Asus2: [null, 0, 2, 2, 0, 0],
  Asus4: [null, 0, 2, 2, 3, 0],
  A5: [null, 0, 2, 2, null, null],
  'A#m': [null, 1, 3, 3, 2, 1],
  'A#': [null, 1, 3, 3, 3, 1],
  'A#7': [null, 1, 3, 1, 3, 1],
  B: [null, 2, 4, 4, 4, 2],
  Bm: [null, 2, 4, 4, 3, 2],
  B7: [null, 2, 1, 2, 0, 2],
  Bm7: [null, 2, 4, 2, 3, 2],
  Bmaj7: [null, 2, 4, 3, 4, 2],
  B5: [null, 2, 4, 4, null, null],
  Bb: [null, 1, 3, 3, 3, 1],
  Bb5: [null, 1, 3, 3, null, null],
};

export interface ParsedChord {
  raw: string;
  root: string;
  rootPc: number;
  quality: string;
  category: 'maj' | 'min' | '7' | 'm7' | 'maj7' | '5' | 'sus4' | 'sus2' | 'dim' | 'aug' | 'other';
}

const cache = new Map<string, ParsedChord>();

export function parseChord(symbol: string): ParsedChord | null {
  const raw = (symbol || '').trim();
  if (!raw) return null;
  const hit = cache.get(raw);
  if (hit) return hit;
  const m = /^([A-H](?:#|b)?)(.*)$/.exec(raw);
  if (!m) return null;
  let root = m[1];
  // Friendly normalisations for Russian notation / flats.
  if (root === 'Hb') root = 'A#';
  if (root === 'H') root = 'B';
  const rootPc = PC[root];
  if (rootPc === undefined) return null;
  const q = m[2].replace(/\s+/g, '');
  let category: ParsedChord['category'] = 'other';
  if (q === '' || q === 'maj' || q === 'M' || q === 'add9' || q === '6' || q === '9' || q === 'aug' || q === '+' || q === 'maj9') category = 'maj';
  else if (q === 'm' || q === 'min' || q === 'm6' || q === 'm9' || q === 'madd9') category = 'min';
  else if (q === '7' || q === '9' || q === '7sus4' || q === '13') category = '7';
  else if (q === 'm7' || q === 'm9' || q === 'm7b5' || q === 'mmaj7') category = 'm7';
  else if (q === 'maj7' || q === 'M7' || q === 'Δ') category = 'maj7';
  else if (q === '5') category = '5';
  else if (q === 'sus4' || q === '7sus4') category = 'sus4';
  else if (q === 'sus2') category = 'sus2';
  else if (q === 'dim' || q === 'o') category = 'dim';
  else category = 'maj';

  const parsed: ParsedChord = { raw, root, rootPc, quality: q, category };
  cache.set(raw, parsed);
  return parsed;
}

function normalizeKey(symbol: string): string {
  return symbol.trim().replace('Hb', 'A#').replace(/^H/, 'B');
}

function withBarreInfo(frets: (number | null)[]): Voicing {
  const hasOpen = frets.some((f) => f === 0);
  const positive = frets.filter((f): f is number => typeof f === 'number' && f > 0);
  const minPositive = positive.length ? Math.min(...positive) : 1;
  const baseFret = hasOpen ? 1 : minPositive;
  let barre: [number, number] | null = null;
  const atBase = frets.map((f, i) => (f === baseFret ? i : -1)).filter((i) => i >= 0);
  if (atBase.length >= 2) {
    const from = atBase[0];
    const to = atBase[atBase.length - 1];
    let ok = true;
    for (let i = from; i <= to; i++) {
      if (frets[i] === null || (frets[i] as number) < baseFret) { ok = false; break; }
    }
    if (ok) barre = [from, to];
  }
  return { frets, baseFret, barre };
}

function bestCandidate(a: (number | null)[], b: (number | null)[]): (number | null)[] {
  const maxOf = (arr: (number | null)[]) => Math.max(0, ...arr.filter((f): f is number => typeof f === 'number' && f > 0));
  const opens = (arr: (number | null)[]) => arr.filter((f) => f === 0).length;
  const ma = maxOf(a), mb = maxOf(b);
  if (ma !== mb) return ma < mb ? a : b;
  return opens(a) >= opens(b) ? a : b;
}

/** Movable barre shapes. Returns candidate fret arrays (E-string and A-string roots). */
function generateShapes(pc: number, category: ParsedChord['category']): (number | null)[][] {
  const rE = ((pc - 4 + 12) % 12) || 12; // fret on low E string
  const rA = ((pc - 9 + 12) % 12) || 12; // fret on A string
  const out: (number | null)[][] = [];
  switch (category) {
    case 'maj':
      out.push([rE, rE + 2, rE + 2, rE + 1, rE, rE]);
      out.push([null, rA, rA + 2, rA + 2, rA + 2, rA]);
      break;
    case 'min':
      out.push([rE, rE + 2, rE + 2, rE, rE, rE]);
      out.push([null, rA, rA + 2, rA + 2, rA + 1, rA]);
      break;
    case '7':
      out.push([rE, rE + 2, rE, rE + 1, rE, rE]);
      out.push([null, rA, rA + 2, rA, rA + 2, rA]);
      break;
    case 'm7':
      out.push([null, rA, rA + 2, rA, rA + 1, rA]);
      out.push([rE, rE + 2, rE, rE, rE, rE]);
      break;
    case 'maj7':
      out.push([null, rA, rA + 2, rA + 1, rA + 2, rA]);
      out.push([rE, rE + 2, rE + 1, rE + 1, rE, rE]);
      break;
    case 'sus4':
      out.push([null, rA, rA + 2, rA + 2, rA + 3, rA]);
      out.push([rE, rE + 2, rE + 2, rE + 2, rE, rE]);
      break;
    case 'sus2':
      out.push([null, rA, rA + 2, rA + 2, rA, rA]);
      out.push([rE, rE + 2, rE + 4, rE + 4, rE, rE]);
      break;
    case '5':
      if (rE <= 9) out.push([rE, rE + 2, rE + 2, null, null, null]);
      out.push([null, rA <= 9 ? rA : rA - 12, (rA <= 9 ? rA : rA - 12) + 2, (rA <= 9 ? rA : rA - 12) + 2, null, null]);
      break;
    default:
      // dim / aug / other → use major/minor approximation
      out.push([rE, rE + 2, rE + 2, rE + 1, rE, rE]);
      out.push([null, rA, rA + 2, rA + 2, rA + 2, rA]);
  }
  return out;
}

const voicingCache = new Map<string, Voicing | null>();

export function getVoicing(symbol: string): Voicing | null {
  const key = normalizeKey(symbol);
  if (voicingCache.has(key)) return voicingCache.get(key) ?? null;
  let result: Voicing | null = null;
  const direct = OPEN_VOICINGS[key];
  if (direct) {
    result = withBarreInfo(direct);
  } else {
    const parsed = parseChord(key);
    if (parsed) {
      // Enharmonic lookup for open shapes (e.g. D# → Eb).
      const alias = key.replace('A#', 'Bb').replace('D#', 'Eb').replace('G#', 'Ab').replace('C#', 'Db').replace('F#', 'Gb');
      const aliasShape = OPEN_VOICINGS[alias];
      if (aliasShape) {
        result = withBarreInfo(aliasShape);
      } else {
        const cands = generateShapes(parsed.rootPc, parsed.category);
        if (cands.length) result = withBarreInfo(bestCandidate(cands[0], cands[cands.length - 1]));
      }
    }
  }
  voicingCache.set(key, result);
  return result;
}

/** Sounding MIDI notes for a chord with the given capo (frets are shape-relative). */
export function chordMidi(symbol: string, capo = 0): number[] {
  const v = getVoicing(symbol);
  if (!v) return [];
  const open = [40, 45, 50, 55, 59, 64];
  const out: number[] = [];
  v.frets.forEach((f, i) => {
    if (f === null) return;
    out.push(open[i] + capo + f);
  });
  return out;
}

/** Best bass note midi for pluck patterns (lowest sounding string). */
export function chordBassMidi(symbol: string, capo = 0): number | null {
  const v = getVoicing(symbol);
  if (!v) return null;
  const open = [40, 45, 50, 55, 59, 64];
  for (let i = 0; i < 6; i++) {
    const f = v.frets[i];
    if (f !== null) return open[i] + capo + f;
  }
  return null;
}

/** MIDI note of a given string (1 = high e … 6 = low E) for a chord shape. */
export function chordStringMidi(symbol: string, stringNo: number, capo = 0): number | null {
  const v = getVoicing(symbol);
  if (!v) return null;
  const idx = 6 - stringNo;
  if (idx < 0 || idx > 5) return null;
  const f = v.frets[idx];
  if (f === null) return null;
  const open = [40, 45, 50, 55, 59, 64];
  return open[idx] + capo + f;
}

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function midiToName(midi: number): string {
  const pc = ((Math.round(midi) % 12) + 12) % 12;
  return NOTE_NAMES[pc];
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function freqToMidi(freq: number): number {
  return 69 + 12 * Math.log2(freq / 440);
}

export function splitChord(symbol: string): { main: string; bass?: string } {
  const [main, bass] = symbol.split('/');
  return { main, bass };
}

/** All chords used in basics / common palette (for reference screens). */
export const COMMON_CHORDS = ['Em', 'Am', 'C', 'G', 'D', 'Dm', 'E', 'A', 'F', 'Bm', 'B', 'B7'];
