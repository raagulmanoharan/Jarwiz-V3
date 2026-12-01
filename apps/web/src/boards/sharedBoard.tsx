import { useEffect, useMemo, useState } from 'react';
import { useSync } from '@tldraw/sync';
import { computed, createUserId, useValue, type Editor, type TLAssetStore } from 'tldraw';
import type { ActiveTeamRun, Author, Conversation, IdeationView } from '@jarwiz/shared';
import { BoardCanvas } from './BoardCanvas';
import { leanShapeUtils } from '../shapes/leanCards';
import { boardRequest, boardUrl } from '../lib/boardApi';

export interface SharedBoard {
  id: string; name: string;
  role: 'owner' | 'guest';
  author: Author;
  state: Conversation;
  busy: boolean;
  assistant: boolean;
  teamRun?: ActiveTeamRun;
  ideation?: IdeationView;
  participants?: number;
  version?: number;
}

export function useSharedBoard(room: string | undefined) {
  const [board, setBoard] = useState<SharedBoard | null>(null);
  const [error, setError] = useState('');
  const [connected, setConnected] = useState(false);
  const [revoked, setRevoked] = useState(false);
  useEffect(() => {
    if (!room) return;
    let active = true;
    let order = 0;
    let connection: EventSource | undefined;
    const base = boardUrl(room);
    async function refresh() {
      const number = ++order;
      try {
        const next = await boardRequest<SharedBoard>(base);
        if (!active || number !== order) return;
        setBoard((current) => current && current.state.revision > next.state.revision ? { ...next, state: current.state } : next);
        setConnected(true); setError('');
      } catch (failure) {
        if (!active || number !== order) return;
        setConnected(false);
        setError(failure instanceof Error ? failure.message : 'Couldn’t connect to this board.');
      }
    }
    void refresh();
    connection = new EventSource(base + '/events');
    connection.addEventListener('board', () => { void refresh(); });
    connection.addEventListener('revoked', () => {
      connection?.close();
      active = false;
      setBoard(null);
      setConnected(false); setRevoked(true); setError('Access to this board has ended.');
    });
    connection.onerror = () => {
      if (!active) return;
      setConnected(false);
      setError('Board connection lost. Reconnecting…');
      // A scoped read can distinguish a missing session from a network retry.
      void refresh();
    };
    return () => { active = false; connection?.close(); };
  }, [room]);
  function accept(state: Conversation) {
    setBoard((previous) => !previous || previous.state.revision > state.revision ? previous : { ...previous, state });
  }
  return { board, error, connected, revoked, accept };
}

const bindings = [] as const;
const assets: TLAssetStore = {
  async upload() { throw new Error('Only Text and Code cards can be shared.'); },
  resolve() { return null; },
};

export function SharedCanvas({ room, author, onOnline, ...props }: Omit<React.ComponentProps<typeof BoardCanvas>, 'persistenceKey' | 'store' | 'user'> & {
  room: string; author: Author; onOnline: (value: boolean) => void;
}) {
  const uri = useMemo(() => {
    const url = new URL(boardUrl(room, '/sync'), location.origin);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    return url.href;
  }, [room]);
  const users = useMemo(() => ({
    currentUser: computed('board user', () => ({
      id: createUserId(author.id), name: author.name, color: '#818cf8', imageUrl: '', typeName: 'user' as const, meta: {},
    })),
  }), [author.id, author.name]);
  const store = useSync({ uri, assets, users, shapeUtils: leanShapeUtils, bindingUtils: bindings });
  const online = store.status === 'synced-remote' && store.connectionStatus === 'online';
  useEffect(() => { onOnline(online); return () => onOnline(false); }, [online, onOnline]);
  if (store.status === 'loading') return <div className="jz-board-state" role="status">Connecting to the shared canvas…</div>;
  if (store.status === 'error') return <div className="jz-board-state" role="status"><h2>Shared canvas unavailable</h2><p>{store.error.message}</p></div>;
  return <BoardCanvas {...props} roomId={room} author={author} store={store} readonly={props.readonly || !online} />;
}

export function Presence({ editor, author }: { editor: Editor; author: Author }) {
  const others = useValue('people on this board', () => editor.getCollaborators(), [editor]);
  const people = new Map([[String(createUserId(author.id)), author.name]]);
  for (const person of others) people.set(person.userId, person.userName);
  return <div className="jz-people" aria-label={'People here: ' + [...people.values()].join(', ')} role="group">
    {[...people.entries()].slice(0, 5).map(([id, name]) => <span role="img" aria-label={name} key={id} title={name}>{name[0]?.toUpperCase()}</span>)}
    {people.size > 5 && <span aria-hidden>+{people.size - 5}</span>}
  </div>;
}
