import type {} from '@tldraw/tlschema';
import { T } from '@tldraw/validate';

export const CARD_BODY_LIMIT = 40_000;
export const TITLE_LIMIT = 120;
export const CARD_TYPES = ['doc-card', 'code-card'] as const;
export type LeanCardType = typeof CARD_TYPES[number];

const bounded = (length: number) => T.string.check((value) => {
  if (value.length > length) throw new Error('Card text exceeds its limit.');
});
const text = bounded(CARD_BODY_LIMIT);
const title = bounded(TITLE_LIMIT);

export const leanCardProps = {
  'doc-card': {
    w: T.positiveNumber, h: T.positiveNumber, title, text, sourcePdfId: T.string,
  },
  'code-card': {
    w: T.positiveNumber, h: T.positiveNumber, title, text, language: bounded(40),
  },
} as const;

export interface CardContent {
  title: string;
  text: string;
  language?: string;
  revision?: number;
}

export function isLeanCardType(type: string): type is LeanCardType {
  return type === 'doc-card' || type === 'code-card';
}

export function matchesContent(actual: CardContent, expected: CardContent): boolean {
  return (expected.revision === undefined || actual.revision === expected.revision) && actual.title === expected.title && actual.text === expected.text &&
    (actual.language ?? '') === (expected.language ?? '');
}

export function cardContent(props: CardContent): CardContent {
  const { title, text, language } = props;
  return language === undefined ? { title, text } : { title, text, language };
}

export function snapshotContent(record: { props: CardContent; meta?: { jzContentVersion?: unknown } }): CardContent & { revision: number } {
  const revision = record.meta?.jzContentVersion;
  return { ...cardContent(record.props), revision: typeof revision === 'number' ? revision : 0 };
}

export interface TextCardProps { w: number; h: number; text: string; title: string; sourcePdfId: string }
export interface CodeCardProps { w: number; h: number; text: string; title: string; language: string }

declare module '@tldraw/tlschema' {
  interface TLGlobalShapePropsMap {
    'doc-card': TextCardProps;
    'code-card': CodeCardProps;
  }
}
