/** Higgsfield hosts many of the fal models under the same vendor paths, with its own names for some inputs (`request.higgsfield`). */
import { buildSchemaVideoInput, videoModelSpec, type SchemaVideoOptions } from './videoModels.ts';

export const higgsfieldHostsVideoModel = (id: string | null | undefined) => Boolean(videoModelSpec(id)?.request?.higgsfield);

export const buildHiggsfieldVideoInput = (modelId: string, prompt: string, options: SchemaVideoOptions) => {
  const spec = videoModelSpec(modelId);
  if (!spec?.request?.higgsfield) throw new Error(`Higgsfield does not host ${modelId}.`);
  return buildSchemaVideoInput(spec, prompt, options, spec.request.higgsfield.fields);
};
