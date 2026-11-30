import { randomBytes } from 'node:crypto';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import { BoardError } from '@jarwiz/shared';
import { openaiKeyText } from './chatgptModel.js';

const lifetime = 8 * 60 * 60;
const sessionId = /^[A-Za-z0-9_-]{43}$/;
const apiKey = z.string().trim().min(12).max(512).regex(/^sk-[A-Za-z0-9_-]+$/)
  .refine((key) => !key.startsWith('sk-ant-'));
export interface OpenAIKeySession {
  key: string;
  origin: string;
  until: number;
  connection: AbortController;
}
const sessions = new Map<string, OpenAIKeySession>();

function forget(id: string) {
  const session = sessions.get(id);
  sessions.delete(id);
  session?.connection.abort(new BoardError(403, 'Connect an OpenAI API key to continue.'));
}

const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [id, session] of sessions) if (session.until <= now) forget(id);
}, 60_000);
cleanup.unref();

function cookie(c: Context) {
  const host = c.req.header('host');
  if (!host) return;
  const origins = (process.env.JARWIZ_ORIGIN ?? '').split(',').map((value) => value.trim()).filter(Boolean);
  for (const origin of origins) {
    try {
      const url = new URL(origin);
      if (url.protocol === 'https:' && url.origin === origin && url.host === host) {
        return { name: '__Host-jz_openai_key', secure: true, path: '/', origin };
      }
    } catch { /* Only exact, configured HTTPS origins can hold a hosted session. */ }
  }
  if (/^(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]+)?$/.test(host) &&
      (!origins.length || origins.includes('http://' + host))) {
    return { name: 'jz_openai_key', secure: false, path: '/api', origin: 'http://' + host };
  }
}

export function openaiKeySession(c: Context): OpenAIKeySession | undefined {
  const scope = cookie(c);
  if (!scope) return;
  const id = getCookie(c, scope.name);
  if (!id || !sessionId.test(id)) return;
  const session = sessions.get(id);
  if (!session || session.origin !== scope.origin) return;
  if (session.until <= Date.now()) { forget(id); return; }
  return session;
}

export function openaiKeyStatus(c: Context) {
  if (cookie(c)) return { connected: Boolean(openaiKeySession(c)) };
}

export async function connectOpenAIKey(c: Context) {
  const scope = cookie(c);
  if (!scope) throw new BoardError(404, 'OpenAI API key connections are unavailable on this address.');
  if (c.req.header('origin') !== scope.origin) throw new BoardError(403, 'Use the same address to connect your OpenAI API key.');
  const input = z.object({ apiKey }).safeParse(await c.req.json());
  if (!input.success) throw new BoardError(400, 'Enter a valid OpenAI API key.');
  const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(20_000)]);
  try {
    const reply = await openaiKeyText(input.data.apiKey, {
      system: 'Reply with OK.', user: 'Check connection.', role: 'manager', signal, maxTokens: 256,
    });
    if (!reply.trim()) throw new BoardError(502, 'OpenAI returned an empty response during the key check.');
    signal.throwIfAborted();
  } catch (error) {
    if (error instanceof BoardError) throw error;
    throw new BoardError(503, 'The OpenAI key check could not finish. Try again.');
  }
  const previous = getCookie(c, scope.name);
  const id = randomBytes(32).toString('base64url');
  sessions.set(id, {
    key: input.data.apiKey, origin: scope.origin, until: Date.now() + lifetime * 1000, connection: new AbortController(),
  });
  if (previous && sessions.get(previous)?.origin === scope.origin) forget(previous);
  setCookie(c, scope.name, id, {
    httpOnly: true, sameSite: 'Strict', secure: scope.secure, path: scope.path, maxAge: lifetime,
  });
  return c.json({ connected: true });
}

export function disconnectOpenAIKey(c: Context) {
  const scope = cookie(c);
  if (!scope) throw new BoardError(404, 'This OpenAI API key connection is unavailable.');
  if (c.req.header('origin') !== scope.origin) throw new BoardError(403, 'Use the same address to disconnect your OpenAI API key.');
  const id = getCookie(c, scope.name);
  if (id && sessions.get(id)?.origin === scope.origin) forget(id);
  deleteCookie(c, scope.name, { httpOnly: true, sameSite: 'Strict', secure: scope.secure, path: scope.path });
  return c.json({ connected: false });
}
