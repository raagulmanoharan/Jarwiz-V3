import { z } from 'zod';
import { selectionText } from './ideation.js';
import { CARD_BODY_LIMIT, TITLE_LIMIT, CARD_TYPES } from './leanCards.js';
import { teamActivitySchema, type ActiveTeamRun, type TeamEvent, type TeamRun } from './team.js';

export const CHAT_LIMIT = 4_000;
export const REQUEST_LIMIT = 2 * 1024 * 1024;
export const displayName = z.string().trim().min(1).max(50);
export const boardName = z.string().trim().min(1).max(80);
export const operationId = z.string().uuid();
export const shapeId = z.string().regex(/^shape:[A-Za-z0-9_-]{1,120}$/);
export const authorSchema = z.object({ id: z.string().max(100), name: displayName, kind: z.enum(['human', 'assistant']).optional() });
export type Author = z.infer<typeof authorSchema>;
export const assistant: Author = { id: 'jarwiz', name: 'Jarwiz', kind: 'assistant' };
const messageText = z.string().trim().min(1).max(CHAT_LIMIT);
const point = z.object({ x: z.number().min(-1e7).max(1e7), y: z.number().min(-1e7).max(1e7) });
export const reference = z.object({ cardId: shapeId, title: z.string().max(TITLE_LIMIT) });
export type CardReference = z.infer<typeof reference>;
const content = {
  title: z.string().max(TITLE_LIMIT),
  text: z.string().max(CARD_BODY_LIMIT),
  language: z.string().max(40).optional(),
};
export const cardBody = z.object(content);
export const cardBase = z.object({ ...content, revision: z.number().int().nonnegative() });
const proposalSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('add'), type: z.enum(CARD_TYPES), content: cardBody }),
  z.object({ action: z.literal('edit'), cardId: shapeId, base: cardBase, content: cardBody }),
]);
export const replySchema = z.object({ text: messageText, proposal: proposalSchema.nullish() });
export type Reply = z.infer<typeof replySchema>;
export type Proposal = z.infer<typeof proposalSchema>;
const newMessage = z.object({ id: operationId, author: authorSchema, text: messageText, at: z.string().max(40) });
const chatMessage = newMessage.extend({
  reference: reference.optional(), selection: selectionText.optional(), ask: z.boolean().optional(), replyTo: operationId.optional(),
  proposal: proposalSchema.optional(),
  applied: z.object({ cardId: shapeId, author: authorSchema, at: z.string().max(40) }).optional(),
  turnError: z.string().max(350).optional(),
  teamActivity: teamActivitySchema.optional(),
});
const thread = z.object({
  id: operationId, card: reference, notes: z.array(newMessage).max(2000), revision: z.number().int().positive(),
  closed: z.object({ author: authorSchema, at: z.string().max(40) }).nullable(),
  transitions: z.array(z.object({ closed: z.boolean(), author: authorSchema, at: z.string().max(40) })).max(2000),
});
export const conversationSchema = z.object({
  revision: z.number().int().nonnegative(),
  messages: z.array(chatMessage).max(4000),
  threads: z.array(thread).max(2000),
});
export type Conversation = z.infer<typeof conversationSchema>;
export type ChatMessage = z.infer<typeof chatMessage>;
export type Thread = z.infer<typeof thread>;
export const emptyConversation: Conversation = { revision: 0, messages: [], threads: [] };

export function recentTeamRuns(state: Conversation, active?: ActiveTeamRun): TeamRun[] {
  const runs: TeamRun[] = [];
  for (const message of state.messages) {
    if (!message.ask) continue;
    const running = active?.promptId === message.id;
    const events = running ? active.events : message.teamActivity;
    if (!events) continue;
    runs.push({
      promptId: message.id, events, request: message.text.slice(0, 160),
      at: events[0]?.at ?? message.at, status: running ? 'running' : message.turnError ? 'failed' : 'completed',
    });
  }
  return runs.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12);
}

const id = { id: operationId };
export const actionSchema = z.discriminatedUnion('type', [
  z.object({ ...id, type: z.literal('message'), text: messageText, ask: z.boolean(), cardId: shapeId.optional(), selection: selectionText.optional() }),
  z.object({ ...id, type: z.literal('thread'), text: messageText, cardId: shapeId }),
  z.object({ ...id, type: z.literal('note'), text: messageText, threadId: operationId }),
  z.object({ ...id, type: z.literal('resolve'), threadId: operationId, closed: z.boolean(), revision: z.number().int().positive() }),
  z.object({ ...id, type: z.literal('apply'), messageId: operationId, point }),
]);
export type ConversationAction = z.infer<typeof actionSchema>;

export class BoardError extends Error {
  constructor(readonly status: 400 | 403 | 404 | 409 | 413 | 429 | 502 | 503, message: string) {
    super(message);
  }
}

export interface ActionContext {
  author: Author;
  reference: (cardId: string) => CardReference;
  apply: (message: ChatMessage, point: { x: number; y: number }) => string;
}

export function changeConversation(previous: Conversation, action: ConversationAction, scope: ActionContext): Conversation {
  if (previous.messages.some((message) => message.id === action.id) ||
      previous.threads.some((item) => item.notes.some((note) => note.id === action.id))) return previous;
  const state = structuredClone(previous);
  const at = new Date().toISOString();
  const author = scope.author;
  const item = 'threadId' in action ? state.threads.find((entry) => entry.id === action.threadId) : undefined;
  switch (action.type) {
    case 'message':
      if (state.messages.length >= 3900) throw new BoardError(409, 'This board’s chat has reached its storage limit.');
      state.messages.push({
        id: action.id, author, at, text: action.text, ask: action.ask,
        reference: action.cardId ? scope.reference(action.cardId) : undefined, selection: action.cardId ? action.selection : undefined,
      });
      break;
    case 'thread':
      if (state.threads.length >= 2000) throw new BoardError(409, 'This board has reached its thread limit.');
      state.threads.push({
        id: action.id, card: scope.reference(action.cardId), revision: 1, closed: null, transitions: [],
        notes: [{ id: action.id, author, at, text: action.text }],
      });
      break;
    case 'note':
      if (!item) throw new BoardError(404, 'This thread is unavailable.');
      if (item.closed) throw new BoardError(409, 'Reopen this thread to reply.');
      if (item.notes.length >= 2000) throw new BoardError(409, 'This thread has reached its reply limit.');
      item.notes.push({ id: action.id, author, at, text: action.text });
      item.revision++;
      break;
    case 'resolve':
      if (!item) throw new BoardError(404, 'This thread is unavailable.');
      if (item.revision !== action.revision) throw new BoardError(409, 'This thread has changed. Review its latest state.');
      if (!!item.closed === action.closed) return previous;
      if (item.transitions.length >= 2000) throw new BoardError(409, 'This thread has reached its resolution history limit.');
      item.closed = action.closed ? { author, at } : null;
      item.transitions.push({ closed: action.closed, author, at });
      item.revision++;
      break;
    case 'apply': {
      const suggestion = state.messages.find((message) => message.id === action.messageId && message.author.kind === 'assistant');
      if (!suggestion?.proposal) throw new BoardError(404, 'This suggestion is unavailable.');
      if (suggestion.applied) return previous;
      suggestion.applied = { cardId: scope.apply(suggestion, action.point), author, at };
      break;
    }
  }
  state.revision++;
  return state;
}

export function finishTurn(previous: Conversation, promptId: string, reply: Reply | Error, id: string, activity?: TeamEvent[]): Conversation {
  const state = structuredClone(previous);
  const prompt = state.messages.find((entry) => entry.id === promptId && entry.ask);
  if (!prompt) throw new BoardError(404, 'This request is unavailable.');
  if (state.messages.some((entry) => entry.replyTo === promptId)) return previous;
  prompt.turnError = reply instanceof Error ? reply.message.slice(0, 350) : undefined;
  prompt.teamActivity = activity?.length ? activity : undefined;
  if (!(reply instanceof Error)) {
    state.messages.push({
      id, author: assistant, at: new Date().toISOString(), text: reply.text, replyTo: promptId,
      proposal: reply.proposal ?? undefined,
    });
  }
  state.revision++;
  return state;
}
