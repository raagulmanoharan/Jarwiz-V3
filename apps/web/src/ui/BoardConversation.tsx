import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Editor, TLShapeId } from 'tldraw';
import { useValue } from 'tldraw';
import { Activity, ArrowLeft, ArrowUp, AtSign, Check, Code2, Link2, MessageSquare, PanelRightClose, Paperclip, Type, X } from 'lucide-react';
import {
  CHAT_LIMIT, matchesContent, requestMode, snapshotContent,
  type Author, type BoardDecision, type ChatMessage, type Conversation, type ConversationAction, type IdeationMode, type IdeationView, type Thread,
} from '@jarwiz/shared';
import type { JarwizFocus } from './VariantPanel';
import { isCard, cardTitle } from '../shapes/leanCards';
import { readUiDraft, saveUiDraft } from '../boards/conversationStore';

const DecisionCard = lazy(() => import('./DecisionCard'));
const ReplyMarkdown = lazy(() => import('./ReplyMarkdown'));

type Action = ConversationAction;
type CommentView = { cardId: string; threadId?: string; title?: string };
export type ChatFocus = JarwizFocus | { prompt: string };

type ChatProps = {
  boardId: string;
  linkBoardId: string;
  editor: Editor | null;
  state: Conversation;
  author: Author;
  disabled: boolean;
  assistant: boolean;
  busy: boolean;
  problem: string;
  close: () => void;
  profile?: () => void;
  reveal: (cardId: string) => void;
  act: (action: Action) => Promise<Conversation>;
  invoke: (id: string, details?: { text?: string; mode?: IdeationMode }) => Promise<void>;
  room?: string;
  ideas: IdeationView;
  focus?: ChatFocus;
  consumeFocus?: () => void;
  supportsIdeas: boolean;
  askByDefault: boolean;
  solo: boolean;
  research: (decision: BoardDecision) => Promise<void>;
  control: (id: string, action: 'resume' | 'cancel') => Promise<void>;
};

export function BoardConversation({ comment, onComment, channel, modelControl, ...props }: ChatProps & {
  comment: CommentView | null; onComment: (next: CommentView | null) => void; channel: React.ReactNode; modelControl?: React.ReactNode;
}) {
  const [view, setView] = useState(() => readUiDraft<'chat' | 'channel'>('jz-dock-view', 'chat'));
  useEffect(() => { if (props.focus) setView('chat'); }, [props.focus]);
  function select(next: typeof view) { setView(next); saveUiDraft('jz-dock-view', next); }
  return <aside className="jz-chat" aria-label={comment ? 'Card comments' : view === 'chat' ? 'Board chat' : 'Workspace Channel'}>
    <header className="jz-chat-head">
      {comment ? <>
        <button type="button" className="jz-icon" aria-label="Back to board chat" title="Back to board chat"
          onClick={() => { select('chat'); onComment(null); }}><ArrowLeft size={16} /></button>
        <h2>Comments</h2>
      </> : <nav className="jz-dock-views" aria-label="Right panel">
        <button type="button" aria-pressed={view === 'chat'} onClick={() => select('chat')}><MessageSquare size={14} aria-hidden />Board chat</button>
        <button type="button" aria-pressed={view === 'channel'} onClick={() => select('channel')}><Activity size={14} aria-hidden />Workspace Channel</button>
      </nav>}
      <button type="button" className="jz-icon" aria-label="Hide chat panel" title="Hide chat panel" onClick={props.close}><PanelRightClose size={16} /></button>
    </header>
    {!comment && view === 'chat' && modelControl}
    {props.problem && <p className="jz-chat-status jz-problem" role="status">{props.problem}</p>}
    {comment ? <Comments key={comment.cardId} {...props} view={comment} onComment={onComment} />
      : view === 'chat' ? <Chat {...props} /> : channel}
  </aside>;
}

function Avatar({ author }: { author: Author }) {
  return <span className={'jz-chat-avatar' + (author.kind === 'assistant' ? ' jz-assistant-avatar' : '')} title={author.name} aria-hidden>
    {author.kind === 'assistant' ? '✦' : author.name.split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase()}
  </span>;
}

function Note({ note, children }: { note: Pick<ChatMessage, 'author' | 'at' | 'text'>; children?: React.ReactNode }) {
  const at = new Date(note.at);
  return <article className="jz-thread-reply">
    <Avatar author={note.author} />
    <div className="jz-message">
      <div className="jz-message-byline"><strong>{note.author.name}</strong>
        {!Number.isNaN(at.getTime()) && <time dateTime={note.at} title={at.toLocaleString()}>{at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</time>}</div>
      {children}
      {note.author.kind === 'assistant'
        ? <Suspense fallback={<p>{note.text}</p>}><ReplyMarkdown text={note.text} /></Suspense>
        : <p>{note.text}</p>}
    </div>
  </article>;
}

function Transcript({ storageKey, children, version }: { storageKey: string; children: React.ReactNode; version: string | number }) {
  const area = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [newEntries, more] = useState(false);
  useLayoutEffect(() => {
    const node = area.current!;
    const previous = readUiDraft<number | null>(storageKey, null);
    if (previous === null) node.scrollTop = node.scrollHeight;
    else { node.scrollTop = previous; follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 55; }
  }, [storageKey]);
  useLayoutEffect(() => {
    const node = area.current!;
    if (follow.current) { node.scrollTop = node.scrollHeight; more(false); }
    else more(true);
  }, [version]);
  return <div className="jz-transcript-frame">
    <div className="jz-transcript" role="log" aria-label="Conversation history" ref={area} onScroll={(event) => {
      const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
      follow.current = scrollHeight - scrollTop - clientHeight < 55;
      if (follow.current) more(false);
      saveUiDraft(storageKey, follow.current ? null : scrollTop);
    }}>{children}</div>
    {newEntries && <button className="jz-button jz-new-messages" type="button" onClick={() => {
      if (area.current) area.current.scrollTop = area.current.scrollHeight;
      follow.current = true; more(false);
    }}>New messages</button>}
  </div>;
}

function Composer({ text, change, send, disabled, label, children }: {
  text: string; change: (value: string) => void; send: () => void; disabled: boolean; label: string; children?: React.ReactNode;
}) {
  return <form className="jz-thread-composer" onSubmit={(event) => { event.preventDefault(); if (!disabled && text.trim()) send(); }}>
    <textarea aria-label={label} placeholder={label + '…'} rows={2} maxLength={CHAT_LIMIT} value={text}
      onChange={(event) => change(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
        event.preventDefault();
        if (!disabled && text.trim()) send();
      }} />
    <div className="jz-composer-actions">{children}
      <button className="jz-button jz-primary" type="submit" title={label === 'Board message' ? 'Send message' : 'Post comment'}
        aria-label={label === 'Board message' ? 'Send message' : 'Post comment'} disabled={disabled || !text.trim()}><ArrowUp size={17} /></button>
    </div>
  </form>;
}

const addressing = /^\s*@jarwiz(?:\s|$)/i;

function Chat({ boardId, editor, state, author, disabled, assistant, busy, profile, reveal, act, invoke, room, ideas, focus,
  consumeFocus, supportsIdeas, askByDefault, solo, research, control }: ChatProps) {
  const key = 'jz-chat-draft:' + boardId;
  const pendingKey = 'jz-chat-pending:' + boardId;
  const [draft, setDraft] = useState(() => readUiDraft<{ text: string; target: string; ask: boolean | null; title?: string; selection?: string }>(key, { text: '', target: '', ask: null }));
  const latestDraft = useRef(draft);
  const [retry, setRetry] = useState<Extract<Action, { type: 'message' }> | null>(() => readUiDraft(pendingKey, null));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [query, setQuery] = useState('');
  const cards = useValue('chat card references', () => editor?.getCurrentPageShapes().filter(isCard) ?? [], [editor]);
  const selected = useValue('focused chat card', () => editor?.getOnlySelectedShape(), [editor]);
  const info = (shape: typeof cards[number]) => {
    const family = ideas.families[shape.id];
    return { id: family?.chosenId ?? shape.id, title: family?.chosen.title ?? cardTitle(shape) };
  };
  const picked = cards.map(info).find(({ id }) => id === draft.target);
  const target = draft.target === '-' ? undefined : picked ?? (draft.target && draft.title ? { id: draft.target, title: draft.title } :
    !draft.target && supportsIdeas && (askByDefault || requestMode(draft.text) !== 'ask') && isCard(selected) ? info(selected) : undefined);
  const tasks = new Map(ideas.tasks.map((task) => [task.promptId, task]));
  const defaultAsk = assistant && (askByDefault || (solo && requestMode(draft.text) !== 'ask'));
  const toJarwiz = addressing.test(draft.text) || (draft.ask ?? defaultAsk);
  const replies = new Set(state.messages.map((entry) => entry.replyTo));

  function update(next: typeof draft) {
    latestDraft.current = next;
    saveUiDraft(key, next);
    setDraft(next);
  }
  useEffect(() => {
    if (!focus) return;
    const current = latestDraft.current;
    if ('prompt' in focus) {
      if (!current.text.trim()) update({ ...current, ask: true, text: focus.prompt });
    } else {
      update({ ...current, target: focus.id, title: focus.title, selection: focus.selection, ask: true, text: focus.text ?? current.text });
    }
    consumeFocus?.();
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Board message"]')?.focus());
  }, [focus]);
  function pendingMessage(value: typeof retry) { setRetry(value); saveUiDraft(pendingKey, value); }
  async function send(action?: Extract<Action, { type: 'message' }>) {
    if (pending || disabled) return;
    const value = latestDraft.current;
    const text = value.text.replace(addressing, '').trim();
    const entry = action ?? { type: 'message', id: crypto.randomUUID(), text, ask: toJarwiz, cardId: target?.id, selection: target && value.selection };
    if (!entry.text) return;
    setPending(true);
    setError('');
    pendingMessage(entry);
    try {
      await act(entry);
      pendingMessage(null);
      const saved = readUiDraft(key, value);
      if (latestDraft.current === value && saved.text === value.text && saved.target === value.target && saved.ask === value.ask) {
        update({ text: '', target: '', ask: null });
      }
      if (entry.ask && assistant) void invoke(entry.id, { text: entry.text }).catch((failure) => setError(failure.message));
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not send your message.'); }
    finally { setPending(false); }
  }

  return <>
    <Transcript storageKey={'jz-chat-scroll:' + boardId} version={state.revision + ':' + busy}>
      {state.messages.length === 0 && <div className="jz-chat-empty">
        <MessageSquare size={21} /><h3>Start a conversation</h3><p>Discuss this board or ask @Jarwiz to run the team.</p>
      </div>}
      {state.messages.map((entry) => {
        const task = tasks.get(entry.replyTo ?? entry.id);
        return <div className="jz-chat-entry" key={entry.id}>
        <Note note={entry}>
          {entry.reference && <ReferenceButton cardId={entry.reference.cardId} fallback={entry.reference.title}
            editor={editor} reveal={reveal} />}
        </Note>
        {entry.proposal && <ProposalView message={entry} editor={editor} disabled={disabled} act={act} reveal={reveal} />}
        {entry.replyTo && task?.results?.map((result) => <ReferenceButton key={result.cardId} cardId={result.cardId} fallback={result.title} editor={editor} reveal={reveal} />)}
        {entry.replyTo && task?.sources?.length ? <details className="jz-task-sources"><summary>Used from this board</summary>
          {task.sources.map((source) => <button className="jz-reference" type="button" key={source.cardId} onClick={() => reveal(source.cardId)}>{source.title} · r{source.revision}</button>)}
        </details> : null}
        {entry.ask && task && task.status !== 'completed' && <div className="jz-assistant-feedback">
          <span role="status">{task.error ?? (task.status === 'queued' ? 'Queued' : 'Working…')}</span>
          {task.requestedBy.id === author.id && <button className="jz-quiet" type="button" disabled={disabled}
            onClick={() => void control(task.id, task.status === 'queued' || task.status === 'running' ? 'cancel' : 'resume').catch((failure) => setError(failure.message))}>
            {task.status === 'queued' || task.status === 'running' ? 'Cancel' : 'Resume task'}</button>}
        </div>}
        {entry.ask && !task && !replies.has(entry.id) && (entry.turnError || !busy) && <div className="jz-assistant-feedback">
          <span>{entry.turnError ?? (assistant ? 'Reply pending' : 'Jarwiz is unavailable')}</span>
          {entry.author.id === author.id && assistant && <button className="jz-quiet" type="button" disabled={busy || disabled}
            onClick={() => void invoke(entry.id, { text: entry.text }).catch((failure) => setError(failure.message))}>Retry reply</button>}
        </div>}
        {room && ideas.decisions.filter((decision) => decision.promptId === entry.id && decision.status !== 'open').map((decision) =>
          <Suspense key={decision.id} fallback={null}><DecisionCard room={room} decision={decision} disabled={disabled} reveal={reveal} research={research} /></Suspense>)}
      </div>; })}
      {room && ideas.decisions.filter((decision) => decision.status === 'open').map((decision) =>
        <Suspense key={decision.id} fallback={null}><DecisionCard room={room} decision={decision} disabled={disabled} reveal={reveal} research={research} /></Suspense>)}
      {busy && <p className="jz-chat-status" role="status">Jarwiz is working…</p>}
    </Transcript>
    <div className="jz-chat-bottom">
      {choosing && <div className="jz-card-picker">
        <label className="jz-picker-label">Find a card<input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        {cards.filter((shape) => info(shape).title.toLowerCase().includes(query.trim().toLowerCase())).map((shape) =>
          <button type="button" className="jz-nav-row" key={shape.id} onClick={() => {
            const card = info(shape); update({ ...draft, target: card.id, title: card.title, selection: undefined }); setChoosing(false); setQuery('');
          }}>{shape.type === 'code-card' ? <Code2 size={14} /> : <Type size={14} />}<span>{info(shape).title}</span></button>)}
      </div>}
      {target && <div className="jz-draft-reference">
        <span title={draft.selection}>{target.title}{draft.selection && ' · Selected text'}</span>
        <button className="jz-icon" aria-label="Remove card reference" type="button" onClick={() => update({ ...draft, target: '-', title: undefined, selection: undefined })}><X size={13} /></button>
      </div>}
      {error && <p role="alert" className="jz-problem">{error}</p>}
      {pending && <p role="status" className="jz-send-pending">Sending…</p>}
      {retry && !pending && !state.messages.some((entry) => entry.id === retry.id) && <button type="button"
        className="jz-quiet" disabled={disabled} onClick={() => void send(retry)}>Retry message</button>}
      <Composer text={draft.text} change={(text) => update({ ...draft, text })} send={() => void send()}
        label="Board message" disabled={pending || disabled}>
        <button className="jz-icon" type="button" title="Reference card" aria-label="Reference card" aria-expanded={choosing}
          disabled={!cards.length} onClick={() => setChoosing((previous) => !previous)}><Paperclip size={16} /></button>
        <button className="jz-quiet jz-ask-target" type="button" title="Ask Jarwiz, the Agent Manager" aria-pressed={toJarwiz}
          onClick={() => update({ ...draft, ask: !toJarwiz })}><AtSign size={15} />Jarwiz</button>
        {profile ? <button type="button" className="jz-quiet jz-profile-name" onClick={profile} title="Display name">{author.name}</button>
          : <span className="jz-chat-member-name">{author.name}</span>}
      </Composer>
    </div>
  </>;
}

function ReferenceButton({ cardId, fallback, editor, reveal }: { cardId: string; fallback: string; editor: Editor | null; reveal: (id: string) => void }) {
  const shape = useValue('referenced card', () => editor?.getShape(cardId as TLShapeId), [editor, cardId]);
  return <button type="button" className="jz-reference" title="View card on canvas" onClick={() => reveal(cardId)}>
    {isCard(shape) && shape.type === 'code-card' ? <Code2 size={13} /> : <Type size={13} />}<span>{fallback || (isCard(shape) ? cardTitle(shape) : 'Card')}</span></button>;
}

function ProposalView({ message, editor, disabled, act, reveal }: {
  message: ChatMessage; editor: Editor | null; disabled: boolean; act: ChatProps['act']; reveal: ChatProps['reveal'];
}) {
  const proposal = message.proposal!;
  const target = useValue('proposal target', () => proposal.action === 'edit'
    ? editor?.getShape(proposal.cardId as TLShapeId) : undefined, [editor, proposal]);
  const stale = proposal.action === 'edit' && (!isCard(target) || !matchesContent(snapshotContent(target), proposal.base));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  return <div className="jz-proposal">
    <div className="jz-proposal-heading">{proposal.action === 'add' ? 'Suggested card' : 'Suggested edit'}<strong>{proposal.content.title || 'Untitled'}</strong></div>
    <details>
      <summary>Review {proposal.action === 'edit' ? 'change' : 'card'}</summary>
      {proposal.action === 'edit' && <div className="jz-proposal-source"><span>Before · {proposal.base.title || 'Untitled'}</span><pre>{proposal.base.text}</pre></div>}
      <div className="jz-proposal-source"><span>{proposal.action === 'edit' ? 'After' : 'Content'}</span><pre>{proposal.content.text}</pre></div>
    </details>
    {message.applied ? <div className="jz-proposal-actions">
      <span><Check size={13} />Applied by {message.applied.author.name}</span>
      <ReferenceButton cardId={message.applied.cardId} fallback={proposal.content.title} editor={editor} reveal={reveal} />
    </div> : stale ? <p className="jz-problem">This card has changed. Ask for a new suggestion.</p>
      : <button className="jz-button" type="button" disabled={disabled || pending || !editor} onClick={async () => {
        if (!editor || pending) return;
        const { midX, midY } = editor.getViewportPageBounds();
        setPending(true); setError('');
        try { await act({ type: 'apply', id: crypto.randomUUID(), messageId: message.id, point: { x: midX, y: midY } }); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not apply this suggestion.'); }
        finally { setPending(false); }
      }}>{pending ? 'Applying…' : proposal.action === 'add' ? 'Add to board' : 'Apply edit'}</button>}
    {error && <p role="alert" className="jz-problem">{error}</p>}
  </div>;
}

function Comments({ boardId, linkBoardId, editor, state, view, onComment, reveal, act, disabled, room }: ChatProps & {
  view: CommentView; onComment: (view: CommentView) => void;
}) {
  const threads = state.threads.filter((thread) => thread.card.cardId === view.cardId);
  const thread = threads.find((entry) => entry.id === view.threadId);
  const shape = useValue('commented card', () => editor?.getShape(view.cardId as TLShapeId), [editor, view.cardId]);
  const title = view.title || threads[0]?.card.title || (isCard(shape) ? cardTitle(shape) : 'Card removed');
  const activeCard = isCard(shape) || !!(room && (view.title || threads[0]));
  const [selection, setSelection] = useState<'list' | 'thread' | 'new'>(thread ? 'thread' : threads.length ? 'list' : 'new');

  function select(mode: typeof selection, next?: Thread) {
    setSelection(mode);
    onComment({ cardId: view.cardId, threadId: next?.id, title });
  }

  return <>
    <div className="jz-comment-context">
      <button type="button" className="jz-quiet" aria-label="View commented card" disabled={!activeCard} onClick={() => reveal(view.cardId)}>{title}</button>
      {selection === 'thread' && thread && <button className="jz-icon" aria-label="Copy thread link" title="Copy thread link" type="button" onClick={() => {
        const url = new URL(location.href);
        url.searchParams.set('board', linkBoardId);
        url.searchParams.set('thread', thread.id);
        url.hash = '';
        void navigator.clipboard.writeText(url.href).catch(() => {});
      }}><Link2 size={15} /></button>}
    </div>
    {selection === 'list' ? <>
      <div className="jz-thread-list">
        {threads.map((entry) => <button key={entry.id} type="button" className="jz-thread-row" onClick={() => select('thread', entry)}>
          <strong>{entry.notes[0]?.text}</strong><span>{entry.closed ? 'Resolved' : 'Open'} · {entry.notes.length} {entry.notes.length === 1 ? 'note' : 'notes'}</span>
        </button>)}
      </div>
      {activeCard && <div className="jz-chat-bottom"><button className="jz-button" type="button" disabled={disabled}
        onClick={() => select('new')}>New thread</button></div>}
    </> : <ThreadView key={thread?.id ?? 'new'} boardId={boardId} cardId={view.cardId}
      thread={thread} activeCard={activeCard} act={act} disabled={disabled} back={() => select('list')}
      onCreated={(created) => select('thread', created)} />}
  </>;
}

function ThreadView({ boardId, cardId, thread, activeCard, disabled, act, onCreated, back }: {
  boardId: string; cardId: string; thread?: Thread; activeCard: boolean; disabled: boolean;
  act: ChatProps['act']; onCreated: (thread: Thread) => void; back: () => void;
}) {
  const key = 'jz-comment-draft:' + boardId + ':' + (thread?.id ?? cardId);
  const [draft, setDraft] = useState(() => readUiDraft(key, ''));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const retry = useRef<Action | null>(null);
  async function run(action: Action) {
    if (pending || disabled) return;
    setPending(true); setError('');
    try {
      const next = await act(action);
      retry.current = null;
      if (action.type !== 'resolve') {
        setDraft((current) => {
          if (current !== draft) return current;
          saveUiDraft(key, '');
          return '';
        });
        const created = next.threads.find((entry) => entry.id === action.id);
        if (action.type === 'thread' && created) onCreated(created);
      }
    } catch (failure) {
      retry.current = action.type === 'resolve' ? null : action;
      setError(failure instanceof Error ? failure.message : 'Could not save your comment.');
    } finally { setPending(false); }
  }
  return <>
    <div className="jz-thread-head">
      <button type="button" className="jz-quiet" onClick={back}><ArrowLeft size={14} />Threads</button>
      {thread && <button type="button" className="jz-quiet" disabled={disabled || pending}
        onClick={() => void run({ type: 'resolve', id: crypto.randomUUID(), threadId: thread.id, closed: !thread.closed, revision: thread.revision })}>
        {thread.closed ? 'Reopen' : 'Resolve'}
      </button>}
    </div>
    <Transcript storageKey={'jz-thread-scroll:' + boardId + ':' + (thread?.id ?? cardId)} version={thread?.revision ?? 0}>
      {thread?.notes.map((note) => <Note key={note.id} note={note} />)}
      {thread?.closed && <p className="jz-chat-status">Resolved by {thread.closed.author.name}</p>}
      {!activeCard && <p className="jz-chat-status">Card removed</p>}
    </Transcript>
    <div className="jz-chat-bottom">
      {error && <p className="jz-problem" role="alert">{error}</p>}
      {!thread?.closed && (thread || activeCard) && <Composer label={thread ? 'Write a reply' : 'Write a comment'} text={draft}
        disabled={disabled || pending}
        change={(text) => { setDraft(text); saveUiDraft(key, text); retry.current = null; }}
        send={() => {
          const id = crypto.randomUUID();
          void run(retry.current ?? (thread ? { id, type: 'note', threadId: thread.id, text: draft.trim() }
            : { id, type: 'thread', cardId, text: draft.trim() }));
        }} />}
    </div>
  </>;
}
