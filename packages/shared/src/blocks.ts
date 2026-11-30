/** Legacy block records used by the board importer. */
export interface HeadingBlock {
  type: 'heading';
  level: 1 | 2 | 3;
  text: string;
}

export interface ParagraphBlock {
  type: 'paragraph';
  /** Inline markdown allowed (bold/italic/code/links/citations). */
  text: string;
}

export interface ListBlock {
  type: 'list';
  ordered: boolean;
  items: string[];
}

export interface ChecklistBlock {
  type: 'checklist';
  items: Array<{ text: string; done: boolean }>;
}

export interface TableBlock {
  type: 'table';
  columns: string[];
  /** Row-major; each cell may carry inline marks (a `![](url)` image cell too). */
  rows: string[][];
}

export interface ImageBlock {
  type: 'image';
  url: string;
  alt?: string;
  caption?: string;
}

export interface MapBlock {
  type: 'map';
  ordered: boolean;
  /** Geocoded server-side (get_map) before the block is emitted. */
  stops: Array<{ name: string }>;
}

export interface LinkBlock {
  type: 'link';
  url: string;
  title?: string;
  description?: string;
  /** Preview image URL, when the page had one. */
  image?: string;
  siteName?: string;
}

export interface DividerBlock {
  type: 'divider';
}

/** One block in a structured rich card. */
export type RichBlock =
  | HeadingBlock
  | ParagraphBlock
  | ListBlock
  | ChecklistBlock
  | TableBlock
  | ImageBlock
  | MapBlock
  | LinkBlock
  | DividerBlock;
