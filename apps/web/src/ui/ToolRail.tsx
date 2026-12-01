import { useRef } from 'react';
import { createShapeId, useValue, type Editor, type TLShapeId } from 'tldraw';
import { Hand, MousePointer2, Paperclip, Play, Type } from 'lucide-react';
import type { CardContent, LeanCardType } from '@jarwiz/shared';
import { CODE_CARD_SIZE, DOC_CARD_SIZE, type CodeCardShape, type DocCardShape } from '../shapes/leanCards';
import { bringIntoView } from './bringIntoView';

export function findFreeSpot(editor: Editor, w: number, h: number) {
  const view = editor.getViewportPageBounds();
  const gap = 32;
  const center = { x: view.midX - w / 2, y: view.midY - h / 2 };
  const boxes = editor.getCurrentPageShapes().map((shape) => editor.getShapePageBounds(shape.id)).filter((box) => !!box);
  const free = ({ x, y }: typeof center) =>
    !boxes.some((b) => x < b.maxX + gap && x + w > b.minX - gap && y < b.maxY + gap && y + h > b.minY - gap);
  if (free(center)) return center;
  const candidates = [
    { x: center.x, y: view.minY + 65 },
    { x: center.x, y: view.maxY - h - gap },
    { x: view.minX + gap, y: center.y },
    { x: view.maxX - w - gap, y: center.y },
  ];
  const visible = candidates.find((point) => free(point) && point.y >= view.minY && point.x >= view.minX);
  if (visible) return visible;
  let y = center.y;
  for (const box of boxes.sort((a, b) => a.minY - b.minY)) {
    if (center.x < box.maxX + gap && center.x + w > box.minX - gap &&
      y < box.maxY + gap && y + h > box.minY - gap) y = box.maxY + gap;
  }
  return { x: center.x, y };
}

export function createCard(editor: Editor, type: LeanCardType, content?: CardContent, options?: { id?: TLShapeId; x: number; y: number }) {
  const dimension = type === 'doc-card' ? DOC_CARD_SIZE : CODE_CARD_SIZE;
  const position = options ?? findFreeSpot(editor, dimension.w, dimension.h);
  const id = options?.id ?? createShapeId();
  editor.markHistoryStoppingPoint('create card');
  const body = { ...dimension, title: content?.title ?? '', text: content?.text ?? '' };
  if (type === 'doc-card') {
    editor.createShape<DocCardShape>({ id, type, x: position.x, y: position.y, props: { ...body, sourcePdfId: '' } });
  } else {
    editor.createShape<CodeCardShape>({ id, type, x: position.x, y: position.y, props: { ...body, language: content?.language ?? '' } });
  }
  editor.setCurrentTool('select').select(id);
  bringIntoView(editor, id);
  if (!content) editor.setEditingShape(id);
  return id;
}

export function ToolRail({ editor, readonly, addReference, createPrototype }: {
  editor: Editor; readonly: boolean; addReference?: (file: File) => void; createPrototype?: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const tool = useValue('current tool', () => editor.getCurrentToolId(), [editor]);
  return <div className="jz-lean-tools" role="group" aria-label="Canvas tools">
    <button className="jz-tool" type="button" aria-pressed={tool === 'select'} aria-label="Select" title="Select (V)"
      onClick={() => editor.setCurrentTool('select').focus()}><MousePointer2 size={17} /></button>
    <button className="jz-tool" type="button" aria-pressed={tool === 'hand'} aria-label="Pan" title="Pan (H)"
      onClick={() => editor.setCurrentTool('hand').focus()}><Hand size={17} /></button>
    <span className="jz-tool-divider" />
    <button className="jz-tool jz-tool-label" type="button" title="Write a note" disabled={readonly}
      onClick={() => createCard(editor, 'doc-card')}><Type size={17} />Write</button>
    {addReference && <><input type="file" ref={input} hidden accept="image/png,image/jpeg,image/webp,.txt,.md,.markdown,.pdf"
      onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) addReference(file); }} />
      <button className="jz-tool jz-tool-label" type="button" aria-label="Add reference" title="Add reference" disabled={readonly}
        onClick={() => input.current?.click()}><Paperclip size={16} /><span>Reference</span></button></>}
    {createPrototype && <button className="jz-tool jz-tool-label" type="button" aria-label="Create prototype"
      title="Create a prototype with Jarwiz" disabled={readonly} onClick={createPrototype}><Play size={16} />Prototype</button>}
  </div>;
}
