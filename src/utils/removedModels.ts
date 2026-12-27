/**
 * Models their provider took away (#76), found by its deprecation list or by a page that is gone; checked on 2026-12-27.
 * They leave every picker. A project saved with one keeps its choice and is told why it cannot run: the app never
 * changes it to another model, which can cost more or look different. Delete an entry if the provider brings one back.
 */
type RemovedModel = {
  label: string;
  host: 'gemini' | 'replicate' | 'fal';
  by: string;
  on?: string;
  instead: string;
  /** Every name the app has for it: in the pickers, in saved node graphs and at the provider. */
  ids: string[];
};

const REMOVED: RemovedModel[] = [
  { label: 'Imagen 4', host: 'gemini', by: 'Google', on: '2026-08-17', instead: 'Nano Banana 3 or Nano Banana 2', ids: ['imagen', 'Imagen', 'imagen-4.0-generate-001'] },
  { label: 'GPT Image 1.5', host: 'replicate', by: 'Replicate', instead: 'GPT Image 2.6 or GPT Image 2 (FAL)', ids: ['gpt-image-1.5', 'gpt-image-1-5', 'GPT Image 1.5', 'openai/gpt-image-1.5'] },
  { label: 'Seedance 1.5 Pro', host: 'replicate', by: 'Replicate', instead: 'Seedance 2.5 or Seedance 2.0 (FAL)', ids: ['seedance-1.5-pro', 'seedance', 'Seedance 1.5', 'bytedance/seedance-1.5-pro'] },
  { label: 'Qwen Image Max (FAL)', host: 'fal', by: 'fal', instead: 'Qwen Image 2512 (Replicate)', ids: ['qwen-max-fal', 'qwen-max-fal-t2i', 'Qwen Image Max (FAL)', 'fal-ai/qwen-image-max/text-to-image'] },
  { label: 'Qwen Image Max Edit (FAL)', host: 'fal', by: 'fal', instead: 'Qwen Multi-Angle or Qwen 2511 (Replicate)', ids: ['qwen-multiangle-fal', 'qwen-max-fal-edit', 'fal-ai/qwen-image-max/edit'] },
  { label: 'Qwen Image 2.1 (FAL)', host: 'fal', by: 'fal', instead: 'Qwen Image 2512 (Replicate) or Qwen Image 2.1 (Local)', ids: ['qwen-image-21-fal', 'qwen-21-fal', 'fal-ai/qwen-image-2.1'] },
  { label: 'Qwen Image 2.1 Edit (FAL)', host: 'fal', by: 'fal', instead: 'Qwen 2511 (Replicate) or Qwen Image 2.1 (Local)', ids: ['qwen-21-fal-edit', 'fal-ai/qwen-image-2.1/edit'] },
  { label: 'Luma Ray 2 Reframe', host: 'fal', by: 'fal', instead: 'the crop and position of the clip in the editor', ids: ['fal-ai/luma-dream-machine/ray-2/reframe'] },
  { label: 'DPT depth', host: 'replicate', by: 'Replicate', instead: 'Depth Anything V2', ids: ['dpt', 'isl-org/dpt'] },
  { label: 'MiDaS depth', host: 'replicate', by: 'Replicate', instead: 'Depth Anything V2', ids: ['midas', 'intel-isl/midas'] },
  { label: 'RestoreFormer', host: 'replicate', by: 'Replicate', instead: 'GFPGAN', ids: ['restoreformer', 'sczhou/restoreformer'] },
  // Taken out of the app with the 3D pages (#106); an old node graph can still name it.
  { label: 'Rodin 3D', host: 'replicate', by: 'This version of the app', instead: 'an image model', ids: ['Rodin 3D', 'hyper3d/rodin'] },
  { label: 'GPT-5 Nano', host: 'replicate', by: 'Replicate', instead: 'Gemini 3 Pro (Replicate)', ids: ['gpt-5-nano', 'openai/gpt-5-nano'] },
];

const BY_ID = new Map(REMOVED.flatMap((model) => model.ids.map((id) => [id, model] as const)));

export const removedModel = (id: string | null | undefined): RemovedModel | undefined => BY_ID.get(id ?? '');

/** "Google removed Imagen 4 on 2026-08-17. Use … instead", or null for a model that is still there. */
export const removedReason = (id: string | null | undefined): string | null => {
  const model = removedModel(id);
  return model ? `${model.by} removed ${model.label}${model.on ? ` on ${model.on}` : ''}. Use ${model.instead} instead` : null;
};

/** Called by the provider services right before a request, whichever screen or agent asked. */
export const assertNotRemoved = (id: string): void => {
  const reason = removedReason(id);
  if (reason) throw new Error(`${reason}. Nothing was sent.`);
};

export const stillOffered = <T extends { id: string }>(options: readonly T[]): T[] => options.filter((option) => !BY_ID.has(option.id));
/** For the plain lists of the node graph: the live names, and the removed one only where it is still chosen. */
export const offeredNames = (names: readonly string[], chosen?: string): string[] => names.filter((name) => !BY_ID.has(name) || name === chosen);

type GraphNode = { id: string; data: { selected?: string; params?: Record<string, unknown> } };
/** Why a node of the node graph cannot run, or null. */
export const removedInNode = ({ data }: GraphNode): string | null => removedReason(data.selected) ?? removedReason(typeof data.params?.model === 'string' ? data.params.model : undefined);

/** The same for everything a node needs to run, so the steps before a removed model are not paid for nothing. */
export const removedInPipeline = (endId: string, nodes: readonly GraphNode[], edges: ReadonlyArray<{ source: string; target: string }>): string | null => {
  const needed = new Set([endId]);
  // A Set visits what is added while it is read.
  for (const id of needed) for (const edge of edges) if (edge.target === id) needed.add(edge.source);
  for (const node of nodes) {
    const reason = needed.has(node.id) ? removedInNode(node) : null;
    if (reason) return `${node.id}: ${reason}`;
  }
  return null;
};
