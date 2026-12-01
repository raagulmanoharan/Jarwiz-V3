import { Hocuspocus } from '@hocuspocus/server';
import * as Y from 'yjs';
import * as decoding from 'lib0/decoding';
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from 'y-prosemirror';
import { BoardError, CARD_BODY_LIMIT, type Author, type Variant } from '@jarwiz/shared';
import { documentField, documentSchema, sharedDocument, sharedMarkdown } from '@jarwiz/shared/document';
import type { BoardIdeas, CanvasTransaction } from './ideas.js';

const schema = documentSchema();
const maxDocumentBytes = 512 * 1024;
interface DocumentRoom {
  roomId: string;
  variantId: string;
  ideas: BoardIdeas;
  author: Author;
  checkAccess: () => void;
  notify: () => void;
}

function markdownIn(doc: Y.Doc) {
  const json = yXmlFragmentToProsemirrorJSON(doc.getXmlFragment(documentField));
  schema.nodeFromJSON(json).check();
  const text = sharedMarkdown(json);
  if (text.length > CARD_BODY_LIMIT) throw new BoardError(400, 'This Text card is full. Start a new card.');
  return text;
}

function bytesOf(doc: Y.Doc) {
  const bytes = Y.encodeStateAsUpdate(doc);
  if (bytes.length > maxDocumentBytes) throw new BoardError(400, 'This document has reached its collaboration storage limit.');
  return bytes;
}

function seed(ideas: BoardIdeas, variant: Variant) {
  const doc = new Y.Doc();
  try {
    const saved = ideas.document(variant.id);
    if (saved) Y.applyUpdate(doc, saved);
    else prosemirrorJSONToYXmlFragment(schema, sharedDocument(variant.content.text), doc.getXmlFragment(documentField));
    return bytesOf(doc);
  } finally { doc.destroy(); }
}

function name(room: string, id: string) { return room + '/' + id; }

export const documentSync = new Hocuspocus({
  quiet: true,
  unloadImmediately: true,
  async onAuthenticate({ documentName, context }) {
    const scope = context as DocumentRoom;
    scope.checkAccess();
    if (documentName !== name(scope.roomId, scope.variantId)) throw new Error('This document is unavailable.');
    return scope;
  },
  async onLoadDocument({ context, document }) {
    const scope = context as DocumentRoom;
    const state = scope.ideas.transaction((tx) => {
      const variant = scope.ideas.enableDocument(tx, scope.variantId);
      const bytes = seed(scope.ideas, variant);
      scope.ideas.storeDocument(variant.id, bytes);
      return bytes;
    });
    Y.applyUpdate(document, state);
    document.on('update', (_update: Uint8Array, origin: { context?: DocumentRoom } | null) => {
      const authoring = origin?.context;
      if (!authoring) return; // Board updates are already persisted before they are broadcast.
      authoring.checkAccess();
      const { ideas, variantId, author } = authoring;
      ideas.transaction((tx) => {
        const variant = ideas.require(tx, variantId);
        const text = markdownIn(document);
        ideas.storeDocument(variantId, bytesOf(document));
        if (variant.content.text !== text) ideas.edit(tx, variantId, variant.content, { ...variant.content, text }, author);
      });
      authoring.notify();
    });
    scope.notify();
  },
  async beforeHandleMessage({ context, update, document }) {
    const scope = context as DocumentRoom;
    scope.checkAccess();
    scope.ideas.transaction((tx) => scope.ideas.require(tx, scope.variantId));
    // Check incoming Yjs updates on a temporary replica before the sync protocol accepts them.
    const decoder = decoding.createDecoder(update);
    decoding.readVarString(decoder);
    const type = decoding.readVarUint(decoder);
    if (type !== 0 && type !== 4) return;
    const syncType = decoding.readVarUint(decoder);
    if (syncType !== 1 && syncType !== 2) return;
    const replica = new Y.Doc();
    try {
      Y.applyUpdate(replica, Y.encodeStateAsUpdate(document));
      Y.applyUpdate(replica, decoding.readVarUint8Array(decoder));
      markdownIn(replica);
      bytesOf(replica);
    } finally { replica.destroy(); }
  },
});

/** Commit a replacement against the saved CRDT. Broadcast only after the board transaction commits. */
export function updateDocument(ideas: BoardIdeas, tx: CanvasTransaction, id: string, text: string) {
  const variant = ideas.require(tx, id);
  if (!variant.collaborative || variant.content.text === text) return;
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, seed(ideas, variant));
    prosemirrorJSONToYXmlFragment(schema, sharedDocument(text), doc.getXmlFragment(documentField));
    ideas.storeDocument(id, bytesOf(doc));
  } finally { doc.destroy(); }
}

export function broadcastDocument(ideas: BoardIdeas, roomId: string, id: string) {
  const doc = documentSync.documents.get(name(roomId, id));
  const bytes = doc && ideas.document(id);
  if (doc && bytes) Y.applyUpdate(doc, bytes);
}
