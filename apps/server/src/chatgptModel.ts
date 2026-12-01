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

function planError(code?: string | null, status?: number) {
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
  if (!response.ok) throw planError(undefined, response.status);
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
  return responseText(token, { system, user, model, signal }, planError);
}

function keyError(code?: string | null, status?: number) {
  if (code === 'invalid_api_key' || status === 401) {
    return new BoardError(403, 'OpenAI rejected this API key. Check it or connect a new key.');
  }
  if (code === 'insufficient_quota') {
    return new BoardError(429, 'This OpenAI API project is out of quota. Check API billing and usage.');
  }
  if (code === 'rate_limit_exceeded' || status === 429) {
    return new BoardError(429, 'OpenAI is rate limiting this API project. Try again shortly.');
  }
  if (code === 'model_not_found' || status === 403 || status === 404) {
    return new BoardError(403, 'This OpenAI API key cannot use the configured model. Check the project and key permissions.');
  }
  return new BoardError(502, 'OpenAI could not finish this response. Try again.');
}

export function apiOpenAIModel(role: ChatGPTRole | 'writing') {
  return process.env['JARWIZ_OPENAI_' + role.toUpperCase() + '_MODEL'] || 'gpt-6-luna';
}

export async function openaiKeyText(key: string, { system, user, role, signal, maxTokens }: ChatGPTTextOptions & { maxTokens: number }) {
  const model = apiOpenAIModel(role);
  return responseText(key, { system, user, model, signal, maxTokens }, keyError);
}

async function responseText(
  token: string,
  { system, user, model, signal, maxTokens }: { system: string; user: string; model: string; signal: AbortSignal; maxTokens?: number },
  errorFor: (code?: string | null, status?: number) => BoardError,
) {
  const client = new OpenAI({
    apiKey: token, baseURL: chatgptResource, organization: null, project: null, maxRetries: 0, logLevel: 'off',
  });
  try {
    const stream = await client.responses.create({
      model, instructions: system, input: [{ role: 'user', content: user }], store: false, stream: true,
      ...(maxTokens ? { max_output_tokens: maxTokens } : {}),
      ...(maxTokens && model === 'gpt-6-luna' ? { reasoning: { effort: 'none' as const } } : {}),
    }, { signal });
    let output = '';
    for await (const event of stream) {
      if (event.type === 'response.output_text.delta') {
        output += event.delta;
        if (output.length > 64_000) throw new BoardError(502, 'The OpenAI reply exceeded the board’s size limit.');
      }
      if (event.type === 'response.completed') return output;
      if (event.type === 'response.failed') throw errorFor(event.response.error?.code);
      if (event.type === 'error') throw errorFor(event.code);
      if (event.type === 'response.incomplete') throw errorFor();
    }
    throw errorFor();
  } catch (error) {
    if (error instanceof OpenAI.APIError && !signal.aborted) throw errorFor(error.code, error.status);
    throw error;
  }
}
