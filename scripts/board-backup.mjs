import { backup, DatabaseSync } from 'node:sqlite';
import { constants, copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';

const [command, id, directory, destination] = process.argv.slice(2);
if (!['save', 'restore'].includes(command) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id ?? '') || !directory || !destination) {
  throw new Error('Usage: node scripts/board-backup.mjs save|restore BOARD_UUID BOARD_DIR BACKUP_FILE');
}
const board = resolve(directory, id + '.sqlite');
const file = resolve(destination);
const source = command === 'save' ? board : file;
const output = command === 'save' ? file : board;
if (!existsSync(source) || existsSync(output)) throw new Error('The source must exist and the destination must be new.');
mkdirSync(dirname(output), { recursive: true, mode: 0o700 });
const db = new DatabaseSync(source, { readOnly: true });
try {
  if (db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok' || !db.prepare('SELECT id FROM board WHERE id = 1').get()) {
    throw new Error('The source is not a readable Jarwiz board.');
  }
  if (command === 'save') await backup(db, output);
  else copyFileSync(source, output, constants.COPYFILE_EXCL);
  console.log(`Saved ${basename(output)}`);
} finally { db.close(); }
