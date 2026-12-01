import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runIdeation } from '../apps/server/src/ideationAgent.ts';
import { ideationManagerPrompt } from '../apps/server/src/managerPrompt.ts';
import { prototypeDocument } from '../apps/server/src/ideaAssets.ts';

const author = { id: 'maya', name: 'Maya', kind: 'human' };
const variant = (name, text, revision) => ({ id: 'shape:' + name, familyId: 'shape:' + name, title: name, type: 'doc-card',
  revision, content: { title: name, text, revision } });
const target = variant('Concept', 'Keep the $24 price.\n\nA stub.\n\nPreserve this footer.', 4);
const requirement = variant('Requirements', 'The flow must show appointments within 48 hours.', 2);
const stale = variant('Rejected', 'Offer appointments in 90 days.', 7);
const board = { name: 'Repair concept', chosen: [target, requirement], history: [], decisions: [],
  get: (id) => [target, requirement, stale].find((entry) => entry.id === id), asset: () => undefined };
const request = { author, promptId: 'fixture', mode: 'ask', request: 'Can this idea work?' };
const apiKey = { provider: 'openai', key: 'fixture-key' };
const message = (text, annotations = []) => ({ type: 'message', role: 'assistant', id: 'msg_fixture',
  content: [{ type: 'output_text', text, annotations }] });
const call = (name, args, n = 1) => ({ type: 'function_call', id: 'fc_' + n, call_id: 'call_' + n, name, arguments: JSON.stringify(args) });

function responses(t, replies) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.match(String(url), /^https:\/\/api\.openai\.com\/v1\/responses$/);
    const body = JSON.parse(options.body);
    calls.push(body);
    const next = replies[calls.length - 1];
    assert.ok(next, 'The SDK made another call');
    const output = typeof next === 'function' ? next(body) : next;
    return Response.json({ id: 'resp_' + calls.length, model: body.model, created_at: 0, status: 'completed', output,
      usage: { input_tokens: 50, output_tokens: 20, total_tokens: 70 } });
  });
  return calls;
}

async function run(input, events = []) {
  return runIdeation({ ...request, ...input }, board, apiKey, AbortSignal.timeout(3000), (event) => events.push(event));
}

test('ideation Manager answers a narrow question without invoking a specialist or mutating the board', async (t) => {
  const calls = responses(t, [[message('42')]]);
  const events = [];
  const result = await run({ request: 'What is 17 plus 25? Say just the number.' }, events);
  assert.equal(result.text, '42');
  assert.deepEqual(result.effects, []);
  assert.equal(calls.length, 1);
  assert.ok(JSON.stringify(calls[0]).includes(JSON.stringify(ideationManagerPrompt).slice(1, -1)));
  assert.ok(!events.some(({ kind }) => kind === 'assigned'));
});

test('Writing refines just the selection, uses the other chosen work, and leaves a decision for a human', async (t) => {
  const calls = responses(t, [
    [call('refine', { assignment: 'Develop the selected sentence.' }), call('decision', { question: 'Whom should we serve first?', why: 'It affects the visual flow.', options: [
      { label: 'Homeowners', description: 'Guided first use', preview: null }, { label: 'Managers', description: 'Fast repeat booking', preview: null },
    ] }, 2)],
    (body) => {
      assert.match(JSON.stringify(body), /show appointments within 48 hours/);
      assert.doesNotMatch(JSON.stringify(body), /in 90 days/);
      return [message(JSON.stringify({ title: 'Concept', text: 'Let people choose an appointment within 48 hours.' }))];
    },
    [message('I prepared the change and an audience decision.')],
  ]);
  const events = [];
  const result = await run({ mode: 'expand', request: 'Expand the selected sentence.', selection: 'A stub.', target }, events);
  assert.equal(calls.length, 3);
  assert.equal(result.effects.find(({ type }) => type === 'edit').draft.content.text,
    'Keep the $24 price.\n\nLet people choose an appointment within 48 hours.\n\nPreserve this footer.');
  const decision = result.effects.find(({ type }) => type === 'decision');
  assert.equal(decision.input.options.length, 2);
  assert.equal(decision.input.answer, undefined);
  assert.ok(events.some(({ actor, kind }) => actor === 'writing' && kind === 'completed'));
  assert.ok(result.sources.some(({ cardId, revision }) => cardId === requirement.id && revision === 2));
});

test('Research requires a provider search and retains provider citations, without editing the decision', async (t) => {
  const url = 'https://example.com/fixture-research';
  const calls = responses(t, [
    [call('research', { assignment: 'Check published evidence for both audiences.' })],
    (body) => {
      assert.ok(body.tools.some(({ type }) => type === 'web_search'));
      return [{ type: 'web_search_call', id: 'ws_fixture', status: 'completed', action: { type: 'search', queries: ['repair study'] } },
        message('One study provides limited indicative evidence.', [{ type: 'url_citation', start_index: 0, end_index: 31, title: 'Fixture study', url }])];
    },
    [message('The research brief includes the evidence and its limits.')],
  ]);
  const result = await run({ mode: 'research', request: 'Research evidence for both audiences.', target });
  assert.equal(calls.length, 3);
  assert.equal(result.effects.length, 1);
  const [report] = result.effects;
  assert.equal(report.type, 'add');
  assert.equal(report.draft.content.research[0].url, url);
  assert.match(report.draft.content.text, /limited indicative evidence/);
  assert.ok(result.requestIds.length > 0);
});

test('A requested variation forks the selected revision and preserves its content', async (t) => {
  responses(t, [
    [call('variations', { assignment: 'Try a concise explanation', count: 1 })],
    [message(JSON.stringify({ title: 'A concise concept', label: 'Concise', text: 'Use $24 and appointments within 48 hours.' }))],
    [message('I prepared one alternative.')],
  ]);
  const result = await run({ mode: 'variation', request: 'Make a variation of this idea.', target });
  assert.equal(result.effects.length, 1);
  assert.equal(result.effects[0].type, 'variation');
  assert.equal(target.content.text, 'Keep the $24 price.\n\nA stub.\n\nPreserve this footer.');
  assert.ok(result.sources.some(({ cardId, revision }) => cardId === target.id && revision === 4));
});

test('Prototype output keeps supported local controls and removes active or external markup', () => {
  const result = prototypeDocument({ title: 'Preview', summary: 'A sample', html: '<section data-screen="home"><button data-go="next">Go</button><script>console.log(1)</script><a href="https://example.com">Example</a></section><section data-screen="next"><h2>Next</h2></section>', css: 'body{color:black}' }, () => undefined);
  assert.ok(result.includes('data-go="next"'));
  assert.ok(result.includes("form-action 'none'"));
  assert.ok(!result.includes('https://example.com'));
  assert.ok(!result.includes('console.log(1)'));
  assert.equal([...result.matchAll(/<script/g)].length, 1);
});

const liveKey = process.env.JARWIZ_PROMPT_EVAL_API_KEY?.trim();
test('live ideation Manager writes a scoped revision and returns research citations', { skip: !liveKey, timeout: 160_000 }, async () => {
  const credentials = { provider: 'openai', key: liveKey };
  const writing = await runIdeation({ ...request, mode: 'expand', target, selection: 'A stub.', request: 'Expand the selected sentence into a concise description of the booking experience. Keep the other lines unchanged.' },
    board, credentials, AbortSignal.timeout(65_000), () => {});
  const rewrite = writing.effects.find((effect) => effect.type === 'edit');
  assert.ok(rewrite, 'The Manager must produce a scoped revision.');
  assert.match(rewrite.draft.content.text, /^Keep the \$24 price\./);
  assert.match(rewrite.draft.content.text, /Preserve this footer\.$/);
  assert.ok(writing.requestIds.length > 0);
  const research = await runIdeation({ ...request, mode: 'research', target, request: 'Research published evidence about common home repair needs in the United States. Find inspectable sources and describe limits.' },
    board, credentials, AbortSignal.timeout(85_000), () => {});
  assert.ok(research.effects.some((effect) => effect.type === 'add' && effect.draft.content.research?.length), 'The research needs provider-cited evidence.');
  assert.ok(research.requestIds.length > 0);
});
