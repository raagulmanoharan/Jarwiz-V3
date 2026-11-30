/** Board IDs, names, and current selection. The old IDB keys remain readable during migration. */
export interface Board {
  id: string;
  name: string;
  createdAt: number;
}

const BOARDS_KEY = 'jz-boards-v1';
const ACTIVE_KEY = 'jz-active-board';
const LEGACY_KEY = 'jarwiz-pdf-v2';
const LEGACY_ID = 'legacy';

export function boardPersistenceKey(id: string): string {
  return id === LEGACY_ID ? LEGACY_KEY : `jz-tldraw-${id}`;
}

function genId(): string {
  return Math.random().toString(36).slice(2, 10);
}

// ─── In-memory state ────────────────────────────────────────────────────────

let _boards: Board[] = [];
let _activeId: string = LEGACY_ID;
const _listeners = new Set<() => void>();

function _save(): void {
  try {
    localStorage.setItem(BOARDS_KEY, JSON.stringify(_boards));
    localStorage.setItem(ACTIVE_KEY, _activeId);
  } catch {
    /* storage full or private mode — best-effort */
  }
}

function _notify(): void {
  _listeners.forEach((cb) => cb());
}

// ─── Init (called once at module load) ──────────────────────────────────────

/** Validate a persisted entry — localStorage is user-editable and versions
 *  drift, so never trust the parsed JSON's shape. */
function _isBoard(v: unknown): v is Board {
  if (typeof v !== 'object' || v === null) return false;
  const b = v as Record<string, unknown>;
  return (
    typeof b.id === 'string' &&
    typeof b.name === 'string' &&
    typeof b.createdAt === 'number'
  );
}

function _init(): void {
  try {
    const raw = localStorage.getItem(BOARDS_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      const boards = Array.isArray(parsed) ? parsed.filter(_isBoard) : [];
      if (boards.length > 0) {
        _boards = boards;
        // The active id must point at a board we actually have; otherwise the
        // app would render a phantom board. Reset to the first board if not.
        const active = localStorage.getItem(ACTIVE_KEY);
        _activeId = active && boards.some((b) => b.id === active) ? active : boards[0]!.id;
        return;
      }
      // Nothing valid survived the filter — treat as corrupted, fall through.
    }
  } catch {
    /* corrupted — fall through to create defaults */
  }
  _boards = [{ id: LEGACY_ID, name: 'My workspace', createdAt: Date.now() }];
  _activeId = LEGACY_ID;
  _save();
}

_init();

// ─── External store API ──────────────────────────────────────────────────────

export function subscribeBoards(cb: () => void): () => void {
  _listeners.add(cb);
  return () => _listeners.delete(cb);
}

export function getBoards(): Board[] {
  return _boards;
}

export function getActiveBoard(): Board | null {
  return _boards.find((b) => b.id === _activeId) ?? null;
}

export function getActiveBoardId(): string {
  return _activeId;
}

// ─── Mutations ───────────────────────────────────────────────────────────────

export function createBoard(name = 'Untitled board'): Board {
  const board: Board = {
    id: genId(),
    name,
    createdAt: Date.now(),
  };
  _boards = [..._boards, board];
  _activeId = board.id;
  _save();
  _notify();
  return board;
}

export function switchBoard(id: string): void {
  if (!_boards.find((b) => b.id === id)) return;
  _activeId = id;
  _save();
  _notify();
}

export function renameBoard(id: string, name: string): void {
  _boards = _boards.map((b) => (b.id === id ? { ...b, name: name.trim() || b.name } : b));
  _save();
  _notify();
}

/** Add a joined board without overwriting an existing local canvas. */
export function rememberBoard(id: string, name: string): void {
  if (_boards.some((board) => board.id === id)) {
    renameBoard(id, name);
    return;
  }
  _boards = [..._boards, { id, name, createdAt: Date.now() }];
  _save();
  _notify();
}
