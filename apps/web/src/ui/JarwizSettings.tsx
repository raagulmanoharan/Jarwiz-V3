import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { getTheme, setTheme, subscribeTheme, type Theme } from './theme';

export function JarwizSettings({ name, editName, replyStatus, connection, close }: {
  name: string; editName?: () => void; replyStatus?: string; connection?: ReactNode; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const theme = useSyncExternalStore(subscribeTheme, getTheme);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);

  return <dialog ref={dialog} className="jz-lean-dialog jz-settings" aria-labelledby="jarwiz-settings-title"
    onCancel={(event) => { event.preventDefault(); close(); }}>
    <header className="jz-settings-head">
      <h2 id="jarwiz-settings-title">Jarwiz settings</h2>
      <button type="button" className="jz-icon" aria-label="Close settings" onClick={close}><X size={16} /></button>
    </header>
    <div className="jz-setting-row">
      <div><strong>Display name</strong><div className="jz-setting-value">{name}</div></div>
      {editName && <button type="button" className="jz-button" aria-label="Edit display name" onClick={editName}>Edit</button>}
    </div>
    <label className="jz-setting-row">
      <strong>Appearance</strong>
      <select value={theme} onChange={(event) => setTheme(event.target.value as Theme)}>
        <option value="dark">Dark</option>
        <option value="light">Light</option>
      </select>
    </label>
    {(replyStatus || connection) && <div className="jz-setting-row">
      <div><strong>AI connection</strong>{replyStatus && <div className="jz-setting-value">{replyStatus}</div>}</div>
      {connection}
    </div>}
  </dialog>;
}
