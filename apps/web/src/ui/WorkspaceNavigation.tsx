import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronDown, ChevronRight, Folder, LayoutDashboard, PanelLeftClose, PanelLeftOpen, Pencil, Plus, Settings, Upload } from 'lucide-react';
import { createBoard, getBoards, subscribeBoards, type Board } from '../boards/boardStore';
import {
  assignBoard, assertUniqueBoardName, checkedName, getDirectory, nameWorkspace, openBoard,
  SHARED, subscribeDirectory, workspaceFor,
} from '../boards/workspaces';
import { importBackup } from '../boards/backup';
import { JarwizSpark } from './JarwizSpark';

type NameAction = { kind: 'workspace' | 'board'; workspace?: string; originalName?: string };

export function WorkspaceNavigation({ board, open, toggle, settings }: {
  board: Board | null; open: boolean; toggle: () => void; settings?: () => void;
}) {
  const boards = useSyncExternalStore(subscribeBoards, getBoards);
  const directory = useSyncExternalStore(subscribeDirectory, getDirectory);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const file = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [importProblem, setImportProblem] = useState('');
  const [naming, setNaming] = useState<NameAction | null>(null);
  function toggleWorkspace(id: string) {
    setCollapsed((current) => current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]);
  }
  function submit(action: NameAction, raw: string) {
    const name = checkedName(raw);
    if (action.kind === 'workspace') {
      nameWorkspace(name, action.workspace);
      return;
    }
    const workspace = action.workspace!;
    assertUniqueBoardName(name, workspace);
    const created = createBoard(name);
    assignBoard(created.id, workspace);
    setCollapsed((current) => current.filter((id) => id !== workspace));
    openBoard(created.id);
  }
  return <>
    <aside className="jz-sidebar" aria-label="Jarwiz sidebar" data-collapsed={!open}>
      <div className="jz-lean-brand">
        {open && <div className="jz-brand-name"><span className="jz-brand-mark"><JarwizSpark size={17} /></span><strong>Jarwiz</strong></div>}
        <button className="jz-icon" type="button" aria-label="Toggle workspaces" aria-controls="workspace-navigation"
          aria-expanded={open} title={open ? 'Collapse sidebar' : 'Expand sidebar'} onClick={toggle}>
          {open ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
        </button>
      </div>
      <nav id="workspace-navigation" className="jz-lean-nav" aria-label="Workspaces and boards" hidden={!open}>
        <div className="jz-nav-label"><h2>Workspaces</h2><button className="jz-icon" type="button" title="New workspace"
          aria-label="New workspace" onClick={() => setNaming({ kind: 'workspace' })}><Plus size={17} /></button></div>
        <ul className="jz-workspace-list">
          {directory.workspaces.map((workspace) => {
            const expanded = !collapsed.includes(workspace.id);
            return <li key={workspace.id}>
              <div className="jz-workspace-row">
                <button className="jz-nav-row" type="button" aria-expanded={expanded} onClick={() => toggleWorkspace(workspace.id)}>
                  {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}<Folder size={15} /><span>{workspace.name}</span>
                </button>
                {workspace.id !== SHARED && <button className="jz-icon jz-workspace-rename" aria-label={'Rename ' + workspace.name} title="Rename workspace"
                  onClick={() => setNaming({ kind: 'workspace', workspace: workspace.id, originalName: workspace.name })}><Pencil size={13} /></button>}
              </div>
              {expanded && <ul className="jz-board-list">
                {boards.filter((item) => workspaceFor(item.id, directory) === workspace.id).map((item) =>
                  <li key={item.id}><button className="jz-nav-row" type="button" aria-current={board?.id === item.id ? 'page' : undefined}
                    onClick={() => openBoard(item.id)}><LayoutDashboard size={15} /><span>{item.name}</span></button></li>)}
                {workspace.id !== SHARED && <li><button className="jz-nav-row jz-new-board" type="button"
                  aria-label={'New board in ' + workspace.name} onClick={() => setNaming({ kind: 'board', workspace: workspace.id })}><Plus size={15} />New board</button></li>}
              </ul>}
            </li>;
          })}
        </ul>
        <div className="jz-nav-footer">
          <button className="jz-quiet" type="button" disabled={importing} onClick={() => file.current?.click()}>
            <Upload size={14} />{importing ? 'Importing…' : 'Import legacy backup'}
          </button>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={async (event) => {
            const input = event.currentTarget;
            const selected = input.files?.[0];
            input.value = '';
            if (!selected) return;
            setImporting(true); setImportProblem('');
            try {
              const boards = await importBackup(selected);
              if (boards[0]) openBoard(boards[0]);
            } catch (error) { setImportProblem(error instanceof Error ? error.message : 'The backup could not be imported.'); }
            finally { setImporting(false); }
          }} />
          {importProblem && <p role="alert" className="jz-problem">{importProblem}</p>}
        </div>
      </nav>
      <div className="jz-sidebar-settings">
        <button className="jz-nav-row" type="button" aria-label="Jarwiz settings" aria-haspopup="dialog"
          title={open ? undefined : 'Jarwiz settings'} disabled={!settings} onClick={settings}>
          <Settings size={16} />{open && <span>Jarwiz settings</span>}
        </button>
      </div>
    </aside>
    {naming && <NameDialog
      title={naming.kind === 'board' ? 'New board' : naming.originalName ? 'Rename workspace' : 'New workspace'}
      label={naming.kind === 'board' ? 'Board name' : 'Workspace name'}
      initial={naming.originalName ?? (naming.kind === 'board' ? 'Untitled board' : '')}
      onClose={() => setNaming(null)} onSave={(name) => submit(naming, name)} />}
  </>;
}

export function NameDialog({ title, label, initial = '', onSave, onClose }: {
  title: string; label: string; initial?: string; onSave: (name: string) => unknown | Promise<unknown>; onClose: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [issue, setIssue] = useState('');
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  useEffect(() => {
    if (!dialog) return;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, [dialog]);
  return <dialog className="jz-lean-dialog" ref={setDialog} aria-label={title} onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}>
    <form onSubmit={async (event) => {
      event.preventDefault();
      if (saving) return;
      setSaving(true);
      setIssue('');
      try { await onSave(value); onClose(); }
      catch (error) { setIssue(error instanceof Error ? error.message : String(error)); setSaving(false); }
    }}>
      <h2>{title}</h2>
      <label>{label}<input autoFocus aria-label={label} value={value} maxLength={80} required
        onFocus={(event) => event.currentTarget.select()} onChange={(event) => setValue(event.target.value)} /></label>
      {issue && <p role="alert" className="jz-problem">{issue}</p>}
      <div className="jz-dialog-actions">
        <button className="jz-button" type="button" disabled={saving} onClick={onClose}>Cancel</button>
        <button className="jz-button jz-primary" type="submit" disabled={saving || !value.trim()}>{saving ? 'Saving…' : 'Save'}</button>
      </div>
    </form>
  </dialog>;
}
