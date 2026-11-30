import { replySchema, teamEventSchema, type Reply, type TeamEvent } from '@jarwiz/shared';
import { EventSourceParserStream } from 'eventsource-parser/stream';

export const boardUrl = (id: string, path = '') => '/api/boards/' + encodeURIComponent(id) + path;

export async function boardRequest<T>(path: string, input?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, {
    credentials: 'same-origin', signal,
    ...(input === undefined ? {} : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'The board service is unavailable.');
  if (!data) throw new Error('The board service is unavailable.');
  return data as T;
}

export async function requestLocalReply(input: unknown, onActivity: (event: TeamEvent) => void): Promise<Reply> {
  const response = await fetch('/api/board-reply', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(typeof data?.error === 'string' ? data.error : 'The board service is unavailable.');
  }
  if (response.headers.get('content-type')?.includes('application/json')) return replySchema.parse(await response.json());
  if (!response.body) throw new Error('The board service is unavailable.');
  const reader = response.body.pipeThrough(new TextDecoderStream()).pipeThrough(new EventSourceParserStream()).getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) throw new Error('Jarwiz’s reply ended early. Try again.');
      if (value.event === 'activity') onActivity(teamEventSchema.parse(JSON.parse(value.data)));
      if (value.event === 'reply') return replySchema.parse(JSON.parse(value.data));
      if (value.event === 'error') throw new Error(JSON.parse(value.data).error);
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
