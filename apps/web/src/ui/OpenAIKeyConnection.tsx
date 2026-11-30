import { useEffect, useState } from 'react';
import { boardRequest } from '../lib/boardApi';

export function OpenAIKeyConnection({ connected, busy, onChange }: {
  connected: boolean; busy: boolean; onChange: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  useEffect(() => {
    if (!dialog) return;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, [dialog]);

  async function update(apiKey?: string) {
    setPending(true);
    setError('');
    try {
      if (connected) await boardRequest('/api/openai/disconnect', {});
      else await boardRequest('/api/openai/connect', { apiKey });
      await onChange();
      setOpen(false);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not update the OpenAI connection.'); }
    finally { setPending(false); }
  }

  return <>
    <button className="jz-quiet" type="button" disabled={busy} onClick={() => { setError(''); setOpen(true); }}>
      {connected ? 'OpenAI connected' : 'OpenAI API key'}
    </button>
    {open && <dialog className="jz-lean-dialog" ref={setDialog} aria-label="OpenAI API key"
      onCancel={(event) => { event.preventDefault(); if (!pending) setOpen(false); }}>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (pending || busy) return;
        const form = event.currentTarget;
        const key = String(new FormData(form).get('apiKey') ?? '').trim();
        form.reset();
        void update(key);
      }}>
        <h2>OpenAI API key</h2>
        {connected
          ? <p>This connection uses your OpenAI API project for live replies in this browser session.</p>
          : <>
            <label>API key<input name="apiKey" type="password" required maxLength={512} autoFocus
              autoComplete="off" spellCheck={false} placeholder="sk-…" disabled={pending} /></label>
            <p>Jarwiz checks the key with a short OpenAI request. Replies use your OpenAI API billing.</p>
            <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">Create an OpenAI API key</a>
          </>}
        {error && <p role="alert" className="jz-problem">{error}</p>}
        <div className="jz-dialog-actions">
          <button className="jz-button" type="button" disabled={pending} onClick={() => setOpen(false)}>Close</button>
          <button className="jz-button jz-primary" type="submit" disabled={pending || busy}>
            {pending ? 'Working…' : connected ? 'Disconnect' : 'Connect'}
          </button>
        </div>
      </form>
    </dialog>}
  </>;
}
