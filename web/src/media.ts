// Local phonogram library (плюс / минус / бит), stored ONLY on this device in IndexedDB.
// Files are never uploaded anywhere: they stay in the browser on the user's phone or computer.

export type TrackLabel = 'plus' | 'minus' | 'beat' | 'other';

export interface LocalTrackMeta {
  id: string;
  songId: string;
  label: TrackLabel;
  name: string;
  size: number;
  createdAt: number;
  /** Calibrated audio time (seconds) at which timeline beat 0 sounds. */
  offsetSec: number;
  /** Effective timeline tempo for this recording (bpm); 0/undefined = use the chart tempo. */
  bpmEff?: number;
  /** Small manual fine-tune added to offsetSec by the "Сдвиг" slider. */
  nudgeSec?: number;
}

export interface LocalTrackRecord extends LocalTrackMeta {
  blob: Blob;
}

export const TRACK_LABELS: Record<TrackLabel, { short: string; full: string; hint: string }> = {
  plus: { short: 'Плюс', full: 'Плюс — оригинал с вокалом', hint: 'Оригинальная песня целиком' },
  minus: { short: 'Минус', full: 'Минус — без вокала', hint: 'Инструментал / караоке-версия' },
  beat: { short: 'Бит', full: 'Бит — только ритм', hint: 'Барабаны, бит или ритм-трек' },
  other: { short: 'Своё', full: 'Другое', hint: 'Кавер, демо, живая запись' },
};

const DB_NAME = 'pos-media';
const DB_VERSION = 1;
const STORE = 'tracks';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB недоступен'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('songId', 'songId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Не удалось открыть хранилище'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Ошибка хранилища'));
    tx.onabort = () => reject(tx.error ?? new Error('Операция прервана'));
  });
}

function stripBlob(rec: LocalTrackRecord): LocalTrackMeta {
  const { blob: _blob, ...meta } = rec;
  return meta;
}

export async function listTracks(songId: string): Promise<LocalTrackMeta[]> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readonly');
    const index = tx.objectStore(STORE).index('songId');
    const rows = await new Promise<LocalTrackRecord[]>((resolve, reject) => {
      const req = index.getAll(songId);
      req.onsuccess = () => resolve((req.result as LocalTrackRecord[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('Ошибка чтения'));
    });
    return rows.map(stripBlob).sort((a, b) => a.createdAt - b.createdAt);
  } finally {
    db.close();
  }
}

export async function saveTrack(songId: string, label: TrackLabel, file: File): Promise<LocalTrackMeta> {
  const db = await openDb();
  try {
    const rec: LocalTrackRecord = {
      id: `${songId}:${label}:${Date.now().toString(36)}`,
      songId,
      label,
      name: file.name || TRACK_LABELS[label].short,
      size: file.size,
      createdAt: Date.now(),
      offsetSec: 0,
      blob: file,
    };
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(rec);
    await txDone(tx);
    return stripBlob(rec);
  } finally {
    db.close();
  }
}

export async function getTrack(id: string): Promise<LocalTrackRecord | null> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readonly');
    const rec = await new Promise<LocalTrackRecord | undefined>((resolve, reject) => {
      const req = tx.objectStore(STORE).get(id);
      req.onsuccess = () => resolve(req.result as LocalTrackRecord | undefined);
      req.onerror = () => reject(req.error ?? new Error('Ошибка чтения'));
    });
    return rec ?? null;
  } finally {
    db.close();
  }
}

export type TrackTimingPatch = Partial<Pick<LocalTrackMeta, 'offsetSec' | 'bpmEff' | 'nudgeSec'>>;

/** Updates one or more timing fields (calibration, nudge) of a stored phonogram. */
export async function updateTrackTiming(id: string, patch: TrackTimingPatch): Promise<LocalTrackMeta | null> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const rec = await new Promise<LocalTrackRecord | undefined>((resolve, reject) => {
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result as LocalTrackRecord | undefined);
      req.onerror = () => reject(req.error ?? new Error('Ошибка чтения'));
    });
    if (!rec) {
      await txDone(tx);
      return null;
    }
    if (patch.offsetSec !== undefined) rec.offsetSec = patch.offsetSec;
    if (patch.bpmEff !== undefined) rec.bpmEff = patch.bpmEff;
    if (patch.nudgeSec !== undefined) rec.nudgeSec = patch.nudgeSec;
    store.put(rec);
    await txDone(tx);
    return stripBlob(rec);
  } finally {
    db.close();
  }
}

export async function deleteTrack(id: string): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    await txDone(tx);
  } finally {
    db.close();
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}
