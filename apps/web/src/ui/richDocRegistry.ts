import type {} from '@tiptap/extension-task-list';
import type {} from '@tiptap/extension-table';
/** The active TipTap instance handles the selected Text card’s formatting commands. */
import type { Editor as TiptapEditor } from '@tiptap/react';

let active: TiptapEditor | null = null;

export function setActiveRichEditor(editor: TiptapEditor | null): void {
  active = editor;
}

/** Run a format intent (by the CardActionBar key) against the active rich
 *  editor. Returns false when there's no rich editor (caller falls back to the
 *  textarea path), so the format bar behaves identically on dialect docs. */
export function runRichFormat(key: string): boolean {
  if (!active) return false;
  const chain = active.chain().focus();
  switch (key) {
    case 'bold': chain.toggleBold().run(); return true;
    case 'italic': chain.toggleItalic().run(); return true;
    case 'underline': chain.toggleUnderline().run(); return true;
    case 'strike': chain.toggleStrike().run(); return true;
    case 'bullets': chain.toggleBulletList().run(); return true;
    case 'checklist': chain.toggleTaskList().run(); return true;
    case 'table': chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); return true;
    default:
      return false;
  }
}
