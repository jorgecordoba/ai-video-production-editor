/**
 * Project fields that MCP tool modules read from `ctx.getState().extras` and
 * write with `ctx.actions.setExtra(key, value)`.
 *
 * src/app/agentTools.ts maps every key below to its React state (see the "MCP tool modules"
 * block there): reads come from the latest state, `setExtra` calls the
 * matching setter. Handlers read once, compute the next value and write once.
 */
import type {
  NamingTemplate,
  ReferenceItem,
  ReviewData,
  ShotPrompt,
  StoryBible,
  Workspace,
} from '../types';
import type { StudioToolContext } from './toolModules.ts';

export type ProjectExtras = {
  storyBible: StoryBible;
  references: ReferenceItem[];
  shotPrompts: ShotPrompt[];
  reviewData: ReviewData;
  namingTemplates: NamingTemplate[];
  uiMode: 'beginner' | 'advanced' | 'pro';
  isDirector: boolean;
  allowedWorkspaces: Workspace[];
  /** Highest shot number the project ever used (read-only; new shots go above it). */
  lastShotNumber: number;
};

export type ProjectExtraKey = keyof ProjectExtras;

/** Keys src/app/agentTools.ts must route to a React setter when `setExtra` is called. */
export const WRITABLE_PROJECT_EXTRAS: ProjectExtraKey[] = [
  'storyBible',
  'shotPrompts',
  'reviewData',
  'namingTemplates',
  'uiMode',
];

export function getExtra<K extends ProjectExtraKey>(ctx: StudioToolContext, key: K): ProjectExtras[K] | undefined {
  return ctx.getState().extras[key] as ProjectExtras[K] | undefined;
}

export function setExtra<K extends ProjectExtraKey>(ctx: StudioToolContext, key: K, value: ProjectExtras[K]): void {
  ctx.actions.setExtra(key, value);
}

export const nowIso = () => new Date().toISOString();

export const buildId = (prefix = 'id') => {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
};
