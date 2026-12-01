import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { SQLiteSyncStorage, TLSyncStorageTransaction, TLSyncStorageTransactionCallback } from '@tldraw/sync-core';
import type { TLRecord } from '@tldraw/tlschema';
import { getIndexAbove, ZERO_INDEX_KEY } from '@tldraw/utils';
import { derive, normalize, summarize } from '@jarwiz/chopin/question';
import * as Draft from '@jarwiz/chopin/draft';
import { parseDiagramSource, parseWireframe, renderDiagram } from '@jarwiz/chopin/diagrams';
import { BoardError, MAX_ASSET_BYTES, isLeanCardType, matchesContent, snapshotContent,
  type AssetRef, type Author, type BoardDecision, type CardContent, type FamilyDetail, type FamilyInfo,
  type LeanCardType, type ResearchSource, type Variant, type VariantInfo, type VisualSpec,
} from '@jarwiz/shared';

export type CanvasTransaction = TLSyncStorageTransaction<TLRecord>;
export type BoardShape = Extract<TLRecord, { type: LeanCardType }>;
export const isBoardShape = (record: TLRecord | undefined): record is BoardShape =>
  record?.typeName === 'shape' && isLeanCardType(record.type);
const now = () => new Date().toISOString();
const toShapeId = (id: string) => id as TLRecord['id'];
const newShapeId = () => 'shape:idea-' + randomUUID();
const variantInfo = ({ content, ...variant }: Variant): VariantInfo => variant;
const titleFor = (content: CardContent, type: LeanCardType) => content.title || (type === 'doc-card'
  ? content.text.split('\n').map((line) => line.replace(/^[#\s>-]+/, '').trim()).find(Boolean)?.slice(0, 100) || 'Text' : 'Code');

type Family = { chosenId: string; revision: number };
export type Content = CardContent & Pick<VariantInfo, 'assets' | 'visual' | 'prototype' | 'research' | 'sources'>;
export interface Asset extends AssetRef { bytes: Uint8Array }
export interface DecisionInput {
  question: string;
  why: string;
  options: { label: string; description: string; preview?: string }[];
}

export function validVisual(visual: VisualSpec) {
  if (visual.kind === 'wireframe') return parseWireframe(visual.source).ok;
  const source = parseDiagramSource(visual.source);
  return source.ok && renderDiagram(source.spec).ok;
}

export class BoardIdeas {
  constructor(readonly db: DatabaseSync, readonly storage: SQLiteSyncStorage<TLRecord>) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS idea_families (id TEXT PRIMARY KEY, chosen TEXT NOT NULL, revision INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS idea_variants (id TEXT PRIMARY KEY, family TEXT NOT NULL, data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS idea_variants_family ON idea_variants (family);
      CREATE TABLE IF NOT EXISTS idea_history (id TEXT NOT NULL, revision INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (id, revision));
      CREATE TABLE IF NOT EXISTS idea_assets (id TEXT PRIMARY KEY, data TEXT NOT NULL, bytes BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS idea_decisions (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS idea_documents (id TEXT PRIMARY KEY, state BLOB NOT NULL);
    `);
  }

  transaction<T>(callback: (tx: CanvasTransaction) => T): T { return this.storage.transaction(callback as TLSyncStorageTransactionCallback<TLRecord, T>).result; }

  private stored(id: string) {
    const row = this.db.prepare('SELECT data FROM idea_variants WHERE id = ?').get(id);
    return row && JSON.parse(String(row.data)) as Variant;
  }

  tracked(id: string) { return !!this.stored(id); }

  private family(id: string): Family {
    const row = this.db.prepare('SELECT chosen, revision FROM idea_families WHERE id = ?').get(id);
    return row ? { chosenId: String(row.chosen), revision: Number(row.revision) } : { chosenId: id, revision: 0 };
  }

  read(tx: CanvasTransaction, id: string, archived = false): Variant | undefined {
    const value = this.stored(id);
    const shape = tx.get(toShapeId(value?.familyId ?? id));
    if (!isBoardShape(shape)) return;
    if (value) return !value.archived || archived ? value : undefined;
    const content = snapshotContent(shape);
    return { id, familyId: id, type: shape.type, title: titleFor(content, shape.type), revision: content.revision, content };
  }

  require(tx: CanvasTransaction, id: string): Variant {
    const value = this.read(tx, id);
    if (!value) throw new BoardError(409, 'This variation is unavailable.');
    return value;
  }

  chosen(tx: CanvasTransaction, familyId: string) { return this.read(tx, this.family(familyId).chosenId); }

  reference(tx: CanvasTransaction, id: string) {
    const variant = this.require(tx, id);
    return { cardId: variant.id, title: variant.title.slice(0, 120) };
  }

  choices(tx: CanvasTransaction) {
    return [...tx.values()].filter(isBoardShape).map((shape) => this.chosen(tx, shape.id)).filter((v): v is Variant => !!v);
  }

  private save(variant: Variant, history = true) {
    const data = JSON.stringify(variant);
    this.db.prepare('INSERT OR REPLACE INTO idea_variants (id, family, data) VALUES (?, ?, ?)').run(variant.id, variant.familyId, data);
    if (history) this.preserve(variant);
    return variant;
  }

  preserve(variant: Variant) {
    this.db.prepare('INSERT OR IGNORE INTO idea_history VALUES (?, ?, ?)').run(variant.id, variant.revision, JSON.stringify(variant));
  }

  private project(tx: CanvasTransaction, variant: Variant) {
    if (this.family(variant.familyId).chosenId !== variant.id) return;
    const shape = tx.get(toShapeId(variant.familyId));
    if (!isBoardShape(shape)) return;
    const { title, text, language } = variant.content;
    const meta = { ...shape.meta, jzContentVersion: variant.revision };
    tx.set(shape.id, { ...shape, meta, props: { ...shape.props, title, text, ...(shape.type === 'code-card' ? { language: language ?? '' } : {}) } } as BoardShape);
  }

  private version(base: Variant, input: Content, author: Author, highlight = false): Variant {
    const { title, text, language, ...extras } = input;
    const revision = base.revision + 1;
    return { ...base, ...extras, title: titleFor(input, base.type), revision, at: now(), author,
      content: { title, text, language, revision }, ...(highlight ? { highlights: { at: now(), revision } } : {}) };
  }

  edit(tx: CanvasTransaction, id: string, expected: CardContent, input: Content, author: Author, highlight = false) {
    const base = this.require(tx, id);
    if (!matchesContent(base.content, expected)) throw new BoardError(409, 'This variation changed. Review the latest version.');
    this.save(base);
    const variant = this.save(this.version(base, input, author, highlight));
    this.project(tx, variant);
    return variant;
  }

  fork(tx: CanvasTransaction, base: Variant, input: Content, label: string, author: Author) {
    const active = this.require(tx, base.id);
    if (active.familyId !== base.familyId) throw new BoardError(409, 'This variation no longer has a source.');
    if (this.variants(base.familyId).length >= 100) throw new BoardError(409, 'This family has reached its variation limit.');
    this.save(active);
    this.db.prepare('INSERT OR IGNORE INTO idea_history VALUES (?, ?, ?)').run(base.id, base.revision, JSON.stringify(base));
    const { title, text, language, ...extras } = input;
    return this.save({
      id: newShapeId(), familyId: base.familyId, type: base.type, parentId: base.id, forkedRevision: base.revision,
      label: label.trim() || 'Variation', title: titleFor(input, base.type), revision: 0, content: { title, text, language, revision: 0 },
      author, at: now(), assets: base.assets, visual: base.visual, prototype: base.prototype, research: base.research,
      sources: base.sources, ...extras,
    });
  }

  add(tx: CanvasTransaction, type: LeanCardType, input: Content, author: Author, near?: string, preferred?: { x: number; y: number }) {
    const records = [...tx.values()];
    const page = records.find((record) => record.typeName === 'page');
    if (!page) throw new BoardError(409, 'The board page is unavailable.');
    const cards = records.filter(isBoardShape);
    const indices = cards.map((shape) => shape.index).sort();
    const anchor = near ? tx.get(toShapeId(near)) : undefined;
    const rich = !!(input.prototype || input.visual || input.assets?.length);
    const w = rich ? 400 : 360;
    const h = rich ? 310 : 232;
    let x = preferred?.x ?? (isBoardShape(anchor) ? anchor.x + anchor.props.w + 32 : cards[0]?.x ?? 0);
    let y = preferred?.y ?? (isBoardShape(anchor) ? anchor.y : cards[0]?.y ?? 0);
    for (const shape of cards.sort((a, b) => a.y - b.y)) {
      if (x < shape.x + shape.props.w + 24 && x + w + 24 > shape.x && y < shape.y + shape.props.h + 24 && y + h + 24 > shape.y) {
        y = shape.y + shape.props.h + 32;
      }
    }
    if (Math.abs(y) > 1e7) y = isBoardShape(anchor) ? anchor.y : 0;
    if (Math.abs(x) > 1e7) x = 0;
    const id = newShapeId();
    const { title, text, language, ...extras } = input;
    tx.set(toShapeId(id), {
      id: toShapeId(id), typeName: 'shape', type, x, y, parentId: page.id,
      index: indices.length ? getIndexAbove(indices[indices.length - 1]!) : ZERO_INDEX_KEY,
      rotation: 0, opacity: 1, isLocked: false, meta: { jzContentVersion: 0 },
      props: { w, h, title, text, ...(type === 'doc-card' ? { sourcePdfId: '' } : { language: language ?? '' }) },
    } as BoardShape);
    return this.save({ id, familyId: id, type, title: titleFor(input, type), revision: 0, content: { title, text, language, revision: 0 }, author, at: now(), ...extras });
  }

  private variants(family: string) {
    return this.db.prepare('SELECT data FROM idea_variants WHERE family = ?').all(family).map((row) => JSON.parse(String(row.data)) as Variant);
  }

  detail(tx: CanvasTransaction, id: string): FamilyDetail {
    if (!this.read(tx, id, true)) throw new BoardError(404, 'This family is unavailable.');
    const family = this.family(id);
    const chosen = this.require(tx, family.chosenId);
    const stored = this.variants(id);
    const variants = stored.length ? stored : [chosen];
    return { family: { id, ...family, chosen: variantInfo(chosen), count: variants.filter((v) => !v.archived && v.parentId).length }, variants };
  }

  families(tx: CanvasTransaction) {
    const info: Record<string, FamilyInfo> = {};
    const counts = this.db.prepare('SELECT family, count(*) AS n FROM idea_variants WHERE json_extract(data, \'$.archived\') IS NULL GROUP BY family').all();
    for (const { family, n } of counts) {
      const id = String(family);
      const chosen = this.chosen(tx, id);
      const original = this.read(tx, id, true);
      if (chosen) info[id] = { id, ...this.family(id), chosen: variantInfo(chosen), count: Number(n) - (original?.archived ? 0 : 1) };
    }
    return info;
  }

  choose(tx: CanvasTransaction, id: string, expected: number) {
    const variant = this.require(tx, id);
    const family = this.family(variant.familyId);
    if (family.revision !== expected) throw new BoardError(409, 'The team chose another variation. Review it and choose again.');
    if (family.chosenId === id) return;
    this.save(variant);
    this.db.prepare('INSERT OR REPLACE INTO idea_families VALUES (?, ?, ?)').run(variant.familyId, id, family.revision + 1);
    this.project(tx, variant);
  }

  archive(tx: CanvasTransaction, id: string, expected: number, fallback?: string) {
    const variant = this.require(tx, id);
    const family = this.family(variant.familyId);
    if (family.revision !== expected) throw new BoardError(409, 'The family has changed. Refresh the variations.');
    if (family.chosenId === id) {
      if (!fallback || fallback === id || this.require(tx, fallback).familyId !== variant.familyId) {
        throw new BoardError(409, 'Choose a replacement before removing this variation.');
      }
      this.choose(tx, fallback, expected);
    } else this.db.prepare('INSERT OR REPLACE INTO idea_families VALUES (?, ?, ?)').run(variant.familyId, family.chosenId, family.revision + 1);
    this.save({ ...variant, archived: true }, false);
  }

  restoreRevision(tx: CanvasTransaction, id: string, revision: number) {
    const variant = this.read(tx, id, true);
    if (!variant) return;
    const row = this.db.prepare('SELECT data FROM idea_history WHERE id = ? AND revision = ?').get(id, revision);
    return row ? JSON.parse(String(row.data)) as Variant : variant.revision === revision ? variant : undefined;
  }

  putAsset(name: string, mediaType: string, bytes: Uint8Array, warning?: string): AssetRef {
    if (bytes.byteLength > MAX_ASSET_BYTES) throw new BoardError(413, 'This reference is larger than 8 MB.');
    const id = createHash('sha256').update(mediaType).update('\0').update(bytes).digest('hex');
    const info = { id, name: name.slice(0, 180), mediaType, warning };
    const row = this.db.prepare('SELECT data FROM idea_assets WHERE id = ?').get(id);
    if (row) return JSON.parse(String(row.data)) as AssetRef;
    const size = this.db.prepare('SELECT coalesce(sum(length(bytes)), 0) AS bytes FROM idea_assets').get();
    if (Number(size?.bytes) + bytes.byteLength > 100 * 1024 * 1024) throw new BoardError(409, 'This board has reached its 100 MB asset limit.');
    this.db.prepare('INSERT INTO idea_assets VALUES (?, ?, ?)').run(id, JSON.stringify(info), bytes);
    return info;
  }

  asset(id: string): Asset | undefined {
    if (!/^[a-f0-9]{64}$/.test(id)) return;
    const row = this.db.prepare('SELECT data, bytes FROM idea_assets WHERE id = ?').get(id);
    return row && { ...JSON.parse(String(row.data)) as AssetRef, bytes: row.bytes as Uint8Array };
  }

  bundle(html: string) { return this.putAsset('prototype.html', 'text/html', Buffer.from(html)).id; }

  document(id: string) { return this.db.prepare('SELECT state FROM idea_documents WHERE id = ?').get(id)?.state as Uint8Array | undefined; }
  storeDocument(id: string, state: Uint8Array) {
    this.db.prepare('INSERT OR REPLACE INTO idea_documents VALUES (?, ?)').run(id, state);
  }

  enableDocument(tx: CanvasTransaction, id: string) {
    const variant = this.require(tx, id);
    if (variant.type !== 'doc-card') throw new BoardError(400, 'Open a Text card to edit together.');
    return variant.collaborative ? variant : this.save({ ...variant, collaborative: true }, false);
  }

  decisions() {
    return this.db.prepare('SELECT data FROM idea_decisions ORDER BY rowid DESC LIMIT 100').all().map((row) => JSON.parse(String(row.data)) as BoardDecision);
  }

  decision(id: string): BoardDecision {
    const row = this.db.prepare('SELECT data FROM idea_decisions WHERE id = ?').get(id);
    if (!row) throw new BoardError(404, 'This decision is unavailable.');
    return JSON.parse(String(row.data)) as BoardDecision;
  }

  saveDecision(decision: BoardDecision) {
    this.db.prepare('INSERT INTO idea_decisions VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(decision.id, JSON.stringify(decision));
    return decision;
  }

  addDecision(promptId: string, input: DecisionInput, scope?: BoardDecision['scope']) {
    const definition = normalize({ questions: [{ header: 'Decision', question: input.question, description: input.why,
      options: input.options, multiple: false, ...(input.options.length ? {} : { response: 'text' }) }] });
    return this.saveDecision({ id: randomUUID(), promptId, definition, scope, revision: 0, draftRevision: 0,
      drafts: {}, rationaleDraft: Draft.binary(Draft.create('')), status: 'open', history: [] });
  }

  decide(id: string, expected: number, option: string | undefined, text: string, rationale: string, by: Author) {
    const decision = this.decision(id);
    if (decision.revision !== expected || decision.status === 'decided') throw new BoardError(409, 'This decision changed. Review the current answer.');
    const question = decision.definition.questions[0]!;
    const drafts = { [question.id]: { mode: option ? 'choices' as const : 'custom' as const, choice: option ?? null, options: {}, custom: text } };
    const result = derive(decision.definition, drafts);
    if (!result.ok) throw new BoardError(400, result.message);
    return this.saveDecision({ ...decision, drafts, revision: expected + 1, status: 'decided', answer: { values: result.answers, by, at: now(), rationale } });
  }

  updateDraft(id: string, expected: number, option?: string, custom?: string, patch?: number[]) {
    const decision = this.decision(id);
    if (decision.status === 'decided') throw new BoardError(409, 'This decision already has an answer.');
    const question = decision.definition.questions[0]!;
    if ((option !== undefined || custom !== undefined) && decision.draftRevision !== expected) throw new BoardError(409, 'The draft changed. Review it before saving.');
    if (option && !question.options.some(({ id }) => id === option)) throw new BoardError(400, 'Choose an available option.');
    const drafts = option !== undefined || custom !== undefined
      ? { [question.id]: { mode: option ? 'choices' as const : 'custom' as const, choice: option || null, options: {}, custom: custom ?? '' } }
      : decision.drafts;
    let rationaleDraft = decision.rationaleDraft;
    if (patch) {
      try { rationaleDraft = Draft.binary(Draft.apply(Draft.restore(rationaleDraft), patch)); }
      catch { throw new BoardError(400, 'This decision draft could not be merged.'); }
    }
    return this.saveDecision({ ...decision, drafts, rationaleDraft, draftRevision: decision.draftRevision + 1 });
  }

  settledContext() {
    return this.decisions().filter((decision) => decision.status === 'decided' && decision.answer).map(({ scope, definition, answer }) => ({
      scope, question: definition.questions[0]?.question, answer: answer!.values.map(summarize).join('; '), rationale: answer!.rationale,
    }));
  }
}

export function researchMarkdown(body: string, sources: ResearchSource[]) {
  const list = sources.map(({ title, url }) => `- [${title.replace(/[\\[\]\r\n]/g, ' ')}](<${url.replaceAll('>', '%3E')}>)`).join('\n');
  return body + (list ? '\n\n## Sources\n\n' + list : '\n\nNo inspectable sources were returned.');
}
