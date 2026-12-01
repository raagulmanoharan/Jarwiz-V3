import { randomUUID } from 'node:crypto';
import { BoardError, assistant, finishTurn, matchesContent, requestMode, type Author, type ChatMessage, type Conversation,
  type IdeationMode, type IdeationTask, type TeamEvent, type Variant } from '@jarwiz/shared';
import { ideationPromptVersion } from './managerPrompt.js';
import { ideaCredentials, providerFailure, runIdeation, type AgentOutcome, type Credentials, type IdeaRequest } from './ideationAgent.js';
import type { BoardIdeas, CanvasTransaction, Content } from './ideas.js';
import { broadcastDocument, updateDocument } from './ideaDocuments.js';
import { previewContent } from './ideaAssets.js';

interface Job { task: IdeationTask; input: IdeaRequest; member: string; requestScoped?: boolean; decisionRevision?: number }
interface TaskBoard {
  id: string;
  ideas: BoardIdeas;
  getName(): string;
  conversation(): Conversation;
  saveConversation(next: Conversation): void;
  checkAccess(member: string): void;
  notify(): void;
}

export class IdeationTasks {
  private readonly running = new Map<string, AbortController>();
  private readonly waiting = new Map<string, Credentials>();
  private recovered = false;
  constructor(readonly board: TaskBoard) {
    board.ideas.db.exec(`CREATE TABLE IF NOT EXISTS idea_tasks (id TEXT PRIMARY KEY, data TEXT NOT NULL);`);
  }

  private get ideas() { return this.board.ideas; }
  get active() { return this.running.size > 0 || this.waiting.size > 0; }
  private job(id: string) {
    const row = this.ideas.db.prepare('SELECT data FROM idea_tasks WHERE id = ?').get(id);
    return row && JSON.parse(String(row.data)) as Job;
  }
  private save(job: Job) {
    this.ideas.db.prepare('INSERT INTO idea_tasks VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(job.task.id, JSON.stringify(job));
  }
  private rows(limit: number) {
    return this.ideas.db.prepare('SELECT data FROM idea_tasks ORDER BY rowid DESC LIMIT ?').all(limit).map((row) => JSON.parse(String(row.data)) as Job);
  }
  saved(id: string) { return this.job(id)?.task; }
  view() { return this.rows(50).map(({ task }) => task); }

  recover() {
    if (this.recovered) return;
    this.recovered = true;
    for (const job of this.rows(100)) {
      if (job.task.status !== 'queued' && job.task.status !== 'running') continue;
      const type = job.task.provider;
      // Request-scoped keys live in memory. A fresh process can recover demo/server-key work.
      const configured = type === 'openai' ? process.env.OPENAI_API_KEY : type === 'anthropic' ? process.env.ANTHROPIC_API_KEY : undefined;
      const credentials = type === 'demo' ? ideaCredentials(type) : configured && job.requestScoped === false ? { provider: type, key: configured } : undefined;
      job.task.status = credentials ? 'queued' : 'waiting';
      job.task.error = credentials ? undefined : 'The service restarted. Reconnect your API key and resume this task.';
      this.save(job);
      if (credentials) this.waiting.set(job.task.id, credentials);
    }
    this.drain();
  }

  prepare(tx: CanvasTransaction, message: ChatMessage, member: string, input: {
    mode?: IdeationMode; liveOnly?: boolean; count?: number; decisionId?: string; decisionRevision?: number; point?: { x: number; y: number };
  }, credentials: Credentials | undefined, allowWaiting = false) {
    const previous = this.job(message.id);
    if (previous) return previous;
    if ((!credentials || (input.liveOnly && credentials.provider === 'demo')) && !allowWaiting) throw new BoardError(503, 'Connect an OpenAI API key to ask Jarwiz.');
    if (this.running.size + this.waiting.size >= 8) throw new BoardError(429, 'This board has eight active requests. Try again shortly.');
    const mode = input.mode ?? requestMode(message.text);
    let target = message.reference ? this.ideas.require(tx, message.reference.cardId) : undefined;
    if (!target && (mode === 'expand' || mode === 'variation' || mode === 'visual')) {
      const chosen = this.ideas.choices(tx);
      if (chosen.length === 1) target = chosen[0];
    }
    if (input.decisionId) this.ideas.decision(input.decisionId);
    const count = input.count ?? (mode === 'variation' ? /\b(?:three|3)\b/i.test(message.text) ? 3 : /\b(?:two|2)\b/i.test(message.text) ? 2 : undefined : undefined);
    if (mode === 'variation' && !target) throw new BoardError(400, 'Select a card before making variations.');
    const request = { promptId: message.id, author: message.author, mode, target, selection: message.selection, request: message.text,
      count, decisionId: input.decisionId, point: input.point };
    const job: Job = { input: request, member, requestScoped: !credentials || (credentials.provider !== 'demo' && !!credentials.requestScoped), decisionRevision: input.decisionRevision, task: { id: message.id, promptId: message.id,
      mode, request: message.text, requestedBy: message.author, provider: credentials?.provider ?? 'openai', at: new Date().toISOString(),
      status: credentials ? 'queued' : 'waiting', attempt: 0, events: [], decisionId: input.decisionId, promptVersion: ideationPromptVersion,
      error: credentials ? undefined : 'Connect your OpenAI API key and resume this task.' } };
    this.save(job);
    return job;
  }

  submit(message: ChatMessage, member: string, input: Parameters<IdeationTasks['prepare']>[3]) {
    const previous = this.job(message.id);
    if (previous) return previous.task;
    const credentials = ideaCredentials();
    const job = this.ideas.transaction((tx) => this.prepare(tx, message, member, input, credentials));
    this.schedule(job.task.id, credentials);
    return job.task;
  }

  schedule(id: string, credentials?: Credentials) {
    if (credentials && !this.running.has(id)) this.waiting.set(id, credentials);
    this.board.notify();
    this.drain();
  }

  control(id: string, member: string, action: 'cancel' | 'resume') {
    const job = this.job(id);
    if (!job || job.member !== member) throw new BoardError(404, 'This request is unavailable.');
    if (action === 'cancel') {
      if (['completed', 'failed', 'canceled'].includes(job.task.status)) return job.task;
      job.task.status = 'canceled';
      job.task.error = 'Canceled by the requester.';
      this.save(job);
      this.waiting.delete(id);
      this.running.get(id)?.abort();
      this.board.notify();
      return job.task;
    }
    if (['completed', 'queued', 'running'].includes(job.task.status)) return job.task;
    if (this.running.has(id)) throw new BoardError(409, 'Wait for the previous attempt to stop.');
    const credentials = ideaCredentials(job.task.provider) ?? (job.task.provider === 'demo' ? ideaCredentials() : undefined);
    if (!credentials) throw new BoardError(503, 'Reconnect the API provider used for this task, then resume it.');
    job.task = { ...job.task, status: 'queued', error: undefined, events: [], provider: credentials.provider };
    job.requestScoped = credentials.provider !== 'demo' && Boolean(credentials.requestScoped);
    this.save(job);
    this.schedule(id, credentials);
    return job.task;
  }

  private drain() {
    for (const [id, credentials] of this.waiting) {
      if (this.running.size >= 2) return;
      this.waiting.delete(id);
      const job = this.job(id);
      if (!job || job.task.status !== 'queued') continue;
      const controller = new AbortController();
      this.running.set(id, controller);
      void this.execute(job, credentials, controller).catch(() => {
        console.error('[jarwiz/tasks] Could not persist task state');
      }).finally(() => {
        this.running.delete(id);
        this.board.notify();
        this.drain();
      });
    }
  }

  private async execute(job: Job, credentials: Credentials, controller: AbortController) {
    const { input, task, member } = job;
    const keySignal = credentials.provider === 'demo' ? undefined : credentials.signal;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180_000), ...(keySignal ? [keySignal] : [])]);
    const events = (event: TeamEvent) => {
      if (signal.aborted || task.status !== 'running') return;
      task.events = [...task.events.slice(-31), event];
      this.save(job);
      this.board.notify();
    };
    try {
      this.board.checkAccess(member);
      task.status = 'running'; task.attempt++;
      this.save(job);
      this.board.notify();
      if (credentials.provider === 'demo') await new Promise((resolve) => setTimeout(resolve, 180));
      signal.throwIfAborted();
      const outcome = await runIdeation(input, {
        name: this.board.getName(), chosen: this.ideas.transaction((tx) => this.ideas.choices(tx)),
        preserve: (variant) => this.ideas.preserve(variant),
        get: (id) => this.ideas.transaction((tx) => this.ideas.read(tx, id)), asset: (id) => this.ideas.asset(id),
        history: this.board.conversation().messages.slice(-12).map((entry) => ({ author: entry.author.name, text: entry.text })),
        decisions: this.ideas.settledContext(),
      }, credentials, signal, events);
      signal.throwIfAborted();
      this.board.checkAccess(member);
      this.publish(job, outcome);
    } catch (error) {
      const current = this.job(task.id);
      if (!current || current.task.status === 'canceled') return;
      task.status = keySignal?.aborted ? 'waiting' : 'failed';
      task.error = keySignal?.aborted ? 'Reconnect your OpenAI API key and resume this task.' :
        signal.aborted ? 'The task timed out. Retry it from the board.' : providerFailure(error);
      task.events = [...task.events.slice(-31), { actor: 'manager', kind: 'failed', detail: task.error.slice(0, 240), at: new Date().toISOString() }];
      this.save(job);
    }
  }

  private publish(job: Job, outcome: AgentOutcome) {
    const { input, task } = job;
    const touched: string[] = [];
    this.ideas.transaction((tx) => {
      const current = this.job(task.id);
      if (current?.task.status !== 'running' || current.task.attempt !== task.attempt) return;
      this.board.checkAccess(job.member);
      const target = input.target ? this.ideas.require(tx, input.target.id) : undefined;
      if (input.decisionId && job.decisionRevision !== undefined && this.ideas.decision(input.decisionId).revision !== job.decisionRevision) {
        throw new BoardError(409, 'The decision changed during this follow-up. Its newer answer takes precedence.');
      }
      const cards: Variant[] = [];
      let conflict = false;
      for (const effect of outcome.effects) {
        if (effect.type === 'decision') continue;
        const draft = effect.draft;
        let content: Content = { ...draft.content, sources: outcome.sources };
        if (draft.prototype) {
          const allowed = new Set(outcome.sources.flatMap(({ cardId, revision }) =>
            this.ideas.restoreRevision(tx, cardId, revision)?.assets?.map(({ id }) => id) ?? []));
          content = { ...content, ...previewContent(draft.prototype, (html) => this.ideas.bundle(html), (id) => allowed.has(id) ? this.ideas.asset(id) : undefined) };
        }
        if (draft.image) content.assets = [this.ideas.putAsset(draft.image.name, 'image/png', draft.image.bytes)];
        if (effect.type === 'add') {
          cards.push(this.ideas.add(tx, effect.kind, content, assistant, target?.familyId, input.point));
        } else if (target && input.target) {
          const stale = !matchesContent(target.content, input.target.content);
          if (effect.type === 'variation' || stale) {
            cards.push(this.ideas.fork(tx, input.target, content, stale && effect.type === 'edit' ? 'Review concurrent change' : draft.label ?? 'Variation', assistant));
            conflict ||= stale && effect.type === 'edit';
            continue;
          }
          updateDocument(this.ideas, tx, target.id, content.text);
          cards.push(this.ideas.edit(tx, target.id, target.content, content, assistant, true));
          touched.push(target.id);
        }
      }
      for (const effect of outcome.effects) if (effect.type === 'decision') {
        const scope = target ?? cards[0];
        this.ideas.addDecision(task.promptId, effect.input, scope && { cardId: scope.id, title: scope.title });
      }
      if (input.decisionId && input.mode === 'research') {
        const decision = this.ideas.decision(input.decisionId);
        this.ideas.saveDecision({ ...decision, evidence: [...(decision.evidence ?? []), ...cards.map(({ id, title }) => ({ cardId: id, title }))] });
      }
      const editedSource = (source: AgentOutcome['sources'][number]) => !touched.includes(source.cardId) &&
        this.ideas.read(tx, source.cardId)?.revision !== source.revision;
      const comment = conflict ? '\n\nThe card changed while I worked. I saved my version as a variation for review.' :
        outcome.sources.some(editedSource) ? '\n\nSome board material changed during this task. See the source revisions used.' : '';
      const text = (outcome.text + comment).slice(0, 4000);
      const activity = [...task.events, { actor: 'manager', kind: 'completed', detail: cards.length || outcome.effects.length ? 'Saved the board update.' : 'Replied in chat.', at: new Date().toISOString() } as const];
      const conversation = finishTurn(this.board.conversation(), task.promptId, { text }, randomUUID(), activity.slice(-16));
      this.board.saveConversation(conversation);
      job.task = { ...task, status: 'completed', error: undefined, events: activity.slice(-32), model: outcome.model,
        usage: outcome.usage, requestIds: outcome.requestIds, sources: outcome.sources, results: cards.map(({ id, title }) => ({ cardId: id, title })) };
      this.save(job);
    });
    for (const id of touched) broadcastDocument(this.ideas, this.board.id, id);
    this.board.notify();
  }
}
