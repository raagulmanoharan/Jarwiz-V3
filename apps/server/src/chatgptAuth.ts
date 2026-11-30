import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Context, Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';
import { BoardError } from '@jarwiz/shared';

const issuer = 'https://auth.openai.com';
export const chatgptResource = 'https://api.openai.com/v1';
const jwks = createRemoteJWKSet(new URL('/.well-known/jwks.json', issuer));
const registration = 'dynamic_agent_client';
const statePath = '/api/chatgpt';
const callbackPath = statePath + '/callback';
const stateAge = 10 * 60;
const hostedSessionAge = 8 * 60 * 60;
const scope = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const random = () => randomBytes(32).toString('base64url');
const handle = /^[A-Za-z0-9_-]{43}$/;
const client = z.string().regex(/^[A-Za-z0-9_-]{1,256}$/).refine((value) => value !== registration);
const reconnect = 'Reconnect ChatGPT to continue with your plan.';

const tokens = z.object({
  access: z.string().min(1),
  refresh: z.string().min(1).optional(),
  id: z.string().min(1),
  scopes: z.array(z.string()),
  expiresAt: z.number().positive(),
});
const profileSchema = z.object({
  clientId: client, subject: z.string().min(1).max(256),
  name: z.string().max(100).optional(), tokens: tokens.optional(), needsConsent: z.boolean().optional(),
  origin: z.string().optional(), sessionUntil: z.number().optional(),
});
type Profile = z.infer<typeof profileSchema>;
type HostedClient = { id: string; authorization?: string };
type SignIn = { origin: string; hosted?: HostedClient };
export interface ChatGPTSession { id: string; profile: Profile; signIn: SignIn; models?: Promise<string[]> }
export interface ChatGPTStatus { connected: boolean; account?: string }

function formComponent(value: string) {
  return new URLSearchParams({ value }).toString().slice('value='.length);
}

function configuration(c: Context): SignIn | undefined {
  const origin = process.env.JARWIZ_CHATGPT_ORIGIN?.trim() || process.env.RENDER_EXTERNAL_URL?.trim();
  if (!origin) return;
  try {
    const url = new URL(origin);
    if (url.origin !== origin || url.host !== c.req.header('host')) return;
    if (url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port && process.env.HOST === '127.0.0.1') {
      return { origin };
    }
    if (url.protocol !== 'https:') return;
    const id = client.safeParse(process.env.JARWIZ_CHATGPT_CLIENT_ID?.trim());
    const method = process.env.JARWIZ_CHATGPT_TOKEN_AUTH_METHOD?.trim();
    if (!id.success) return;
    if (method === 'none') return { origin, hosted: { id: id.data } };
    const secret = process.env.JARWIZ_CHATGPT_CLIENT_SECRET;
    if (method === 'client_secret_basic' && secret?.trim()) {
      const basic = formComponent(id.data) + ':' + formComponent(secret);
      return { origin, hosted: { id: id.data, authorization: 'Basic ' + Buffer.from(basic).toString('base64') } };
    }
  } catch { /* An invalid origin leaves this integration disabled. */ }
}

function cookies(signIn: SignIn) {
  return signIn.hosted
    ? { session: '__Host-jz_chatgpt_session', state: '__Host-jz_chatgpt_state', sessionPath: '/', statePath: '/', secure: true }
    : { session: 'jz_chatgpt_session', state: 'jz_chatgpt_state', sessionPath: '/api', statePath, secure: false };
}

function validProfile(profile: Profile, signIn: SignIn) {
  if (signIn.hosted) {
    return profile.origin === signIn.origin && profile.clientId === signIn.hosted.id &&
      (profile.sessionUntil ?? 0) > Date.now();
  }
  return !profile.origin || profile.origin.startsWith('http://127.0.0.1:');
}

function directory() {
  const path = resolve(process.env.JARWIZ_CHATGPT_DIR || '.jarwiz-chatgpt');
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const info = lstatSync(path);
  if (!info.isDirectory() || (process.getuid && (info.uid !== process.getuid() || (info.mode & 0o077) !== 0))) {
    throw new Error('The ChatGPT credential directory needs owner-only access.');
  }
  return path;
}

function profilePath(id: string) {
  return join(directory(), createHash('sha256').update(id).digest('hex') + '.json');
}

function readProfile(id: string) {
  try { return profileSchema.parse(JSON.parse(readFileSync(profilePath(id), 'utf8'))); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
}

function saveProfile(id: string, profile: Profile) {
  const path = profilePath(id);
  const temp = path + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temp, JSON.stringify(profile), { mode: 0o600, flag: 'wx' });
    renameSync(temp, path);
  } finally { rmSync(temp, { force: true }); }
}

function hostId() {
  const file = join(directory(), 'host-id');
  try { writeFileSync(file, 'urn:uuid:' + randomUUID(), { mode: 0o600, flag: 'wx' }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  return readFileSync(file, 'utf8').trim();
}

export function chatgptSession(c: Context): ChatGPTSession | undefined {
  const signIn = configuration(c);
  if (!signIn) return;
  const id = getCookie(c, cookies(signIn).session);
  if (!id || !handle.test(id)) return;
  try {
    const profile = readProfile(id);
    if (profile && validProfile(profile, signIn)) return { id, profile, signIn };
  } catch { /* A damaged local credential record cannot authorize requests. */ }
}

export function chatgptStatus(c: Context, session?: ChatGPTSession): ChatGPTStatus | undefined {
  if (!configuration(c)) return;
  return { connected: hasChatGPTSession(session), account: session?.profile.name };
}

export function hasChatGPTSession(session?: ChatGPTSession): session is ChatGPTSession {
  const saved = session?.profile.tokens;
  return Boolean(saved && (saved.refresh || saved.expiresAt > Date.now()));
}

type Attempt = {
  nonce: string; verifier: string; redirect: string; next: string; until: number; used: boolean;
  prior?: ChatGPTSession; hostedClientId?: string;
};
const pending = new Map<string, Attempt>();
const updates = new Map<string, Promise<unknown>>();

async function serialize<T>(id: string, action: () => T | Promise<T>) {
  const next = (updates.get(id) ?? Promise.resolve()).catch(() => {}).then(action);
  updates.set(id, next);
  try { return await next; }
  finally { if (updates.get(id) === next) updates.delete(id); }
}

const tokenResponse = z.object({
  access_token: z.string().min(1).optional(), refresh_token: z.string().min(1).optional(),
  id_token: z.string().min(1).optional(), token_type: z.string().regex(/^bearer$/i).optional(),
  expires_in: z.number().positive().optional(), scope: z.string().optional(),
});
const terminalRefresh = new Set([
  'invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired',
  'refresh_token_invalidated', 'refresh_token_reused',
]);

function tokenHeaders(hosted?: HostedClient) {
  const headers = new Headers({ Accept: 'application/json' });
  if (hosted?.authorization) headers.set('Authorization', hosted.authorization);
  return headers;
}

async function tokenGrant(fields: Record<string, string>, signal: AbortSignal, hosted?: HostedClient) {
  const response = await fetch(issuer + '/api/accounts/oauth/token', {
    method: 'POST', body: new URLSearchParams({ ...fields, resource: chatgptResource }), redirect: 'error',
    headers: tokenHeaders(hosted),
    signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
  });
  const value: unknown = await response.json();
  if (!response.ok) {
    const error = z.object({ error: z.string() }).safeParse(value);
    return { error: error.success ? error.data.error : 'unavailable' } as const;
  }
  return { grant: tokenResponse.parse(value) } as const;
}

function grantedTokens(grant: z.infer<typeof tokenResponse>, id: string, previous?: z.infer<typeof tokens>) {
  const scopes = grant.scope?.split(/\s+/) ?? previous?.scopes ?? [];
  if (!scopes.includes('chatgpt.tokens.use.direct') || !scopes.includes('resource.invoke')) return;
  if (!grant.access_token || !grant.token_type || !grant.expires_in) {
    throw new BoardError(502, 'ChatGPT returned an incomplete plan connection.');
  }
  return {
    access: grant.access_token, refresh: grant.refresh_token ?? previous?.refresh,
    id, scopes, expiresAt: Date.now() + grant.expires_in * 1000,
  };
}

export async function chatgptAccessToken({ id, signIn }: ChatGPTSession, signal: AbortSignal): Promise<string> {
  return serialize(id, async () => {
    signal.throwIfAborted();
    const profile = readProfile(id);
    const saved = profile?.tokens;
    if (!profile || !saved || !validProfile(profile, signIn)) throw new BoardError(403, reconnect);
    if (saved.expiresAt > Date.now() + 30_000) return saved.access;
    if (!saved.refresh) {
      if (saved.expiresAt > Date.now()) return saved.access;
      saveProfile(id, { ...profile, tokens: undefined });
      throw new BoardError(403, reconnect);
    }
    const result = await tokenGrant({
      grant_type: 'refresh_token', client_id: profile.clientId, refresh_token: saved.refresh,
    }, AbortSignal.timeout(12_000), signIn.hosted);
    if (result.grant) {
      const renewed = grantedTokens(result.grant, saved.id, saved);
      saveProfile(id, { ...profile, tokens: renewed, needsConsent: !renewed });
      if (renewed) return renewed.access;
      throw new BoardError(403, reconnect);
    }
    if (terminalRefresh.has(result.error)) {
      saveProfile(id, { ...profile, tokens: undefined });
      throw new BoardError(403, reconnect);
    }
    if (saved.expiresAt > Date.now()) return saved.access;
    throw new BoardError(503, 'ChatGPT could not renew this session. Try again shortly.');
  });
}

async function revoke(profile: Profile, hosted?: HostedClient) {
  if (!profile.tokens?.refresh) return true;
  for (const timeout of [2500, 4000]) {
    try {
      const response = await fetch(issuer + '/api/accounts/oauth/revoke', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeout),
        headers: tokenHeaders(hosted),
        body: new URLSearchParams({
          token: profile.tokens.refresh, token_type_hint: 'refresh_token', client_id: profile.clientId,
        }),
      });
      if (response.ok) return true;
      if (response.status < 500) break;
    } catch { /* Retry a transient failure once. */ }
  }
  return false;
}

function returnPath(path: string, origin: string) {
  const next = new URL('/', origin);
  try {
    const requested = new URL(path, origin);
    if (requested.origin === origin && requested.pathname === '/') {
      for (const name of ['board', 'thread']) {
        const value = requested.searchParams.get(name);
        if (value) next.searchParams.set(name, value.slice(0, 120));
      }
    }
  } catch { /* The local board is the default destination. */ }
  return next.pathname + next.search;
}

function finish(c: Context, path: string, status?: 'denied' | 'error' | 'plan') {
  const next = new URL(path, 'http://127.0.0.1');
  if (status) next.searchParams.set('chatgpt', status);
  return c.redirect(next.pathname + next.search, 303);
}

export function chatgptRoutes(app: Hono) {
  app.post(statePath + '/connect', async (c) => {
    const signIn = configuration(c);
    if (!signIn) throw new BoardError(404, 'ChatGPT sign-in is unavailable on this Jarwiz address.');
    const { origin, hosted } = signIn;
    const jar = cookies(signIn);
    const input = z.object({ returnTo: z.string().max(2048).default('/'), newAccount: z.boolean().optional() })
      .safeParse(await c.req.json());
    if (!input.success) throw new BoardError(400, 'This sign-in request is incomplete.');
    const now = Date.now();
    for (const [state, attempt] of pending) if (attempt.until <= now) pending.delete(state);
    const previous = getCookie(c, jar.state);
    if (previous) pending.delete(previous);
    if (pending.size >= (hosted ? 256 : 30)) throw new BoardError(429, 'Too many sign-in attempts. Try again shortly.');
    const state = random();
    const session = chatgptSession(c);
    const prior = input.data.newAccount ? undefined : session;
    const attempt = {
      nonce: random(), verifier: random(), redirect: origin + callbackPath,
      next: returnPath(input.data.returnTo, origin), until: now + stateAge * 1000, used: false, prior, hostedClientId: hosted?.id,
    };
    const url = new URL('/api/accounts/authorize', issuer);
    url.search = new URLSearchParams({
      client_id: hosted?.id ?? prior?.profile.clientId ?? registration,
      response_type: 'code', redirect_uri: attempt.redirect, scope, resource: chatgptResource,
      state, nonce: attempt.nonce, code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(attempt.verifier).digest('base64url'),
    }).toString();
    if (!hosted) {
      url.searchParams.set('ext_agent_host_id', hostId());
      if (!prior) url.searchParams.set('agent_name_hint', 'Jarwiz');
    }
    if (prior?.profile.needsConsent) url.searchParams.set('prompt', 'consent');
    pending.set(state, attempt);
    setCookie(c, jar.state, state, { httpOnly: true, sameSite: 'Lax', secure: jar.secure, path: jar.statePath, maxAge: stateAge });
    return c.json({ url: url.href });
  });

  app.get(callbackPath, async (c) => {
    c.header('Referrer-Policy', 'no-referrer');
    const signIn = configuration(c);
    if (!signIn) throw new BoardError(404, 'This ChatGPT callback is unavailable.');
    const { origin, hosted } = signIn;
    const jar = cookies(signIn);
    const query = new URL(c.req.url).searchParams;
    const state = getCookie(c, jar.state);
    const attempt = state && query.getAll('state').length === 1 && query.get('state') === state ? pending.get(state) : undefined;
    if (!state || !attempt || attempt.used || attempt.until <= Date.now() ||
        attempt.redirect !== origin + callbackPath || attempt.hostedClientId !== hosted?.id) return finish(c, '/', 'error');
    attempt.used = true;
    deleteCookie(c, jar.state, { path: jar.statePath, secure: jar.secure });
    try {
      if (query.has('error')) return finish(c, attempt.next, query.get('error') === 'access_denied' ? 'denied' : 'error');
      const code = query.get('code');
      const issued = query.get('client_id');
      const expected = attempt.prior?.profile;
      const expectedClient = hosted?.id ?? expected?.clientId;
      const clientId = client.parse(issued ?? expectedClient);
      if (!code || code.length > 4096 || query.getAll('code').length !== 1 || query.getAll('client_id').length > 1 ||
          (expectedClient && expectedClient !== clientId)) return finish(c, attempt.next, 'error');
      const { grant } = await tokenGrant({
        grant_type: 'authorization_code', client_id: clientId, code,
        code_verifier: attempt.verifier, redirect_uri: attempt.redirect,
      }, c.req.raw.signal, hosted);
      if (!grant?.id_token) return finish(c, attempt.next, 'error');
      const { payload } = await jwtVerify(grant.id_token, jwks, {
        issuer, audience: clientId, algorithms: ['RS256'], requiredClaims: ['sub', 'exp', 'iat', 'nonce'],
      });
      if (payload.nonce !== attempt.nonce || (expected && payload.sub !== expected.subject) ||
          (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== clientId)) return finish(c, attempt.next, 'error');
      const name = [payload.name, payload.email].find((value) => typeof value === 'string' && value.trim()) as string | undefined;
      const id = random();
      const grantTokens = grantedTokens(grant, grant.id_token);
      const prior = chatgptSession(c);
      if (!grantTokens && hasChatGPTSession(prior)) return finish(c, attempt.next, 'plan');
      const profile = profileSchema.parse({
        clientId, subject: payload.sub, name: name?.trim().slice(0, 100), tokens: grantTokens, needsConsent: !grantTokens,
        origin, sessionUntil: hosted ? Date.now() + hostedSessionAge * 1000 : undefined,
      });
      const replace = () => {
        if (pending.get(state) !== attempt || attempt.until <= Date.now()) throw new Error('Sign-in expired.');
        const old = prior ? readProfile(prior.id) : undefined;
        saveProfile(id, profile);
        try { if (prior) rmSync(profilePath(prior.id), { force: true }); }
        catch (error) { rmSync(profilePath(id), { force: true }); throw error; }
        return old;
      };
      const old = prior ? await serialize(prior.id, replace) : replace();
      setCookie(c, jar.session, id, {
        httpOnly: true, sameSite: 'Lax', secure: jar.secure, path: jar.sessionPath, maxAge: hosted ? hostedSessionAge : 365 * 86400,
      });
      if (old && (old.clientId !== clientId || old.subject !== profile.subject)) void revoke(old, hosted);
      return finish(c, attempt.next, grantTokens ? undefined : 'plan');
    } catch { return finish(c, attempt.next, 'error'); }
    finally { pending.delete(state); }
  });

  app.post(statePath + '/disconnect', async (c) => {
    const signIn = configuration(c);
    if (!signIn) throw new BoardError(404, 'This ChatGPT connection is unavailable.');
    const jar = cookies(signIn);
    const state = getCookie(c, jar.state);
    if (state) pending.delete(state);
    deleteCookie(c, jar.state, { path: jar.statePath, secure: jar.secure });
    const session = chatgptSession(c);
    if (signIn.hosted) deleteCookie(c, jar.session, { path: jar.sessionPath, secure: jar.secure });
    if (!session) return c.json({ revoked: true });
    const revoked = await serialize(session.id, async () => {
      const profile = readProfile(session.id);
      if (!profile) return true;
      if (signIn.hosted) rmSync(profilePath(session.id), { force: true });
      else saveProfile(session.id, { ...profile, tokens: undefined });
      return revoke(profile, signIn.hosted);
    });
    return c.json({ revoked });
  });
}
