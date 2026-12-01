import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Activity, PanelRightClose } from 'lucide-react';
import { recentTeamRuns, teamNames, type ActiveTeamRun, type Conversation, type IdeationTask, type TeamEvent, type TeamRun } from '@jarwiz/shared';
import { getBoards, subscribeBoards, type Board } from '../boards/boardStore';
import { readConversation } from '../boards/conversationStore';
import { getLocalTeamRun } from '../boards/localTeamRuns';
import { getDirectory, openBoard, subscribeDirectory, workspaceFor } from '../boards/workspaces';
import { boardRequest, boardUrl } from '../lib/boardApi';

type BoardRuns = { name: string; runs: TeamRun[]; tasks?: IdeationTask[] };
function runsWithTasks(runs: TeamRun[], tasks: IdeationTask[] = []): TeamRun[] {
  const ids = new Set(tasks.map((task) => task.promptId));
  return [...tasks.map(({ promptId, events, request, at, status }): TeamRun => ({ promptId, events, request, at,
    status: status === 'completed' ? 'completed' : status === 'running' || status === 'queued' ? 'running' : 'failed' })),
    ...runs.filter((run) => !ids.has(run.promptId))];
}

const eventLabels: Record<TeamEvent['kind'], string> = {
  planning: 'Planning',
  assigned: 'Assigned',
  working: 'Working',
  completed: 'Finished',
  failed: 'Couldn’t finish',
  reviewing: 'Reviewing handoffs',
  decision: 'Decision',
};
const runLabels: Record<TeamRun['status'], string> = {
  running: 'In progress',
  completed: 'Completed',
  failed: 'Needs retry',
};

type ChannelProps = { board: Board; state: Conversation; active?: ActiveTeamRun; tasks?: IdeationTask[] };

export function WorkspaceChannelPanel({ open, close, ...props }: ChannelProps & { open: boolean; close: () => void }) {
  return <aside id="workspace-channel" className="jz-channel-panel" aria-label="Workspace Channel" hidden={!open}>
    {open && <>
      <header className="jz-panel-head">
        <Activity size={15} className="jz-panel-symbol" aria-hidden />
        <h2>Workspace Channel</h2>
        <button type="button" className="jz-icon" aria-label="Hide Workspace Channel" title="Hide Workspace Channel" onClick={close}>
          <PanelRightClose size={16} />
        </button>
      </header>
      <WorkspaceChannel {...props} />
    </>}
  </aside>;
}

function WorkspaceChannel({ board, state, active, tasks }: ChannelProps) {
  const boards = useSyncExternalStore(subscribeBoards, getBoards);
  const directory = useSyncExternalStore(subscribeDirectory, getDirectory);
  const workspace = workspaceFor(board.id, directory);
  const sources = useMemo(() => boards.filter(({ id }) =>
    id !== board.id && workspaceFor(id, directory) === workspace
  ).map(({ id, name }) => ({ id, name, room: directory.shared[id]?.room })), [boards, board.id, directory, workspace]);
  const [otherBoards, setOtherBoards] = useState(new Map<string, BoardRuns>());

  useEffect(() => {
    if (!sources.length) return;
    const lifetime = new AbortController();
    let timer: number;
    async function refresh() {
      const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(5000)]);
      const updates = await Promise.allSettled(sources.map(async ({ id, name, room }): Promise<[string, BoardRuns]> => [
        id, room ? await boardRequest<BoardRuns>(boardUrl(room, '/team-activity'), undefined, signal)
          : { name, runs: recentTeamRuns(await readConversation(id), getLocalTeamRun(id)) },
      ]));
      if (lifetime.signal.aborted) return;
      const next = new Map<string, BoardRuns>();
      for (const update of updates) if (update.status === 'fulfilled') next.set(...update.value);
      setOtherBoards(next);
      timer = window.setTimeout(() => void refresh(), 4000);
    }
    void refresh();
    return () => { lifetime.abort(); clearTimeout(timer); };
  }, [sources]);

  const runs = [
    ...runsWithTasks(recentTeamRuns(state, active), tasks).map((run) => ({ boardId: board.id, name: board.name, run })),
    ...sources.flatMap(({ id }) => {
      const other = otherBoards.get(id);
      return other ? runsWithTasks(other.runs, other.tasks).map((run) => ({ boardId: id, name: other.name, run })) : [];
    }),
  ].sort((a, b) => b.run.at.localeCompare(a.run.at)).slice(0, 24);

  return <div className="jz-workspace-channel">
    {runs.length === 0 && <p className="jz-channel-empty">Ask @Jarwiz in a board chat. Team assignments and decisions will appear here.</p>}
    {runs.map(({ boardId, name, run }) => <article className="jz-team-run" key={boardId + ':' + run.promptId} aria-label={run.request}>
      <header className="jz-team-run-head">
        {boardId === board.id ? <strong>{name}</strong>
          : <button className="jz-quiet" type="button" title="Open board" onClick={() => openBoard(boardId)}>{name}</button>}
        <span data-status={run.status}>{runLabels[run.status]}</span>
      </header>
      <p className="jz-team-request" title={run.request}>{run.request}</p>
      <ol className="jz-team-events">
        {run.events.map((event, index) => <li key={index} data-kind={event.kind}>
          <span className="jz-team-dot" aria-hidden />
          <div>
            <div className="jz-team-event-byline"><strong>{teamNames[event.actor]}</strong> <span>{eventLabels[event.kind]}</span></div>
            {event.detail && <p>{event.detail}</p>}
          </div>
        </li>)}
      </ol>
    </article>)}
  </div>;
}
