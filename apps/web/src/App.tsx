import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createShapeId, type Editor, type TLShapeId } from 'tldraw';
import {
  actionSchema, changeConversation, displayName, emptyConversation, emptyIdeation, finishTurn, requestMode, snapshotContent,
  type BoardDecision, type CardContent, type ConversationAction, type FamilyDetail, type IdeationMode, type Reply, type TeamEvent, type Variant,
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
import { Topbar, ZoomControls } from './ui/Topbar';
import { ChatGPTConnection, type ChatGPTStatus } from './ui/ChatGPTConnection';
import { OpenAIKeyConnection } from './ui/OpenAIKeyConnection';
import { JarwizSettings } from './ui/JarwizSettings';
import { NameDialog, WorkspaceNavigation } from './ui/WorkspaceNavigation';
import { BoardConversation, type ChatFocus } from './ui/BoardConversation';
import { WorkspaceChannelPanel } from './ui/WorkspaceChannel';
import { ShareBoard } from './ui/ShareBoard';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { createCard, findFreeSpot } from './ui/ToolRail';
import { bringIntoView } from './ui/bringIntoView';
import { CODE_CARD_SIZE, DOC_CARD_SIZE } from './shapes/leanCards';

const VariantPanel = lazy(() => import('./ui/VariantPanel'));

type Comment = { cardId: string; threadId?: string; title?: string };
type Capabilities = { ideation?: boolean; provider?: string; mode: 'api' | 'demo' | 'offline'; chatgpt?: ChatGPTStatus; openai?: { connected: boolean } };

function BoardView({ board, workspace, link, settingsOpen, closeSettings }: {
  board: Board; workspace: string; link?: SharedLink; settingsOpen: boolean; closeSettings: () => void;
}) {
  const chatKey = 'jz-chat-open:' + board.id;
  const activityKey = 'jz-activity-open:' + board.id;
  const [editor, setEditor] = useState<Editor | null>(null);
  const [rename, setRename] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [profileDialog, setProfileDialog] = useState(false);
  const [profile, setProfile] = useState(getProfile);
  const [chatOpen, setChat] = useState(() => readUiDraft(chatKey, readUiDraft('jz-chat-open', true)));
  const [activityOpen, setActivity] = useState(() => readUiDraft(activityKey, false));
  const [comment, setComment] = useState<Comment | null>(null);
  const [online, setOnline] = useState(false);
  const [capabilities, setCapabilities] = useState<Capabilities>();
  const [variantPanel, setVariantPanel] = useState<string>();
  const [locateNewCard, setLocateNewCard] = useState<string>();
  const [focus, setFocus] = useState<ChatFocus>();
  const [operationError, setOperationError] = useState('');
  const hosting = useRef<Promise<string> | null>(null);
  const localRun = useSyncExternalStore(subscribeLocalTeamRuns, () => getLocalTeamRun(board.id));
  const local = useLocalConversation(board.id, !link);
  const remote = useSharedBoard(link?.room);
  const state = link ? remote.board?.state ?? emptyConversation : local.state;
  const author = remote.board?.author ?? profile;
  const assistant = capabilities ? capabilities.mode !== 'offline' : remote.board?.assistant ?? false;
  const teamRun = link ? remote.board?.teamRun : localRun;
  const ideas = remote.board?.ideation ?? emptyIdeation;
  const activeRoom = link?.room;
  const supportsIdeas = capabilities?.ideation || Boolean(remote.board?.ideation);
  const busy = link ? remote.board?.busy ?? false : Boolean(localRun);
  const disabled = link ? !remote.connected || !online || remote.revoked : local.loading || Boolean(local.error);
  const shown = remote.board ? { ...board, name: remote.board.name } : board;
  const problem = remote.error || local.error || operationError;
  const replyStatus = capabilities && { api: 'Live replies', demo: 'Demo replies', offline: 'AI offline' }[capabilities.mode];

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

  const setChatOpen = useCallback((value: boolean) => {
    setChat(value);
    saveUiDraft(chatKey, value);
  }, [chatKey]);
  function setActivityOpen(value: boolean) {
    setActivity(value);
    saveUiDraft(activityKey, value);
  }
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
    function camera(anchor: string) {
      if (!editor?.getShape(anchor as TLShapeId)) return;
      editor.select(anchor as TLShapeId);
      bringIntoView(editor, anchor as TLShapeId);
    }
    const family = Object.values(ideas.families).find((item) => item.chosenId === id || item.id === id);
    if (family) {
      camera(family.id);
      if (family.chosenId !== id) setVariantPanel(id);
      return;
    }
    if (editor?.getShape(id as TLShapeId)) { camera(id); return; }
    if (activeRoom) void boardRequest<FamilyDetail>(boardUrl(activeRoom, '/ideas/family?variant=' + encodeURIComponent(id)))
      .then((data) => { camera(data.family.id); setVariantPanel(id); })
      .catch((failure) => setOperationError(failure.message));
  }, [editor, ideas.families, activeRoom]);

  useEffect(() => {
    const requested = new URLSearchParams(location.search).get('thread');
    const found = state.threads.find((entry) => entry.id === requested);
    if (found) {
      setComment({ cardId: found.card.cardId, threadId: found.id, title: found.card.title });
      setChat(true);
    }
  }, [state.threads]);

  const openComments = useCallback((id: string, title?: string) => {
    setComment({ cardId: id, title });
    setChatOpen(true);
    const url = new URL(location.href);
    url.searchParams.delete('thread');
    history.replaceState(null, '', url.href);
  }, [setChatOpen]);

  const commit = useCallback(async (id: string, expected: CardContent, next: CardContent) => {
    if (!editor) throw new Error('The canvas is opening.');
    if (link) await boardRequest(boardUrl(link.room, '/edit'), { cardId: id, base: expected, content: next });
    else commitLocalCard(editor, id as TLShapeId, expected, next);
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

  async function invoke(id: string, details?: { text?: string; mode?: IdeationMode; decisionId?: string }) {
    const text = details?.text ?? (link ? state : await readConversation(board.id)).messages.find((entry) => entry.id === id)?.text ?? '';
    const mode = details?.mode ?? requestMode(text);
    if (supportsIdeas && (mode !== 'ask' || (capabilities?.mode === 'api' && capabilities.provider !== 'chatgpt'))) {
      const point = editor && findFreeSpot(editor, 400, 310);
      const room = await ensureRoom();
      await boardRequest(boardUrl(room, '/ideas/task'), { messageId: id, mode, point, decisionId: details?.decisionId, liveOnly: capabilities?.mode === 'api' });
      return;
    }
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

  function ensureRoom(): Promise<string> {
    if (activeRoom) return Promise.resolve(activeRoom);
    if (hosting.current) return hosting.current;
    if (!editor) return Promise.reject(new Error('The canvas is opening.'));
    if (editor.getEditingShapeId()) return Promise.reject(new Error('Finish the current card edit first.'));
    const canvas = editor;
    const key = 'jz-share-operation:' + board.id;
    const room = readUiDraft(key, crypto.randomUUID());
    saveUiDraft(key, room);
    const run = (async () => {
      await boardRequest('/api/boards/session', {});
      await boardRequest('/api/boards', {
        id: room, boardName: board.name, name: profile.name, profileId: profile.id,
        snapshot: { store: Object.fromEntries(Object.entries(canvas.store.getStoreSnapshot().store)
          .filter(([, record]) => record.typeName !== 'user')) },
        conversation: await readConversation(board.id),
      });
      rememberShared(board.id, 'owner', room);
      return room;
    })();
    hosting.current = run;
    void run.catch(() => { if (hosting.current === run) hosting.current = null; });
    return run;
  }

  async function share() {
    const room = await ensureRoom();
    const { invite } = await boardRequest<{ invite: string }>(boardUrl(room, '/invite'), {});
    const url = new URL(location.href);
    url.search = '';
    url.searchParams.set('board', room);
    url.hash = 'invite=' + encodeURIComponent(invite);
    return url.href;
  }

  function askAbout(target: ChatFocus) {
    setFocus({ ...target }); setChatOpen(true); navigateComment(null);
  }

  useEffect(() => {
    if (!editor || !locateNewCard) return;
    const locate = () => {
      const id = locateNewCard as TLShapeId;
      if (editor.getShape(id)) { bringIntoView(editor, id); setLocateNewCard(undefined); }
    };
    locate();
    return editor.store.listen(locate, { scope: 'document' });
  }, [editor, locateNewCard]);

  async function researchDecision(decision: BoardDecision) {
    const id = crypto.randomUUID();
    const text = 'Research this question: ' + (decision.definition.questions[0]?.question ?? 'the open decision');
    await act({ id, type: 'message', text, ask: true, cardId: decision.scope?.cardId });
    await invoke(id, { text, mode: 'research', decisionId: decision.id });
  }

  async function upload(file: File, point?: { x: number; y: number }) {
    setOperationError('');
    const placement = point ?? (editor && findFreeSpot(editor, 400, 310));
    const room = await ensureRoom();
    const form = new FormData(); form.append('file', file);
    if (placement) { form.append('x', String(placement.x)); form.append('y', String(placement.y)); }
    const response = await fetch(boardUrl(room, '/ideas/reference'), { method: 'POST', body: form });
    const data = await response.json() as Variant & { error?: string };
    if (!response.ok) { setOperationError(data.error ?? 'Could not add this reference.'); throw new Error(data.error ?? 'Could not add this reference.'); }
    setFocus({ id: data.id, title: data.title });
    setLocateNewCard(data.id);
  }

  const props = { board: shown, editor, onMount: setEditor, readonly: disabled && Boolean(link), counts, openComments, commit,
    ideas, roomId: activeRoom, author, focus: supportsIdeas ? askAbout : undefined,
    showVariants: supportsIdeas ? (id: string) => {
      setOperationError('');
      void ensureRoom().then(() => setVariantPanel(id)).catch((failure) => setOperationError(failure.message));
    } : undefined,
    undo: activeRoom ? async (id: string, revision: number) => { await boardRequest(boardUrl(activeRoom, '/ideas/undo'), { variant: id, revision }); } : undefined,
    addReference: supportsIdeas ? upload : undefined,
    createPrototype: supportsIdeas && assistant ? () => askAbout({
      prompt: 'Create a clickable prototype using the ideas and references on this board.',
    }) : undefined,
  };
  return <main className="jz-board-view">
    <Topbar board={shown} workspace={workspace} canShare={Boolean(editor)} chatOpen={chatOpen} activityOpen={activityOpen}
      onChat={() => setChatOpen(!chatOpen)} onActivity={() => setActivityOpen(!activityOpen)}
      onShare={() => setSharing(true)} onRename={disabled ? undefined : () => setRename(true)}
      ai={capabilities?.chatgpt && <ChatGPTConnection status={capabilities.chatgpt} busy={busy} onChange={refreshCapabilities} />}
      people={link && editor && remote.board ? <Presence editor={editor} author={remote.board.author} /> : null} />
    <div className="jz-board-body">
      <div className="jz-canvas-shell">{link
        ? remote.board && !remote.revoked
          ? <SharedCanvas key={link.room} {...props} room={link.room} author={remote.board.author} onOnline={setOnline} />
          : <div className="jz-board-state" role="status">{remote.error || 'Opening shared board…'}</div>
        : <LocalCanvas {...props} />}
        {editor && <ZoomControls editor={editor} />}
        {variantPanel && activeRoom && !remote.revoked && <Suspense fallback={<p className="jz-canvas-notice">Opening variations…</p>}><VariantPanel key={variantPanel} room={activeRoom} selected={variantPanel}
          revision={String(remote.board?.version ?? 0)} author={author} close={() => setVariantPanel(undefined)}
          ask={askAbout} comment={openComments} readonly={disabled} /></Suspense>}
      </div>
      <div className="jz-board-docks" hidden={!chatOpen && !activityOpen}>
        <BoardConversation open={chatOpen} boardId={board.id} linkBoardId={link?.room ?? board.id}
          editor={editor} state={state} author={author} disabled={disabled} assistant={assistant} busy={busy} problem={problem}
          close={() => { setChatOpen(false); document.getElementById('board-chat-toggle')?.focus(); }}
          reveal={reveal} act={act} invoke={invoke} comment={comment} onComment={navigateComment} replyStatus={replyStatus}
          room={activeRoom} ideas={ideas} focus={focus} consumeFocus={() => setFocus(undefined)} supportsIdeas={!!supportsIdeas}
          askByDefault={capabilities?.mode === 'api' && (remote.board?.participants ?? 1) < 2}
          solo={(remote.board?.participants ?? 1) < 2} research={researchDecision}
          control={async (id, action) => { if (activeRoom) await boardRequest(boardUrl(activeRoom, '/ideas/task-control'), { id, action }); }} />
        <WorkspaceChannelPanel open={activityOpen} board={shown} state={state} active={teamRun} tasks={ideas.tasks}
          close={() => { setActivityOpen(false); document.getElementById('workspace-channel-toggle')?.focus(); }} />
      </div>
    </div>
    {settingsOpen && <JarwizSettings name={author.name} replyStatus={replyStatus} close={closeSettings}
      editName={link ? undefined : () => { closeSettings(); setProfileDialog(true); }}
      connection={capabilities?.openai && window.isSecureContext &&
        <OpenAIKeyConnection connected={capabilities.openai.connected} busy={busy} onChange={refreshCapabilities} />} />}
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
  </main>;
}

function readInvite() {
  const raw = new URLSearchParams(location.hash.slice(1)).get('invite');
  const id = boardInUrl();
  return raw && id ? { token: raw, id } : null;
}

export function App() {
  const board = useSyncExternalStore(subscribeBoards, getActiveBoard);
  const directory = useSyncExternalStore(subscribeDirectory, getDirectory);
  const [nav, setNav] = useState(() => readUiDraft('jz-workspaces-open', window.innerWidth > 1140));
  const [settingsOpen, setSettingsOpen] = useState(false);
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
      <WorkspaceNavigation board={board} open={nav}
        toggle={() => { setNav(!nav); saveUiDraft('jz-workspaces-open', !nav); }}
        settings={board && !missing ? () => setSettingsOpen(true) : undefined} />
      {missing || !board ? <div className="jz-board-state"><h1>Board unavailable</h1><button className="jz-button" onClick={() => {
        if (board) openBoard(board.id);
        else history.replaceState(null, '', location.pathname);
        setMissing(null);
      }}>Return to your boards</button></div>
        : <BoardView key={board.id} board={board} workspace={workspace?.name ?? 'Personal workspace'}
            link={directory.shared[board.id]} settingsOpen={settingsOpen} closeSettings={() => setSettingsOpen(false)} />}
      {invite && <NameDialog title="Join board" label="Your name" onSave={join} onClose={() => setInvite(null)} />}
    </div>
  </ErrorBoundary>;
}
