import type { Account, MediaAttachment, QuoteApprovalPolicy, Status, Visibility } from '../api/types';
import { htmlToPlainText } from './html';

export type DraftSurface = 'composer' | 'quick' | 'inline-reply';

export interface DraftTargetMeta {
  id: string;
  acct: string;
  username: string;
  displayName: string;
  snippet: string;
}

export interface DraftDirectMeta {
  id: string;
  acct: string;
  username: string;
  displayName: string;
}

export interface DraftMediaItem {
  id: string;
  type: MediaAttachment['type'];
  previewUrl: string | null;
  description: string;
  focus: { x: number; y: number } | null;
  uploadedAt?: number;
}

export interface DraftPollData {
  options: string[];
  expiresIn: number;
  multiple: boolean;
  hideTotals: boolean;
}

export interface DraftThreadItem {
  text: string;
  spoilerText: string;
  showCW: boolean;
  sensitiveMedia: boolean;
  media: DraftMediaItem[];
  poll: DraftPollData | null;
}

export interface DraftRecord {
  /** Composite primary key: `${sessionId}::${id}` */
  storageKey: string;
  /** Draft identifier within the session (e.g. `composer:<id>`, `quick`, `inline-reply:<statusId>`) */
  id: string;
  /** Partition key: `activeSession.id` */
  sessionId: string;
  surface: DraftSurface;
  text: string;
  spoilerText: string;
  showCW: boolean;
  visibility: Visibility;
  quotePolicy: QuoteApprovalPolicy;
  language: string;
  sensitiveMedia: boolean;
  media: DraftMediaItem[];
  poll: DraftPollData | null;
  /** Ordered segments for multi-post thread drafts; top-level fields mirror segment 1 for backward compatibility. */
  threadItems?: DraftThreadItem[];
  scheduleOpen: boolean;
  scheduledAt: string;
  replyTo: DraftTargetMeta | null;
  quoteStatus: DraftTargetMeta | null;
  directTo: DraftDirectMeta | null;
  /** Raw reply target id retained when the target status could not be fetched and replyTo is null. */
  initialReplyToId?: string | null;
  /** Raw quoted status id retained when the quoted status could not be fetched and quoteStatus is null. */
  initialQuoteStatusId?: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface DraftChangeEvent {
  type: 'save' | 'delete' | 'clear-session';
  sessionId: string;
  draftId?: string;
  draft?: DraftRecord;
  origin?: string;
}

export interface SaveDraftOptions {
  origin?: string;
}

export const QUICK_DRAFT_ID = 'quick';
export const MEDIA_EXPIRY_WARNING_MS = 24 * 60 * 60 * 1000;

const DB_NAME = 'solarium-drafts';
const DB_VERSION = 1;
const STORE_NAME = 'drafts';
const SESSION_INDEX = 'by_session';

const memoryStore = new Map<string, DraftRecord>();
const changeListeners = new Set<(ev: DraftChangeEvent) => void>();

let dbPromise: Promise<IDBDatabase | null> | null = null;
let idbUnavailable = false;

export function makeDraftStorageKey(sessionId: string, draftId: string): string {
  return `${sessionId}::${draftId}`;
}

export function inlineReplyDraftId(targetStatusId: string): string {
  return `inline-reply:${targetStatusId}`;
}

export function createComposerDraftId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `composer:${rand}`;
}

export function toDraftTargetMeta(status: Status): DraftTargetMeta {
  return {
    id: status.id,
    acct: status.account.acct,
    username: status.account.username,
    displayName: status.account.display_name || status.account.username,
    snippet: htmlToPlainText(status.content).slice(0, 200),
  };
}

export function toDraftDirectMeta(account: Account): DraftDirectMeta {
  return {
    id: account.id,
    acct: account.acct,
    username: account.username,
    displayName: account.display_name || account.username,
  };
}

export function isDraftMediaPotentiallyExpired(
  item: Pick<DraftMediaItem, 'uploadedAt'>,
  now = Date.now(),
): boolean {
  if (typeof item.uploadedAt !== 'number' || !Number.isFinite(item.uploadedAt)) return false;
  return now - item.uploadedAt >= MEDIA_EXPIRY_WARNING_MS;
}

export function isExpiredMediaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (!msg) return false;
  return /\b(404|422)\b|media|attachment|record not found|expired|unprocessable/i.test(msg);
}

export function subscribeDraftChanges(listener: (ev: DraftChangeEvent) => void): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

function emitDraftChange(ev: DraftChangeEvent): void {
  for (const listener of changeListeners) {
    try {
      listener(ev);
    } catch {
      // Ignore subscriber errors so storage operations never fail
    }
  }
}

function getIndexedDBFactory(): IDBFactory | null {
  try {
    if (typeof globalThis === 'undefined') return null;
    const factory = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    if (!factory || typeof factory.open !== 'function') return null;
    return factory;
  } catch {
    return null;
  }
}

function openDraftsDb(): Promise<IDBDatabase | null> {
  if (idbUnavailable) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  const factory = getIndexedDBFactory();
  if (!factory) {
    idbUnavailable = true;
    return Promise.resolve(null);
  }

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = factory.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        try {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            const store = db.createObjectStore(STORE_NAME, { keyPath: 'storageKey' });
            store.createIndex(SESSION_INDEX, 'sessionId', { unique: false });
          }
        } catch {
          idbUnavailable = true;
          dbPromise = null;
          resolve(null);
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
        idbUnavailable = true;
        dbPromise = null;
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

function cloneMediaItems(items: DraftMediaItem[]): DraftMediaItem[] {
  return items.map((m) => ({
    ...m,
    focus: m.focus ? { ...m.focus } : null,
  }));
}

function clonePollData(poll: DraftPollData | null): DraftPollData | null {
  return poll
    ? {
        ...poll,
        options: [...poll.options],
      }
    : null;
}

function cloneRecord(record: DraftRecord): DraftRecord {
  return {
    ...record,
    media: cloneMediaItems(record.media),
    poll: clonePollData(record.poll),
    ...(Array.isArray(record.threadItems)
      ? {
          threadItems: record.threadItems.map((item) => ({
            ...item,
            media: cloneMediaItems(item.media),
            poll: clonePollData(item.poll),
          })),
        }
      : {}),
    replyTo: record.replyTo ? { ...record.replyTo } : null,
    quoteStatus: record.quoteStatus ? { ...record.quoteStatus } : null,
    directTo: record.directTo ? { ...record.directTo } : null,
  };
}

function runIdbTransaction<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_NAME, mode);
      const store = tx.objectStore(STORE_NAME);
      const req = executor(store);
      let result: T;
      req.onsuccess = () => {
        result = req.result;
      };
      req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
    } catch (err) {
      reject(err);
    }
  });
}

function sortByUpdatedDesc(items: DraftRecord[]): DraftRecord[] {
  return [...items].sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveDraft(
  input: Omit<DraftRecord, 'storageKey'>,
  options?: SaveDraftOptions,
): Promise<DraftRecord> {
  const storageKey = makeDraftStorageKey(input.sessionId, input.id);
  const record: DraftRecord = cloneRecord({
    ...input,
    storageKey,
  });

  const db = await openDraftsDb();
  if (db) {
    try {
      await runIdbTransaction(db, 'readwrite', (store) => store.put(record));
      emitDraftChange({
        type: 'save',
        sessionId: record.sessionId,
        draftId: record.id,
        draft: cloneRecord(record),
        origin: options?.origin,
      });
      return record;
    } catch {
      idbUnavailable = true;
      dbPromise = null;
    }
  }

  memoryStore.set(storageKey, record);
  emitDraftChange({
    type: 'save',
    sessionId: record.sessionId,
    draftId: record.id,
    draft: cloneRecord(record),
    origin: options?.origin,
  });
  return record;
}

export async function getDraft(sessionId: string, draftId: string): Promise<DraftRecord | null> {
  if (!sessionId || !draftId) return null;
  const storageKey = makeDraftStorageKey(sessionId, draftId);

  const db = await openDraftsDb();
  if (db) {
    try {
      const found = await runIdbTransaction<DraftRecord | undefined>(db, 'readonly', (store) =>
        store.get(storageKey),
      );
      return found ? cloneRecord(found) : null;
    } catch {
      idbUnavailable = true;
      dbPromise = null;
    }
  }

  const mem = memoryStore.get(storageKey);
  return mem ? cloneRecord(mem) : null;
}

export async function listDrafts(sessionId: string): Promise<DraftRecord[]> {
  if (!sessionId) return [];

  const db = await openDraftsDb();
  if (db) {
    try {
      const items = await runIdbTransaction<DraftRecord[]>(db, 'readonly', (store) =>
        store.index(SESSION_INDEX).getAll(sessionId),
      );
      return sortByUpdatedDesc((items ?? []).map(cloneRecord));
    } catch {
      idbUnavailable = true;
      dbPromise = null;
    }
  }

  const matched: DraftRecord[] = [];
  for (const item of memoryStore.values()) {
    if (item.sessionId === sessionId) matched.push(cloneRecord(item));
  }
  return sortByUpdatedDesc(matched);
}

export async function countDrafts(sessionId: string): Promise<number> {
  if (!sessionId) return 0;

  const db = await openDraftsDb();
  if (db) {
    try {
      const count = await runIdbTransaction<number>(db, 'readonly', (store) =>
        store.index(SESSION_INDEX).count(sessionId),
      );
      return typeof count === 'number' ? count : 0;
    } catch {
      idbUnavailable = true;
      dbPromise = null;
    }
  }

  let count = 0;
  for (const item of memoryStore.values()) {
    if (item.sessionId === sessionId) count += 1;
  }
  return count;
}

export async function deleteDraft(sessionId: string, draftId: string): Promise<void> {
  if (!sessionId || !draftId) return;
  const storageKey = makeDraftStorageKey(sessionId, draftId);

  const db = await openDraftsDb();
  if (db) {
    try {
      await runIdbTransaction(db, 'readwrite', (store) => store.delete(storageKey));
      emitDraftChange({ type: 'delete', sessionId, draftId });
      return;
    } catch {
      idbUnavailable = true;
      dbPromise = null;
    }
  }

  memoryStore.delete(storageKey);
  emitDraftChange({ type: 'delete', sessionId, draftId });
}

export async function deleteDraftsForSession(sessionId: string): Promise<void> {
  if (!sessionId) return;

  const db = await openDraftsDb();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const store = tx.objectStore(STORE_NAME);
          const index = store.index(SESSION_INDEX);
          const keysReq = index.getAllKeys(sessionId);
          keysReq.onsuccess = () => {
            const keys = keysReq.result ?? [];
            for (const key of keys) {
              store.delete(key);
            }
          };
          keysReq.onerror = () => reject(keysReq.error ?? new Error('Failed to read session draft keys'));
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error ?? new Error('Failed to delete session drafts'));
          tx.onabort = () => reject(tx.error ?? new Error('Aborted deleting session drafts'));
        } catch (err) {
          reject(err);
        }
      });
      emitDraftChange({ type: 'clear-session', sessionId });
      return;
    } catch {
      idbUnavailable = true;
      dbPromise = null;
    }
  }

  for (const [key, item] of memoryStore.entries()) {
    if (item.sessionId === sessionId) {
      memoryStore.delete(key);
    }
  }
  emitDraftChange({ type: 'clear-session', sessionId });
}

/**
 * Resets cached DB handles and in-memory fallback state (for Vitest isolation).
 */
export function resetDraftStoreForTests(): void {
  memoryStore.clear();
  dbPromise = null;
  idbUnavailable = false;
}
