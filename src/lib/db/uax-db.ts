export const UAX_DB_NAME = 'UAX_CacheDB';
export const UAX_DB_VERSION = 1;

export type UaxStoreName = 'cookies' | 'kv_cache' | 'blobs' | 'notes';

export interface CacheRecord<T = unknown> {
  key: string;
  namespace: string;
  data: T;
  sizeBytes: number;
  updatedAt: number;
  expiresAt: number | null;
  etag?: string;
}

export interface BlobRecord {
  id: string;
  category: string;
  mimeType: string;
  data: Blob | ArrayBuffer | string;
  sizeBytes: number;
  meta?: Record<string, unknown>;
  updatedAt: number;
}

export interface NoteRecord {
  id: string;
  courseId: string;
  title: string;
  body: string;
  attachments?: string[];
  updatedAt: number;
}

export interface UaxDbStats {
  supported: boolean;
  dbName: string;
  version: number;
  persistent: boolean;
  quotaBytes: number;
  usageBytes: number;
  usagePercent: number;
  counts: {
    cookies: number;
    kv_cache: number;
    blobs: number;
    notes: number;
    total: number;
  };
  storedBytes: number;
}

export interface UaxDbInitResult {
  ready: boolean;
  persistent: boolean;
  dbName: string;
  version: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;
let persistenceAttempted = false;
let persistenceGranted = false;

export function isIndexedDbSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

export function estimateValueBytes(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    return value.size;
  }
  if (value instanceof ArrayBuffer) {
    return value.byteLength;
  }
  if (ArrayBuffer.isView(value)) {
    return value.byteLength;
  }
  if (typeof value === 'string') {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(value).byteLength;
    }
    return value.length * 2;
  }
  try {
    const json = JSON.stringify(value);
    if (!json) return 0;
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(json).byteLength;
    }
    return json.length * 2;
  } catch {
    return 0;
  }
}

function openUaxDb(): Promise<IDBDatabase> {
  if (!isIndexedDbSupported()) {
    return Promise.reject(new Error('IndexedDB no disponible en este entorno'));
  }

  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    try {
      const request = window.indexedDB.open(UAX_DB_NAME, UAX_DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;

        if (!db.objectStoreNames.contains('cookies')) {
          const cookiesStore = db.createObjectStore('cookies', { keyPath: 'id' });
          cookiesStore.createIndex('platform', 'platform', { unique: false });
          cookiesStore.createIndex('updatedAt', 'updatedAt', { unique: false });
        }

        if (!db.objectStoreNames.contains('kv_cache')) {
          const kvStore = db.createObjectStore('kv_cache', { keyPath: 'key' });
          kvStore.createIndex('namespace', 'namespace', { unique: false });
          kvStore.createIndex('updatedAt', 'updatedAt', { unique: false });
          kvStore.createIndex('expiresAt', 'expiresAt', { unique: false });
        }

        if (!db.objectStoreNames.contains('blobs')) {
          const blobStore = db.createObjectStore('blobs', { keyPath: 'id' });
          blobStore.createIndex('category', 'category', { unique: false });
          blobStore.createIndex('updatedAt', 'updatedAt', { unique: false });
        }

        if (!db.objectStoreNames.contains('notes')) {
          const notesStore = db.createObjectStore('notes', { keyPath: 'id' });
          notesStore.createIndex('courseId', 'courseId', { unique: false });
          notesStore.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onclose = () => {
          dbPromise = null;
        };
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        dbPromise = null;
        reject(request.error ?? new Error('No se pudo abrir UAX_CacheDB'));
      };

      request.onblocked = () => {
        dbPromise = null;
        reject(new Error('Apertura de UAX_CacheDB bloqueada'));
      };
    } catch (err) {
      dbPromise = null;
      reject(err);
    }
  });

  return dbPromise;
}

async function ensurePersistentStorage(): Promise<boolean> {
  if (persistenceAttempted) return persistenceGranted;
  persistenceAttempted = true;
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return false;
  }
  try {
    if (typeof navigator.storage.persisted === 'function') {
      const already = await navigator.storage.persisted();
      if (already) {
        persistenceGranted = true;
        return true;
      }
    }
    if (typeof navigator.storage.persist === 'function') {
      persistenceGranted = await navigator.storage.persist();
      return persistenceGranted;
    }
  } catch {
    // Entornos WebView restringidos pueden rechazar storage.persist()
  }
  return false;
}

function runTx<T>(
  storeName: UaxStoreName,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openUaxDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = executor(store);
        let result: T;
        req.onsuccess = () => {
          result = req.result;
        };
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error ?? req.error ?? new Error(`Error en ${storeName}`));
        tx.onabort = () => reject(tx.error ?? new Error(`Transacción abortada en ${storeName}`));
      })
  );
}

function getAllFromStore<T>(storeName: UaxStoreName): Promise<T[]> {
  return runTx<T[]>(storeName, 'readonly', (store) => store.getAll() as IDBRequest<T[]>);
}

export async function initUaxDb(): Promise<UaxDbInitResult> {
  if (!isIndexedDbSupported()) {
    return { ready: false, persistent: false, dbName: UAX_DB_NAME, version: UAX_DB_VERSION };
  }
  try {
    await openUaxDb();
    const persistent = await ensurePersistentStorage();
    const existing = await getCache<{ initializedAt: number }>('system:db_init');
    if (!existing) {
      await setCache(
        'system:db_init',
        { initializedAt: Date.now(), engine: 'IndexedDB', schemaVersion: UAX_DB_VERSION },
        { namespace: 'system' }
      );
    }
    return { ready: true, persistent, dbName: UAX_DB_NAME, version: UAX_DB_VERSION };
  } catch {
    return { ready: false, persistent: false, dbName: UAX_DB_NAME, version: UAX_DB_VERSION };
  }
}

export async function putCookieRecord<T extends { id: string }>(record: T): Promise<void> {
  if (!isIndexedDbSupported()) return;
  const payload = {
    ...record,
    platform: (record as Record<string, unknown>).platform ?? record.id,
    updatedAt:
      typeof (record as Record<string, unknown>).updatedAt === 'number'
        ? (record as Record<string, unknown>).updatedAt
        : Date.now(),
  };
  await runTx('cookies', 'readwrite', (store) => store.put(payload));
}

export async function getCookieRecord<T>(id: string): Promise<T | null> {
  if (!isIndexedDbSupported()) return null;
  const res = await runTx<T | undefined>('cookies', 'readonly', (store) => store.get(id));
  return res ?? null;
}

export async function deleteCookieRecord(id: string): Promise<void> {
  if (!isIndexedDbSupported()) return;
  await runTx('cookies', 'readwrite', (store) => store.delete(id));
}

export async function listCookieRecords<T>(): Promise<T[]> {
  if (!isIndexedDbSupported()) return [];
  return getAllFromStore<T>('cookies');
}

export async function setCache<T>(
  key: string,
  data: T,
  options?: { namespace?: string; ttlMs?: number; etag?: string }
): Promise<CacheRecord<T>> {
  const now = Date.now();
  const ttl = options?.ttlMs;
  const record: CacheRecord<T> = {
    key,
    namespace: options?.namespace || 'general',
    data,
    sizeBytes: estimateValueBytes(data),
    updatedAt: now,
    expiresAt: typeof ttl === 'number' && ttl > 0 ? now + ttl : null,
    etag: options?.etag,
  };
  if (isIndexedDbSupported()) {
    await runTx('kv_cache', 'readwrite', (store) => store.put(record));
  }
  return record;
}

export async function getCache<T>(
  key: string,
  options?: { allowExpired?: boolean }
): Promise<CacheRecord<T> | null> {
  if (!isIndexedDbSupported()) return null;
  const rec = await runTx<CacheRecord<T> | undefined>('kv_cache', 'readonly', (store) => store.get(key));
  if (!rec) return null;
  if (!options?.allowExpired && rec.expiresAt !== null && rec.expiresAt <= Date.now()) {
    // No eliminar el registro expirado para conservar respaldo offline ante falta de red
    return null;
  }
  return rec;
}

export async function getCacheData<T>(
  key: string,
  options?: { allowExpired?: boolean }
): Promise<T | null> {
  const rec = await getCache<T>(key, options);
  return rec ? rec.data : null;
}

export async function deleteCache(key: string): Promise<void> {
  if (!isIndexedDbSupported()) return;
  await runTx('kv_cache', 'readwrite', (store) => store.delete(key));
}

export async function clearCacheNamespace(namespace: string): Promise<number> {
  if (!isIndexedDbSupported()) return 0;
  const db = await openUaxDb();
  return new Promise<number>((resolve, reject) => {
    const tx = db.transaction('kv_cache', 'readwrite');
    const store = tx.objectStore('kv_cache');
    const index = store.index('namespace');
    const req = index.openCursor(IDBKeyRange.only(namespace));
    let removed = 0;

    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        cursor.delete();
        removed++;
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve(removed);
    tx.onerror = () => reject(tx.error ?? new Error('Error limpiando namespace'));
  });
}

export async function listCacheKeys(namespace?: string): Promise<string[]> {
  if (!isIndexedDbSupported()) return [];
  const all = await getAllFromStore<CacheRecord>('kv_cache');
  const filtered = namespace ? all.filter((item) => item.namespace === namespace) : all;
  return filtered.map((item) => item.key).sort();
}

export async function purgeExpiredCache(): Promise<number> {
  if (!isIndexedDbSupported()) return 0;
  const now = Date.now();
  const db = await openUaxDb();
  return new Promise<number>((resolve, reject) => {
    const tx = db.transaction('kv_cache', 'readwrite');
    const store = tx.objectStore('kv_cache');
    const req = store.openCursor();
    let purged = 0;

    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        const val = cursor.value as CacheRecord;
        if (val.expiresAt !== null && val.expiresAt <= now) {
          cursor.delete();
          purged++;
        }
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve(purged);
    tx.onerror = () => reject(tx.error ?? new Error('Error depurando caché expirado'));
  });
}

export async function putBlob(
  record: Omit<BlobRecord, 'sizeBytes' | 'updatedAt'> & { sizeBytes?: number }
): Promise<BlobRecord> {
  const full: BlobRecord = {
    ...record,
    sizeBytes: record.sizeBytes ?? estimateValueBytes(record.data),
    updatedAt: Date.now(),
  };
  if (isIndexedDbSupported()) {
    await runTx('blobs', 'readwrite', (store) => store.put(full));
  }
  return full;
}

export async function getBlob(id: string): Promise<BlobRecord | null> {
  if (!isIndexedDbSupported()) return null;
  const rec = await runTx<BlobRecord | undefined>('blobs', 'readonly', (store) => store.get(id));
  return rec ?? null;
}

export async function deleteBlob(id: string): Promise<void> {
  if (!isIndexedDbSupported()) return;
  await runTx('blobs', 'readwrite', (store) => store.delete(id));
}

export async function listBlobs(category?: string): Promise<BlobRecord[]> {
  if (!isIndexedDbSupported()) return [];
  const all = await getAllFromStore<BlobRecord>('blobs');
  return category ? all.filter((item) => item.category === category) : all;
}

export async function putNote(note: NoteRecord): Promise<void> {
  if (!isIndexedDbSupported()) return;
  await runTx('notes', 'readwrite', (store) => store.put({ ...note, updatedAt: note.updatedAt || Date.now() }));
}

export async function getNote(id: string): Promise<NoteRecord | null> {
  if (!isIndexedDbSupported()) return null;
  const rec = await runTx<NoteRecord | undefined>('notes', 'readonly', (store) => store.get(id));
  return rec ?? null;
}

export async function listNotes(courseId?: string): Promise<NoteRecord[]> {
  if (!isIndexedDbSupported()) return [];
  const all = await getAllFromStore<NoteRecord>('notes');
  return courseId ? all.filter((n) => n.courseId === courseId) : all;
}

export async function deleteNote(id: string): Promise<void> {
  if (!isIndexedDbSupported()) return;
  await runTx('notes', 'readwrite', (store) => store.delete(id));
}

export async function getUaxDbStats(): Promise<UaxDbStats> {
  const base: UaxDbStats = {
    supported: isIndexedDbSupported(),
    dbName: UAX_DB_NAME,
    version: UAX_DB_VERSION,
    persistent: false,
    quotaBytes: 0,
    usageBytes: 0,
    usagePercent: 0,
    counts: { cookies: 0, kv_cache: 0, blobs: 0, notes: 0, total: 0 },
    storedBytes: 0,
  };

  if (!base.supported) return base;

  try {
    const persistent = await ensurePersistentStorage();
    base.persistent = persistent;

    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      base.quotaBytes = est.quota ?? 0;
      base.usageBytes = est.usage ?? 0;
      base.usagePercent =
        base.quotaBytes > 0 ? Math.min(100, Math.round((base.usageBytes / base.quotaBytes) * 10000) / 100) : 0;
    }

    const [cookies, kvRows, blobRows, noteRows] = await Promise.all([
      getAllFromStore<unknown>('cookies'),
      getAllFromStore<CacheRecord>('kv_cache'),
      getAllFromStore<BlobRecord>('blobs'),
      getAllFromStore<NoteRecord>('notes'),
    ]);

    base.counts = {
      cookies: cookies.length,
      kv_cache: kvRows.length,
      blobs: blobRows.length,
      notes: noteRows.length,
      total: cookies.length + kvRows.length + blobRows.length + noteRows.length,
    };

    let bytes = 0;
    for (const c of cookies) bytes += estimateValueBytes(c);
    for (const kv of kvRows) bytes += kv.sizeBytes || estimateValueBytes(kv.data);
    for (const b of blobRows) bytes += b.sizeBytes || estimateValueBytes(b.data);
    for (const n of noteRows) bytes += estimateValueBytes(n);
    base.storedBytes = bytes;
  } catch {
    // Retornar diagnóstico parcial si falla alguna lectura
  }

  return base;
}

export async function clearNonSessionCache(): Promise<void> {
  if (!isIndexedDbSupported()) return;
  const db = await openUaxDb();

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['kv_cache', 'blobs'], 'readwrite');
    const kvStore = tx.objectStore('kv_cache');
    kvStore.clear();

    const blobStore = tx.objectStore('blobs');
    const req = blobStore.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        const rec = cursor.value as BlobRecord;
        if (rec.category !== 'tts') {
          cursor.delete();
        }
        cursor.continue();
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Error limpiando caché temporal'));
  });

  await setCache(
    'system:db_init',
    { initializedAt: Date.now(), engine: 'IndexedDB', schemaVersion: UAX_DB_VERSION },
    { namespace: 'system' }
  );
}

export async function clearAllUaxDb(): Promise<void> {
  if (!isIndexedDbSupported()) return;
  const db = await openUaxDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['cookies', 'kv_cache', 'blobs', 'notes'], 'readwrite');
    tx.objectStore('cookies').clear();
    tx.objectStore('kv_cache').clear();
    tx.objectStore('blobs').clear();
    tx.objectStore('notes').clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Error limpiando UAX_CacheDB'));
  });
}

export async function wipeAllUaxDatabases(): Promise<void> {
  await clearAllUaxDb().catch(() => {});

  if (typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined') {
    for (const dbName of [UAX_DB_NAME, 'UaxAudioCacheDB']) {
      try {
        await new Promise<void>((resolve) => {
          const req = window.indexedDB.deleteDatabase(dbName);
          req.onsuccess = () => resolve();
          req.onerror = () => resolve();
          req.onblocked = () => resolve();
        });
      } catch {
        // Ignorar
      }
    }
    dbPromise = null;
  }

  try {
    window.localStorage.clear();
  } catch {
    // Ignorar
  }
  try {
    window.sessionStorage.clear();
  } catch {
    // Ignorar
  }
}
