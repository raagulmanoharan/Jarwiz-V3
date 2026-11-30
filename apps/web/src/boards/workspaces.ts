import { getActiveBoardId, getBoards, subscribeBoards, switchBoard } from './boardStore';

export const PERSONAL = 'personal';
export const SHARED = 'shared-with-me';
const KEY = 'jz-workspaces-v1';

export type SharedLink = { room: string; role: 'owner' | 'guest' };

export interface Workspace { id: string; name: string }
interface Directory {
  workspaces: Workspace[];
  assignments: Record<string, string>;
  shared: Record<string, SharedLink>;
}

const listeners = new Set<() => void>();
const initial: Directory = {
  workspaces: [{ id: PERSONAL, name: 'Personal workspace' }], assignments: {}, shared: {},
};

function readDirectory(): Directory {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Directory> | null;
    if (!Array.isArray(stored?.workspaces)) return initial;
    const workspaces = stored.workspaces.filter((workspace) =>
      workspace && typeof workspace.id === 'string' && typeof workspace.name === 'string');
    if (!workspaces.some(({ id }) => id === PERSONAL)) workspaces.unshift(initial.workspaces[0]!);
    return { workspaces, assignments: stored.assignments ?? {}, shared: stored.shared ?? {} };
  } catch { return initial; }
}

let directory = readDirectory();
export const getDirectory = () => directory;
export function subscribeDirectory(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify() {
  for (const listener of listeners) listener();
}

function update(next: Directory) {
  localStorage.setItem(KEY, JSON.stringify(next));
  directory = next;
  notify();
}

window.addEventListener('storage', (event) => {
  if (event.key !== KEY) return;
  directory = readDirectory();
  notify();
});

export function workspaceFor(boardId: string, source = directory): string {
  return source.assignments[boardId] ?? PERSONAL;
}

export function nameWorkspace(name: string, id?: string): string {
  const clean = checkedName(name);
  if (directory.workspaces.some((item) => item.id !== id && item.name.toLowerCase() === clean.toLowerCase())) {
    throw new Error('A workspace already has that name.');
  }
  if (id === SHARED) throw new Error('Shared with me is a built-in workspace.');
  const key = id ?? crypto.randomUUID();
  const workspaces = id
    ? directory.workspaces.map((workspace) => workspace.id === id ? { ...workspace, name: clean } : workspace)
    : [...directory.workspaces, { id: key, name: clean }];
  update({ ...directory, workspaces });
  return key;
}

export function assignBoard(id: string, workspace: string) {
  update({ ...directory, assignments: { ...directory.assignments, [id]: workspace } });
}

export function rememberShared(id: string, role: 'owner' | 'guest', room = id) {
  const workspaces = role === 'guest' && !directory.workspaces.some((w) => w.id === SHARED)
    ? [...directory.workspaces, { id: SHARED, name: 'Shared with me' }]
    : directory.workspaces;
  update({
    workspaces,
    assignments: { ...directory.assignments, [id]: role === 'guest' ? SHARED : workspaceFor(id) },
    shared: { ...directory.shared, [id]: { role, room } },
  });
}

export function checkedName(name: string): string {
  const clean = name.trim();
  if (!clean || clean.length > 80) throw new Error('Enter a name between 1 and 80 characters.');
  return clean;
}

export function assertUniqueBoardName(name: string, workspace: string, except?: string) {
  if (getBoards().some((board) => board.id !== except && workspaceFor(board.id) === workspace &&
      board.name.toLowerCase() === name.toLowerCase())) throw new Error('A board in this workspace already has that name.');
}

export function openBoard(id: string, preserveThread = false) {
  switchBoard(id);
  const url = new URL(location.href);
  const thread = preserveThread ? url.searchParams.get('thread') : null;
  url.search = '';
  url.hash = '';
  if (thread) url.searchParams.set('thread', thread);
  url.searchParams.set('board', id);
  if (url.href !== location.href) history.pushState(null, '', url);
}

export function boardInUrl(): string | null {
  return new URLSearchParams(location.search).get('board');
}

export function observeBoardHistory(onMissing: (id: string | null) => void) {
  function restore() {
    const id = boardInUrl();
    if (!id && getActiveBoardId()) {
      const url = new URL(location.href);
      url.searchParams.set('board', getActiveBoardId());
      history.replaceState(null, '', url.href);
    }
    if (id && !getBoards().some((board) => board.id === id)) {
      onMissing(id);
      return;
    }
    onMissing(null);
    if (id && id !== getActiveBoardId()) switchBoard(id);
  }
  restore();
  window.addEventListener('popstate', restore);
  const unsubscribe = subscribeBoards(() => {
    const id = boardInUrl();
    if (id && id === getActiveBoardId()) onMissing(null);
  });
  return () => { window.removeEventListener('popstate', restore); unsubscribe(); };
}
