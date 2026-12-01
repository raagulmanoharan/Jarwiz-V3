import { AsyncLocalStorage } from 'node:async_hooks';
import Anthropic from '@anthropic-ai/sdk';
import { hasChatGPTSession, type ChatGPTSession } from './chatgptAuth.js';
import type { OpenAIKeySession } from './openaiKey.js';

interface RequestContext { key?: string; chatgpt?: ChatGPTSession; openai?: OpenAIKeySession }
const requests = new AsyncLocalStorage<RequestContext>();
export const AGENT_MODEL = 'claude-opus-4-8';

export function sanitizeRequestKey(header: string | undefined): string | undefined {
  const key = header?.trim();
  return key && key.length <= 250 && /^sk-[A-Za-z0-9_-]+$/.test(key) ? key : undefined;
}
export function runWithRequestContext<T>(context: RequestContext, run: () => T): T {
  return requests.run(context, run);
}
export function requestModelKey() { return requests.getStore()?.key; }
export function modelKey() { return requests.getStore()?.key ?? process.env.ANTHROPIC_API_KEY?.trim(); }
export function hasModelKey() { return Boolean(modelKey()); }
export function anthropic() { return new Anthropic({ apiKey: modelKey() }); }
export function connectedChatGPT() {
  const context = requests.getStore();
  return !context?.key && hasChatGPTSession(context?.chatgpt) ? context.chatgpt : undefined;
}
export function connectedOpenAI() { return requests.getStore()?.openai; }
export function modelProvider() {
  if (connectedOpenAI()) return 'openai';
  return connectedChatGPT() ? 'chatgpt' : hasModelKey() ? 'anthropic' : undefined;
}
