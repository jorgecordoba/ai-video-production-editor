import type { AspectRatioOption } from './types.ts';
import type { ReferenceImageModel } from './models.ts';
import { imagePrice } from '../utils/imagePrices';
import { resolveImageModelHost } from '../utils/imageModelHosts';
import { liveImageModelEnv } from '../services/modelAvailability';
import { derived } from '../state/store.ts';
import { LENS_PRESETS } from './prompts/presets.ts';
import { hub } from './state.ts';
import { REFERENCE_MODEL_LABELS } from './models.ts';
import { app } from '../app/appState.ts';

export const getSelectedLensPreset = derived(() => LENS_PRESETS.find(preset => preset.id === hub.get().lensPresetId));

export const getIsMultiAngleModel = derived(() => hub.get().referenceImageModel === 'qwen-multiangle' || hub.get().referenceImageModel === 'qwen-multiangle-fal');

export const getUseFalMultiAngle = derived(() => hub.get().referenceImageModel === 'qwen-multiangle-fal');

export const getReferenceModelLabel = derived(() => REFERENCE_MODEL_LABELS[hub.get().referenceImageModel] || hub.get().referenceImageModel);

/** What one image costs with these settings, on the host that will run it (#39). */
export const projectImagePrice = (model: string, aspectRatio: AspectRatioOption, images: number) => {
    const { currentPrices } = app.get();
    const { imageSize, referenceLoraUrl } = hub.get();
    void currentPrices;
    return imagePrice(model, {
        imageSize,
        aspectRatio,
        images,
        host: resolveImageModelHost(model, liveImageModelEnv()).host,
        lora: Boolean(referenceLoraUrl.trim()),
    });
};

export const isReferenceModelMultiAngleMode = (model: ReferenceImageModel) => (
    model === 'qwen-multiangle' || model === 'qwen-multiangle-fal'
);

export const isReferenceModelBaseImageOnly = (model: ReferenceImageModel) => (
    model === 'qwen' || isReferenceModelMultiAngleMode(model)
);

export const getAgentConceptFallbackModel = (): ReferenceImageModel => 'nano';
