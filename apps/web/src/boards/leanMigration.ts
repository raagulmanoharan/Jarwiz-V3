import { createTLSchema, type TLRecord } from 'tldraw';
import { CARD_BODY_LIMIT, leanCardProps, TITLE_LIMIT, type RichBlock } from '@jarwiz/shared';
import { DB_PREFIX, existingDbNames, openBoardDb, req } from './boardDb';
import { boardPersistenceKey, type Board } from './boardStore';
import { markdownTable } from '../ui/markdownTable';

const MARKER = 'jz-lean-migration';
const schema = createTLSchema({ shapes: {
  'doc-card': { props: leanCardProps['doc-card'] },
  'code-card': { props: leanCardProps['code-card'] },
}, bindings: {} });

type LegacyRecord = { id: string; typeName?: string; type?: string; [key: string]: unknown };
const str = (value: unknown) => typeof value === 'string' ? value : '';
const num = (value: unknown, fallback = 0) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const list = (value: unknown) => Array.isArray(value) ? value : [];
const strings = (value: unknown) => list(value).map((item) => typeof item === 'number' || typeof item === 'boolean' ? String(item) : str(item));

export function leanPersistenceKey(id: string) { return 'jz-lean-v1-' + id; }

function richText(value: unknown): string {
  if (!value || typeof value !== 'object') return '';
  const node = value as { type?: string; text?: string; content?: unknown[] };
  if (node.type === 'hardBreak') return '\n';
  const separator = node.type === 'doc' || node.type === 'bulletList' || node.type === 'orderedList' ? '\n' : '';
  return node.text ?? (node.content ?? []).map(richText).join(separator);
}

function blockText(blocks: RichBlock[]): string {
  return blocks.map((block) => {
    switch (block.type) {
      case 'heading': return '## ' + block.text;
      case 'paragraph': return block.text;
      case 'list': return strings(block.items).map((line) => '- ' + line).join('\n');
      case 'checklist': return list(block.items).map((item) => (item?.done ? '- [x] ' : '- [ ] ') + str(item?.text)).join('\n');
      case 'table': return markdownTable(strings(block.columns), list(block.rows).map(strings));
      default: {
        const legacy = block as unknown as Record<string, unknown>;
        return [str(legacy.title), str(legacy.caption), str(legacy.alt), str(legacy.url), str(legacy.intro)].filter(Boolean).join('\n');
      }
    }
  }).filter(Boolean).join('\n\n');
}

function pagePosition(record: LegacyRecord, sources: Map<string, LegacyRecord>, seen = new Set<string>()): { x: number; y: number; rotation: number; page: string } {
  const x = num(record.x), y = num(record.y), rotation = num(record.rotation);
  const parentId = str(record.parentId);
  if (seen.has(record.id)) throw new Error('The old board contains an invalid group.');
  const parent = sources.get(parentId);
  if (parent?.typeName !== 'shape') return { x, y, rotation, page: parentId };
  seen.add(record.id);
  const base = pagePosition(parent, sources, seen);
  const cos = Math.cos(base.rotation), sin = Math.sin(base.rotation);
  return { x: base.x + x * cos - y * sin, y: base.y + x * sin + y * cos, rotation: base.rotation + rotation, page: base.page };
}

export function convertOldRecords(source: LegacyRecord[]) {
  const pages = source.filter((record) => record.typeName === 'page').sort((a, b) => str(a.index).localeCompare(str(b.index)));
  const page = pages[0];
  const document = source.find((record) => record.id === 'document:document');
  const records: Record<string, LegacyRecord> = {};
  if (document) records[document.id] = { ...document, meta: {} };
  if (page) records[page.id] = { ...page, meta: {} };
  const lookup = new Map(source.map((record) => [record.id, record]));
  const shapes = source.filter((record) => record.typeName === 'shape').map((record) => ({ record, point: pagePosition(record, lookup) }));
  const offsets = new Map<string, number>();
  let right = 0;
  for (const current of pages) {
    const entries = shapes.filter(({ point }) => point.page === current.id);
    if (!entries.length) continue;
    const left = Math.min(...entries.map(({ point }) => point.x));
    const offset = current === page ? 0 : right + 200 - left;
    offsets.set(current.id, offset);
    for (const { record, point } of entries) {
      const props = (record.props ?? {}) as Record<string, unknown>;
      right = Math.max(right, point.x + offset + num(props.w, 360));
    }
  }

  let recovered = 0;
  for (const { record, point } of shapes) {
    const p = (record.props ?? {}) as Record<string, unknown>;
    const meta = (record.meta ?? {}) as Record<string, unknown>;
    let text = str(p.text) || richText(p.richText) || blockText(list(meta.jzBlocks) as RichBlock[]);
    let title = str(p.title) || str(meta.jzTitle) || str(p.name);
    const kind = record.type === 'prototype-card' || record.type === 'diagram-card' || record.type === 'code-card' ? 'code-card' : 'doc-card';
    if (kind === 'code-card') {
      text = str(p.html) || str(p.code) || text;
      title ||= record.type === 'prototype-card' ? 'Prototype source' : record.type === 'diagram-card' ? 'Diagram source' : 'Code';
    } else if (record.type === 'table-card') {
      text = markdownTable(strings(p.columns), list(p.rows).map(strings));
      title ||= 'Table';
    } else if (!['doc-card', 'text', 'note-card', 'note'].includes(record.type ?? '')) {
      recovered++;
      const content = [str(p.description), str(p.intro), str(p.subject), str(p.spec),
        /^https?:\/\//i.test(str(p.url)) ? str(p.url) : '', ...list(p.stops).map((stop) => str(stop?.name))];
      text = [text, ...content].filter(Boolean).join('\n\n');
      if (!text.trim() && !title && !record.type?.endsWith('-card')) continue;
      title ||= 'Recovered ' + (record.type ?? 'card').replace(/-card$/, '');
      text ||= 'Original content is available in the legacy board backup.';
    }
    if (!page) throw new Error('The old canvas has cards but no page.');
    if (title.length > TITLE_LIMIT || text.length > CARD_BODY_LIMIT) {
      recovered++;
      title = title.slice(0, TITLE_LIMIT);
      text = text.slice(0, CARD_BODY_LIMIT - 65) + '\n\nRemaining content is in the legacy board backup.';
    }
    records[record.id] = {
      id: record.id, typeName: 'shape', type: kind, parentId: page.id,
      index: record.index, x: point.x + (offsets.get(point.page) ?? 0), y: point.y,
      rotation: point.rotation, opacity: num(record.opacity, 1), isLocked: record.isLocked === true, meta: {},
      props: {
        w: Math.max(220, num(p.w, 360)), h: Math.max(155, num(p.h, 192)), title, text,
        ...(kind === 'doc-card' ? { sourcePdfId: '' } : { language: str(p.language) ||
          (record.type === 'prototype-card' ? 'HTML' : record.type === 'diagram-card' ? 'Mermaid' : '') }),
      },
    };
  }
  return { records, recovered, schema: schema.serialize() };
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = transaction.onerror = () => reject(transaction.error ?? new Error('Could not save the migrated canvas.'));
  });
}

async function legacySnapshot(id: string) {
  const name = DB_PREFIX + boardPersistenceKey(id);
  const dbs = await existingDbNames();
  if (dbs && !dbs.has(name)) return null;
  const db = await openBoardDb(name);
  try {
    const tx = db.transaction(['records', 'schema', 'session_state', 'assets'], 'readonly');
    const assets = tx.objectStore('assets');
    const [records, sourceSchema, sessions, ids, blobs, serverAssets] = await Promise.all([
      req(tx.objectStore('records').getAll()) as Promise<LegacyRecord[]>,
      req(tx.objectStore('schema').get('schema')), req(tx.objectStore('session_state').getAll()),
      req(assets.getAllKeys()), req(assets.getAll()), req(tx.objectStore('schema').get('jz-legacy-server-assets')),
    ]);
    return { records, schema: sourceSchema ?? null, sessions, serverAssets: serverAssets ?? [], assets: ids.map((key, index) => ({ id: String(key), blob: blobs[index] })) };
  } finally { db.close(); }
}

/** Copy-on-write: the old IndexedDB canvas remains available to the old app. */
export async function prepareLocalBoard(id: string): Promise<{ archived: boolean; recovered: number }> {
  const destination = await openBoardDb(DB_PREFIX + leanPersistenceKey(id));
  try {
    const prior = await req(destination.transaction('schema').objectStore('schema').get(MARKER));
    if (prior) return prior;
    const backup = await legacySnapshot(id);
    const converted = convertOldRecords(backup?.records ?? []);
    for (const record of Object.values(converted.records)) {
      schema.validateRecord(undefined as never, record as unknown as TLRecord, 'initialize', null);
    }
    const tx = destination.transaction(['records', 'schema', 'session_state'], 'readwrite');
    const persisted = transactionDone(tx);
    const meta = tx.objectStore('schema');
    const existing = await req(meta.get(MARKER));
    if (existing) { await persisted; return existing; }
    const info = { archived: Boolean(backup?.records.length), recovered: converted.recovered };
    if (Object.keys(converted.records).length) {
      const records = tx.objectStore('records');
      for (const record of Object.values(converted.records)) records.put(record, record.id);
      meta.put(converted.schema, 'schema');
      for (const state of backup?.sessions ?? []) {
        if (state && typeof state.id === 'string') tx.objectStore('session_state').put(state, state.id);
      }
    }
    meta.put(info, MARKER);
    await persisted;
    return info;
  } finally { destination.close(); }
}

export async function downloadLegacyBoard(board: Board) {
  const source = await legacySnapshot(board.id);
  if (!source) throw new Error('This browser has no legacy canvas for this board.');
  const localAssets = await Promise.all(source.assets.filter(({ blob }) => blob instanceof Blob).map(async ({ id, blob }) => {
    const bytes = new Uint8Array(await (blob as Blob).arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.slice(i, i + 8192));
    return { id, type: (blob as Blob).type, b64: btoa(binary) };
  }));
  const record = { ...board, isNew: false, schema: source.schema, records: source.records, localAssets };
  const backup = { app: 'jarwiz', kind: 'backup', version: 1, exportedAt: new Date().toISOString(), activeBoardId: board.id, boards: [record], serverAssets: source.serverAssets };
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'jarwiz-legacy-' + board.id + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
