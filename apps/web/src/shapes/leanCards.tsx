import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  HTMLContainer, resizeBox, stopEventPropagation, useEditor, useIsEditing, useValue,
  type RecordProps, type TLResizeInfo, type TLShape,
} from 'tldraw';
import { Check, Code2, Copy, GitBranch, MessageSquare, Pencil, Play, Sparkles, Type, X } from 'lucide-react';
import { CARD_BODY_LIMIT, snapshotContent, leanCardProps, matchesContent, type CardContent, type CodeCardProps, type TextCardProps } from '@jarwiz/shared';
import { CardShapeUtil } from './CardShapeUtil';
import { CARD_RADIUS, roundedRectPath } from './cardGeometry';
import { deriveTitle } from './shapeTitle';
import { DocMarkdown } from '../ui/DocMarkdown';
import { RichDocEditor } from '../ui/RichDocEditor';
import { docHasSpecialSyntax } from '../ui/docBridge';
import { useCardScope } from './cardScope';
import { IdeaAttachments, PrototypePreview } from '../ui/IdeaContent';
import { trail } from '@jarwiz/chopin/trail';

const SharedTextEditor = lazy(() => import('../ui/SharedTextEditor').then(({ SharedTextEditor }) => ({ default: SharedTextEditor })));

export type DocCardProps = TextCardProps;

export type DocCardShape = TLShape<'doc-card'>;
export type CodeCardShape = TLShape<'code-card'>;
export type LeanCard = DocCardShape | CodeCardShape;
export const DOC_CARD_SIZE = { w: 360, h: 192 };
export const CODE_CARD_SIZE = { w: 390, h: 218 };

export function isCard(shape: TLShape | null | undefined): shape is LeanCard {
  return shape?.type === 'doc-card' || shape?.type === 'code-card';
}

export function cardTitle(shape: LeanCard): string {
  return shape.props.title || (shape.type === 'doc-card' ? deriveTitle(shape.props.text) || 'Text' : 'Code');
}

export class DocCardShapeUtil extends CardShapeUtil<DocCardShape> {
  static override type = 'doc-card' as const;
  static override props: RecordProps<DocCardShape> = leanCardProps['doc-card'];
  override getDefaultProps(): DocCardProps { return { ...DOC_CARD_SIZE, text: '', title: '', sourcePdfId: '' }; }
  override canEdit() { return true; }
  override hideRotateHandle() { return true; }
  override onResize(shape: DocCardShape, info: TLResizeInfo<DocCardShape>) {
    return resizeBox(shape, info, { minWidth: 220, minHeight: 132 });
  }
  override getIndicatorPath(shape: DocCardShape) {
    return roundedRectPath(shape.props.w, shape.props.h, CARD_RADIUS);
  }
  override component(shape: DocCardShape) {
    return <HTMLContainer><CardBody shape={shape} /></HTMLContainer>;
  }
}

export class CodeCardShapeUtil extends CardShapeUtil<CodeCardShape> {
  static override type = 'code-card' as const;
  static override props: RecordProps<CodeCardShape> = leanCardProps['code-card'];
  override getDefaultProps(): CodeCardProps { return { ...CODE_CARD_SIZE, text: '', title: '', language: '' }; }
  override canEdit() { return true; }
  override hideRotateHandle() { return true; }
  override onResize(shape: CodeCardShape, info: TLResizeInfo<CodeCardShape>) {
    return resizeBox(shape, info, { minWidth: 235, minHeight: 142 });
  }
  override getIndicatorPath(shape: CodeCardShape) {
    return roundedRectPath(shape.props.w, shape.props.h, CARD_RADIUS);
  }
  override component(shape: CodeCardShape) {
    return <HTMLContainer><CardBody shape={shape} /></HTMLContainer>;
  }
}

export const leanShapeUtils = [DocCardShapeUtil, CodeCardShapeUtil] as const;

function CardBody({ shape }: { shape: LeanCard }) {
  const editor = useEditor();
  const scope = useCardScope();
  const editing = useIsEditing(shape.id);
  const selected = useValue('card selected', () => editor.getSelectedShapeIds().includes(shape.id), [editor, shape.id]);
  const [feedback, setFeedback] = useState('');
  const [copied, setCopied] = useState(false);
  const applied = typeof shape.meta.jzAppliedAt === 'number' && Date.now() - shape.meta.jzAppliedAt < 3500;
  const family = scope.ideas?.families[shape.id];
  const variant = family?.chosen;
  const variantId = variant?.id ?? shape.id;
  const mark = variant?.highlights?.revision === variant?.revision ? variant?.highlights : undefined;
  const cardRef = useRef<HTMLElement>(null);
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    const element = cardRef.current;
    if (!element || !mark) { setChanged(false); return; }
    const key = 'jz-seen:' + scope.boardId + ':' + variantId + ':' + mark.revision;
    try { if (sessionStorage.getItem(key)) return; } catch { /* Mark remains local. */ }
    const marks = trail(() => setChanged(false));
    marks.add([key]);
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      marks.saw([key]); setChanged(true);
      try { sessionStorage.setItem(key, '1'); } catch { /* Mark remains local. */ }
      observer.disconnect();
    });
    observer.observe(element);
    return () => { observer.disconnect(); marks.dispose(); setChanged(false); };
  }, [mark?.revision, variantId, scope.boardId]);
  const code = shape.type === 'code-card';
  const count = scope.counts.get(variantId) ?? 0;
  const title = variant?.title ?? cardTitle(shape);
  function closeEditor() { editor.setEditingShape(null); editor.focus(); }

  async function toggleTask(line: number, checked: boolean) {
    const expected = snapshotContent(shape);
    const lines = expected.text.split('\n');
    const source = lines[line];
    if (!source || !/^- \[[ xX]\]/.test(source)) return;
    lines[line] = source.replace(/^- \[[ xX]\]/, checked ? '- [x]' : '- [ ]');
    try {
      await scope.commit(variantId, expected, { ...expected, text: lines.join('\n') });
      setFeedback('');
    } catch (error) { setFeedback(error instanceof Error ? error.message : String(error)); }
  }

  return (
    <section className={'jz-lean-card' + (code ? ' jz-lean-code' : '') + (selected ? ' is-selected' : '')}
      aria-label={title} data-jz-card={shape.id} data-variant={variantId} ref={cardRef}>
      <header className="jz-lean-card-head">
        <span className="jz-card-type" aria-label={variant?.prototype ? 'Prototype card' : code ? 'Code card' : 'Text card'}>{variant?.prototype ? <Play size={16} /> : code ? <Code2 size={16} /> : <Type size={16} />}</span>
        <span className="jz-lean-card-title">{title}</span>
        {!editing && <div className="jz-card-mini-actions" onPointerDown={stopEventPropagation}>
          {scope.focus && <button className="jz-icon" type="button" aria-label={'Ask Jarwiz about ' + title} title="Ask Jarwiz"
            onClick={() => scope.focus?.({ id: variantId, title })}><Sparkles size={14} /></button>}
          {!variant?.prototype && <button className="jz-icon" type="button" aria-label={'Edit ' + title} title="Edit card"
            disabled={scope.readonly} onClick={() => { editor.setCurrentTool('select'); editor.select(shape.id); editor.setEditingShape(shape.id); }}><Pencil size={14} /></button>}
          {code && !variant?.prototype && <button className="jz-icon" type="button" aria-label={'Copy code from ' + title} title="Copy code"
            onClick={async () => {
              try { await navigator.clipboard.writeText(shape.props.text); setCopied(true); }
              catch { setFeedback('Clipboard access is unavailable.'); }
            }}>{copied ? <Check size={14} /> : <Copy size={14} />}</button>}
        </div>}
      </header>
      {editing && !variant?.prototype ? (scope.room && scope.author && !code
        ? <Suspense fallback={<p className="jz-inline-hint">Opening shared text…</p>}><SharedTextEditor key={variantId} room={scope.room} variant={variantId} title={shape.props.title} author={scope.author}
          close={closeEditor} ask={scope.focus && ((selection) => { closeEditor(); scope.focus?.({ id: variantId, title, selection }); })} /></Suspense>
        : <CardEditor key={variantId} shape={shape} variant={variantId} />) : <>
        <div className="jz-lean-card-body" onWheel={(event) => {
          const target = event.currentTarget;
          if (!event.ctrlKey && !event.metaKey && (target.scrollHeight > target.clientHeight || code)) event.stopPropagation();
        }}>
          {variant?.prototype && scope.room ? <PrototypePreview key={variantId} room={scope.room} id={variant.prototype} title={title}
            onExpand={() => scope.showVariants?.(variantId)} /> : shape.props.text
            ? code ? <pre><code>{shape.props.text}</code></pre>
              : <DocMarkdown content={shape.props.text} onToggleTask={scope.readonly ? undefined : toggleTask} />
            : !variant?.assets?.length && !variant?.visual && <span className="jz-inline-hint">{code ? 'Double-click to add code' : 'Double-click to write'}</span>}
          {scope.room && variant && <IdeaAttachments room={scope.room} variant={variant} />}
        </div>
        <footer className="jz-lean-card-foot">
          {scope.showVariants && <button className="jz-card-comment jz-card-branches" type="button" aria-label={'Show variations for ' + title}
            onPointerDown={stopEventPropagation} onClick={() => scope.showVariants?.(variantId)}><GitBranch size={14} />{family?.count ? `${family.count} ${family.count === 1 ? 'variation' : 'variations'}` : 'Variations'}</button>}
          {mark && scope.undo && <button className="jz-quiet" type="button" onPointerDown={stopEventPropagation}
            onClick={() => void scope.undo?.(variantId, mark.revision).catch((error) => setFeedback(error.message))}>Undo update</button>}
          <button type="button" className="jz-card-comment" aria-label={'Comments on ' + title}
            onPointerDown={stopEventPropagation} onClick={() => scope.openComments(variantId, title)}>
            <MessageSquare size={13} />{count > 0 ? count + (count === 1 ? ' thread' : ' threads') : 'Comment'}
          </button>
        </footer>
        {feedback && <span className="jz-card-problem" role="alert">{feedback}</span>}
      </>}
      {(applied || changed) && <span className="jz-applied-flash" key={String(shape.meta.jzAppliedAt)} aria-hidden />}
    </section>
  );
}

const formats = [
  ['bold', 'Bold'], ['italic', 'Italic'], ['bullets', 'List'], ['checklist', 'Checklist'], ['table', 'Table'],
] as const;

function CardEditor({ shape, variant }: { shape: LeanCard; variant: string }) {
  const editor = useEditor();
  const scope = useCardScope();
  const code = shape.type === 'code-card';
  const key = 'jz-card-draft:' + scope.boardId + ':' + variant;
  const base = useRef(snapshotContent(shape));
  const [draft, setDraft] = useState<CardContent>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as { content: CardContent; base: CardContent } | null;
      if (saved && typeof saved.content?.text === 'string' && typeof saved.base?.text === 'string' && typeof saved.base.revision === 'number') {
        base.current = { ...saved.base, revision: saved.base.revision };
        return saved.content;
      }
    } catch { /* The editor can still open from the saved board. */ }
    return base.current;
  });
  const currentDraft = useRef(draft);
  const [raw, setRaw] = useState(() => code || docHasSpecialSyntax(draft.text));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const conflict = !matchesContent(snapshotContent(shape), base.current);
  function update(change: Partial<CardContent>) {
    const next = { ...currentDraft.current, ...change };
    currentDraft.current = next;
    setDraft(next);
    try { localStorage.setItem(key, JSON.stringify({ base: base.current, content: next })); }
    catch { /* A private browser can still save the active draft. */ }
  }
  function close() {
    try { localStorage.removeItem(key); } catch { /* Draft storage may be unavailable. */ }
    editor.setEditingShape(null);
    editor.focus();
  }
  async function save() {
    if (saving || scope.readonly) return;
    const next = currentDraft.current;
    if (matchesContent(base.current, next)) { close(); return; }
    setSaving(true);
    setError('');
    try { await scope.commit(variant, base.current, next); close(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); setSaving(false); }
  }
  return (
    <form className="jz-lean-card-editor" onSubmit={(event) => { event.preventDefault(); void save(); }}
      onPointerDown={stopEventPropagation} onPointerMove={stopEventPropagation} onPointerUp={stopEventPropagation}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') { event.preventDefault(); if (!saving) editor.setEditingShape(null); }
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); void save(); }
      }}>
      <div className="jz-card-editor-fields">
        <input aria-label="Card title" placeholder={code ? 'Code title' : 'Text title'} maxLength={120}
          value={draft.title} onChange={(event) => update({ title: event.target.value })} />
        {code && <input aria-label="Language" placeholder="Language" maxLength={40}
          value={draft.language ?? ''} onChange={(event) => update({ language: event.target.value })} />}
      </div>
      <div className="jz-card-edit-body" onWheel={(event) => event.stopPropagation()}>
        {raw
          ? <textarea autoFocus aria-label={code ? 'Code source' : 'Markdown'} spellCheck={!code}
              wrap={code ? 'off' : 'soft'} maxLength={CARD_BODY_LIMIT} value={draft.text}
              placeholder={code ? 'Write or paste code…' : 'Write something…'}
              onChange={(event) => update({ text: event.target.value })}
              onKeyDown={(event) => {
                if (!code || event.key !== 'Tab' || event.shiftKey) return;
                event.preventDefault();
                const input = event.currentTarget;
                const position = input.selectionStart;
                update({ text: input.value.slice(0, position) + '  ' + input.value.slice(input.selectionEnd) });
                requestAnimationFrame(() => input.setSelectionRange(position + 2, position + 2));
              }} />
          : <RichDocEditor initialMarkdown={draft.text} onChange={(text) => update({ text })}
              formats={formats} />}
      </div>
      <div className="jz-card-edit-foot">
        {!code && !raw && <button type="button" className="jz-quiet" onClick={() => setRaw(true)}>Markdown</button>}
        {conflict ? <span className="jz-problem">Card changed. Copy your draft before reloading.</span> : null}
        {error && <span className="jz-problem" role="alert">{error}</span>}
        <button type="button" className="jz-icon" aria-label="Discard card draft" title="Discard draft"
          disabled={saving} onClick={close}><X size={15} /></button>
        <button className="jz-button jz-primary" type="submit" disabled={saving || scope.readonly || conflict}>{saving ? 'Saving…' : 'Done'}</button>
      </div>
    </form>
  );
}
