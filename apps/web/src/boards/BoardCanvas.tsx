import { useEffect, useMemo, useRef, useState } from 'react';
import { LayoutDashboard } from 'lucide-react';
import { getAssetUrlsByImport } from '@tldraw/assets/imports.vite';
import {
  TldrawEditor, HandTool, SelectTool, ZoomTool, defaultOverlayUtils, useValue,
  type Editor, type TldrawEditorProps, type TLShapeId,
} from 'tldraw';
import { snapshotContent, matchesContent, type CardContent } from '@jarwiz/shared';
import type { Board } from './boardStore';
import { downloadLegacyBoard, leanPersistenceKey, prepareLocalBoard } from './leanMigration';
import { leanShapeUtils, isCard, type CodeCardShape, type DocCardShape } from '../shapes/leanCards';
import { CardScopeContext, type CardScope } from '../shapes/cardScope';
import { getTheme, subscribeTheme } from '../ui/theme';
import { createCard, ToolRail } from '../ui/ToolRail';

const assets = getAssetUrlsByImport();
const tools = [SelectTool, HandTool, ZoomTool];
const licenseKey = import.meta.env.VITE_TLDRAW_LICENSE_KEY || undefined;

export function commitLocalCard(editor: Editor, id: TLShapeId, expected: CardContent, next: CardContent, extra?: { proposalId: string }) {
  const current = editor.getShape(id);
  if (!isCard(current)) throw new Error('This card has been removed.');
  if (!matchesContent(snapshotContent(current), expected)) throw new Error('This card changed. Copy your draft before reloading.');
  const meta = { ...current.meta, jzContentVersion: (snapshotContent(current).revision ?? 0) + 1,
    ...(extra ? { jzAppliedProposal: extra.proposalId, jzAppliedAt: Date.now() } : {}) };
  editor.markHistoryStoppingPoint('edit card');
  const props = { text: next.text, title: next.title };
  if (current.type === 'code-card') {
    editor.updateShape<CodeCardShape>({ id, type: current.type, meta, props: { ...props, language: next.language ?? '' } });
  } else {
    editor.updateShape<DocCardShape>({ id, type: current.type, meta, props });
  }
}

type StoreOptions = { user?: TldrawEditorProps['user'] } & (
  | { store: NonNullable<TldrawEditorProps['store']>; persistenceKey?: never }
  | { store?: undefined; persistenceKey: string }
);

type CanvasProps = {
  editor: Editor | null;
  board: Board;
  onMount: (editor: Editor | null) => void;
  readonly: boolean;
  counts: ReadonlyMap<string, number>;
  openComments: CardScope['openComments'];
  ideas?: CardScope['ideas'];
  roomId?: string;
  author?: CardScope['author'];
  focus?: CardScope['focus'];
  showVariants?: CardScope['showVariants'];
  undo?: CardScope['undo'];
  addReference?: (file: File, point?: { x: number; y: number }) => Promise<void>;
  createPrototype?: () => void;
  commit: CardScope['commit'];
};

function CanvasStatus({ editor, readonly, addReference, createPrototype }: {
  editor: Editor; readonly: boolean; addReference?: (file: File) => void; createPrototype?: () => void;
}) {
  const empty = useValue('empty canvas', () => editor.getCurrentPageShapes().length === 0, [editor]);
  return <>
    <ToolRail editor={editor} readonly={readonly} addReference={addReference} createPrototype={createPrototype} />
    {empty && <div className="jz-lean-empty">
      <span className="jz-empty-icon"><LayoutDashboard size={20} aria-hidden /></span>
      <h2>Empty board</h2><p>Start with a thought or add a reference.</p>
    </div>}
  </>;
}

export function BoardCanvas({ board, editor, onMount, readonly, counts, openComments, commit, ideas, roomId, author, focus, showVariants, undo, addReference, createPrototype, ...storeOptions }:
  CanvasProps & StoreOptions) {
  const [notice, setNotice] = useState('');
  const upload = useMemo(() => addReference && ((file: File, point?: { x: number; y: number }) => {
    setNotice('Adding reference…');
    void addReference(file, point).then(() => setNotice('')).catch((error) => setNotice(error.message));
  }), [addReference]);
  const uploadRef = useRef(upload);
  uploadRef.current = upload;
  const scope = useMemo<CardScope>(() => ({ boardId: board.id, counts, openComments, commit, readonly, ideas, room: roomId, author, focus, showVariants, undo }),
    [board.id, counts, openComments, commit, readonly, ideas, roomId, author, focus, showVariants, undo]);
  useEffect(() => {
    if (!editor) return;
    const instance = editor.getInstanceState();
    if (instance.isReadonly !== readonly) editor.updateInstanceState({ isReadonly: readonly });
  }, [editor, readonly]);

  return <div className="jz-lean-canvas" role="region" aria-label="Board canvas">
    <CardScopeContext.Provider value={scope}>
      <TldrawEditor {...storeOptions} shapeUtils={leanShapeUtils} tools={tools} overlayUtils={defaultOverlayUtils}
        initialState="select" licenseKey={licenseKey} assetUrls={assets}
        onMount={(current) => {
          current.user.updateUserPreferences({ colorScheme: getTheme() });
          const unsubscribe = subscribeTheme(() => current.user.updateUserPreferences({ colorScheme: getTheme() }));
          if (import.meta.env.DEV) (window as unknown as { editor?: Editor }).editor = current;
          const container = current.getContainer();
          function keys(event: KeyboardEvent) {
            const target = event.target as HTMLElement | null;
            if (target?.closest('input, textarea, [contenteditable], button') || current.getEditingShapeId()) return;
            if ((event.metaKey || event.ctrlKey) && !event.altKey) {
              if (event.key.toLowerCase() === 'z') {
                event.preventDefault();
                if (!current.getIsReadonly()) event.shiftKey ? current.redo() : current.undo();
              } else if (event.key.toLowerCase() === 'd' && !current.getIsReadonly()) {
                event.preventDefault();
                current.markHistoryStoppingPoint('duplicate cards');
                current.duplicateShapes(current.getSelectedShapeIds(), { x: 24, y: 24 });
              } else if (event.key.toLowerCase() === 'a') {
                event.preventDefault();
                current.select(...current.getCurrentPageShapeIds());
              }
              return;
            }
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            if (event.key.toLowerCase() === 'v') current.setCurrentTool('select');
            if (event.key.toLowerCase() === 'h') current.setCurrentTool('hand');
            if (event.key === '0') current.zoomToFit();
          }
          function paste(event: ClipboardEvent) {
            if ((event.target as HTMLElement | null)?.closest('input, textarea, [contenteditable]') || current.getEditingShapeId()) return;
            const text = event.clipboardData?.getData('text/plain');
            event.preventDefault();
            if (current.getIsReadonly()) return;
            const file = event.clipboardData?.files[0];
            if (file && uploadRef.current) uploadRef.current(file);
            else if (text?.trim()) createCard(current, 'doc-card', { title: '', text: text.slice(0, 40_000) });
          }
          function drop(event: DragEvent) {
            event.preventDefault();
            const file = event.type === 'drop' ? event.dataTransfer?.files[0] : undefined;
            if (file && !current.getIsReadonly()) uploadRef.current?.(file, current.screenToPage({ x: event.clientX, y: event.clientY }));
          }
          container.addEventListener('keydown', keys);
          container.addEventListener('paste', paste);
          container.addEventListener('dragover', drop);
          container.addEventListener('drop', drop);
          onMount(current);
          return () => {
            unsubscribe();
            container.removeEventListener('keydown', keys);
            container.removeEventListener('paste', paste);
            container.removeEventListener('dragover', drop);
            container.removeEventListener('drop', drop);
            if (import.meta.env.DEV) delete (window as unknown as { editor?: Editor }).editor;
            onMount(null);
          };
        }} />
    </CardScopeContext.Provider>
    {editor && <CanvasStatus editor={editor} readonly={readonly} addReference={upload} createPrototype={createPrototype} />}
    {notice && <button className="jz-canvas-notice" onClick={() => setNotice('')} role="status">{notice} ×</button>}
  </div>;
}

export function LocalCanvas(props: CanvasProps) {
  const [ready, setReady] = useState<{ archived: boolean; recovered: number } | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    prepareLocalBoard(props.board.id).then((result) => { if (active) setReady(result); })
      .catch((failure: unknown) => {
        if (active) setError(failure instanceof Error ? failure.message : 'The board could not be opened.');
      });
    return () => { active = false; };
  }, [props.board.id, attempt]);

  if (error) return <div className="jz-board-state" role="alert"><h2>Couldn’t open this board</h2><p>{error}</p>
    <button className="jz-button" onClick={() => { setError(''); setAttempt((value) => value + 1); }}>Retry</button>
    <button className="jz-button" onClick={() => void downloadLegacyBoard(props.board).catch((failure) => setError(failure.message))}>Download legacy board</button>
  </div>;
  if (!ready) return <div className="jz-board-state" role="status">Opening board…</div>;
  return <div className="jz-local-canvas">
    <BoardCanvas {...props} persistenceKey={leanPersistenceKey(props.board.id)} />
    {ready.archived && <button className="jz-legacy-backup" type="button"
      onClick={() => void downloadLegacyBoard(props.board).catch((failure) => setError(failure.message))}>
      Download legacy board{ready.recovered ? ' (' + ready.recovered + ' legacy shapes)' : ''}
    </button>}
  </div>;
}
