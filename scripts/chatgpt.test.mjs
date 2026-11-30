import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Hono } from 'hono';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { BoardError } from '@jarwiz/shared';
import { boardReply } from '../apps/server/src/boardReply.ts';
import { chatgptRoutes, chatgptSession, chatgptStatus } from '../apps/server/src/chatgptAuth.ts';
import { modelProvider, runWithRequestContext } from '../apps/server/src/model.ts';

const origin = 'http://127.0.0.1:3001';
const clientId = 'oaiapp_jarwiz_fixture';
const issuer = 'https://auth.openai.com';
const planScopes = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const fixtureKeys = generateKeyPair('RS256', { extractable: true });

async function testApp(t, settings = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'jarwiz-chatgpt-test-'));
  const env = {
    HOST: '127.0.0.1', JARWIZ_CHATGPT_ORIGIN: origin, JARWIZ_CHATGPT_DIR: directory,
    ANTHROPIC_API_KEY: '', JARWIZ_CHAT_DEMO: '1',
    JARWIZ_CHATGPT_MANAGER_MODEL: 'fixture-manager', JARWIZ_CHATGPT_BUILDER_MODEL: 'fixture-builder',
    JARWIZ_CHATGPT_RESEARCH_MODEL: 'fixture-research', JARWIZ_CHATGPT_DESIGN_MODEL: 'fixture-design',
    RENDER_EXTERNAL_URL: '', JARWIZ_CHATGPT_CLIENT_ID: '', JARWIZ_CHATGPT_CLIENT_SECRET: '',
    JARWIZ_CHATGPT_TOKEN_AUTH_METHOD: '', ...settings,
  };
  const base = env.JARWIZ_CHATGPT_ORIGIN || env.RENDER_EXTERNAL_URL;
  const previous = Object.keys(env).map((name) => [name, process.env[name]]);
  Object.assign(process.env, env);
  t.after(async () => {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(directory, { recursive: true, force: true });
  });
  const app = new Hono();
  app.onError((error, c) => {
    if (error instanceof BoardError) return c.json({ error: error.message }, error.status);
    throw error;
  });
  app.use('/api/*', (c, next) => runWithRequestContext({ chatgpt: chatgptSession(c) }, next));
  chatgptRoutes(app);
  app.get('/api/capabilities', (c) => c.json({ provider: modelProvider(), chatgpt: chatgptStatus(c, chatgptSession(c)) }));
  app.post('/api/test-turn', async (c) => c.json(await boardReply(
    { text: 'Use the team to draft a handler.', history: [] }, AbortSignal.timeout(5000),
  )));
  async function request(path, { body, cookie, host = new URL(base).host } = {}) {
    return app.request(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Host: host, ...(cookie ? { Cookie: cookie } : {}),
        ...(body === undefined ? {} : { Origin: base, 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  return { request, directory };
}

function cookieNamed(response, name) {
  const header = response.headers.getSetCookie().find((value) => value.startsWith(name + '='));
  assert.ok(header, 'Expected cookie ' + name);
  assert.match(header, /HttpOnly/i);
  assert.match(header, /SameSite=Lax/i);
  return header.split(';')[0];
}

test('ChatGPT OAuth connects a browser, renews its plan token once, and uses Responses for the team', async (t) => {
  const { request, directory } = await testApp(t);
  const initial = await request('/api/chatgpt/connect', { body: { returnTo: '/?board=demo&thread=one' } });
  assert.equal(initial.status, 200);
  const authorize = new URL((await initial.json()).url);
  const stateCookie = cookieNamed(initial, 'jz_chatgpt_state');
  assert.equal(authorize.origin, issuer);
  assert.equal(authorize.searchParams.get('client_id'), 'dynamic_agent_client');
  assert.equal(authorize.searchParams.get('agent_name_hint'), 'Jarwiz');
  assert.match(authorize.searchParams.get('ext_agent_host_id'), /^urn:uuid:/);
  assert.equal(authorize.searchParams.get('redirect_uri'), origin + '/api/chatgpt/callback');
  assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(authorize.searchParams.get('scope'), planScopes);
  const { publicKey, privateKey } = await fixtureKeys;
  const verificationKey = { ...await exportJWK(publicKey), kid: 'jarwiz-test', alg: 'RS256', use: 'sig' };
  const issueToken = async (nonce) => new SignJWT({ name: 'Maya from the fixture', nonce })
    .setProtectedHeader({ alg: 'RS256', kid: 'jarwiz-test' }).setSubject('fixture-subject').setIssuer(issuer)
    .setAudience(clientId).setIssuedAt().setExpirationTime('10m').sign(privateKey);
  let exchanges = 0;
  let refreshes = 0;
  let revocations = 0;
  const models = [];
  let invalidNonce = false;
  let currentAttempt = authorize;
  let consentedScopes = planScopes;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const req = new Request(url, init);
    const path = new URL(req.url);
    if (path.href === issuer + '/.well-known/jwks.json') return Response.json({ keys: [verificationKey] });
    if (path.href === issuer + '/api/accounts/oauth/token') {
      const form = new URLSearchParams(await req.text());
      assert.equal(form.get('client_id'), clientId);
      assert.equal(form.get('resource'), 'https://api.openai.com/v1');
      if (form.get('grant_type') === 'refresh_token') {
        refreshes++;
        assert.equal(form.get('refresh_token'), 'fixture-refresh-1');
        assert.equal(form.has('scope'), false);
        return Response.json({ access_token: 'fixture-live-2', refresh_token: 'fixture-refresh-2',
          token_type: 'Bearer', expires_in: 3600, scope: planScopes });
      }
      exchanges++;
      assert.equal(form.get('grant_type'), 'authorization_code');
      assert.equal(form.get('redirect_uri'), origin + '/api/chatgpt/callback');
      if (!invalidNonce) {
        const challenge = createHash('sha256').update(form.get('code_verifier')).digest('base64url');
        assert.equal(challenge, currentAttempt.searchParams.get('code_challenge'));
      }
      const id_token = await issueToken(invalidNonce ? 'wrong-nonce' : currentAttempt.searchParams.get('nonce'));
      if (consentedScopes !== planScopes) return Response.json({ id_token, scope: consentedScopes });
      return Response.json({ access_token: 'fixture-live-1', refresh_token: 'fixture-refresh-1', id_token,
        token_type: 'Bearer', expires_in: 1, scope: consentedScopes });
    }
    if (path.href === issuer + '/api/accounts/oauth/revoke') {
      revocations++;
      const form = new URLSearchParams(await req.text());
      assert.equal(form.get('client_id'), clientId);
      assert.equal(form.get('token'), 'fixture-refresh-2');
      assert.equal(form.get('token_type_hint'), 'refresh_token');
      return new Response('', { status: 200 });
    }
    assert.equal(req.headers.get('Authorization'), 'Bearer fixture-live-2');
    if (path.href === 'https://api.openai.com/v1/models') return Response.json({
      models: ['manager', 'builder', 'research', 'design'].map((role) => ({ slug: 'fixture-' + role, visibility: 'list' })),
    });
    assert.equal(path.href, 'https://api.openai.com/v1/responses');
    const body = await req.json();
    assert.equal(body.store, false);
    assert.equal(body.stream, true);
    assert.equal('max_output_tokens' in body, false);
    models.push(body.model);
    const input = JSON.parse(body.input[0].content);
    let value = { tasks: ['builder', 'research', 'design'].map((agent) => ({ agent, task: 'Draft a handoff.' })) };
    if (input.task) value = { summary: 'Prepared handoff.', work: 'Check the attached card.' };
    if (input.results) value = { text: 'A live reply from the fixture.', change: null };
    const data = [
      { type: 'response.output_text.delta', delta: JSON.stringify(value) },
      { type: 'response.completed', response: {} },
    ].map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join('');
    return new Response(data, { headers: { 'Content-Type': 'text/event-stream' } });
  });
  const callback = new URLSearchParams({ code: 'fixture-code', state: authorize.searchParams.get('state'), client_id: clientId });
  const mismatched = await request('/api/chatgpt/callback?' + callback, { cookie: 'jz_chatgpt_state=mismatch' });
  assert.equal(mismatched.headers.get('Location'), '/?chatgpt=error');
  assert.equal(exchanges, 0);
  const signedIn = await request('/api/chatgpt/callback?' + callback, { cookie: stateCookie });
  assert.equal(signedIn.headers.get('Location'), '/?board=demo&thread=one');
  const session = cookieNamed(signedIn, 'jz_chatgpt_session');
  const replay = await request('/api/chatgpt/callback?' + callback, { cookie: stateCookie });
  assert.equal(replay.headers.get('Location'), '/?chatgpt=error');
  assert.equal(exchanges, 1);
  if (process.platform !== 'win32') {
    const files = await readdir(directory);
    assert.equal(files.length, 2);
    for (const file of files) assert.equal((await stat(join(directory, file))).mode & 0o777, 0o600);
  }
  const privateStatus = await (await request('/api/capabilities', { cookie: session })).json();
  assert.deepEqual(privateStatus, { provider: 'chatgpt', chatgpt: { connected: true, account: 'Maya from the fixture' } });
  assert.deepEqual(await (await request('/api/capabilities')).json(), { chatgpt: { connected: false } });
  const replies = await Promise.all([1, 2].map(() => request('/api/test-turn', { body: {}, cookie: session })));
  for (const response of replies) assert.equal((await response.json()).text, 'A live reply from the fixture.');
  assert.equal(refreshes, 1);
  for (const role of ['manager', 'builder', 'research', 'design']) assert.ok(models.includes('fixture-' + role));
  const disconnected = await request('/api/chatgpt/disconnect', { cookie: session, body: {} });
  assert.deepEqual(await disconnected.json(), { revoked: true });
  assert.equal(revocations, 1);
  assert.equal((await (await request('/api/capabilities', { cookie: session })).json()).chatgpt.connected, false);
  const again = await request('/api/chatgpt/connect', { cookie: session, body: {} });
  const returning = new URL((await again.json()).url);
  assert.equal(returning.searchParams.get('client_id'), clientId);
  assert.equal(returning.searchParams.get('ext_agent_host_id'), authorize.searchParams.get('ext_agent_host_id'));
  invalidNonce = true;
  const invalid = await request('/api/chatgpt/callback?' + new URLSearchParams({
    code: 'fixture-code', state: returning.searchParams.get('state'),
  }), { cookie: cookieNamed(again, 'jz_chatgpt_state') + '; ' + session });
  assert.equal(invalid.headers.get('Location'), '/?chatgpt=error');
  assert.equal(invalid.headers.getSetCookie().some((value) => value.startsWith('jz_chatgpt_session=')), false);
  invalidNonce = false;
  consentedScopes = 'openid profile email';
  const noPlan = await request('/api/chatgpt/connect', { cookie: session, body: {} });
  currentAttempt = new URL((await noPlan.json()).url);
  const identityOnly = await request('/api/chatgpt/callback?' + new URLSearchParams({
    code: 'fixture-code', state: currentAttempt.searchParams.get('state'),
  }), { cookie: cookieNamed(noPlan, 'jz_chatgpt_state') + '; ' + session });
  assert.equal(identityOnly.headers.get('Location'), '/?chatgpt=plan');
  const separate = cookieNamed(identityOnly, 'jz_chatgpt_session');
  assert.deepEqual(await (await request('/api/capabilities', { cookie: separate })).json(), {
    chatgpt: { connected: false, account: 'Maya from the fixture' },
  });
  const askConsent = await request('/api/chatgpt/connect', { cookie: separate, body: {} });
  const consentUrl = new URL((await askConsent.json()).url);
  assert.equal(consentUrl.searchParams.get('client_id'), clientId);
  assert.equal(consentUrl.searchParams.get('prompt'), 'consent');
  assert.equal(consentUrl.searchParams.get('scope'), planScopes);
});

test('Open-source sign-in stays on loopback and stops when consent is canceled', async (t) => {
  const { request } = await testApp(t);
  assert.equal((await request('/api/chatgpt/connect', { body: {}, host: 'jarwiz.example' })).status, 404);
  process.env.HOST = '0.0.0.0';
  assert.equal((await request('/api/chatgpt/connect', { body: {} })).status, 404);
  process.env.HOST = '127.0.0.1';
  const connection = await request('/api/chatgpt/connect', { body: { returnTo: 'https://example.com/' } });
  const authorize = new URL((await connection.json()).url);
  const state = authorize.searchParams.get('state');
  let calls = 0;
  t.mock.method(globalThis, 'fetch', () => { calls++; throw new Error('Consent cancellation must not exchange a code'); });
  const canceled = await request('/api/chatgpt/callback?' + new URLSearchParams({ state, error: 'access_denied' }), {
    cookie: cookieNamed(connection, 'jz_chatgpt_state'),
  });
  assert.equal(canceled.headers.get('Location'), '/?chatgpt=denied');
  assert.equal(calls, 0);
});

test('Render uses the registered HTTPS client and grants inference only to the signed-in browser', async (t) => {
  const renderOrigin = 'https://jarwiz-lean-preview.onrender.com';
  const { request } = await testApp(t, {
    HOST: '0.0.0.0', JARWIZ_CHATGPT_ORIGIN: '', RENDER_EXTERNAL_URL: renderOrigin,
    JARWIZ_CHATGPT_CLIENT_ID: clientId, JARWIZ_CHATGPT_TOKEN_AUTH_METHOD: 'client_secret_basic',
  });
  assert.deepEqual(await (await request('/api/capabilities')).json(), {});
  assert.equal((await request('/api/chatgpt/connect', { body: {} })).status, 404);
  process.env.JARWIZ_CHATGPT_CLIENT_SECRET = 'fixture:client+secret';
  assert.equal((await request('/api/chatgpt/connect', { host: 'other.example', body: {} })).status, 404);
  const start = await request('/api/chatgpt/connect', { body: { returnTo: '/?board=launch' } });
  const authorize = new URL((await start.json()).url);
  const state = cookieNamed(start, '__Host-jz_chatgpt_state');
  const header = start.headers.getSetCookie()[0];
  assert.match(header, /; Secure/);
  assert.match(header, /; Path=\/(?:;|$)/);
  assert.equal(authorize.searchParams.get('client_id'), clientId);
  assert.equal(authorize.searchParams.get('redirect_uri'), renderOrigin + '/api/chatgpt/callback');
  assert.equal(authorize.searchParams.get('scope'), planScopes);
  assert.equal(authorize.searchParams.has('ext_agent_host_id'), false);
  assert.equal(authorize.searchParams.has('client_secret'), false);
  const { publicKey, privateKey } = await fixtureKeys;
  const key = { ...await exportJWK(publicKey), kid: 'jarwiz-test', alg: 'RS256', use: 'sig' };
  const idToken = await new SignJWT({ nonce: authorize.searchParams.get('nonce'), name: 'Render fixture' })
    .setSubject('render-fixture').setIssuer(issuer).setAudience(clientId).setIssuedAt().setExpirationTime('10m')
    .setProtectedHeader({ alg: 'RS256', kid: 'jarwiz-test' }).sign(privateKey);
  const basic = 'Basic ' + Buffer.from(clientId + ':fixture%3Aclient%2Bsecret').toString('base64');
  let exchanges = 0;
  let refreshes = 0;
  let revocations = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const req = new Request(url, init);
    if (req.url === issuer + '/.well-known/jwks.json') return Response.json({ keys: [key] });
    if (req.url === issuer + '/api/accounts/oauth/token') {
      const form = new URLSearchParams(await req.text());
      assert.equal(req.headers.get('authorization'), basic);
      assert.equal(form.has('client_secret'), false);
      assert.equal(form.get('client_id'), clientId);
      assert.equal(form.get('resource'), 'https://api.openai.com/v1');
      if (form.get('grant_type') === 'refresh_token') {
        refreshes++;
        assert.equal(form.get('refresh_token'), 'render-refresh');
        return Response.json({ access_token: 'render-fresh', refresh_token: 'render-renewed',
          token_type: 'Bearer', expires_in: 3600, scope: planScopes });
      }
      exchanges++;
      assert.equal(form.get('grant_type'), 'authorization_code');
      assert.equal(form.get('redirect_uri'), renderOrigin + '/api/chatgpt/callback');
      const challenge = createHash('sha256').update(form.get('code_verifier')).digest('base64url');
      assert.equal(challenge, authorize.searchParams.get('code_challenge'));
      return Response.json({ id_token: idToken, access_token: 'render-initial', refresh_token: 'render-refresh',
        token_type: 'Bearer', expires_in: 1, scope: planScopes });
    }
    if (req.url === issuer + '/api/accounts/oauth/revoke') {
      revocations++;
      assert.equal(req.headers.get('authorization'), basic);
      assert.equal(new URLSearchParams(await req.text()).get('token'), 'render-renewed');
      return new Response('');
    }
    assert.equal(req.headers.get('authorization'), 'Bearer render-fresh');
    if (req.url === 'https://api.openai.com/v1/models') return Response.json({
      models: [{ slug: 'fixture-manager', visibility: 'list' }],
    });
    assert.equal(req.url, 'https://api.openai.com/v1/responses');
    const { input, stream, store } = await req.json();
    assert.equal(stream, true);
    assert.equal(store, false);
    const context = JSON.parse(input[0].content);
    const value = context.results ? { text: 'Hosted plan reply from the fixture.', change: null } : { tasks: [] };
    const data = [
      { type: 'response.output_text.delta', delta: JSON.stringify(value) },
      { type: 'response.completed', response: {} },
    ].map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join('');
    return new Response(data, { headers: { 'Content-Type': 'text/event-stream' } });
  });
  const callback = new URLSearchParams({ state: authorize.searchParams.get('state'), code: 'render-code' });
  const connected = await request('/api/chatgpt/callback?' + callback, { cookie: state });
  assert.equal(connected.headers.get('Location'), '/?board=launch');
  const session = cookieNamed(connected, '__Host-jz_chatgpt_session');
  const sessionHeader = connected.headers.getSetCookie().find((value) => value.startsWith(session));
  assert.match(sessionHeader, /; Secure/);
  assert.match(sessionHeader, /; Path=\/(?:;|$)/);
  assert.equal(exchanges, 1);
  assert.equal((await (await request('/api/capabilities', { cookie: session })).json()).provider, 'chatgpt');
  assert.equal((await (await request('/api/capabilities')).json()).provider, undefined);
  const reply = await request('/api/test-turn', { body: {}, cookie: session });
  assert.equal((await reply.json()).text, 'Hosted plan reply from the fixture.');
  assert.equal(refreshes, 1);
  const signedOut = await request('/api/chatgpt/disconnect', { body: {}, cookie: session });
  assert.equal((await signedOut.json()).revoked, true);
  assert.equal(revocations, 1);
  assert.ok(signedOut.headers.getSetCookie().some((value) =>
    value.startsWith('__Host-jz_chatgpt_session=') && /Max-Age=0/.test(value)));
  assert.equal((await (await request('/api/capabilities', { cookie: session })).json()).provider, undefined);
});
