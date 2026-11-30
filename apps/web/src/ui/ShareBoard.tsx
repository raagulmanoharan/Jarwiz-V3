import { useEffect, useRef, useState } from 'react';
import { Copy, X } from 'lucide-react';

export function ShareBoard({ room, owner, share, revoke, close }: {
  room?: string; owner: boolean;
  share: () => Promise<string>; revoke: () => Promise<void>; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [link, setLink] = useState('');
  const [issue, setIssue] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);

  async function create() {
    setBusy(true); setIssue(''); setNotice('');
    try { setLink(await share()); }
    catch (failure) { setIssue(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  }

  return <dialog className="jz-lean-dialog jz-share-dialog" ref={dialog} aria-label="Share board"
    onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
    <header><h2>Share board</h2><button type="button" className="jz-icon" aria-label="Close share" disabled={busy} onClick={close}><X size={16} /></button></header>
    {owner ? <>
      <p>People with the invitation can edit this board and read its chat and comments.</p>
      {link ? <div className="jz-share-row">
        <input className="jz-share-link" value={link} aria-label="Board invitation" readOnly onFocus={(event) => event.target.select()} />
        <button className="jz-button" type="button" onClick={async () => {
          try { await navigator.clipboard.writeText(link); setNotice('Link copied.'); }
          catch { setNotice('Select the invitation link to copy it.'); }
        }}><Copy size={14} />Copy</button>
      </div> : <button className="jz-button jz-primary" type="button" disabled={busy} onClick={() => void create()}>
        {busy ? 'Creating…' : 'Create invitation link'}</button>}
      {room && (confirm
        ? <div><p>Remove all guests and close this invitation?</p><div className="jz-dialog-actions">
          <button type="button" className="jz-button" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
          <button type="button" className="jz-button" disabled={busy} onClick={async () => {
            setBusy(true); setIssue('');
            try { await revoke(); setConfirm(false); setLink(''); setNotice('Guest access revoked.'); }
            catch (failure) { setIssue(failure instanceof Error ? failure.message : String(failure)); }
            finally { setBusy(false); }
          }}>Revoke guest access</button>
        </div></div>
        : <button className="jz-quiet" type="button" disabled={busy} onClick={() => setConfirm(true)}>Manage guest access</button>)}
    </> : <p>The board owner manages invitations.</p>}
    {notice && <p role="status">{notice}</p>}
    {issue && <p className="jz-problem" role="alert">{issue}</p>}
  </dialog>;
}
