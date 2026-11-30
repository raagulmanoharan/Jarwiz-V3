import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { actionSchema, changeConversation, emptyConversation, finishTurn } from '@jarwiz/shared';

const author = { id: 'maya', name: 'Maya' };
const cardId = 'shape:one';
const reference = (cardId) => ({ cardId, title: 'Project notes' });
const scope = { author, reference, apply: () => cardId };
const action = (type, data = {}) => actionSchema.parse({ id: randomUUID(), type, ...data });

test('saved chat and replies are idempotent and preserve stable card references', () => {
  const msg = action('message', { cardId, text: 'Start here.', ask: true });
  const initial = changeConversation(emptyConversation, msg, scope);
  assert.equal(initial.messages[0].reference.cardId, cardId);
  assert.equal(changeConversation(initial, msg, scope), initial);
  const next = finishTurn(initial, msg.id, { text: 'A suggestion' }, randomUUID());
  assert.equal(next.messages[1].replyTo, msg.id);
  assert.equal(finishTurn(next, msg.id, { text: 'Duplicate' }, randomUUID()), next);
});

test('a suggestion is applied at most once and only after review', () => {
  const message = action('message', { text: 'Make a draft.', ask: true });
  const initial = changeConversation(emptyConversation, message, scope);
  const id = randomUUID();
  const suggestion = finishTurn(initial, message.id, {
    text: 'Draft', proposal: { action: 'add', type: 'doc-card', content: { title: 'Draft', text: 'A draft' } },
  }, id);
  assert.equal(suggestion.messages[1].applied, undefined);
  const apply = () => changeConversation(suggestion, action('apply', { messageId: id, point: { x: 1, y: 2 } }), scope);
  const next = apply();
  assert.equal(next.messages[1].applied.cardId, cardId);
  assert.equal(
    changeConversation(next, action('apply', { messageId: id, point: { x: 1, y: 2 } }), { ...scope, apply() { assert.fail('duplicate apply'); } }),
    next,
  );
});

test('a stale resolve conflicts without deleting replies and resolution is reversible', () => {
  const start = action('thread', { cardId, text: 'Is this done?' });
  const initial = changeConversation(emptyConversation, start, scope);
  const reply = action('note', { threadId: start.id, text: 'Yes.' });
  const replied = changeConversation(initial, reply, scope);
  const resolve = ({ revision, closed }) => action('resolve', { threadId: start.id, revision, closed });
  assert.throws(() => changeConversation(replied, resolve({ revision: 1, closed: true }), scope), { status: 409 });
  const closed = changeConversation(replied, resolve({ revision: 2, closed: true }), scope);
  assert.equal(closed.threads[0].closed.author.id, author.id);
  assert.equal(closed.threads[0].notes.length, 2);
  const reopened = changeConversation(closed, resolve({ revision: 3, closed: false }), scope);
  assert.equal(reopened.threads[0].transitions.length, 2);
  assert.equal(reopened.threads[0].closed, null);
});
