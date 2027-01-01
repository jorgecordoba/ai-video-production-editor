import { conceptSentInputs } from '../utils/conceptImageInputs.ts';
import { getLocalModel } from '../services/localModelService.ts';
import { isHiggsfieldTextOnlyModel } from '../services/higgsfieldService.ts';
import { isRunwayImageModel, RUNWAY_IMAGE_SPECS } from '../services/runwayImageRequest.ts';
import type { AspectRatioOption } from './types.ts';
import type { ReferenceImageModel } from './models.ts';
import { imagePrice } from '../utils/imagePrices';
import { resolveImageModelHost } from '../utils/imageModelHosts';
import { liveImageModelEnv } from '../services/modelAvailability';
import { derived } from '../state/store.ts';
import { LENS_PRESETS } from './prompts/presets.ts';
import { hub } from './state.ts';
import { isLocalImageModel, REFERENCE_MODEL_LABELS } from './models.ts';
import { app } from '../app/appState.ts';

export const getSelectedLensPreset = derived(() => LENS_PRESETS.find(preset => preset.id === hub.get().lensPresetId));

export const getIsMultiAngleModel = derived(() => hub.get().referenceImageModel === 'qwen-multiangle' || hub.get().referenceImageModel === 'qwen-multiangle-fal');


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

/** The images a Concept render sends, in order: what the review shows is what goes. */
export const conceptInputs = (model: ReferenceImageModel, base: string | undefined, moodboard: readonly string[]) => {
    const localCanEdit = model === 'draw-things' || Boolean(getLocalModel(model)?.workflows.edit);
    return conceptSentInputs(model, base, moodboard, {
        runwayMax: isRunwayImageModel(model) ? RUNWAY_IMAGE_SPECS[model].maxReferences : null,
        textOnly: isHiggsfieldTextOnlyModel(model) || (isLocalImageModel(model) && !localCanEdit),
        isLocal: isLocalImageModel(model) && localCanEdit,
    });
};
