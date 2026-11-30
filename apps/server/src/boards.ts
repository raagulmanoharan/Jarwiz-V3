import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Hono, type Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { streamSSE } from 'hono/streaming';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  NodeSqliteWrapper, SQLiteSyncStorage, TLSocketRoom,
  type TLSyncStorage, type TLSyncStorageTransaction,
} from '@tldraw/sync-core';
import { createTLSchema, createUserId, UserRecordType, type TLRecord } from '@tldraw/tlschema';
import { getIndexAbove, isEqual, ZERO_INDEX_KEY } from '@tldraw/utils';
import { z } from 'zod';
import {
  actionSchema, BoardError, boardName, cardBase, cardBody, changeConversation,
  conversationSchema, displayName, finishTurn, isLeanCardType, leanCardProps,
  matchesContent, operationId, recentTeamRuns, shapeId, snapshotContent,
  type ActiveTeamRun, type Author, type CardContent, type Conversation, type ConversationAction, type LeanCardType,
} from '@jarwiz/shared';
import { boardReply, contextCard, replyAvailable, teamReplyError, teamTurnTimeout } from './boardReply.js';

const schema = createTLSchema({ shapes: {
  'doc-card': { props: leanCardProps['doc-card'] },
  'code-card': { props: leanCardProps['code-card'] },
}, bindings: {} });

type Shape = Extract<TLRecord, { type: LeanCardType }>;
type Member = { hash: string; name: string; role: 'owner' | 'guest' };
const projects = new Map<string, Room>();
const limits = new Map<string, { minute: number; count: number }>();
const SECRET = 'jarwiz_session';
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const hash = (secret: string) => createHash('sha256').update(secret).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const card = (value: TLRecord | undefined): value is Shape =>
  value?.typeName === 'shape' && isLeanCardType(value.type);
const titleOf = (shape: Shape) => shape.props.title || (shape.type === 'code-card' ? 'Code' :
  shape.props.text.split('\n').map((line) => line.replace(/^[#\s>-]+/, '').trim()).find(Boolean)?.slice(0, 100) || 'Text');

function constantEquals(a: string, b: string) {
  return a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

export function verifyOrigin(origin: string | undefined, host: string | undefined) {
  const allowed = (process.env.JARWIZ_ORIGIN ?? '').split(',').map((value) => value.trim()).filter(Boolean);
  if (!origin || origin === 'null') throw new BoardError(403, 'This request needs a trusted browser origin.');
  if (allowed.includes(origin)) return;
  let source: URL;
  try { source = new URL(origin); } catch { throw new BoardError(403, 'Invalid browser origin.'); }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(source.hostname);
  if ((source.protocol === 'http:' || source.protocol === 'https:') && (source.host === host && loopback) && !allowed.length) return;
  throw new BoardError(403, 'This board is served from another origin.');
}

export function consume(key: string, count: number) {
  const minute = Math.floor(Date.now() / 60000);
  const budget = limits.get(key);
  const used = budget?.minute === minute ? budget.count : 0;
  if (used >= count) throw new BoardError(429, 'Too many requests. Try again in a minute.');
  limits.set(key, { minute, count: used + 1 });
}

function fromCookie(cookie: string | undefined): string {
  if (!cookie || !tokenPattern.test(cookie)) throw new BoardError(403, 'Open a board invitation to get access.');
  return hash(cookie);
}

function who(member: Member): Author {
  return { id: member.hash.slice(0, 24), name: member.name, kind: 'human' };
}

function verifyRecord(record: TLRecord) {
  schema.validateRecord(undefined as never, record, 'initialize', null);
}

function objectMeta(value: TLRecord) {
  return ('meta' in value ? value.meta : {}) as Record<string, unknown>;
}

function safeGeometry(value: TLRecord) {
  if (!card(value)) return;
  if (!shapeId.safeParse(value.id).success || !Number.isFinite(value.x) || Math.abs(value.x) > 1e7 ||
      !Number.isFinite(value.y) || Math.abs(value.y) > 1e7 || value.props.w > 1e5 || value.props.h > 1e5) {
    throw new BoardError(400, 'A card is outside the supported canvas bounds.');
  }
}

/** Sync owns geometry and presence. A content commit uses the unwrapped SQLite transaction. */
function geometryWrites(storage: SQLiteSyncStorage<TLRecord>, db: DatabaseSync): TLSyncStorage<TLRecord> {
  const tombstone = db.prepare('SELECT content FROM removed_cards WHERE id = ?');
  const remove = db.prepare('INSERT OR REPLACE INTO removed_cards VALUES (?, ?)');
  const clear = db.prepare('DELETE FROM removed_cards WHERE id = ?');
  const transaction = ((callback: (tx: TLSyncStorageTransaction<TLRecord>) => unknown, options: Parameters<TLSyncStorage<TLRecord>['transaction']>[1]) =>
    storage.transaction((tx) => callback(new Proxy(tx, {
      get(target, field) {
        if (field === 'set') return (id: TLRecord['id'], next: TLRecord) => {
          const old = target.get(id);
          if (!card(next)) {
            if (old && isEqual(old, next)) return;
            throw new BoardError(403, 'This shared board accepts only Text and Code cards.');
          }
          safeGeometry(next);
          if (id !== next.id || (old && (!card(old) || old.type !== next.type || old.parentId !== next.parentId)) ||
              target.get(next.parentId)?.typeName !== 'page') throw new BoardError(400, 'Invalid card identity.');
          const prior = card(old) ? snapshotContent(old) : undefined;
          const removed = prior ? undefined : tombstone.get(id);
          const expected = prior ?? (removed ? JSON.parse(String(removed.content)) as CardContent : undefined);
          if (expected && !matchesContent(snapshotContent(next), expected)) {
            throw new BoardError(409, 'Card text needs a version-checked save.');
          }
          if (removed) clear.run(id);
          const meta = old ? objectMeta(old) : expected ? { jzContentVersion: expected.revision ?? 0 } : {};
          target.set(id, { ...next, meta } as TLRecord);
        };
        if (field === 'delete') return (id: TLRecord['id']) => {
          const prior = target.get(id);
          if (!prior) return;
          if (!card(prior)) throw new BoardError(403, 'The board page cannot be deleted.');
          remove.run(id, JSON.stringify(snapshotContent(prior)));
          target.delete(id);
        };
        const value = Reflect.get(target, field, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    })), options)) as TLSyncStorage<TLRecord>['transaction'];
  return {
    transaction,
    getClock: () => storage.getClock(),
    onChange: (listen) => storage.onChange(listen),
    getSnapshot: () => storage.getSnapshot(),
  };
}

function boardFile(id: string) {
  if (!operationId.safeParse(id).success) throw new BoardError(404, 'This board is unavailable.');
  return resolve(process.env.JARWIZ_BOARD_DIR || '.jarwiz-boards', id + '.sqlite');
}

const snapshotInput = z.object({ store: z.record(z.string(), z.unknown()) });
type Snapshot = z.infer<typeof snapshotInput>;

function validateSnapshot(snapshot: Snapshot) {
  const values = Object.entries(snapshot.store);
  const allowed = values.filter(([, value]) => typeof value === 'object' && value !== null).map(([key, record]) => {
    const value = record as TLRecord;
    if (key !== value.id || (!card(value) && value.typeName !== 'page' && value.typeName !== 'document')) {
      throw new BoardError(400, 'This board includes unsupported records.');
    }
    verifyRecord(value);
    safeGeometry(value);
    return value;
  });
  const pages = allowed.filter((value) => value.typeName === 'page');
  if (values.length !== allowed.length || pages.length !== 1 || allowed.filter((value) => value.typeName === 'document').length !== 1 ||
      allowed.some((value) => card(value) && value.parentId !== pages[0]!.id)) {
    throw new BoardError(400, 'A shared board needs one canvas page.');
  }
  return { store: Object.fromEntries(allowed.map((value) => [value.id, value])), schema: schema.serialize() };
}

class Room {
  readonly db: DatabaseSync;
  readonly storage: SQLiteSyncStorage<TLRecord>;
  readonly socketRoom: TLSocketRoom<TLRecord, Member>;
  readonly listeners = new Set<() => void>();
  readonly peers = new Map<WebSocket, string>();
  teamRun?: ActiveTeamRun;
  get active() { return Boolean(this.teamRun); }
  touched = Date.now();

  constructor(readonly id: string, seed?: { name: string; owner: Member; conversation: Conversation; snapshot: ReturnType<typeof validateSnapshot> }) {
    const filename = boardFile(id);
    if (!seed && !existsSync(filename)) throw new BoardError(404, 'This board is unavailable.');
    if (seed) mkdirSync(resolve(filename, '..'), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(filename);
    try {
      this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
      if (seed) {
        this.db.exec([
          'CREATE TABLE board (id INTEGER PRIMARY KEY CHECK(id=1), name TEXT NOT NULL, invite TEXT, conversation TEXT NOT NULL)',
          'CREATE TABLE members (hash TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL)',
          'CREATE TABLE operations (id TEXT PRIMARY KEY, signature TEXT NOT NULL)',
          'CREATE TABLE removed_cards (id TEXT PRIMARY KEY, content TEXT NOT NULL)',
        ].join(';'));
        this.db.prepare('INSERT INTO board VALUES (1, ?, NULL, ?)').run(seed.name, JSON.stringify(seed.conversation));
        this.db.prepare('INSERT INTO members VALUES (?, ?, ?)').run(seed.owner.hash, seed.owner.name, seed.owner.role);
      }
      this.storage = new SQLiteSyncStorage<TLRecord>({ sql: new NodeSqliteWrapper(this.db), snapshot: seed?.snapshot });
      this.socketRoom = new TLSocketRoom<TLRecord, Member>({
        schema, storage: geometryWrites(this.storage, this.db),
        onAfterReceiveMessage: ({ meta, ...event }) => {
          const { message } = event as typeof event & {
            message?: { type: string; presence?: ['put', Record<string, unknown>] | ['patch', Record<string, unknown>] };
          };
          if (message?.type !== 'push' || !message.presence) return;
          const [op, payload] = message.presence;
          const author = who(meta);
          // Presence is ephemeral and carries the identity from the admitted session.
          if (op === 'put') { payload.userId = 'user:' + author.id; payload.userName = author.name; }
          else if (op === 'patch') {
            payload.userId = ['put', 'user:' + author.id];
            payload.userName = ['put', author.name];
          }
        },
        log: { error() { /* Invalid updates close the connection without recording board text. */ } },
      });
    } catch (error) {
      this.db.close();
      if (seed) for (const suffix of ['', '-wal', '-shm']) rmSync(filename + suffix, { force: true });
      throw error;
    }
  }

  member(key: string) {
    const row = this.db.prepare('SELECT hash, name, role FROM members WHERE hash = ?').get(key);
    if (!row) throw new BoardError(403, 'Access to this board has ended.');
    return row as Member;
  }

  meta() {
    return this.db.prepare('SELECT name, invite, conversation FROM board WHERE id = 1').get() as
      { name: string; invite: string | null; conversation: string };
  }

  conversation(): Conversation {
    return JSON.parse(this.meta().conversation) as Conversation;
  }

  readShape(id: string) {
    return this.storage.transaction((tx) => tx.get(id as TLRecord['id'])).result;
  }

  reference(record: TLRecord | undefined) {
    if (!card(record)) throw new BoardError(409, 'This card is unavailable. Wait for canvas sync and try again.');
    return { cardId: record.id, title: titleOf(record) };
  }

  target(tx: TLSyncStorageTransaction<TLRecord>, id: string, base: CardContent, content: CardContent, proposal?: string) {
    const item = tx.get(id as TLRecord['id']);
    if (!card(item)) throw new BoardError(409, 'This card was removed.');
    const current = snapshotContent(item);
    if (!matchesContent(current, base)) throw new BoardError(409, 'This card has changed. Review the latest version.');
    const meta = { ...item.meta, jzContentVersion: (current.revision ?? 0) + 1,
      ...(proposal ? { jzAppliedProposal: proposal, jzAppliedAt: Date.now() } : {}) };
    const { title, text } = content;
    const next: Shape = item.type === 'code-card'
      ? { ...item, meta, props: { ...item.props, title, text, language: content.language ?? '' } }
      : { ...item, meta, props: { ...item.props, title, text } };
    verifyRecord(next);
    tx.set(next.id, next);
    return next.id;
  }

  add(tx: TLSyncStorageTransaction<TLRecord>, proposalId: string, type: LeanCardType, content: CardContent, point: { x: number; y: number }) {
    const id = 'shape:proposal-' + proposalId as TLRecord['id'];
    if (tx.get(id)) throw new BoardError(409, 'The proposed card already exists.');
    const records = [...tx.values()];
    const page = records.find((record) => record.typeName === 'page');
    if (!page) throw new BoardError(409, 'The board page is unavailable.');
    const indices = records.filter(card).map((shape) => shape.index).sort();
    const index = indices.length ? getIndexAbove(indices[indices.length - 1]!) : ZERO_INDEX_KEY;
    const next = {
      id, typeName: 'shape', type, ...point, parentId: page.id, index, rotation: 0, opacity: 1, isLocked: false,
      meta: { jzContentVersion: 0, jzAppliedProposal: proposalId, jzAppliedAt: Date.now() },
      props: {
        title: content.title, text: content.text, ...(type === 'doc-card'
          ? { w: 360, h: 192, sourcePdfId: '' } : { w: 390, h: 218, language: content.language ?? '' }),
      },
    } as unknown as TLRecord;
    verifyRecord(next);
    tx.set(next.id, next);
    return next.id;
  }

  action(action: ConversationAction, member: Member) {
    const author = who(member);
    const signature = hash(JSON.stringify([author.id, action]));
    const result = this.storage.transaction((tx) => {
      const state = this.conversation();
      const prior = this.db.prepare('SELECT signature FROM operations WHERE id = ?').get(action.id);
      if (prior) {
        if (prior.signature !== signature) throw new BoardError(409, 'This operation was already used for different content.');
        return state;
      }
      const next = changeConversation(state, action, {
        author, reference: (id) => this.reference(tx.get(id as TLRecord['id'])),
        apply: (message, point) => {
          const proposal = message.proposal!;
          return proposal.action === 'add' ? this.add(tx, message.id, proposal.type, proposal.content, point)
            : this.target(tx, proposal.cardId, proposal.base, proposal.content, message.id);
        },
      });
      this.saveConversation(next);
      this.db.prepare('INSERT INTO operations VALUES (?, ?)').run(action.id, signature);
      return next;
    }).result;
    this.notify();
    return result;
  }

  saveConversation(state: Conversation) {
    const serialized = JSON.stringify(state);
    if (Buffer.byteLength(serialized) > 4 * 1024 * 1024) throw new BoardError(409, 'This board’s conversation has reached its storage limit.');
    this.db.prepare('UPDATE board SET conversation = ? WHERE id = 1').run(serialized);
  }

  notify() {
    this.touched = Date.now();
    for (const callback of this.listeners) callback();
  }

  accessChanged() {
    for (const [socket, key] of this.peers) {
      try { this.member(key); } catch { socket.close(4001, 'Board access ended'); }
    }
    this.notify();
  }

  async turn(promptId: string, member: Member) {
    const state = this.conversation();
    const entry = state.messages.find((message) => message.id === promptId && message.ask && message.author.id === who(member).id);
    if (!entry) throw new BoardError(404, 'This request is unavailable.');
    if (state.messages.some((message) => message.replyTo === promptId)) return state;
    if (this.active) throw new BoardError(409, 'Jarwiz is already replying on this board.');
    if (!replyAvailable()) throw new BoardError(503, 'Jarwiz is unavailable. Board chat still works.');
    const run: ActiveTeamRun = { promptId, events: [] };
    this.teamRun = run;
    this.notify();
    try {
      const target = entry.reference ? this.readShape(entry.reference.cardId) : undefined;
      const parsed = card(target) ? contextCard.parse({ id: target.id, type: target.type, content: snapshotContent(target) }) : undefined;
      let reply;
      try {
        if (entry.reference && !parsed) throw new Error('This request’s referenced card has been removed.');
        reply = await boardReply({
          text: entry.text,
          history: state.messages.slice(-12).map(({ author, text }) => ({ author: author.name, text })),
          card: parsed,
        }, AbortSignal.timeout(teamTurnTimeout), (event) => {
          run.events.push(event);
          this.notify();
        });
      } catch (error) {
        reply = new Error(error instanceof BoardError ? error.message : teamReplyError);
      }
      this.member(member.hash);
      const next = finishTurn(this.conversation(), promptId, reply, randomUUID(), run.events);
      this.saveConversation(next);
      return next;
    } finally {
      this.teamRun = undefined;
      this.notify();
    }
  }
}

function getRoom(id: string, seed?: ConstructorParameters<typeof Room>[1]) {
  let room = projects.get(id);
  if (!room) { room = new Room(id, seed); projects.set(id, room); }
  room.touched = Date.now();
  return room;
}

const tidy = setInterval(() => {
  const now = Date.now();
  for (const [key, budget] of limits) if (budget.minute < Math.floor(now / 60000)) limits.delete(key);
  for (const [id, room] of projects) {
    if (room.active || room.peers.size || room.listeners.size || room.socketRoom.getNumActiveSessions() || now - room.touched < 65000) continue;
    room.socketRoom.close();
    room.db.close();
    projects.delete(id);
  }
}, 30000);
tidy.unref();

function scoped(ctx: Context) {
  const key = fromCookie(getCookie(ctx, SECRET));
  const id = ctx.req.param('id')!;
  const room = getRoom(id);
  return { room, member: room.member(key) };
}

function checked<T>(type: z.ZodType<T>, value: unknown): T {
  const parsed = type.safeParse(value);
  if (!parsed.success) throw new BoardError(400, 'This board request contains invalid or oversized data.');
  return parsed.data;
}

const sessionInput = z.object({ name: displayName });
const shareInput = sessionInput.extend({
  id: operationId, boardName, snapshot: snapshotInput, conversation: conversationSchema,
});
const joinInput = sessionInput.extend({ invite: z.string().regex(tokenPattern) });
const renameInput = z.object({ name: boardName });
const editInput = z.object({ cardId: shapeId, base: cardBase, content: cardBody });

export function boardRoutes(app: Hono) {
  const boards = new Hono();

  boards.post('/session', (c) => {
    const old = getCookie(c, SECRET);
    if (old && tokenPattern.test(old)) return c.json({ ok: true });
    consume('sessions', 90);
    setCookie(c, SECRET, token(), {
      path: '/', httpOnly: true, sameSite: 'Strict', secure: c.req.header('origin')?.startsWith('https:'),
      maxAge: 60 * 60 * 24 * 30,
    });
    return c.json({ ok: true });
  });

  boards.post('/', async (c) => {
    const key = fromCookie(getCookie(c, SECRET));
    consume('create:' + key, 8);
    consume('board creation', 60);
    const data = checked(shareInput, await c.req.json());
    const existing = existsSync(boardFile(data.id));
    const room = existing ? getRoom(data.id) : getRoom(data.id, {
      name: data.boardName, owner: { hash: key, name: data.name, role: 'owner' },
      snapshot: validateSnapshot(data.snapshot), conversation: data.conversation,
    });
    if (room.member(key).role !== 'owner') throw new BoardError(403, 'Only the owner can share this board.');
    return c.json({ id: room.id });
  });

  boards.post('/:id/join', async (c) => {
    const key = fromCookie(getCookie(c, SECRET));
    consume('join:' + key, 20);
    consume('board joins', 300);
    const data = checked(joinInput, await c.req.json());
    const room = getRoom(c.req.param('id'));
    const invite = room.meta().invite;
    if (!invite || !constantEquals(invite, hash(data.invite))) throw new BoardError(403, 'This board invitation is unavailable.');
    room.db.prepare('INSERT OR IGNORE INTO members VALUES (?, ?, ?)').run(key, data.name, 'guest');
    return c.json({ id: room.id, name: room.meta().name, role: room.member(key).role });
  });

  boards.get('/:id', (c) => {
    const { room, member } = scoped(c);
    return c.json({ id: room.id, name: room.meta().name, role: member.role, author: who(member),
      state: room.conversation(), busy: room.active, assistant: replyAvailable(), teamRun: room.teamRun });
  });

  boards.get('/:id/team-activity', (c) => {
    const { room } = scoped(c);
    return c.json({ name: room.meta().name, runs: recentTeamRuns(room.conversation(), room.teamRun) });
  });

  boards.post('/:id/invite', (c) => {
    const { room, member } = scoped(c);
    if (member.role !== 'owner') throw new BoardError(403, 'Only this board’s owner can invite people.');
    consume('invite:' + member.hash, 25);
    const invite = token();
    room.db.prepare('UPDATE board SET invite = ? WHERE id = 1').run(hash(invite));
    return c.json({ invite });
  });

  boards.post('/:id/revoke', (c) => {
    const { room, member } = scoped(c);
    if (member.role !== 'owner') throw new BoardError(403, 'Only this board’s owner can revoke access.');
    room.storage.transaction(() => {
      room.db.exec("UPDATE board SET invite = NULL WHERE id = 1; DELETE FROM members WHERE role = 'guest';");
    });
    room.accessChanged();
    return c.json({ ok: true });
  });

  boards.post('/:id/rename', async (c) => {
    const { room } = scoped(c);
    const { name } = checked(renameInput, await c.req.json());
    const { member } = scoped(c);
    consume('write:' + member.hash, 150);
    room.db.prepare('UPDATE board SET name = ? WHERE id = 1').run(name);
    room.notify();
    return c.json({ name });
  });

  boards.post('/:id/action', async (c) => {
    const action = checked(actionSchema, await c.req.json());
    const { room, member } = scoped(c);
    consume('write:' + member.hash, 150);
    return c.json(room.action(action, member));
  });

  boards.post('/:id/edit', async (c) => {
    const edit = checked(editInput, await c.req.json());
    const { room, member } = scoped(c);
    consume('write:' + member.hash, 150);
    room.storage.transaction((tx) => room.target(tx, edit.cardId, edit.base, edit.content));
    return c.json({ ok: true });
  });

  boards.post('/:id/reply', async (c) => {
    const id = checked(z.object({ messageId: operationId }), await c.req.json()).messageId;
    const { room, member } = scoped(c);
    consume('reply:' + member.hash, 15);
    return c.json(await room.turn(id, member));
  });

  boards.get('/:id/events', (c) => {
    const { room, member } = scoped(c);
    c.header('X-Accel-Buffering', 'no');
    return streamSSE(c, async (stream) => {
      let dirty = true;
      let wake: (() => void) | undefined;
      const listener = () => { dirty = true; wake?.(); };
      const heartbeat = setInterval(listener, 15000);
      room.listeners.add(listener);
      stream.onAbort(listener);
      try {
        while (!stream.aborted && !stream.closed) {
          if (!dirty) await new Promise<void>((resolve) => { wake = resolve; });
          wake = undefined;
          dirty = false;
          if (stream.aborted || stream.closed) return;
          try { room.member(member.hash); }
          catch {
            await stream.writeSSE({ event: 'revoked', data: '{}' });
            return;
          }
          await stream.writeSSE({ event: 'board', data: '{}' });
        }
      } finally {
        clearInterval(heartbeat);
        room.listeners.delete(listener);
      }
    });
  });

  app.route('/api/boards', boards);
}

function socketCookie(cookie: string | undefined) {
  return cookie?.split(';').map((item) => item.trim()).find((item) => item.startsWith(SECRET + '='))?.slice(SECRET.length + 1);
}

export function attachBoardSync(server: Server) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });
  server.on('upgrade', (request, socket, head) => {
    let room: Room;
    let member: Member;
    let id: string;
    try {
      verifyOrigin(request.headers.origin, request.headers.host);
      const url = new URL(request.url ?? '/', 'http://localhost');
      const found = /^\/api\/boards\/([0-9a-f-]+)\/sync$/.exec(url.pathname);
      if (!found) throw new BoardError(404, 'This board is unavailable.');
      const key = fromCookie(socketCookie(request.headers.cookie));
      consume('socket:' + key, 80);
      room = getRoom(found[1]!);
      member = room.member(key);
      const sessionId = url.searchParams.get('sessionId');
      if (!sessionId || !/^[A-Za-z0-9_-]{1,100}$/.test(sessionId)) throw new BoardError(400, 'Invalid session.');
      if (room.peers.size >= 35 || [...room.peers.values()].filter((item) => item === key).length >= 8) {
        throw new BoardError(429, 'The board has reached its session limit.');
      }
      id = member.hash.slice(0, 24) + '-' + sessionId;
    } catch {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    const identity = who(member);
    room.storage.transaction((tx) => {
      const userId = createUserId(identity.id);
      if (!tx.get(userId)) tx.set(userId, UserRecordType.create({ id: userId, name: identity.name, color: '#818cf8' }));
    });
    sockets.handleUpgrade(request, socket, head, (connection) => {
      room.peers.set(connection, member.hash);
      connection.on('close', () => { room.peers.delete(connection); room.touched = Date.now(); });
      room.socketRoom.handleSocketConnect({ sessionId: id, socket: connection, meta: member });
    });
  });
}
