import { useEffect, useState } from 'react';
import { boardRequest } from '../lib/boardApi';

export interface ChatGPTStatus { connected: boolean; account?: string }
const callbackMessages = {
  denied: 'ChatGPT sign-in was canceled.',
  plan: 'ChatGPT sign-in succeeded. Allow plan usage to enable live replies.',
  error: 'ChatGPT sign-in could not finish. Start a new sign-in.',
} as const;

function callbackNotice() {
  const value = new URL(location.href).searchParams.get('chatgpt');
  return value === 'denied' || value === 'plan' || value === 'error' ? callbackMessages[value] : '';
}

export function ChatGPTConnection({ status, busy, onChange }: {
  status: ChatGPTStatus; busy: boolean; onChange: () => Promise<void>;
}) {
  const [message, setMessage] = useState(callbackNotice);
  const [open, setOpen] = useState(Boolean(message));
  const [pending, setPending] = useState(false);
  const [manageInChatGPT, setManageInChatGPT] = useState(false);
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);

  useEffect(() => {
    const url = new URL(location.href);
    if (!url.searchParams.has('chatgpt')) return;
    url.searchParams.delete('chatgpt');
    history.replaceState(null, '', url.href);
  }, []);

  useEffect(() => {
    if (!dialog) return;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, [dialog]);

  async function connect(newAccount = false) {
    setPending(true);
    setMessage('');
    setManageInChatGPT(false);
    try {
      const { url } = await boardRequest<{ url: string }>('/api/chatgpt/connect', {
        returnTo: location.pathname + location.search, newAccount,
      });
      const destination = new URL(url);
      if (destination.origin !== 'https://auth.openai.com') throw new Error('ChatGPT sign-in is unavailable.');
      location.assign(destination.href);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'ChatGPT sign-in is unavailable.');
      setOpen(true);
      setPending(false);
    }
  }

  async function disconnect() {
    setPending(true);
    setMessage('');
    try {
      const { revoked } = await boardRequest<{ revoked: boolean }>('/api/chatgpt/disconnect', {});
      await onChange();
      setManageInChatGPT(!revoked);
      if (revoked) setOpen(false);
      else setMessage('Signed out locally. Finish revoking this session in ChatGPT settings.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not sign out of ChatGPT.'); }
    finally { setPending(false); }
  }

  return <>
    <button className="jz-button" type="button" disabled={pending || busy}
      onClick={() => status.connected || status.account ? setOpen(true) : void connect()}>
      {status.connected ? 'ChatGPT connected' : 'Continue with ChatGPT'}
    </button>
    {open && <dialog className="jz-lean-dialog" ref={setDialog} aria-label="ChatGPT connection"
      onCancel={(event) => { event.preventDefault(); if (!pending) setOpen(false); }}>
      <form onSubmit={(event) => event.preventDefault()}>
        <h2>ChatGPT connection</h2>
        {status.account && <div>{status.account}</div>}
        <p>{status.connected ? 'Jarwiz uses your ChatGPT plan for live replies.' : 'Connect your ChatGPT plan to use live replies in Jarwiz.'}</p>
        {message && <p role="alert" className="jz-problem">{message}</p>}
        {manageInChatGPT && <a href="https://chatgpt.com/settings" target="_blank" rel="noreferrer">Open ChatGPT settings</a>}
        {status.account && <button className="jz-quiet" type="button" disabled={pending || busy} onClick={() => void connect(true)}>Use another account</button>}
        <div className="jz-dialog-actions">
          <button className="jz-button" type="button" disabled={pending} onClick={() => setOpen(false)}>Close</button>
          {status.connected
            ? <>
              <button className="jz-button" type="button" disabled={pending || busy} onClick={() => void connect()}>Reconnect</button>
              <button className="jz-button" type="button" disabled={pending || busy} onClick={() => void disconnect()}>Sign out</button>
            </>
            : <button className="jz-button jz-primary" type="button" disabled={pending || busy} onClick={() => void connect()}>Continue</button>}
        </div>
      </form>
    </dialog>}
  </>;
}
