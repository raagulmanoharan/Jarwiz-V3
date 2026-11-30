/**
 * Raw access to tldraw's per-board local databases — the layer beneath the
 * mounted editor. Backup reads/writes whole documents here; cross-board
 * search reads records of boards that aren't mounted. Layout pinned to
 * tldraw's LocalIndexedDb (one database per persistenceKey, four object
 * stores) — if a tldraw upgrade changes it, these constants keep old data
 * readable.
 */

export const DB_PREFIX = 'TLDRAW_DOCUMENT_v2';
export const DB_VERSION = 4;
export const DB_STORES = ['records', 'schema', 'session_state', 'assets'] as const;

export function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('IndexedDB request failed'));
  });
}

export function openBoardDb(name: string): Promise<IDBDatabase> {
  const open = indexedDB.open(name, DB_VERSION);
  open.onupgradeneeded = () => {
    const db = open.result;
    for (const store of DB_STORES) {
      if (!db.objectStoreNames.contains(store)) db.createObjectStore(store);
    }
  };
  return req(open as IDBRequest<IDBDatabase>);
}

/** Database names present in this profile — to skip boards that were created
 *  but never opened (they have no database yet). Null when the enumeration
 *  API is unavailable (caller opens blind, which just creates empty stores). */
export async function existingDbNames(): Promise<Set<string> | null> {
  if (!('databases' in indexedDB)) return null;
  const dbs = await indexedDB.databases();
  return new Set(dbs.map((d) => d.name).filter((n): n is string => !!n));
}
