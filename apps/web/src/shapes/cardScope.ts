import { createContext, useContext } from 'react';
import type { JarwizFocus } from '../ui/VariantPanel';
import type { Author, CardContent, IdeationView } from '@jarwiz/shared';

export interface CardScope {
  boardId: string;
  counts: ReadonlyMap<string, number>;
  readonly: boolean;
  openComments: (id: string, title?: string) => void;
  ideas?: IdeationView;
  room?: string;
  author?: Author;
  focus?: (focus: JarwizFocus) => void;
  showVariants?: (id: string) => void;
  undo?: (id: string, revision: number) => Promise<void>;
  commit: (id: string, expected: CardContent, content: CardContent) => Promise<void>;
}

export const CardScopeContext = createContext<CardScope | null>(null);
export function useCardScope() {
  const scope = useContext(CardScopeContext);
  if (!scope) throw new Error('Card is outside its board.');
  return scope;
}
