import { useValue, type Editor } from 'tldraw';
import { ChevronRight, Maximize, MessageSquare, Minus, PanelLeft, Pencil, Plus, Share2 } from 'lucide-react';
import type { Board } from '../boards/boardStore';

export function Topbar({ board, workspace, navOpen, onNav, chatOpen, onChat, editor, onRename, onShare, people, ai }: {
  board: Board; workspace: string; navOpen: boolean; onNav: () => void; chatOpen: boolean; onChat: () => void;
  people?: React.ReactNode; ai?: React.ReactNode; editor: Editor | null; onRename?: () => void; onShare: () => void;
}) {
  return <header className="jz-lean-header">
    <button className="jz-icon" type="button" aria-label="Toggle workspaces" aria-expanded={navOpen} title="Toggle workspaces"
      onClick={onNav}><PanelLeft size={17} /></button>
    <div className="jz-board-path"><span>{workspace}</span><ChevronRight size={14} /><h1>{board.name}</h1></div>
    {onRename && <button className="jz-icon" type="button" aria-label="Rename board" title="Rename board"
      onClick={onRename}><Pencil size={14} /></button>}
    <div className="jz-header-actions">
      {people}
      {editor && <ZoomControls editor={editor} />}
      {ai}
      <button type="button" className="jz-button jz-header-share" onClick={onShare} disabled={!editor}><Share2 size={15} /> Share</button>
      <button type="button" className="jz-button" title="Toggle board chat" aria-label="Toggle board chat"
        aria-expanded={chatOpen} onClick={onChat}><MessageSquare size={16} /></button>
    </div>
  </header>;
}

function ZoomControls({ editor }: { editor: Editor }) {
  const zoom = useValue('zoom percent', () => Math.round(editor.getZoomLevel() * 100), [editor]);
  return <div className="jz-lean-zoom" role="group" aria-label="Zoom controls">
    <button className="jz-icon" type="button" title="Zoom out" aria-label="Zoom out" onClick={() => editor.zoomOut()}><Minus size={15} /></button>
    <button className="jz-quiet jz-zoom-percent" type="button" title="Reset zoom" aria-label="Reset zoom" onClick={() => editor.resetZoom()}>{zoom}%</button>
    <button className="jz-icon" type="button" title="Zoom in" aria-label="Zoom in" onClick={() => editor.zoomIn()}><Plus size={15} /></button>
    <button className="jz-icon" type="button" title="Fit board" aria-label="Fit board" onClick={() => editor.zoomToFit()}><Maximize size={14} /></button>
  </div>;
}
