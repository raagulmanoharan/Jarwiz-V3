import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Hono } from 'hono';
import { BoardError } from '@jarwiz/shared';
import { boardReply } from '../apps/server/src/boardReply.ts';
import { modelProvider, runWithRequestContext } from '../apps/server/src/model.ts';
import { connectOpenAIKey, disconnectOpenAIKey, openaiKeySession, openaiKeyStatus } from '../apps/server/src/openaiKey.ts';

const origin = 'https://jarwiz.example';
const otherOrigin = 'https://other.jarwiz.example';
const key = 'sk-proj-jarwiz-test-key';

function fixture(t) {
  const settings = { JARWIZ_ORIGIN: [origin, otherOrigin].join(','), JARWIZ_CHAT_DEMO: '1', ANTHROPIC_API_KEY: '',
    JARWIZ_OPENAI_MANAGER_MODEL: 'gpt-6-luna', JARWIZ_OPENAI_BUILDER_MODEL: 'fixture-builder',
    JARWIZ_OPENAI_RESEARCH_MODEL: 'fixture-research', JARWIZ_OPENAI_DESIGN_MODEL: 'fixture-design' };
  for (const [name, value] of Object.entries(settings)) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => { if (previous === undefined) delete process.env[name]; else process.env[name] = previous; });
  }
  const app = new Hono();
  app.onError((error, c) => {
    if (error instanceof BoardError) return c.json({ error: error.message }, error.status);
    throw error;
  });
  app.use('/api/*', (c, next) => runWithRequestContext({ openai: openaiKeySession(c) }, next));
  app.get('/api/capabilities', (c) => c.json({ provider: modelProvider(), openai: openaiKeyStatus(c) }));
  app.post('/api/openai/connect', connectOpenAIKey);
  app.post('/api/openai/disconnect', disconnectOpenAIKey);
  app.post('/api/board-reply', async (c) => c.json(await boardReply(await c.req.json(), AbortSignal.timeout(5000))));
  return (path, { base = origin, source = base, cookie, body } = {}) => app.request(base + path, {
    headers: { Host: new URL(base).host, Origin: source, 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
    method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function responseStream(delta) {
  const events = [{ type: 'response.output_text.delta', delta }, { type: 'response.completed', response: {} }];
  return new Response(events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join(''), {
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

test('a hosted OpenAI key session runs the Manager and specialists and stays private to its browser', async (t) => {
  const request = fixture(t);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const request = new Request(url, options);
    assert.equal(request.url, 'https://api.openai.com/v1/responses');
    assert.equal(request.headers.get('Authorization'), 'Bearer ' + key);
    const body = await request.json();
    assert.equal(body.store, false);
    assert.equal(body.stream, true);
    assert.ok(body.max_output_tokens > 0);
    const input = body.input[0].content;
    calls.push(body);
    if (input === 'Check connection.') return responseStream('OK');
    const context = JSON.parse(input);
    if (context.task) return responseStream(JSON.stringify({ summary: 'Reviewed the request.', work: 'Use one confirmation.' }));
    if (context.results) {
      assert.equal(context.results.length, 3);
      return responseStream(JSON.stringify({ text: 'Use one confirmation when sharing.', change: null }));
    }
    return responseStream(JSON.stringify({ tasks: ['builder', 'research', 'design'].map((agent) => ({ agent, task: 'Review sharing.' })) }));
  });
  const connect = await request('/api/openai/connect', { body: { apiKey: key } });
  assert.equal(connect.status, 200);
  assert.deepEqual(await connect.json(), { connected: true });
  const setCookie = connect.headers.get('Set-Cookie') ?? '';
  assert.match(setCookie, /^__Host-jz_openai_key=[A-Za-z0-9_-]{43};/);
  for (const attribute of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=Strict']) assert.ok(setCookie.split('; ').includes(attribute));
  const [cookie] = setCookie.split(';');
  const anonymous = { openai: { connected: false } };
  assert.deepEqual(await (await request('/api/capabilities')).json(), anonymous);
  assert.deepEqual(await (await request('/api/capabilities', { base: otherOrigin, cookie })).json(), anonymous);
  assert.deepEqual(await (await request('/api/capabilities', { cookie })).json(), { openai: { connected: true }, provider: 'openai' });
  const turn = await request('/api/board-reply', { cookie, body: { text: 'Have the team review our sharing flow.', history: [] } });
  assert.deepEqual(await turn.json(), { text: 'Use one confirmation when sharing.', proposal: null });
  assert.deepEqual(calls.map((call) => call.model).sort(), ['fixture-builder', 'fixture-design', 'fixture-research', 'gpt-6-luna', 'gpt-6-luna', 'gpt-6-luna']);
  assert.deepEqual(calls[0].reasoning, { effort: 'none' });
  assert.match(calls[1].instructions, /You are Jarwiz, the Agent Manager/);
  for (const agent of ['Builder', 'Research', 'Design']) assert.ok(calls.some((call) => call.instructions.startsWith('You are ' + agent)));
  assert.equal((await request('/api/openai/disconnect', { cookie, source: otherOrigin, body: {} })).status, 403);
  assert.deepEqual(await (await request('/api/openai/disconnect', { cookie, body: {} })).json(), { connected: false });
  assert.deepEqual(await (await request('/api/capabilities', { cookie })).json(), anonymous);
  const demo = await request('/api/board-reply', { cookie, body: { text: 'Review sharing.', history: [] } });
  assert.match((await demo.json()).text, /^Demo response\./);
  assert.equal(calls.length, 6);
});

test('OpenAI key verification rejects invalid keys and quota errors without returning credentials', async (t) => {
  const request = fixture(t);
  let failure = { code: 'invalid_api_key', status: 401 };
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    error: { code: failure.code, message: 'Rejected ' + key },
  }, { status: failure.status }));
  assert.equal((await request('/api/openai/connect', { body: { apiKey: 'invalid' } })).status, 400);
  assert.equal(fetch.mock.callCount(), 0);
  for (const [code, providerStatus, appStatus, message] of [
    ['invalid_api_key', 401, 403, /rejected this API key/],
    ['insufficient_quota', 429, 429, /out of quota/],
    ['model_not_found', 404, 403, /cannot use the configured model/],
  ]) {
    failure = { code, status: providerStatus };
    const response = await request('/api/openai/connect', { body: { apiKey: key } });
    assert.equal(response.status, appStatus);
    assert.equal(response.headers.has('Set-Cookie'), false);
    const { error } = await response.json();
    assert.match(error, message);
    assert.equal(error.includes(key), false);
  }
});
