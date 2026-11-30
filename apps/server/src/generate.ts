import { AGENT_MODEL, anthropic } from './model.js';

interface GenerateTextOptions {
  system: string;
  user: string;
  signal: AbortSignal;
  maxTokens: number;
  model?: string;
}

export async function generateText({ system, user, signal, maxTokens, model }: GenerateTextOptions): Promise<string> {
  const reply = await anthropic().messages.create({
    model: model || process.env.ANTHROPIC_MODEL || AGENT_MODEL,
    max_tokens: maxTokens,
    system, messages: [{ role: 'user', content: user }],
  }, { signal, maxRetries: 0 });
  return reply.content.flatMap((block) => block.type === 'text' ? [block.text] : []).join('');
}
