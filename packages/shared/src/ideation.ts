import { z } from 'zod';
import type { Answer, Definition, Drafts } from '@jarwiz/chopin/question';
import type { Author, CardReference } from './conversation.js';
import type { CardContent, LeanCardType } from './leanCards.js';
import type { TeamEvent } from './team.js';

export const MAX_ASSET_BYTES = 8 * 1024 * 1024;
export const selectionText = z.string().trim().min(1).max(4000);
export const visualSpec = z.object({ kind: z.enum(['diagram', 'wireframe']), source: z.string().min(1).max(16_000), alt: z.string().trim().min(1).max(500) });
export type VisualSpec = z.infer<typeof visualSpec>;
export const researchSource = z.object({ title: z.string().min(1).max(240), url: z.url().refine((url) => /^https?:\/\//i.test(url)), at: z.iso.datetime() });
export type ResearchSource = z.infer<typeof researchSource>;

export interface ContextSource extends CardReference { revision: number }
export interface AssetRef {
  id: string;
  name: string;
  mediaType: string;
  label?: string;
  warning?: string;
}

export interface VariantInfo {
  id: string;
  familyId: string;
  type: LeanCardType;
  parentId?: string;
  forkedRevision?: number;
  label?: string;
  archived?: boolean;
  title: string;
  revision: number;
  author?: Author;
  at?: string;
  highlights?: { at: string; revision: number };
  collaborative?: boolean;
  assets?: AssetRef[];
  visual?: VisualSpec;
  prototype?: string;
  research?: ResearchSource[];
  sources?: ContextSource[];
}

export interface Variant extends VariantInfo { content: CardContent & { revision: number } }
export interface FamilyInfo { id: string; chosenId: string; revision: number; count: number; chosen: VariantInfo }
export interface FamilyDetail { family: FamilyInfo; variants: Variant[] }

export interface DecisionAnswer { values: Answer[]; by: Author; at: string; rationale?: string }
export interface BoardDecision {
  id: string;
  promptId: string;
  scope?: CardReference;
  definition: Definition;
  revision: number;
  draftRevision: number;
  drafts: Drafts;
  rationaleDraft: number[];
  status: 'open' | 'deferred' | 'decided';
  answer?: DecisionAnswer;
  history: DecisionAnswer[];
  evidence?: CardReference[];
}

export type IdeationMode = 'ask' | 'expand' | 'visual' | 'prototype' | 'variation' | 'research' | 'decision';
export type TaskStatus = 'queued' | 'running' | 'waiting' | 'completed' | 'failed' | 'canceled';
export interface IdeationTask {
  id: string;
  promptId: string;
  mode: IdeationMode;
  status: TaskStatus;
  provider: 'openai' | 'anthropic' | 'demo';
  model?: string;
  requestedBy: Author;
  request: string;
  at: string;
  events: TeamEvent[];
  attempt: number;
  error?: string;
  sources?: ContextSource[];
  results?: CardReference[];
  decisionId?: string;
  usage?: { input: number; output: number };
  requestIds?: string[];
  promptVersion?: string;
}
export interface IdeationView {
  families: Record<string, FamilyInfo>;
  decisions: BoardDecision[];
  tasks: IdeationTask[];
}
export const emptyIdeation: IdeationView = { families: {}, decisions: [], tasks: [] };

export function requestMode(text: string): IdeationMode {
  const request = text.trim();
  if (/^(?:(?:please|can you|could you)\s+)*(?:research|investigate|look up|find (?:evidence|sources)|fact[- ]check)\b/i.test(request)) return 'research';
  if (/\b(?:variants?|variations?|alternatives?)\b/i.test(request) && /^(?:(?:please|can you|could you)\s+)*(?:make|give|try|create|explore|generate|show|draft|branch)\b/i.test(request)) return 'variation';
  if (/^(?:(?:please|can you|could you)\s+)*(?:expand|rewrite|refine|tweak|revise|shorten|improve|rename|edit|change)\b/i.test(request)) return 'expand';
  if (/\b(?:prototype|clickable mockup)\b/i.test(request) && /^(?:(?:please|can you|could you)\s+)*(?:build|turn|create|make|prototype|visualize|design|generate)\b/i.test(request)) return 'prototype';
  if (/^(?:(?:please|can you|could you)\s+)*(?:visualize|illustrate|draw|diagram|make (?:this|it|the .+?) (?:more )?visual)\b/i.test(request)) return 'visual';
  return 'ask';
}
