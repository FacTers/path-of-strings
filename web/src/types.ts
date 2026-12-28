export type Tier = 1 | 2 | 3 | 4;

export interface SongSummary {
  id: string;
  title: string;
  artist: string;
  tier: Tier;
  difficulty: number;
  difficultyLabel: string;
  bpm: number;
  key: string;
  capo: number;
  durationSec: number;
  skills: string[];
  description: string;
  sort: number;
  chordsUsed: string[];
}

export interface ChordHit {
  chord: string;
  beat: number;
}

export interface SongLine {
  id: string;
  beats: number;
  text?: string;
  label?: string;
  chords: ChordHit[];
}

export interface SongSection {
  id: string;
  title: string;
  kind: string;
  rhythm?: string;
  note?: string;
  lines: SongLine[];
}

export interface Rhythm {
  name: string;
  kind: 'strum' | 'pluck' | 'mixed';
  res: number;
  bars: number;
  steps: string[];
}

export interface Song extends SongSummary {
  timeSignature: [number, number];
  rhythms: Record<string, Rhythm>;
  defaultRhythm: string;
  sections: SongSection[];
  note?: string;
  source?: string;
}

export type SongStatus = 'want' | 'learning' | 'learned';

export interface SongProgress {
  status: SongStatus | null;
  checks: Record<string, boolean>;
  bestTempo: number;
  updatedAt: number;
}

export interface UserSettings {
  hand?: 'right' | 'left';
  showDiagrams?: boolean;
  metronomeVol?: number;
  accompVol?: number;
  countIn?: boolean;
  updatedAt: number;
}

export interface Favorites {
  ids: string[];
  updatedAt: number;
}

export interface LyricEntry {
  text: string;
  updatedAt: number;
}

export interface UserData {
  songs: Record<string, SongProgress>;
  settings: UserSettings;
  favorites: Favorites;
  lyrics: Record<string, LyricEntry>;
}

export interface PracticeSession {
  id: string;
  date: string;
  seconds: number;
}

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  emailVerified: boolean;
  createdAt: number;
}

export interface SyncResponse {
  data: UserData;
  practice: Record<string, number>;
  acceptedSessions?: number;
  serverTime: number;
}
