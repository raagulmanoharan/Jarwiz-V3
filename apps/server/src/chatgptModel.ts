import OpenAI from 'openai';
import { z } from 'zod';
import { BoardError, type Specialist } from '@jarwiz/shared';
import { chatgptAccessToken, chatgptResource, type ChatGPTSession } from './chatgptAuth.js';

export type ChatGPTRole = 'manager' | Specialist;
const preferredModels: Record<ChatGPTRole, string> = {
  manager: 'gpt-6.2-sol', builder: 'gpt-6.2-sol', research: 'gpt-6-luna', design: 'gpt-6.1-terra',
};
const catalog = z.object({
  models: z.array(z.object({ slug: z.string().min(1), visibility: z.string() })),
});

function providerError(code?: string | null, status?: number) {
  if (code === 'subscription_sharing_usage_limit_exceeded' || status === 429) {
    return new BoardError(429, 'ChatGPT plan usage is limited right now. Check Usage in ChatGPT settings.');
  }
  if (code === 'subscription_sharing_user_not_eligible' || status === 403) {
    return new BoardError(403, 'ChatGPT plan usage is unavailable for this account or workspace.');
  }
  if (code === 'subscription_sharing_invalid_user' || status === 401) {
    return new BoardError(403, 'Reconnect ChatGPT to continue with your plan.');
  }
  if (code === 'subscription_sharing_usage_unavailable' || status === 503) {
    return new BoardError(503, 'ChatGPT plan usage is temporarily unavailable. Try again shortly.');
  }
  return new BoardError(502, 'ChatGPT could not finish this response. Try again.');
}

async function availableModels(token: string, signal: AbortSignal) {
  const response = await fetch(chatgptResource + '/models', {
    headers: { Authorization: 'Bearer ' + token }, signal, redirect: 'error',
  });
  if (!response.ok) throw providerError(undefined, response.status);
  const models = catalog.parse(await response.json()).models.filter((model) => model.visibility === 'list');
  if (!models.length) throw new BoardError(503, 'This ChatGPT account has no available models.');
  return models.map((model) => model.slug);
}

interface ChatGPTTextOptions {
  system: string; user: string; role: ChatGPTRole; signal: AbortSignal;
}

export async function chatgptText(session: ChatGPTSession, { system, user, role, signal }: ChatGPTTextOptions) {
  const token = await chatgptAccessToken(session, signal);
  session.models ??= availableModels(token, signal).catch((error) => {
    session.models = undefined;
    throw error;
  });
  const models = await session.models;
  const preferred = process.env['JARWIZ_CHATGPT_' + role.toUpperCase() + '_MODEL'] || preferredModels[role];
  const model = models.includes(preferred) ? preferred : models[0]!;
  const client = new OpenAI({
    apiKey: token, baseURL: chatgptResource, organization: null, project: null, maxRetries: 0,
  });
  try {
    const stream = await client.responses.create({
      model, instructions: system, input: [{ role: 'user', content: user }], store: false, stream: true,
    }, { signal });
    let output = '';
    for await (const event of stream) {
      if (event.type === 'response.output_text.delta') {
        output += event.delta;
        if (output.length > 64_000) throw new BoardError(502, 'The ChatGPT reply exceeded the board’s size limit.');
      }
      if (event.type === 'response.completed') return output;
      if (event.type === 'response.failed') throw providerError(event.response.error?.code);
      if (event.type === 'error') throw providerError(event.code);
      if (event.type === 'response.incomplete') throw providerError();
    }
    throw providerError();
  } catch (error) {
    if (error instanceof OpenAI.APIError && !signal.aborted) throw providerError(error.code, error.status);
    throw error;
  }
}
