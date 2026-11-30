/** Version-one Jarwiz backups can be imported alongside the active workspace. */
import { DB_PREFIX, openBoardDb } from './boardDb';
import { boardPersistenceKey, getBoards, rememberBoard } from './boardStore';
import { prepareLocalBoard } from './leanMigration';
import { assignBoard, PERSONAL } from './workspaces';

interface BackupAsset { id: string; type: string; b64: string }
interface BackupBoard {
  id: string;
  name: string;
  records: Array<{ id: string } & Record<string, unknown>>;
  schema: unknown;
  localAssets: BackupAsset[];
}

const asset = (value: BackupAsset) => value && typeof value.id === 'string' &&
  typeof value.type === 'string' && typeof value.b64 === 'string';

export function parseBackup(text: string) {
  let value: { app: string; kind: string; version: number; boards: BackupBoard[]; serverAssets: BackupAsset[] };
  try { value = JSON.parse(text); } catch { throw new Error('That file is not readable as JSON.'); }
  if (value?.app !== 'jarwiz' || value.kind !== 'backup' || value.version !== 1) throw new Error('Choose a version-one Jarwiz backup.');
  if (!Array.isArray(value.boards) || !value.boards.length || value.boards.length > 100 || !Array.isArray(value.serverAssets) ||
      !value.serverAssets.every(asset)) throw new Error('That Jarwiz backup is incomplete.');
  for (const board of value.boards) {
    if (!board || typeof board.id !== 'string' || typeof board.name !== 'string' || !Array.isArray(board.records) ||
        !board.records.every((record) => record && typeof record.id === 'string') ||
        (board.localAssets && (!Array.isArray(board.localAssets) || !board.localAssets.every(asset)))) {
      throw new Error('That Jarwiz backup contains an invalid board.');
    }
  }
  return value;
}

export async function importBackup(file: File) {
  if (file.size > 64 * 1024 * 1024) throw new Error('Choose a backup file smaller than 64 MB.');
  const parsed = parseBackup(await file.text());
  // A new database per import prevents paths in old backups from overwriting current boards.
  const accepted: string[] = [];
  for (const entry of parsed.boards) {
    const id = crypto.randomUUID();
    const local = (entry.localAssets ?? []).map(({ id, type, b64 }) => ({
      id, blob: new Blob([Uint8Array.from(atob(b64), (char) => char.charCodeAt(0))], { type }),
    }));
    const db = await openBoardDb(DB_PREFIX + boardPersistenceKey(id));
    try {
      const transaction = db.transaction(['records', 'schema', 'assets'], 'readwrite');
      const complete = new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = transaction.onerror = () => reject(transaction.error ?? new Error('Could not import this board.'));
      });
      const records = transaction.objectStore('records');
      for (const record of entry.records) records.put(record, record.id);
      const schema = transaction.objectStore('schema');
      if (entry.schema) schema.put(entry.schema, 'schema');
      const referenced = new Set(JSON.stringify(entry.records).match(/\/api\/assets\/[A-Za-z0-9_-]+/g));
      schema.put(parsed.serverAssets.filter(({ id }) => referenced.has('/api/assets/' + id)), 'jz-legacy-server-assets');
      for (const { id, blob } of local) transaction.objectStore('assets').put(blob, id);
      await complete;
    } finally { db.close(); }
    await prepareLocalBoard(id);
    const names = new Set(getBoards().map((board) => board.name.toLowerCase()));
    const original = entry.name.trim().slice(0, 65) || 'Imported board';
    let name = original;
    for (let n = 2; names.has(name.toLowerCase()); n++) name = original + ' (' + n + ')';
    rememberBoard(id, name);
    assignBoard(id, PERSONAL);
    accepted.push(id);
  }
  return accepted;
}
