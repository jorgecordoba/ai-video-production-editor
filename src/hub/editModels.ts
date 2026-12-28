import type { MediaItem } from '../types';
import type { AngleImageModel, ModelAspectRatio } from './models.ts';
import {
    editImageWithFireRed,
    editImageWithQwenMultiAngle,
    generateImageWithSeedreamReferences,
    generateImageWithWan27ImagePro,
} from '../services/replicateService';
import {
    editImageWithFalFlux3,
    editImageWithFalGptImage2,
    editImageWithFalGptImage25,
    editImageWithFalKrea3,
    editImageWithFalNanoBanana2,
    editImageWithFalQwenImage21,
    editImageWithFalQwenMultiAngle,
    editImageWithFalSeedreamV5Pro,
    editImageWithFalWanV27Pro,
    generateImageWithFalQwenImage21,
    toFlux3Options,
} from '../services/falAiService';
import { getLocalModel, runLocalModel, sizeForAspect } from '../services/localModelService';
import { generateImageWithDrawThings } from '../services/drawThingsService';
import { GEMINI_NANO_BANANA_21_IMAGE_MODEL, GEMINI_NANO_BANANA_3_IMAGE_MODEL, generateImageWithReferences } from '../services/geminiService';
import { generateImageWithMachgen } from '../services/machgenService';
import { derived, rememberStart } from '../state/store.ts';
import {
    ANGLE_MODEL_OPTIONS,
    assertImageModelCanRun,
    OUTFIT_MODEL_OPTIONS,
    outfitModelForImageModel,
    outfitModelLabel,
    resolveModelAspectRatio,
    seedreamVersionOf,
} from './models.ts';
import { hub } from './state.ts';
import { getSeedreamSize } from './filmingSettings.ts';
import { resolveAngleModel } from './angles.ts';

export const getSameAsImageModelLabel = derived(() => `Same as image model (${outfitModelLabel(outfitModelForImageModel(hub.get().referenceImageModel))})`);

/** One image from reference images with a given edit model (outfits, garments, angles). */
export const renderWithEditModel = async (
    model: Exclude<AngleImageModel, 'same'>,
    prompt: string,
    refs: Array<{ base64: string; mimeType: string }>,
    modelAspectRatio: ModelAspectRatio,
): Promise<MediaItem> => {
    const { imageSize } = hub.get();
    const seedreamSize = getSeedreamSize();
    const asStarted = rememberStart();
    assertImageModelCanRun(model, OUTFIT_MODEL_OPTIONS.find((option) => option.id === model)?.label || ANGLE_MODEL_OPTIONS.find((option) => option.id === model)?.label || model);
    const firstEdit = (items: MediaItem[], label: string) => {
        if (!items.length) throw new Error(`${label} returned no images.`);
        return items[0];
    };
    switch (model) {
        case 'qwen-multiangle':
            return firstEdit(await editImageWithQwenMultiAngle(prompt, refs[0], { numOutputs: 1 }), 'Qwen Multi-Angle');
        case 'seedream':
            return generateImageWithSeedreamReferences(prompt, refs, modelAspectRatio, seedreamSize);
        case 'nano-banana-2-fal':
            return firstEdit(await editImageWithFalNanoBanana2(prompt, refs, { aspectRatio: modelAspectRatio, resolution: imageSize, numOutputs: 1 }), 'FAL Nano Banana 2 Edit');
        case 'nano-banana-21-fal':
            return firstEdit(await editImageWithFalNanoBanana2(prompt, refs, { aspectRatio: modelAspectRatio, resolution: imageSize, numOutputs: 1, version: '2.1' }), 'FAL Nano Banana 2.1 Edit');
        case 'firered':
            return editImageWithFireRed(prompt, refs, { aspectRatio: modelAspectRatio });
        case 'qwen-multiangle-fal':
            return firstEdit(await editImageWithFalQwenMultiAngle(prompt, refs, { numOutputs: 1 }), 'FAL Qwen Image Max Edit');
        case 'qwen-image-21-fal':
            return asStarted(() => renderQwenImage21(prompt, refs, modelAspectRatio));
        case 'machgen-flux2-dev':
            return asStarted(() => renderMachgenImage(model, prompt, refs, modelAspectRatio));
        case 'seedream-v55-edit-fal':
        case 'seedream-v5-pro-edit-fal':
            return firstEdit(await editImageWithFalSeedreamV5Pro(prompt, refs.slice(0, 10), { version: seedreamVersionOf(model), aspectRatio: modelAspectRatio, numOutputs: 1, outputFormat: 'png' }), model === 'seedream-v55-edit-fal' ? 'Seedream 5.5 Edit' : 'FAL Seedream 5.0 Pro Edit');
        case 'gpt-image-2-fal':
            return firstEdit(await editImageWithFalGptImage2(prompt, refs.slice(0, 8), { aspectRatio: modelAspectRatio, numOutputs: 1 }), 'FAL GPT Image 2 Edit');
        case 'gpt-image-26-flare-fal':
        case 'gpt-image-26-sunburst-fal':
        case 'gpt-image-25-flare-fal':
        case 'gpt-image-25-sunburst-fal': {
            const version = model.startsWith('gpt-image-26-') ? '2.6' : '2.5';
            return firstEdit(await editImageWithFalGptImage25(prompt, refs.slice(0, 16), { variant: model.includes('sunburst') ? 'sunburst' : 'flare', version, aspectRatio: modelAspectRatio, numOutputs: 1 }), `FAL GPT Image ${version} Edit`);
        }
        case 'flux-3-edit-fal':
            return firstEdit(await editImageWithFalFlux3(prompt, refs.slice(0, 10), toFlux3Options(modelAspectRatio, imageSize)), 'FAL FLUX.3 Edit');
        case 'krea-3-edit-fal':
            return firstEdit(await editImageWithFalKrea3(prompt, refs.slice(0, 8), { aspectRatio: modelAspectRatio, variant: imageSize === '1K' ? 'jam' : 'berry' }), 'FAL Krea 3 Edit');
        case 'wan-2.7-image-pro':
            return generateImageWithWan27ImagePro(prompt, modelAspectRatio, imageSize, refs);
        case 'wan-2.7-pro-fal':
            return firstEdit(await editImageWithFalWanV27Pro(prompt, refs.slice(0, 4), { aspectRatio: modelAspectRatio, numOutputs: 1 }), 'FAL WAN 2.7 Pro Edit');
        case 'draw-things': {
            const [width, height] = sizeForAspect(modelAspectRatio, imageSize);
            return generateImageWithDrawThings({ prompt, width, height, image: refs[0], strength: 0.55 });
        }
        case 'flux-3-klein-local':
        case 'qwen-image-21-local':
        case 'qwen-image-21-turbo-local':
        case 'flux-2-klein-4b-local': {
            const [width, height] = sizeForAspect(modelAspectRatio, imageSize);
            return runLocalModel(model, 'edit', { prompt, width, height, images: refs, enhance: true });
        }
        case 'nano':
        case 'nano-21':
        case 'nano-3':
        case 'gemini-pro':
            return generateImageWithReferences(
                prompt,
                refs,
                undefined,
                model === 'gemini-pro' ? 'gemini-3-pro-image' : model === 'nano-3' ? GEMINI_NANO_BANANA_3_IMAGE_MODEL : model === 'nano-21' ? GEMINI_NANO_BANANA_21_IMAGE_MODEL : 'gemini-3.1-flash-image',
                { aspectRatio: modelAspectRatio, imageSize }
            );
        default:
            // A stale or agent-supplied id: refuse instead of billing Gemini Flash (#32).
            throw new Error(`Unknown image model "${String(model)}". Nothing was sent.`);
    }
};

/** Qwen Image 2.1 on FAL: edits from up to 10 refs, text-to-image without any. */
export const renderQwenImage21 = async (
    prompt: string,
    refs: Array<{ base64: string; mimeType: string }>,
    modelAspectRatio: ModelAspectRatio,
): Promise<MediaItem> => {
    const { imageSize } = hub.get();
    const opts = { aspectRatio: modelAspectRatio, imageSize, numOutputs: 1 };
    if (refs.length === 0) return generateImageWithFalQwenImage21(prompt, opts);
    const edited = await editImageWithFalQwenImage21(prompt, refs.slice(0, 10), opts);
    if (!edited.length) throw new Error('FAL Qwen Image 2.1 Edit returned no images.');
    return edited[0];
};

/** MachGen on the user's key: FLUX.2 dev edits from up to 4 refs, HiDream O1 is text-to-image only. */
export const renderMachgenImage = (
    model: 'machgen-flux2-dev' | 'machgen-hidream-o1',
    prompt: string,
    refs: Array<{ base64: string; mimeType: string }>,
    modelAspectRatio: ModelAspectRatio,
): Promise<MediaItem> => {
    const { imageSize } = hub.get();
    return generateImageWithMachgen(model === 'machgen-flux2-dev' ? 'FLUX.2-dev' : 'HiDream-O1-Image', prompt, {
        aspectRatio: modelAspectRatio,
        imageSize,
        references: model === 'machgen-flux2-dev' && refs.length > 0 ? refs.slice(0, 4) : undefined,
    });
};

/** Draw Things (img2img from the first ref) or a ComfyUI catalog model (edit when refs exist and it can edit). */
export const generateWithLocalImageModel = async (
    model: string,
    prompt: string,
    modelAspectRatio: ModelAspectRatio,
    refs: Array<{ base64: string; mimeType: string }>,
    opts?: { asReference?: boolean },
): Promise<MediaItem> => {
    const { imageSize } = hub.get();
    const [width, height] = sizeForAspect(modelAspectRatio, imageSize);
    if (model === 'draw-things') {
        return generateImageWithDrawThings({ prompt, width, height, image: refs[0], strength: refs[0] ? (opts?.asReference ? 1 : 0.55) : undefined });
    }
    const canEdit = Boolean(getLocalModel(model)?.workflows.edit);
    return runLocalModel(model, refs.length > 0 && canEdit ? 'edit' : 't2i', { prompt, width, height, images: canEdit ? refs : undefined, enhance: true });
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
    if (model === 'qwen-multiangle') return editImageWithQwenMultiAngle(prompt, refs[0], opts);
    if (model === 'qwen-multiangle-fal') return editImageWithFalQwenMultiAngle(prompt, refs, opts);
    const modelAspectRatio = resolveModelAspectRatio(referenceAspectRatio);
    const results: MediaItem[] = [];
    for (let index = 0; index < Math.max(1, opts?.numOutputs ?? 1); index++) {
        results.push(await asStarted(() => renderWithEditModel(model, prompt, refs, modelAspectRatio)));
    }
    return results;
};
