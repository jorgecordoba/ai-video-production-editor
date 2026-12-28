import type { MediaItem } from '../types';
import type { AngleImageModel, ModelAspectRatio } from './models.ts';
import { derived, rememberStart } from '../state/store.ts';
import {
    ANGLE_MODEL_OPTIONS,
    assertImageModelCanRun,
    OUTFIT_MODEL_OPTIONS,
    outfitModelForImageModel,
    outfitModelLabel,
    resolveModelAspectRatio,
} from './models.ts';
import { editSentInputs } from '../utils/directImageReview.ts';
import { generateAngles, generateImage } from '../services/imageGenerationDispatch.ts';
import { hub } from './state.ts';
import { resolveAngleModel } from './angles.ts';

/** Draw Things: how much of a start image is redrawn; as a mere reference, all of it. */
export const LOCAL_START_IMAGE_STRENGTH = 0.55;

export const getSameAsImageModelLabel = derived(() => `Same as image model (${outfitModelLabel(outfitModelForImageModel(hub.get().referenceImageModel))})`);

/** One image from reference images with a given edit model (outfits, garments, angles). */
export const renderWithEditModel = async (
    model: Exclude<AngleImageModel, 'same'>,
    prompt: string,
    refs: Array<{ base64: string; mimeType: string }>,
    modelAspectRatio: ModelAspectRatio,
): Promise<MediaItem> => {
    const { imageSize } = hub.get();
    const option = [...OUTFIT_MODEL_OPTIONS, ...ANGLE_MODEL_OPTIONS].find(({ id }) => id === model);
    assertImageModelCanRun(model, option?.label || model);
    // A stale or agent-supplied id: refuse instead of billing a model that is not offered here (#32).
    if (!option) throw new Error(`Unknown image model "${String(model)}". Nothing was sent.`);
    return generateImage({ model, prompt, aspectRatio: modelAspectRatio, size: imageSize, references: editSentInputs(model, refs), strength: LOCAL_START_IMAGE_STRENGTH });
};

/** Angles with the chosen angle model; models without a camera parameter run once per output. */
export const editAngleImages = async (
    prompt: string,
    images: { base64: string; mimeType: string } | Array<{ base64: string; mimeType: string }>,
    opts?: { numOutputs?: number }
): Promise<MediaItem[]> => {
    const { referenceAspectRatio } = hub.get();
    const asStarted = rememberStart();
    const refs = (Array.isArray(images) ? images : [images]).filter((item) => !!item?.base64);
    if (refs.length === 0) throw new Error('Angle generation needs at least one reference image.');
    const model = resolveAngleModel();
    assertImageModelCanRun(model, ANGLE_MODEL_OPTIONS.find((option) => option.id === model)?.label || model);
    if (model === 'qwen-multiangle' || model === 'qwen-multiangle-fal') return generateAngles(model, prompt, refs, opts?.numOutputs);
    const modelAspectRatio = resolveModelAspectRatio(referenceAspectRatio);
    const results: MediaItem[] = [];
    for (let index = 0; index < Math.max(1, opts?.numOutputs ?? 1); index++) {
        results.push(await asStarted(() => renderWithEditModel(model, prompt, refs, modelAspectRatio)));
    }
    return results;
};
