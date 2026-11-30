import { useEffect, useState } from 'react';
import { emptyConversation, type Author, type Conversation } from '@jarwiz/shared';
import type { TLRecord } from 'tldraw';
import { DB_PREFIX, openBoardDb, req } from './boardDb';
import { leanPersistenceKey } from './leanMigration';

const KEY = 'jz-conversation-v1';
const pending = new Set<string>();
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('jz-board-conversation') : null;

export async function readConversation(id: string): Promise<Conversation> {
  const db = await openBoardDb(DB_PREFIX + leanPersistenceKey(id));
  try {
    return (await req(db.transaction('schema').objectStore('schema').get(KEY))) ?? emptyConversation;
  } finally { db.close(); }
}

export async function writeConversation(id: string, mutate: (current: Conversation, persist: (record: TLRecord) => void) => Conversation): Promise<Conversation> {
  const db = await openBoardDb(DB_PREFIX + leanPersistenceKey(id));
  try {
    const tx = db.transaction(['schema', 'records'], 'readwrite');
    const complete = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Conversation could not be saved.'));
    });
    void complete.catch(() => {});
    const store = tx.objectStore('schema');
    const current = (await req(store.get(KEY))) ?? emptyConversation;
    let result;
    try {
      result = mutate(current, (record) => { tx.objectStore('records').put(record, record.id); });
      if (result !== current) store.put(result, KEY);
    } catch (error) { tx.abort(); await complete.catch(() => {}); throw error; }
    await complete;
    if (result !== current) channel?.postMessage(id);
    return result;
  } finally { db.close(); }
}

export function useLocalConversation(id: string, enabled: boolean) {
  const [state, setState] = useState<Conversation>(emptyConversation);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(enabled);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const refresh = (event?: MessageEvent) => {
      if (event && event.data !== id) return;
      void readConversation(id).then((state) => {
        if (!live) return;
        setState((previous) => previous.revision > state.revision ? previous : state);
        setLoading(false); setError('');
      }).catch(() => { if (live) { setError('Couldn’t read this board’s conversation.'); setLoading(false); } });
    };
    refresh();
    channel?.addEventListener('message', refresh);
    return () => { live = false; channel?.removeEventListener('message', refresh); };
  }, [id, enabled]);
  return { state, setState, error, loading };
}

export async function withLocalTurn(id: string, task: () => Promise<void>) {
  if (pending.has(id)) throw new Error('Jarwiz is already replying on this board.');
  const run = async () => { pending.add(id); try { await task(); } finally { pending.delete(id); } };
  if (navigator.locks) {
    return navigator.locks.request('jz-reply-' + id, { ifAvailable: true }, (lock) => {
      if (!lock) throw new Error('Jarwiz is already replying on this board.');
      return run();
    });
  }
  return run();
}

const PROFILE_KEY = 'jz-lean-profile';
export function getProfile(): Author {
  try {
    const profile = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? 'null') as Author | null;
    if (profile?.id && profile.name) return profile;
  } catch { /* A new browser starts with a local identity. */ }
  const profile = { id: crypto.randomUUID(), name: 'You' };
  saveProfile(profile);
  return profile;
}
export function saveProfile(profile: Author) {
  try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profile)); } catch { /* The name remains available in this tab. */ }
}

export function readUiDraft<T>(key: string, fallback: T): T {
  try { return JSON.parse(sessionStorage.getItem(key) ?? 'null') ?? fallback; } catch { return fallback; }
}
export function saveUiDraft<T>(key: string, value: T) {
  try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* Draft remains in the active input. */ }
}
