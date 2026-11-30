import { chatgptText, type ChatGPTRole } from './chatgptModel.js';
import { AGENT_MODEL, anthropic, connectedChatGPT } from './model.js';

interface GenerateTextOptions {
  system: string;
  user: string;
  signal: AbortSignal;
  maxTokens: number;
  model?: string;
  role?: ChatGPTRole;
}

export async function generateText({ system, user, signal, maxTokens, model, role = 'manager' }: GenerateTextOptions): Promise<string> {
  const session = connectedChatGPT();
  if (session) return chatgptText(session, { system, user, signal, role });
  const reply = await anthropic().messages.create({
    model: model || process.env.ANTHROPIC_MODEL || AGENT_MODEL,
    max_tokens: maxTokens,
    system, messages: [{ role: 'user', content: user }],
  }, { signal, maxRetries: 0 });
  return reply.content.flatMap((block) => block.type === 'text' ? [block.text] : []).join('');
}
