import type { ActiveTeamRun } from '@jarwiz/shared';

const runs = new Map<string, ActiveTeamRun>();
const listeners = new Set<() => void>();

export function getLocalTeamRun(board: string) { return runs.get(board); }

export function setLocalTeamRun(board: string, run?: ActiveTeamRun) {
  if (run) runs.set(board, run);
  else runs.delete(board);
  for (const listener of listeners) listener();
}

export function subscribeLocalTeamRuns(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
