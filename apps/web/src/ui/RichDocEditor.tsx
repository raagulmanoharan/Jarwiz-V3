/**
 * Formatted (WYSIWYG) editor for doc cards — double-click a doc and edit it as
 * it looks, never as raw markdown. A thin TipTap wrapper over the ProseMirror
 * model; all markdown ↔ editor conversion (and its content-safety) lives in
 * ui/docBridge. The card owns when this mounts (edit mode) and stores the
 * serialized markdown, so this component is otherwise stateless.
 *
 * Docs using dialect-only syntax (```map / ```widget / [p.N] citations) never
 * reach here — the card routes them to the raw-text editor (see docBridge
 * `docHasSpecialSyntax`), so nothing this editor can't represent is ever at risk.
 */

import { useEffect, useRef } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';
import { documentExtensions, documentField, sharedMarkdown } from '@jarwiz/shared/document';
import type { HocuspocusProvider } from '@hocuspocus/provider';
import type { Doc } from 'yjs';
import { stopEventPropagation } from 'tldraw';
import { mdToDoc, docToMd } from './docBridge';
import { runRichFormat, setActiveRichEditor } from './richDocRegistry';

interface RichDocEditorProps {
  /** The doc's markdown at mount — the editor is uncontrolled thereafter. */
  initialMarkdown: string;
  collaboration?: { document: Doc; provider: HocuspocusProvider; name: string };
  onSelection?: (text: string) => void;
  formats?: readonly (readonly [string, string])[];
  /** Fires on every edit with the re-serialized markdown (dialect-faithful). */
  onChange: (markdown: string) => void;
  /** Escape / done — the card exits edit mode. */
  onExit?: () => void;
  /** Content height in px, so the card can grow to fit (grow-only). */
  onHeight?: (px: number) => void;
  /** Extra class on the root — e.g. `jz-doc-rich--focus` for the full-page editor. */
  className?: string;
}

export function RichDocEditor({ initialMarkdown, onChange, onExit, onHeight, className, formats, collaboration, onSelection }: RichDocEditorProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const editor = useEditor({
    extensions: [
      ...documentExtensions(Boolean(collaboration)),
      ...(collaboration ? [Collaboration.configure({ document: collaboration.document, field: documentField }),
        CollaborationCursor.configure({ provider: collaboration.provider, user: { name: collaboration.name, color: '#71876b' } })] : []),
    ],
    content: collaboration ? undefined : mdToDoc(initialMarkdown),
    autofocus: 'end',
    editorProps: {
      handlePaste: (view, event) => {
        const pasted = event.clipboardData?.getData('text/plain');
        if (pasted === undefined) return false;
        const lines = pasted.split(/\r?\n/);
        const { schema } = view.state;
        const nodes = lines.map((line) => schema.nodes.paragraph!.create(null, line ? schema.text(line) : undefined));
        event.preventDefault();
        editor?.commands.insertContent(nodes.map((node) => node.toJSON()));
        return true;
      },
    },
    onUpdate: ({ editor }) => onChange(collaboration ? sharedMarkdown(editor.getJSON()) : docToMd(editor.getJSON())),
    onSelectionUpdate: ({ editor }) => {
      const { from, to } = editor.state.selection;
      onSelection?.(editor.state.doc.textBetween(from, to, '\n').trim().slice(0, 4000));
    },
  });

  // Expose this editor to the format bar (CardActionBar) so its B/I/U/list/
  // table/image buttons drive it. Cleared on unmount (edit mode ends).
  useEffect(() => {
    if (editor) setActiveRichEditor(editor);
    return () => setActiveRichEditor(null);
  }, [editor]);

  // Report content height to the card so it grows to fit while editing — the
  // same job the textarea's scrollHeight did before.
  useEffect(() => {
    const el = rootRef.current;
    if (!el || !onHeight) return;
    const report = () => onHeight(el.scrollHeight);
    const ro = new ResizeObserver(report);
    ro.observe(el);
    report();
    return () => ro.disconnect();
  }, [onHeight, editor]);

  return (
    <div
      ref={rootRef}
      className={className ? `jz-doc-rich ${className}` : 'jz-doc-rich'}
      style={{ pointerEvents: 'all' }}
      onPointerDown={stopEventPropagation}
      onPointerMove={stopEventPropagation}
      onPointerUp={stopEventPropagation}
      onKeyDown={(e) => {
        // Escape leaves edit mode; let everything else reach the editor.
        if (e.key === 'Escape') {
          e.preventDefault();
          onExit?.();
        }
      }}
    >
      {formats && <div className="jz-editor-formats" role="group" aria-label="Text formatting">
        {formats.map(([key, label]) => <button type="button" className="jz-quiet" key={key}
          onMouseDown={(event) => event.preventDefault()} onClick={() => runRichFormat(key)}>{label}</button>)}
      </div>}
      <EditorContent editor={editor} />
    </div>
  );
}
