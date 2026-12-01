import { lazy, Suspense, useEffect, useState } from 'react';
import { stopEventPropagation } from 'tldraw';
import { FileText, Maximize2, Play, RotateCcw } from 'lucide-react';
import type { VariantInfo, VisualSpec } from '@jarwiz/shared';
import { boardRequest, boardUrl } from '../lib/boardApi';

const Visual = lazy(() => import('./IdeaVisual'));
export const assetUrl = (room: string, id: string) => boardUrl(room, '/ideas/assets/' + id);

export function VisualBlock({ visual }: { visual: VisualSpec }) {
  return <Suspense fallback={<p>{visual.alt}</p>}><Visual visual={visual} /></Suspense>;
}

export function IdeaAttachments({ room, variant }: { room: string; variant: VariantInfo }) {
  return <>
    {variant.assets?.map((asset) => <figure className="jz-reference-asset" key={asset.id}>
      {asset.mediaType.startsWith('image/') ? <img src={assetUrl(room, asset.id)} alt={asset.label || asset.name} loading="lazy" />
        : <a href={assetUrl(room, asset.id)} download={asset.name} onPointerDown={stopEventPropagation}><FileText size={15} />{asset.name}</a>}
      {asset.warning && <figcaption>{asset.warning}</figcaption>}
    </figure>)}
    {variant.visual && <VisualBlock visual={variant.visual} />}
    {variant.research?.length ? <details className="jz-research-sources" open><summary>Sources</summary>
      <ul>{variant.research.map(({ url, title, at }) => <li key={url}>
        <a href={url} target="_blank" rel="noreferrer" onPointerDown={stopEventPropagation}>{title}</a>
        <small> · {new Date(at).toLocaleDateString()}</small>
      </li>)}</ul>
    </details> : null}
  </>;
}

/** Uses the original Jarwiz preview's srcDoc approach, with a bundle scoped to this board. */
export function PrototypePreview({ room, id, title, expanded, onExpand }: {
  room: string; id: string; title: string; expanded?: boolean; onExpand?: () => void;
}) {
  const [playing, setPlaying] = useState(false);
  const [reset, setReset] = useState(0);
  const [loaded, setLoaded] = useState<{ id: string; html: string }>();
  const [error, setError] = useState('');
  const active = playing || expanded;
  useEffect(() => {
    if (!active || loaded?.id === id) return;
    const life = new AbortController();
    setError('');
    void boardRequest<{ html: string }>(assetUrl(room, id), undefined, life.signal)
      .then(({ html }) => { if (!life.signal.aborted) setLoaded({ id, html }); })
      .catch((failure) => { if (!life.signal.aborted) setError(failure.message); });
    return () => life.abort();
  }, [active, room, id, loaded?.id, reset]);

  return <div className={'jz-prototype-view' + (expanded ? ' jz-prototype-expanded' : '')} onPointerDown={stopEventPropagation} onWheel={stopEventPropagation}>
    <div className="jz-prototype-tools">
      <span>Sample data</span>
      {active && <button type="button" className="jz-icon" aria-label="Restart preview" onClick={() => setReset((count) => count + 1)}><RotateCcw size={14} /></button>}
      {onExpand && <button type="button" className="jz-icon" aria-label="Open larger preview" onClick={onExpand}><Maximize2 size={14} /></button>}
    </div>
    {active && loaded?.id === id ? <iframe key={reset} title={title + ' preview'} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={loaded.html} />
      : <div className="jz-preview-idle">
        {error ? <><p role="alert">{error}</p><button className="jz-button" type="button" onClick={() => setReset((count) => count + 1)}>Retry preview</button></>
          : active ? <span role="status">Opening preview…</span>
          : <button className="jz-button" type="button" onClick={() => setPlaying(true)}><Play size={15} /> Try prototype</button>}
      </div>}
  </div>;
}
