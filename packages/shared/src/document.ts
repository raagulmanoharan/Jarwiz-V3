import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import Underline from '@tiptap/extension-underline';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import { docHasSpecialSyntax, docToMd, mdToDoc } from './docBridge.js';
import type { JSONContent } from '@tiptap/core';

export { docHasSpecialSyntax, docToMd, mdToDoc };
export * from './markdownTable.js';
export const documentField = 'content';
const markdownLanguage = 'jarwiz-markdown';

export function documentExtensions(collaborative = false) {
  return [
    StarterKit.configure({ heading: { levels: [1, 2, 3] }, orderedList: false, ...(collaborative ? { history: false } : {}) }),
    Underline, Link.configure({ openOnClick: false, autolink: true }),
    TaskList, TaskItem.configure({ nested: false }),
    Table.configure({ resizable: false }), TableRow, TableHeader, TableCell,
  ];
}

export function documentSchema() { return getSchema(documentExtensions(true)); }

/** A Markdown source block preserves dialect features that the rich schema cannot round-trip. */
export function sharedDocument(text: string): JSONContent {
  const parsed = mdToDoc(text);
  if (docHasSpecialSyntax(text) || docToMd(parsed).trim() !== text.trim()) {
    return { type: 'doc', content: [{ type: 'codeBlock', attrs: { language: markdownLanguage }, content: text ? [{ type: 'text', text }] : [] }] };
  }
  return parsed;
}

export function sharedMarkdown(doc: JSONContent): string {
  const node = doc.content?.[0];
  if (doc.content?.length === 1 && node?.type === 'codeBlock' && node.attrs?.language === markdownLanguage) {
    return node.content?.map((part) => part.text ?? '').join('') ?? '';
  }
  return docToMd(doc);
}
