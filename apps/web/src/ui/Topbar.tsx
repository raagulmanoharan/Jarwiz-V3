import { useValue, type Editor } from 'tldraw';
import { Activity, ChevronRight, LayoutDashboard, Maximize, MessageSquare, Minus, Pencil, Plus, Share2 } from 'lucide-react';
import type { Board } from '../boards/boardStore';

export function Topbar({ board, workspace, chatOpen, onChat, activityOpen, onActivity, canShare, onRename, onShare, people, ai }: {
  board: Board; workspace: string; chatOpen: boolean; onChat: () => void; activityOpen: boolean; onActivity: () => void;
  people?: React.ReactNode; ai?: React.ReactNode; canShare: boolean; onRename?: () => void; onShare: () => void;
}) {
  return <header className="jz-lean-header">
    <div className="jz-board-path"><LayoutDashboard size={15} aria-hidden /><span title={workspace}>{workspace}</span>
      <ChevronRight size={13} aria-hidden /><h1 title={board.name}>{board.name}</h1></div>
    {onRename && <button className="jz-icon" type="button" aria-label="Rename board" title="Rename board"
      onClick={onRename}><Pencil size={14} /></button>}
    <div className="jz-header-actions">
      {people}
      {ai}
      <button type="button" className="jz-button jz-header-share" title="Share" aria-label="Share" onClick={onShare} disabled={!canShare}>
        <Share2 size={14} /><span>Share</span>
      </button>
      <div className="jz-panel-toggles">
        <button id="board-chat-toggle" type="button" className="jz-quiet jz-panel-toggle" title={chatOpen ? 'Hide board chat' : 'Show board chat'}
          aria-label="Toggle board chat" aria-controls="board-chat" aria-expanded={chatOpen} onClick={onChat}>
          <MessageSquare size={15} /><span>Chat</span>
        </button>
        <button id="workspace-channel-toggle" type="button" className="jz-quiet jz-panel-toggle"
          title={activityOpen ? 'Hide Workspace Channel' : 'Show Workspace Channel'} aria-label="Toggle Workspace Channel"
          aria-controls="workspace-channel" aria-expanded={activityOpen} onClick={onActivity}>
          <Activity size={15} /><span>Activity</span>
        </button>
      </div>
    </div>
  </header>;
}

export function ZoomControls({ editor }: { editor: Editor }) {
  const zoom = useValue('zoom percent', () => Math.round(editor.getZoomLevel() * 100), [editor]);
  return <div className="jz-lean-zoom" role="group" aria-label="Zoom controls">
    <button className="jz-icon" type="button" title="Zoom out" aria-label="Zoom out" onClick={() => editor.zoomOut()}><Minus size={15} /></button>
    <button className="jz-quiet jz-zoom-percent" type="button" title="Reset zoom" aria-label="Reset zoom" onClick={() => editor.resetZoom()}>{zoom}%</button>
    <button className="jz-icon" type="button" title="Zoom in" aria-label="Zoom in" onClick={() => editor.zoomIn()}><Plus size={15} /></button>
    <button className="jz-icon" type="button" title="Fit board" aria-label="Fit board" onClick={() => editor.zoomToFit()}><Maximize size={14} /></button>
  </div>;
}
