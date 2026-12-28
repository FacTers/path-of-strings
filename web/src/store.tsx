import { useSyncExternalStore } from 'react';
import { api, ApiError } from './api';
import { STORAGE } from './config';
import type {
  AuthUser,
  PracticeSession,
  Song,
  SongProgress,
  SongStatus,
  SongSummary,
  SyncResponse,
  UserData,
  UserSettings,
} from './types';

export type SyncStatus = 'guest' | 'synced' | 'syncing' | 'dirty' | 'offline' | 'error';

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'error';
}

export interface AppState {
  booted: boolean;
  token: string | null;
  user: AuthUser | null;
  data: UserData;
  practiceTotals: Record<string, number>;
  pending: PracticeSession[];
  syncStatus: SyncStatus;
  lastSyncAt: number | null;
  catalog: SongSummary[];
  catalogReady: boolean;
  catalogError: string | null;
  online: boolean;
  toast: Toast | null;
}

export function defaultData(): UserData {
  return {
    songs: {},
    settings: { updatedAt: 0, hand: 'right', showDiagrams: true, metronomeVol: 0.6, accompVol: 0.8, countIn: true },
    favorites: { ids: [], updatedAt: 0 },
    lyrics: {},
  };
}

let state: AppState = {
  booted: false,
  token: null,
  user: null,
  data: defaultData(),
  practiceTotals: {},
  pending: [],
  syncStatus: 'guest',
  lastSyncAt: null,
  catalog: [],
  catalogReady: false,
  catalogError: null,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  toast: null,
};

const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

export function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function getState(): AppState {
  return state;
}

export function useApp(): AppState {
  return useSyncExternalStore(subscribe, getState, getState);
}

function setState(patch: Partial<AppState>) {
  state = { ...state, ...patch };
  persistState();
  emit();
}

let toastSeq = 0;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
export function showToast(text: string, kind: Toast['kind'] = 'info') {
  const id = ++toastSeq;
  state = { ...state, toast: { id, text, kind } };
  emit();
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (state.toast?.id === id) {
      state = { ...state, toast: null };
      emit();
    }
  }, 3800);
}

/* ------------------------------------------------------------------ */
/* Local persistence                                                   */
/* ------------------------------------------------------------------ */

interface Persisted {
  token: string | null;
  user: AuthUser | null;
  data: UserData;
  practiceTotals: Record<string, number>;
  pending: PracticeSession[];
  lastSyncAt: number | null;
}

function persistState() {
  try {
    const payload: Persisted = {
      token: state.token,
      user: state.user,
      data: state.data,
      practiceTotals: state.practiceTotals,
      pending: state.pending,
      lastSyncAt: state.lastSyncAt,
    };
    localStorage.setItem(STORAGE.state, JSON.stringify(payload));
  } catch {
    /* storage may be full or blocked */
  }
}

function loadPersisted(): Partial<Persisted> | null {
  try {
    const raw = localStorage.getItem(STORAGE.state);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<Persisted>;
    if (p && typeof p === 'object') return p;
  } catch {
    /* ignore */
  }
  return null;
}

function normalizeData(d: Partial<UserData> | null | undefined): UserData {
  const def = defaultData();
  if (!d || typeof d !== 'object') return def;
  return {
    songs: d.songs && typeof d.songs === 'object' && !Array.isArray(d.songs) ? d.songs : {},
    settings: { ...def.settings, ...(d.settings && typeof d.settings === 'object' ? d.settings : {}) },
    favorites: {
      ids: Array.isArray(d.favorites?.ids) ? d.favorites!.ids.filter((x): x is string => typeof x === 'string') : [],
      updatedAt: Number(d.favorites?.updatedAt) || 0,
    },
    lyrics: d.lyrics && typeof d.lyrics === 'object' && !Array.isArray(d.lyrics) ? d.lyrics : {},
  };
}

/* ------------------------------------------------------------------ */
/* Catalog & song cache                                                */
/* ------------------------------------------------------------------ */

const songCache = new Map<string, Song>();
let songCacheLoaded = false;

function loadSongCache() {
  if (songCacheLoaded) return;
  songCacheLoaded = true;
  try {
    const raw = localStorage.getItem(STORAGE.songs);
    if (!raw) return;
    const obj = JSON.parse(raw) as Record<string, Song>;
    for (const [id, song] of Object.entries(obj)) {
      if (song && typeof song === 'object' && Array.isArray(song.sections)) songCache.set(id, song);
    }
  } catch {
    /* ignore */
  }
}

function saveSongCache() {
  try {
    const obj: Record<string, Song> = {};
    for (const [id, song] of songCache.entries()) obj[id] = song;
    localStorage.setItem(STORAGE.songs, JSON.stringify(obj));
  } catch {
    /* ignore */
  }
}

function loadCatalogCache(): SongSummary[] | null {
  try {
    const raw = localStorage.getItem(STORAGE.catalog);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { songs?: SongSummary[] };
    if (Array.isArray(parsed.songs)) return parsed.songs;
  } catch {
    /* ignore */
  }
  return null;
}

export async function refreshCatalog(): Promise<void> {
  try {
    const res = await api.songs();
    const songs = [...res.songs].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.id.localeCompare(b.id));
    setState({ catalog: songs, catalogReady: true, catalogError: null });
    try {
      localStorage.setItem(STORAGE.catalog, JSON.stringify({ songs, at: Date.now() }));
    } catch {
      /* ignore */
    }
  } catch (e) {
    const cached = state.catalog.length ? state.catalog : loadCatalogCache();
    const message = e instanceof Error ? e.message : 'Не удалось загрузить каталог';
    if (cached && cached.length) {
      setState({ catalog: cached, catalogReady: true, catalogError: null });
    } else {
      setState({ catalogReady: true, catalogError: message });
    }
  }
}

export function peekSong(id: string): Song | null {
  loadSongCache();
  return songCache.get(id) ?? null;
}

export async function loadSong(id: string, force = false): Promise<Song> {
  loadSongCache();
  if (!force) {
    const cached = songCache.get(id);
    if (cached) return cached;
  }
  try {
    const res = await api.song(id);
    songCache.set(id, res.song);
    saveSongCache();
    return res.song;
  } catch (e) {
    const cached = songCache.get(id);
    if (cached) return cached;
    throw e;
  }
}

/* ------------------------------------------------------------------ */
/* Sync                                                                */
/* ------------------------------------------------------------------ */

let syncTimer: ReturnType<typeof setTimeout> | null = null;
let syncing = false;
let dirtyDuringFlight = false;

function scheduleSync(delay = 1200) {
  if (!state.token) {
    if (state.syncStatus !== 'guest') setState({ syncStatus: 'guest' });
    return;
  }
  if (syncTimer) clearTimeout(syncTimer);
  setState({ syncStatus: state.online ? 'dirty' : 'offline' });
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void syncNow();
  }, delay);
}

export async function syncNow(): Promise<void> {
  if (!state.token) return;
  if (syncing) {
    dirtyDuringFlight = true;
    return;
  }
  syncing = true;
  const token = state.token;
  const sentIds = new Set(state.pending.map((s) => s.id));
  setState({ syncStatus: 'syncing' });
  try {
    const res: SyncResponse = await api.syncPost(token, state.data, state.pending);
    if (state.token !== token) {
      // Logged out / switched account while the request was in flight.
      syncing = false;
      return;
    }
    const remaining = state.pending.filter((s) => !sentIds.has(s.id));
    setState({
      data: normalizeData(res.data),
      practiceTotals: res.practice || {},
      pending: remaining,
      syncStatus: remaining.length ? 'dirty' : 'synced',
      lastSyncAt: Date.now(),
    });
    if (dirtyDuringFlight || remaining.length) {
      dirtyDuringFlight = false;
      scheduleSync(400);
    }
  } catch (e) {
    if (state.token === token) {
      if (e instanceof ApiError && e.status === 401) {
        resetToGuest('Сессия истекла — войдите снова');
      } else {
        setState({ syncStatus: state.online === false || (e instanceof ApiError && e.status === 0) ? 'offline' : 'error' });
      }
    }
  } finally {
    syncing = false;
  }
}

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

function resetToGuest(toastText?: string) {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = null;
  dirtyDuringFlight = false;
  state = {
    ...state,
    token: null,
    user: null,
    data: defaultData(),
    practiceTotals: {},
    pending: [],
    syncStatus: 'guest',
    lastSyncAt: null,
  };
  persistState();
  emit();
  if (toastText) showToast(toastText, 'info');
}

async function adoptSession(token: string, user: AuthUser): Promise<void> {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = null;
  state = { ...state, token, user, syncStatus: 'syncing' };
  persistState();
  emit();
  try {
    const res = await api.syncPost(token, state.data, state.pending);
    if (state.token !== token) return;
    setState({
      data: normalizeData(res.data),
      practiceTotals: res.practice || {},
      pending: [],
      syncStatus: 'synced',
      lastSyncAt: Date.now(),
    });
  } catch (e) {
    if (state.token !== token) return;
    setState({ syncStatus: state.online === false ? 'offline' : 'dirty' });
    scheduleSync(2500);
  }
}

export async function login(email: string, password: string): Promise<void> {
  const res = await api.login(email, password);
  await adoptSession(res.token, res.user);
}

export async function register(email: string, password: string, name: string): Promise<{ mailSent: boolean; mailConfigured: boolean }> {
  const res = await api.register(email, password, name);
  await adoptSession(res.token, res.user);
  return { mailSent: !!res.mailSent, mailConfigured: !!res.mailConfigured };
}

export async function logout(): Promise<void> {
  const token = state.token;
  resetToGuest();
  if (token) {
    try {
      await api.logout(token);
    } catch {
      /* best effort */
    }
  }
}

export async function patchUser(patch: Partial<AuthUser>) {
  if (!state.user) return;
  setState({ user: { ...state.user, ...patch } });
}

/* ------------------------------------------------------------------ */
/* Data mutations                                                      */
/* ------------------------------------------------------------------ */

function updateData(mutator: (d: UserData) => UserData, immediate = false) {
  dirtyDuringFlight = true;
  setState({ data: normalizeData(mutator(state.data)) });
  scheduleSync(immediate ? 150 : 1200);
}

function touchSong(id: string, fn: (sp: SongProgress) => SongProgress) {
  updateData((d) => {
    const prev: SongProgress = d.songs[id] ?? { status: null, checks: {}, bestTempo: 0, updatedAt: 0 };
    const base: SongProgress = { ...prev, checks: { ...(prev.checks || {}) } };
    const next = { ...fn(base), updatedAt: Date.now() };
    return { ...d, songs: { ...d.songs, [id]: next } };
  });
}

export function setSongStatus(id: string, status: SongStatus | null) {
  touchSong(id, (sp) => ({ ...sp, status }));
}

export function setCheck(id: string, key: string, on: boolean) {
  touchSong(id, (sp) => {
    const checks = { ...sp.checks };
    if (on) checks[key] = true;
    else delete checks[key];
    return { ...sp, checks, status: sp.status ?? 'learning' };
  });
}

export function bumpBestTempo(id: string, pct: number, autoLearning = true) {
  const prev = state.data.songs[id];
  const p = Math.round(pct);
  if (prev && prev.bestTempo >= p && (!autoLearning || prev.status)) return;
  touchSong(id, (sp) => ({
    ...sp,
    bestTempo: Math.max(sp.bestTempo || 0, p),
    status: sp.status ?? (autoLearning ? 'learning' : sp.status),
  }));
}

export function toggleFavorite(id: string) {
  updateData((d) => {
    const has = d.favorites.ids.includes(id);
    const ids = has ? d.favorites.ids.filter((x) => x !== id) : [...d.favorites.ids, id];
    return { ...d, favorites: { ids, updatedAt: Date.now() } };
  });
}

export function updateSettings(patch: Partial<UserSettings>) {
  updateData((d) => ({ ...d, settings: { ...d.settings, ...patch, updatedAt: Date.now() } }));
}

export function setLyrics(songId: string, text: string) {
  updateData((d) => {
    const lyrics = { ...d.lyrics };
    if (text.trim() === '') {
      delete lyrics[songId];
    } else {
      lyrics[songId] = { text: text.slice(0, 8000), updatedAt: Date.now() };
    }
    return { ...d, lyrics };
  }, true);
}

export function getLyricsText(songId: string): string {
  return state.data.lyrics[songId]?.text ?? '';
}

export function randomId(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  } catch {
    /* ignore */
  }
  return 's-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

export function localDateKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addPractice(seconds: number) {
  const sec = Math.round(seconds);
  if (sec < 5) return;
  const session: PracticeSession = { id: randomId(), date: localDateKey(), seconds: Math.min(sec, 36000) };
  dirtyDuringFlight = true;
  setState({ pending: [...state.pending, session] });
  scheduleSync(300);
}

/* ------------------------------------------------------------------ */
/* Derived stats                                                       */
/* ------------------------------------------------------------------ */

export function combinedPractice(s: AppState = state): Record<string, number> {
  const out: Record<string, number> = { ...s.practiceTotals };
  for (const p of s.pending) out[p.date] = (out[p.date] || 0) + p.seconds;
  return out;
}

export function totalPracticeSeconds(s: AppState = state): number {
  const c = combinedPractice(s);
  return Object.values(c).reduce((a, b) => a + b, 0);
}

export function practiceStreak(s: AppState = state): number {
  const c = combinedPractice(s);
  const has = (d: Date) => (c[localDateKey(d)] || 0) >= 30;
  const today = new Date();
  const cur = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!has(cur)) cur.setDate(cur.getDate() - 1);
  let streak = 0;
  for (let i = 0; i < 3650; i++) {
    if (has(cur)) {
      streak++;
      cur.setDate(cur.getDate() - 1);
    } else break;
  }
  return streak;
}

export function learnedCount(s: AppState = state): number {
  return Object.values(s.data.songs).filter((sp) => sp.status === 'learned').length;
}

/* ------------------------------------------------------------------ */
/* Bootstrap                                                           */
/* ------------------------------------------------------------------ */

let bootStarted = false;

export async function bootstrap(): Promise<void> {
  if (bootStarted) return;
  bootStarted = true;

  loadSongCache();
  const p = loadPersisted();
  if (p) {
    state = {
      ...state,
      token: p.token ?? null,
      user: p.user ?? null,
      data: normalizeData(p.data),
      practiceTotals: p.practiceTotals || {},
      pending: Array.isArray(p.pending) ? p.pending : [],
      lastSyncAt: p.lastSyncAt ?? null,
      syncStatus: p.token ? 'dirty' : 'guest',
    };
    emit();
  }

  const cached = loadCatalogCache();
  if (cached?.length) {
    state = { ...state, catalog: cached, catalogReady: true };
    emit();
  }

  window.addEventListener('online', () => {
    setState({ online: true, syncStatus: state.token ? 'dirty' : 'guest' });
    if (state.token) void syncNow();
  });
  window.addEventListener('offline', () => {
    setState({ online: false, syncStatus: state.token ? 'offline' : 'guest' });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.token) void syncNow();
  });

  void refreshCatalog();

  if (state.token) {
    try {
      const res = await api.me(state.token);
      setState({ user: res.user });
      await syncNow();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        resetToGuest();
      } else {
        setState({ syncStatus: 'offline' });
      }
    }
  }
  setState({ booted: true });
}
