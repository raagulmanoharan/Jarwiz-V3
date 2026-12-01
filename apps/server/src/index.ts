import { existsSync } from 'node:fs';
import type { Server } from 'node:http';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { streamSSE } from 'hono/streaming';
import { BoardError, MAX_ASSET_BYTES, REQUEST_LIMIT } from '@jarwiz/shared';
import { boardReply, demoReplies, replyAvailable, replyInput, teamReplyError, teamTurnTimeout } from './boardReply.js';
import { chatgptRoutes, chatgptSession, chatgptStatus } from './chatgptAuth.js';
import { modelProvider, runWithRequestContext, sanitizeRequestKey } from './model.js';
import { connectOpenAIKey, disconnectOpenAIKey, openaiKeySession, openaiKeyStatus } from './openaiKey.js';
import { ideaCredentials } from './ideationAgent.js';
import { attachBoardSync, boardRoutes, consume, verifyOrigin } from './boards.js';

try { process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url))); }
catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
process.env.JARWIZ_ORIGIN ||= process.env.RENDER_EXTERNAL_URL || '';

const app = new Hono();
const uploadRoute = /^\/api\/boards\/[^/]+\/ideas\/reference$/;
app.use('/api/*', (c, next) => bodyLimit({ maxSize: uploadRoute.test(c.req.path) ? MAX_ASSET_BYTES + 32768 : REQUEST_LIMIT,
  onError: (ctx) => ctx.json({ error: 'This request is too large.' }, 413),
})(c, next));
app.use('/api/*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  if (c.req.method === 'POST') {
    verifyOrigin(c.req.header('origin'), c.req.header('host'));
    const contentType = c.req.header('content-type')?.split(';')[0];
    if (contentType !== (uploadRoute.test(c.req.path) ? 'multipart/form-data' : 'application/json')) throw new BoardError(400, 'Unsupported request format.');
  }
  const key = sanitizeRequestKey(c.req.header('x-anthropic-key'));
  const chatgpt = chatgptSession(c);
  const openai = openaiKeySession(c);
  return runWithRequestContext({ key, chatgpt, openai }, next);
});
app.onError((error, c) => {
  if (error instanceof BoardError) return c.json({ error: error.message }, error.status);
  if (error instanceof SyntaxError) return c.json({ error: 'Invalid JSON.' }, 400);
  console.error('[jarwiz/server] Request failed:', error.name);
  return c.json({ error: 'The board service could not finish. Try again.' }, 500);
});
app.get('/api/health', (c) => c.json({ ok: true }));
app.get('/api/capabilities', (c) => {
  const credentials = ideaCredentials();
  const provider = (credentials?.provider === 'demo' ? undefined : credentials?.provider) ?? modelProvider();
  return c.json({
    mode: provider ? 'api' : demoReplies() ? 'demo' : 'offline',
    live: Boolean(provider), provider, ideation: true, chatgpt: chatgptStatus(c, chatgptSession(c)), openai: openaiKeyStatus(c),
  });
});
chatgptRoutes(app);
app.post('/api/openai/connect', (c) => {
  consume('OpenAI key checks', 20);
  return connectOpenAIKey(c);
});
app.post('/api/openai/disconnect', disconnectOpenAIKey);
app.post('/api/board-reply', async (c) => {
  consume('local board replies', 40);
  if (!replyAvailable()) throw new BoardError(503, 'Jarwiz is unavailable. Board chat still works.');
  const parsed = replyInput.safeParse(await c.req.json());
  if (!parsed.success) throw new BoardError(400, 'This request is too long or incomplete.');
  const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(teamTurnTimeout)]);
  if (c.req.header('accept')?.includes('text/event-stream')) {
    c.header('X-Accel-Buffering', 'no');
    const response = streamSSE(c, async (stream) => {
      const connection = new AbortController();
      stream.onAbort(() => connection.abort());
      let writes = Promise.resolve();
      const write = (event: string, data: unknown) => {
        writes = writes.then(() => stream.writeSSE({ event, data: JSON.stringify(data) }));
      };
      try {
        const reply = await boardReply(parsed.data, AbortSignal.any([signal, connection.signal]), (event) => write('activity', event));
        write('reply', reply);
      } catch (error) {
        write('error', { error: error instanceof BoardError ? error.message : teamReplyError });
      }
      await writes;
    });
    response.headers.set('Cache-Control', 'no-store');
    return response;
  }
  try { return c.json(await boardReply(parsed.data, signal)); }
  catch (error) {
    if (error instanceof BoardError) throw error;
    throw new BoardError(502, teamReplyError);
  }
});

boardRoutes(app);
const webRoot = fileURLToPath(new URL('../../web/dist/', import.meta.url));
if (existsSync(webRoot)) app.get('*', serveStatic({ root: webRoot }));
app.notFound((c) => c.json({ error: 'Route unavailable.' }, 404));
const port = Number(process.env.PORT ?? 3001);
const server = serve({ fetch: app.fetch, port, hostname: process.env.HOST || 'localhost' }, (info) => {
  console.log('[jarwiz/server] listening on port ' + info.port);
});
attachBoardSync(server as Server);
