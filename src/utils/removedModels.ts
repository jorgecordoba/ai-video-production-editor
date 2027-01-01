/**
 * Models their provider, or this app, took away (#76), found by its deprecation list or by a page that is gone; checked on 2026-12-27.
 * They leave every picker. A project saved with one keeps its choice and is told why it cannot run: the app never
 * changes it to another model, which can cost more or look different. Delete an entry if the provider brings one back.
 */
type RemovedModel = {
  label: string;
  host: 'gemini' | 'replicate' | 'fal' | 'higgsfield' | 'studio';
  by: string;
  on?: string;
  instead: string;
  /** Every name the app has for it: in the pickers and at the provider. */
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
  // In neither its documentation nor its catalogue (2027-01-01, #280).
  { label: 'DoP Lite', host: 'higgsfield', by: 'Higgsfield', instead: 'Kling 4.0 Flash · 720p (Higgsfield) or another model with a start frame', ids: ['higgsfield-dop-lite', 'higgsfield-ai/dop/lite'] },
  // Its browser window left the app (#107).
  { label: 'Midjourney', host: 'studio', by: 'This version of the app', instead: 'Nano Banana 3, Seedream 5.5 or another image model', ids: ['midjourney'] },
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
