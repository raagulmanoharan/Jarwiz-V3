import { useEffect, useState } from 'react';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { Doc } from 'yjs';
import { stopEventPropagation } from 'tldraw';
import type { Author } from '@jarwiz/shared';
import { boardRequest, boardUrl } from '../lib/boardApi';
import { RichDocEditor } from './RichDocEditor';

const formats = [['bold', 'Bold'], ['italic', 'Italic'], ['bullets', 'List'], ['checklist', 'Checklist'], ['table', 'Table']] as const;

export function SharedTextEditor({ room, variant, title, author, close, ask }: {
  room: string; variant: string; title: string; author: Author; close: () => void; ask?: (selection: string) => void;
}) {
  const [initialTitle] = useState(title);
  const [name, setName] = useState(title);
  const [connection, setConnection] = useState<{ document: Doc; provider: HocuspocusProvider }>();
  const [ready, setReady] = useState(false);
  const [online, setOnline] = useState(false);
  const [dirty, setDirty] = useState(0);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const [section, setSection] = useState('');

  useEffect(() => {
    const document = new Doc();
    const url = new URL(boardUrl(room, '/documents/' + encodeURIComponent(variant)), location.origin);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const provider = new HocuspocusProvider({
      url: url.href, name: room + '/' + variant, document, token: '',
      onSynced: ({ state }) => { if (state) { setReady(true); setProblem(''); } },
      onStatus: ({ status }) => setOnline(status === 'connected'),
      onUnsyncedChanges: ({ number }) => setDirty(number),
      onAuthenticationFailed: () => setProblem('This shared document is unavailable. Reopen the card to try again.'),
    });
    setConnection({ document, provider });
    return () => { provider.destroy(); document.destroy(); };
  }, [room, variant]);

  async function done() {
    if (!ready || !online || dirty || saving || problem) return;
    if (name === initialTitle) { close(); return; }
    setSaving(true);
    try {
      await boardRequest(boardUrl(room, '/ideas/title'), { variant, title: name, previous: initialTitle });
      close();
    } catch (error) { setProblem(error instanceof Error ? error.message : String(error)); }
    finally { setSaving(false); }
  }

  return <form className="jz-lean-card-editor" onSubmit={(event) => { event.preventDefault(); void done(); }}
    onPointerDown={stopEventPropagation} onPointerMove={stopEventPropagation} onPointerUp={stopEventPropagation}
    onKeyDown={(event) => {
      event.stopPropagation();
      if (event.key === 'Escape' || ((event.metaKey || event.ctrlKey) && event.key === 'Enter')) {
        event.preventDefault(); void done();
      }
    }}>
    <div className="jz-card-editor-fields"><input aria-label="Card title" maxLength={120} value={name}
      onChange={(event) => { setName(event.target.value); setProblem(''); }} placeholder="Text title" /></div>
    <div className="jz-card-edit-body" onWheel={(event) => event.stopPropagation()}>
      {ready && connection ? <RichDocEditor initialMarkdown="" collaboration={{ ...connection, name: author.name }}
        formats={formats} onChange={() => {}} onSelection={setSection} /> : <p className="jz-inline-hint">Opening shared text…</p>}
    </div>
    <div className="jz-card-edit-foot">
      {problem && <span className="jz-problem" role="alert">{problem}</span>}
      {ready && !online && <span className="jz-inline-hint">Reconnecting…</span>}
      {dirty > 0 && <span className="jz-inline-hint" role="status">Saving…</span>}
      {ask && section && <button type="button" className="jz-quiet" disabled={!!dirty || !online}
        onMouseDown={(event) => event.preventDefault()} onClick={() => ask(section)}>Ask about selection</button>}
      {problem && !dirty && <button type="button" className="jz-quiet" onClick={close}>Close</button>}
      <button type="submit" className="jz-button jz-primary" disabled={!ready || !online || !!dirty || saving || !!problem}>Done</button>
    </div>
  </form>;
}
