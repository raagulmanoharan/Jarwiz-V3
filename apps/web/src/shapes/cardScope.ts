import { createContext, useContext } from 'react';
import type { TLShapeId } from 'tldraw';
import type { CardContent } from '@jarwiz/shared';

export interface CardScope {
  boardId: string;
  counts: ReadonlyMap<string, number>;
  readonly: boolean;
  openComments: (id: TLShapeId) => void;
  commit: (id: TLShapeId, expected: CardContent, content: CardContent) => Promise<void>;
}

export const CardScopeContext = createContext<CardScope | null>(null);
export function useCardScope() {
  const scope = useContext(CardScopeContext);
  if (!scope) throw new Error('Card is outside its board.');
  return scope;
}
