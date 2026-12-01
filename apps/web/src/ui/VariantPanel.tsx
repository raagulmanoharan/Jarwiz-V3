import { useEffect, useRef, useState } from 'react';
import { Check, GitBranch, MessageSquare, Pencil, Plus, Sparkles, X } from 'lucide-react';
import type { Author, FamilyDetail, Variant } from '@jarwiz/shared';
import { boardRequest, boardUrl } from '../lib/boardApi';
import { DocMarkdown } from './DocMarkdown';
import { IdeaAttachments, PrototypePreview } from './IdeaContent';
import { SharedTextEditor } from './SharedTextEditor';

export interface JarwizFocus { id: string; title: string; selection?: string; text?: string }

export default function VariantPanel({ room, selected, revision, author, close, ask, comment, readonly }: {
  room: string; selected: string; revision: string; author: Author; close: () => void;
  ask: (focus: JarwizFocus) => void; comment: (id: string, title: string) => void; readonly: boolean;
}) {
  const [detail, setDetail] = useState<FamilyDetail>();
  const [primary, setPrimary] = useState(selected);
  const [compare, setCompare] = useState(false);
  const [secondary, setSecondary] = useState('');
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState('');
  const [limit, setLimit] = useState(20);
  const previousFocus = useRef(document.activeElement as HTMLElement | null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const forkRequest = useRef<{ variant: string; id: string } | null>(null);
  const endpoint = boardUrl(room, '/ideas/family?variant=' + encodeURIComponent(selected));

  useEffect(() => {
    closeButton.current?.focus();
    return () => { if (previousFocus.current?.isConnected) previousFocus.current.focus(); };
  }, []);
  useEffect(() => {
    const life = new AbortController();
    void boardRequest<FamilyDetail>(endpoint, undefined, life.signal)
      .then((value) => { if (!life.signal.aborted) setDetail(value); })
      .catch((failure) => { if (!life.signal.aborted) setProblem(failure.message); });
    return () => life.abort();
  }, [endpoint, revision]);

  const chosen = detail?.family.chosenId;
  const variants = detail?.variants ?? [];
  const focused = variants.find((variant) => variant.id === primary) ?? variants.find((variant) => variant.id === chosen);
  const other = variants.find((variant) => variant.id === secondary && variant.id !== focused?.id && !variant.archived)
    ?? variants.find((variant) => variant.id === chosen && variant.id !== focused?.id)
    ?? variants.find((variant) => variant.id !== focused?.id && !variant.archived);
  const depths = new Map<string, number>();
  const ordered: Variant[] = [];
  function walk(parent: string | undefined, depth: number) {
    for (const item of variants) if (item.parentId === parent) {
      depths.set(item.id, depth);
      ordered.push(item);
      walk(item.id, depth + 1);
    }
  }
  walk(undefined, 0);

  async function act(path: string, value: object) {
    setPending(true); setProblem('');
    try {
      const saved = await boardRequest<Variant>(boardUrl(room, '/ideas/' + path), value);
      if (path === 'variation') { setPrimary(saved.id); forkRequest.current = null; }
      setDetail(await boardRequest<FamilyDetail>(endpoint));
    } catch (error) { setProblem(error instanceof Error ? error.message : String(error)); }
    finally { setPending(false); }
  }

  return <section className="jz-variant-panel" role="region" aria-label="Variations" onKeyDown={(event) => {
    if (event.key === 'Escape' && !editing) { event.stopPropagation(); close(); }
  }}>
    <header className="jz-variant-header"><div><GitBranch size={17} /><strong>Variations</strong></div>
      <button className="jz-icon" ref={closeButton} type="button" aria-label="Close variations" onClick={close}><X size={18} /></button>
    </header>
    {problem && <p className="jz-problem jz-variant-problem" role="alert">{problem}</p>}
    {!detail && !problem && <p role="status" className="jz-variant-problem">Opening variations…</p>}
    {detail && focused && <>
      <nav className="jz-variant-list" aria-label="Variation ancestry">
        {ordered.slice(0, limit).map((item) => <button className="jz-variant-row" type="button" key={item.id}
          style={{ paddingInlineStart: 10 + Math.min(depths.get(item.id) ?? 0, 6) * 12 }} aria-pressed={focused.id === item.id}
          onClick={() => { setPrimary(item.id); setEditing(false); }}>
          {item.parentId ? <GitBranch size={13} /> : null}<span>{item.label || item.title}</span>
          {item.archived ? <small>Archived</small> : item.id === chosen ? <small><Check size={12} /> On board</small> : null}
        </button>)}
        {ordered.length > limit && <button className="jz-quiet" type="button" onClick={() => setLimit((value) => value + 20)}>Show more</button>}
      </nav>
      <div className="jz-variant-actions">
        {focused.id !== chosen && !focused.archived && <button className="jz-button jz-primary" type="button" disabled={pending || readonly}
          onClick={() => void act('choose', { variant: focused.id, revision: detail.family.revision })}>Use this variation</button>}
        <button className="jz-button" type="button" disabled={pending || readonly || focused.archived} onClick={() => {
          if (forkRequest.current?.variant !== focused.id) forkRequest.current = { variant: focused.id, id: crypto.randomUUID() };
          void act('variation', { ...forkRequest.current, label: 'Variation ' + (detail.family.count + 1) });
        }}><Plus size={15} /> Make a variation</button>
        {other && <button className="jz-quiet" type="button" aria-pressed={compare} onClick={() => setCompare((value) => !value)}>Compare</button>}
      </div>
      {compare && other && <label className="jz-compare-picker">Compare with <select value={other.id} onChange={(event) => setSecondary(event.target.value)}>
        {variants.filter((item) => item.id !== focused.id && !item.archived).map((item) => <option key={item.id} value={item.id}>{item.label || item.title}</option>)}
      </select></label>}
      <div className={'jz-variant-previews' + (compare && other ? ' jz-compare' : '')}>
        <article className="jz-variant-preview" aria-label={focused.title}>
          <header><strong>{focused.title}</strong><small>{focused.parentId ? `Forked from ${variants.find(({ id }) => id === focused.parentId)?.label || variants.find(({ id }) => id === focused.parentId)?.title || 'source'} · revision ${focused.forkedRevision ?? 0}` : 'Original'}</small></header>
          {editing && focused.type === 'doc-card' ? <SharedTextEditor key={focused.id} room={room} variant={focused.id} title={focused.content.title}
            author={author} close={() => setEditing(false)} ask={(selection) => ask({ id: focused.id, title: focused.title, selection })} />
            : <VariantPreview room={room} item={focused} single={!compare} />}
        </article>
        {compare && other && <article className="jz-variant-preview" aria-label={other.title}><header><strong>{other.title}</strong></header><VariantPreview room={room} item={other} /></article>}
      </div>
      <footer className="jz-variant-actions jz-variant-footer">
        <button className="jz-quiet" type="button" disabled={focused.archived || readonly} onClick={() => ask({ id: focused.id, title: focused.title })}><Sparkles size={14} /> Ask Jarwiz</button>
        {focused.type === 'doc-card' && <button className="jz-quiet" type="button" disabled={editing || focused.archived || readonly} onClick={() => setEditing(true)}><Pencil size={14} /> Edit</button>}
        <button className="jz-quiet" type="button" disabled={focused.archived} onClick={() => comment(focused.id, focused.title)}><MessageSquare size={14} /> Comments</button>
        {focused.id !== chosen && !focused.archived && <button className="jz-quiet jz-variant-archive" type="button" disabled={readonly || pending}
          onClick={() => void act('archive', { variant: focused.id, revision: detail.family.revision })}>Archive</button>}
      </footer>
    </>}
  </section>;
}

function VariantPreview({ room, item, single }: { room: string; item: Variant; single?: boolean }) {
  return <div className="jz-variant-content">
    {item.prototype ? <PrototypePreview key={item.id} room={room} id={item.prototype} title={item.title} expanded={single} />
      : item.type === 'code-card' ? <pre>{item.content.text}</pre> : <><DocMarkdown content={item.content.text} /><IdeaAttachments room={room} variant={item} /></>}
  </div>;
}
