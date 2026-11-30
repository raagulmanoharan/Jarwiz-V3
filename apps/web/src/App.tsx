import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createShapeId, type Editor, type TLShapeId } from 'tldraw';
import {
  actionSchema, changeConversation, displayName, emptyConversation, finishTurn, snapshotContent,
  type CardContent, type ConversationAction, type Reply, type TeamEvent,
} from '@jarwiz/shared';
import { getActiveBoard, getBoards, rememberBoard, renameBoard, subscribeBoards, type Board } from './boards/boardStore';
import {
  assertUniqueBoardName, boardInUrl, checkedName, getDirectory, observeBoardHistory, openBoard,
  rememberShared, subscribeDirectory, workspaceFor, type SharedLink,
} from './boards/workspaces';
import { commitLocalCard, LocalCanvas } from './boards/BoardCanvas';
import { getProfile, readConversation, readUiDraft, saveProfile, saveUiDraft, useLocalConversation, withLocalTurn, writeConversation } from './boards/conversationStore';
import { getLocalTeamRun, setLocalTeamRun, subscribeLocalTeamRuns } from './boards/localTeamRuns';
import { Presence, SharedCanvas, useSharedBoard, type SharedBoard } from './boards/sharedBoard';
import { cardTitle, isCard } from './shapes/leanCards';
import { boardRequest, boardUrl, requestLocalReply } from './lib/boardApi';
import { Topbar } from './ui/Topbar';
import { ChatGPTConnection, type ChatGPTStatus } from './ui/ChatGPTConnection';
import { OpenAIKeyConnection } from './ui/OpenAIKeyConnection';
import { NameDialog, WorkspaceNavigation } from './ui/WorkspaceNavigation';
import { BoardConversation } from './ui/BoardConversation';
import { WorkspaceChannel } from './ui/WorkspaceChannel';
import { ShareBoard } from './ui/ShareBoard';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { createCard, findFreeSpot } from './ui/ToolRail';
import { bringIntoView } from './ui/bringIntoView';
import { CODE_CARD_SIZE, DOC_CARD_SIZE } from './shapes/leanCards';

type Comment = { cardId: string; threadId?: string };
type Capabilities = { mode: 'api' | 'demo' | 'offline'; chatgpt?: ChatGPTStatus; openai?: { connected: boolean } };

function BoardView({ board, workspace, nav, onNav, link }: { board: Board; workspace: string; nav: boolean; onNav: () => void; link?: SharedLink }) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const [rename, setRename] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [profileDialog, setProfileDialog] = useState(false);
  const [profile, setProfile] = useState(getProfile);
  const [dock, setDock] = useState(() => readUiDraft('jz-chat-open', true));
  const [comment, setComment] = useState<Comment | null>(null);
  const [online, setOnline] = useState(false);
  const [capabilities, setCapabilities] = useState<Capabilities>();
  const localRun = useSyncExternalStore(subscribeLocalTeamRuns, () => getLocalTeamRun(board.id));
  const local = useLocalConversation(board.id, !link);
  const remote = useSharedBoard(link?.room);
  const state = link ? remote.board?.state ?? emptyConversation : local.state;
  const author = remote.board?.author ?? profile;
  const assistant = capabilities ? capabilities.mode !== 'offline' : remote.board?.assistant ?? false;
  const teamRun = link ? remote.board?.teamRun : localRun;
  const busy = link ? remote.board?.busy ?? false : Boolean(localRun);
  const disabled = link ? !remote.connected || !online || remote.revoked : local.loading || Boolean(local.error);
  const shown = remote.board ? { ...board, name: remote.board.name } : board;
  const problem = remote.error || local.error;

  const refreshCapabilities = useCallback(async (signal?: AbortSignal) => {
    const status = await boardRequest<Capabilities>('/api/capabilities', undefined, signal);
    if (!signal?.aborted) setCapabilities(status);
  }, []);
  useEffect(() => {
    const connection = new AbortController();
    const refresh = () => void refreshCapabilities(connection.signal).catch(() => {});
    refresh();
    window.addEventListener('focus', refresh);
    return () => { connection.abort(); window.removeEventListener('focus', refresh); };
  }, [refreshCapabilities]);

  useEffect(() => {
    if (link && remote.board && remote.board.name !== board.name) renameBoard(board.id, remote.board.name);
  }, [link, remote.board, board.id, board.name]);

  const counts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const thread of state.threads) if (!thread.closed) counts.set(thread.card.cardId, (counts.get(thread.card.cardId) ?? 0) + 1);
    return counts;
  }, [state.threads]);

  function setDockOpen(value: boolean) { setDock(value); saveUiDraft('jz-chat-open', value); }
  function navigateComment(next: Comment | null) {
    setComment(next);
    const url = new URL(location.href);
    if (next?.threadId) {
      if (!url.searchParams.has('board')) url.searchParams.set('board', link?.room ?? board.id);
      url.searchParams.set('thread', next.threadId);
    } else url.searchParams.delete('thread');
    history.replaceState(null, '', url.href);
  }

  const reveal = useCallback((id: string) => {
    if (!editor?.getShape(id as TLShapeId)) return;
    editor.select(id as TLShapeId);
    bringIntoView(editor, id as TLShapeId);
  }, [editor]);

  useEffect(() => {
    const requested = new URLSearchParams(location.search).get('thread');
    const found = state.threads.find((entry) => entry.id === requested);
    if (found) {
      setComment({ cardId: found.card.cardId, threadId: found.id });
      setDock(true);
    }
  }, [state.threads]);

  const openComments = useCallback((id: TLShapeId) => {
    reveal(id);
    setComment({ cardId: id });
    setDock(true);
    const url = new URL(location.href);
    url.searchParams.delete('thread');
    history.replaceState(null, '', url.href);
  }, [reveal]);

  const commit = useCallback(async (id: TLShapeId, expected: CardContent, next: CardContent) => {
    if (!editor) throw new Error('The canvas is opening.');
    if (link) await boardRequest(boardUrl(link.room, '/edit'), { cardId: id, base: expected, content: next });
    else commitLocalCard(editor, id, expected, next);
  }, [editor, link]);

  async function act(next: ConversationAction) {
    if (disabled) throw new Error('Wait for this board to reconnect.');
    const action = actionSchema.parse(next);
    if (link) {
      if (action.type === 'apply' && editor) {
        const proposal = state.messages.find((entry) => entry.id === action.messageId)?.proposal;
        if (proposal?.action === 'add') {
          const dimension = proposal.type === 'doc-card' ? DOC_CARD_SIZE : CODE_CARD_SIZE;
          action.point = findFreeSpot(editor, dimension.w, dimension.h);
        }
      }
      const saved = await boardRequest<typeof state>(boardUrl(link.room, '/action'), action);
      remote.accept(saved);
      return saved;
    }
    const activeEditor = editor;
    const saved = await writeConversation(board.id, (current, persist) => changeConversation(current, action, {
      author: profile,
      reference: (id) => {
        if (!activeEditor) throw new Error('Open the canvas to use this card reference.');
        const shape = activeEditor.getShape(id as TLShapeId);
        if (!isCard(shape)) throw new Error('This card has been removed.');
        return { cardId: shape.id, title: cardTitle(shape).slice(0, 120) };
      },
      apply: (entry) => {
        if (!activeEditor) throw new Error('Open the canvas to apply this proposal.');
        const proposal = entry.proposal!;
        if (proposal.action === 'add') {
          const id = createShapeId('proposal-' + entry.id);
          if (!activeEditor.getShape(id)) {
            const dimension = proposal.type === 'doc-card' ? DOC_CARD_SIZE : CODE_CARD_SIZE;
            createCard(activeEditor, proposal.type, proposal.content, { id, ...findFreeSpot(activeEditor, dimension.w, dimension.h) });
          }
          const record = activeEditor.getShape(id);
          if (record) persist(record);
          return id;
        }
        const id = proposal.cardId as TLShapeId;
        if (activeEditor.getShape(id)?.meta.jzAppliedProposal !== entry.id) {
          commitLocalCard(activeEditor, id, proposal.base, proposal.content, { proposalId: entry.id });
        }
        const record = activeEditor.getShape(id);
        if (record) persist(record);
        reveal(id);
        return id;
      },
    }));
    local.setState(saved);
    return saved;
  }

  async function invoke(id: string) {
    if (link) {
      remote.accept(await boardRequest<typeof state>(boardUrl(link.room, '/reply'), { messageId: id }));
      return;
    }
    const canvas = editor;
    await withLocalTurn(board.id, async () => {
      const latest = await readConversation(board.id);
      const entry = latest.messages.find((row) => row.id === id && row.ask);
      if (!entry || latest.messages.some((row) => row.replyTo === id)) return;
      const reference = entry.reference ? canvas?.getShape(entry.reference.cardId as TLShapeId) : undefined;
      const events: TeamEvent[] = [];
      setLocalTeamRun(board.id, { promptId: id, events: [] });
      try {
        let reply: Reply | Error;
        try {
          if (entry.reference && !canvas) throw new Error('Open the canvas to use this card reference.');
          if (entry.reference && !isCard(reference)) throw new Error('This request’s referenced card has been removed.');
          reply = await requestLocalReply({
            text: entry.text, history: latest.messages.slice(-12).map((row) => ({ author: row.author.name, text: row.text })),
            card: isCard(reference) ? { id: reference.id, type: reference.type, content: snapshotContent(reference) } : undefined,
          }, (event) => {
            events.push(event);
            setLocalTeamRun(board.id, { promptId: id, events: [...events] });
          });
        } catch (failure) { reply = failure instanceof Error ? failure : new Error(String(failure)); }
        local.setState(await writeConversation(board.id, (current) => finishTurn(current, id, reply, crypto.randomUUID(), events)));
      } finally { setLocalTeamRun(board.id); }
    });
  }

  async function share() {
    if (!editor) throw new Error('The canvas is opening.');
    const key = 'jz-share-operation:' + board.id;
    const room = link?.room ?? readUiDraft(key, crypto.randomUUID());
    if (!link) {
      saveUiDraft(key, room);
      await boardRequest('/api/boards/session', {});
      await boardRequest('/api/boards', {
        id: room, boardName: board.name, name: profile.name,
        snapshot: { store: Object.fromEntries(Object.entries(editor.store.getStoreSnapshot().store)
          .filter(([, record]) => record.typeName !== 'user')) },
        conversation: await readConversation(board.id),
      });
    }
    const { invite } = await boardRequest<{ invite: string }>(boardUrl(room, '/invite'), {});
    if (!link) rememberShared(board.id, 'owner', room);
    const url = new URL(location.href);
    url.search = '';
    url.searchParams.set('board', room);
    url.hash = 'invite=' + encodeURIComponent(invite);
    return url.href;
  }

  const props = { board: shown, editor, onMount: setEditor, readonly: disabled && Boolean(link), counts, openComments, commit };
  return <div className="jz-board-view">
    <Topbar board={shown} workspace={workspace} editor={editor} navOpen={nav} onNav={onNav} chatOpen={dock}
      onChat={() => setDockOpen(!dock)} onShare={() => setSharing(true)} onRename={disabled ? undefined : () => setRename(true)}
      ai={capabilities?.chatgpt && <ChatGPTConnection status={capabilities.chatgpt} busy={busy} onChange={refreshCapabilities} />}
      people={link && editor && remote.board ? <Presence editor={editor} author={remote.board.author} /> : null} />
    <div className="jz-board-body">
      {link
        ? remote.board && !remote.revoked
          ? <SharedCanvas key={link.room} {...props} room={link.room} author={remote.board.author} onOnline={setOnline} />
          : <div className="jz-board-state" role="status">{remote.error || 'Opening shared board…'}</div>
        : <LocalCanvas {...props} />}
      {dock && <BoardConversation boardId={board.id} linkBoardId={link?.room ?? board.id} editor={editor} state={state} author={author} disabled={disabled}
        assistant={assistant} busy={busy} problem={problem} close={() => setDockOpen(false)} profile={link ? undefined : () => setProfileDialog(true)}
        reveal={reveal} act={act} invoke={invoke} comment={comment} onComment={navigateComment}
        modelControl={capabilities?.openai && window.isSecureContext && <div className="jz-chat-model">
          <span>{capabilities.mode === 'api' ? 'Live replies' : capabilities.mode === 'demo' ? 'Demo replies' : 'AI offline'}</span>
          <OpenAIKeyConnection connected={capabilities.openai.connected} busy={busy} onChange={refreshCapabilities} />
        </div>}
        channel={<WorkspaceChannel board={shown} state={state} active={teamRun} />} />}
    </div>
    {rename && <NameDialog title="Rename board" label="Board name" initial={shown.name} onClose={() => setRename(false)}
      onSave={async (raw) => {
        const name = checkedName(raw);
        assertUniqueBoardName(name, workspaceFor(board.id), board.id);
        if (link) await boardRequest(boardUrl(link.room, '/rename'), { name });
        renameBoard(board.id, name);
      }} />}
    {profileDialog && <NameDialog title="Display name" label="Name" initial={author.name} onClose={() => setProfileDialog(false)}
      onSave={async (raw) => {
        const name = displayName.parse(raw);
        const next = { ...profile, name }; setProfile(next); saveProfile(next);
      }} />}
    {sharing && <ShareBoard room={link?.room} owner={!link || link.role === 'owner'} share={share}
      revoke={async () => { if (link) await boardRequest(boardUrl(link.room, '/revoke'), {}); }} close={() => setSharing(false)} />}
  </div>;
}

function readInvite() {
  const raw = new URLSearchParams(location.hash.slice(1)).get('invite');
  const id = boardInUrl();
  return raw && id ? { token: raw, id } : null;
}

export function App() {
  const board = useSyncExternalStore(subscribeBoards, getActiveBoard);
  const directory = useSyncExternalStore(subscribeDirectory, getDirectory);
  const [nav, setNav] = useState(() => window.innerWidth >= 1180);
  const [missing, setMissing] = useState<string | null>(null);
  const [invite, setInvite] = useState(readInvite);
  useEffect(() => {
    if (!invite) return;
    const url = new URL(location.href);
    url.hash = '';
    history.replaceState(null, '', url.href);
  }, [invite]);
  useEffect(() => observeBoardHistory(setMissing), []);
  useEffect(() => {
    if (!missing || invite) return;
    let active = true;
    const local = Object.entries(directory.shared).find(([, entry]) => entry.room === missing);
    if (local) {
      const url = new URL(location.href);
      url.searchParams.set('board', local[0]);
      history.replaceState(null, '', url.href);
      openBoard(local[0], true); setMissing(null);
      return;
    }
    void boardRequest<SharedBoard>(boardUrl(missing)).then((joined) => {
      if (!active) return;
      rememberBoard(joined.id, joined.name);
      rememberShared(joined.id, joined.role);
      openBoard(joined.id, true); setMissing(null);
    }).catch(() => {});
    return () => { active = false; };
  }, [missing, invite, directory.shared]);
  const workspace = board ? directory.workspaces.find((entry) => entry.id === workspaceFor(board.id, directory)) : undefined;

  async function join(raw: string) {
    if (!invite) return;
    const name = displayName.parse(raw);
    await boardRequest('/api/boards/session', {});
    const joined = await boardRequest<{ id: string; name: string; role: 'owner' | 'guest' }>(
      boardUrl(invite.id, '/join'), { name, invite: invite.token },
    );
    const current = Object.entries(directory.shared).find(([, link]) => link.room === joined.id);
    const localId = current?.[0] ?? joined.id;
    if (!getBoards().some((entry) => entry.id === localId)) rememberBoard(localId, joined.name);
    rememberShared(localId, joined.role, joined.id);
    openBoard(localId, true);
    setInvite(null);
    setMissing(null);
  }

  return <ErrorBoundary variant="app" label="App">
    <div className="jarwiz-app">
      <WorkspaceNavigation board={board} open={nav} />
      {missing || !board ? <div className="jz-board-state"><h1>Board unavailable</h1><button className="jz-button" onClick={() => {
        if (board) openBoard(board.id);
        else history.replaceState(null, '', location.pathname);
        setMissing(null);
      }}>Return to your boards</button></div>
        : <BoardView key={board.id} board={board} workspace={workspace?.name ?? 'Personal workspace'}
            link={directory.shared[board.id]} nav={nav} onNav={() => setNav((open) => !open)} />}
      {invite && <NameDialog title="Join board" label="Your name" onSave={join} onClose={() => setInvite(null)} />}
    </div>
  </ErrorBoundary>;
}
