import type { Status } from '../api/types';
import type { CatchupWindow } from './catchup';

export const MAX_CATCHUP_SNAPSHOTS = 3;

export interface CatchupSnapshot {
  /** Composite primary key: `${sessionId}::${id}` */
  storageKey: string;
  id: string;
  sessionId: string;
  instance: string;
  window: CatchupWindow;
  fetchedAt: number;
  statuses: Status[];
  pagesFetched: number;
  truncated: boolean;
}

const DB_NAME = 'solarium-catchup';
const DB_VERSION = 1;
const STORE_NAME = 'snapshots';
const SESSION_INDEX = 'by_session';

const memoryStore = new Map<string, CatchupSnapshot>();

let dbPromise: Promise<IDBDatabase | null> | null = null;
let idbUnavailable = false;

export function makeCatchupStorageKey(sessionId: string, id: string): string {
  return `${sessionId}::${id}`;
}

export function createCatchupSnapshotId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `snap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function openCatchupDb(): Promise<IDBDatabase | null> {
  if (idbUnavailable || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'storageKey' });
          store.createIndex(SESSION_INDEX, 'sessionId', { unique: false });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        idbUnavailable = true;
        dbPromise = null;
        resolve(null);
      };
      request.onblocked = () => {
        resolve(null);
      };
    } catch {
      idbUnavailable = true;
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function sortSnapshotsDesc(items: CatchupSnapshot[]): CatchupSnapshot[] {
  return [...items].sort((a, b) => b.fetchedAt - a.fetchedAt);
}

export async function listCatchupSnapshots(
  sessionId: string,
): Promise<CatchupSnapshot[]> {
  if (!sessionId) return [];
  const db = await openCatchupDb();
  if (!db) {
    const items = Array.from(memoryStore.values()).filter(
      (item) => item.sessionId === sessionId,
    );
    return sortSnapshotsDesc(items).slice(0, MAX_CATCHUP_SNAPSHOTS);
  }

  try {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const index = tx.objectStore(STORE_NAME).index(SESSION_INDEX);
    const items = await requestToPromise(index.getAll(sessionId));
    return sortSnapshotsDesc(items as CatchupSnapshot[]).slice(
      0,
      MAX_CATCHUP_SNAPSHOTS,
    );
  } catch {
    const items = Array.from(memoryStore.values()).filter(
      (item) => item.sessionId === sessionId,
    );
    return sortSnapshotsDesc(items).slice(0, MAX_CATCHUP_SNAPSHOTS);
  }
}

export async function saveCatchupSnapshot(
  snapshot: Omit<CatchupSnapshot, 'storageKey'>,
): Promise<CatchupSnapshot[]> {
  const record: CatchupSnapshot = {
    ...snapshot,
    storageKey: makeCatchupStorageKey(snapshot.sessionId, snapshot.id),
  };

  memoryStore.set(record.storageKey, record);
  const existingInMem = sortSnapshotsDesc(
    Array.from(memoryStore.values()).filter(
      (item) => item.sessionId === record.sessionId,
    ),
  );
  for (const stale of existingInMem.slice(MAX_CATCHUP_SNAPSHOTS)) {
    memoryStore.delete(stale.storageKey);
  }

  const db = await openCatchupDb();
  if (!db) {
    return existingInMem.slice(0, MAX_CATCHUP_SNAPSHOTS);
  }

  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(record);
    const index = store.index(SESSION_INDEX);
    const all = sortSnapshotsDesc(
      (await requestToPromise(index.getAll(record.sessionId))) as CatchupSnapshot[],
    );
    for (const stale of all.slice(MAX_CATCHUP_SNAPSHOTS)) {
      store.delete(stale.storageKey);
    }
    return all.slice(0, MAX_CATCHUP_SNAPSHOTS);
  } catch {
    return existingInMem.slice(0, MAX_CATCHUP_SNAPSHOTS);
  }
}

export async function updateCatchupSnapshot(
  snapshot: CatchupSnapshot,
): Promise<void> {
  memoryStore.set(snapshot.storageKey, snapshot);
  const db = await openCatchupDb();
  if (!db) return;

  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(snapshot);
  } catch {
    // Fallback already updated in memoryStore
  }
}

export async function deleteCatchupSnapshotsForSession(
  sessionId: string,
): Promise<void> {
  for (const [key, value] of memoryStore.entries()) {
    if (value.sessionId === sessionId) {
      memoryStore.delete(key);
    }
  }

  const db = await openCatchupDb();
  if (!db) return;

  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const index = store.index(SESSION_INDEX);
    const keys = await requestToPromise(index.getAllKeys(sessionId));
    for (const key of keys) {
      store.delete(key);
    }
  } catch {
    // Ignore cleanup errors
  }
}

export function clearCatchupMemoryStore(): void {
  memoryStore.clear();
}
