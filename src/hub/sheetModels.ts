import type { ReferenceItem } from '../types';
import { liveImageModelEnv } from '../services/modelAvailability';
import { hasHiggsfieldApiKey } from '../services/higgsfieldService';
import { buildCharacterSheetPrompt, creatureCombineInputs } from '../utils/characterSheet';
import { baseOutfitForMinor, isKnownAdult } from '../utils/characterAge';
import { needsAnImage } from '../utils/conceptImageInputs';
import { imageModelBlockReason } from '../utils/imageModelHosts';
import { editModelForImageModel, pickAutoReferenceModel, REFERENCE_MODEL_LABELS, REFERENCE_MODEL_OPTIONS, type ReferenceImageModel } from './models.ts';
import { getMoodboardItems } from './moodboard.ts';
import { conceptInputs, projectImagePrice } from './referenceModels.ts';
import { hub } from './state.ts';
import type { AspectRatioOption } from './types.ts';
import { resolveBaseReferenceMode } from './prompts/references.ts';

/** The models of the 3-View Sheet and of the clay: those of the project, not a list of their own (#238). */

const readsImages = (model: ReferenceImageModel) => conceptInputs(model, 'base', []).length > 0;
/** It turns a camera around one picture: it cannot draw three views in one. */
const isOnlyForAngles = (model: ReferenceImageModel) => model === 'qwen-multiangle';
const canDraw = (model: ReferenceImageModel, fromImage: boolean) => !isOnlyForAngles(model) && (fromImage ? readsImages(model) : !needsAnImage(model));

/** What can be picked. From a main image, only what sees it: the rest would draw somebody else. */
export const getSheetModels = (fromImage: boolean, chosen: string) => REFERENCE_MODEL_OPTIONS
    .filter(({ id }) => id === chosen || (id !== 'auto' && canDraw(id, fromImage)));

export const sheetPrompt = (reference: ReferenceItem, hasBaseImage: boolean) => {
    const firstOutfit = !isKnownAdult(reference) ? baseOutfitForMinor(reference.outfits) : reference.outfits?.[0];
    return buildCharacterSheetPrompt({
        name: reference.name,
        identity: [reference.prompt || reference.description, reference.consistencyNotes].filter(Boolean).join('. '),
        outfit: resolveBaseReferenceMode(reference) === 'outfit' ? (firstOutfit?.description || firstOutfit?.prompt || '') : '',
        locks: reference.consistencyLocks,
        hasBaseImage,
    });
};

/** The model that runs. "Same as image model" is that one, or its edit version when there is an image to keep. */
const resolveSheetModel = (choice: string, prompt: () => string, fromImage: boolean): ReferenceImageModel => {
    let model = (choice === 'project' ? hub.get().referenceImageModel : choice) as ReferenceImageModel;
    if (choice !== 'project' && choice !== 'auto') return model;
    if (model === 'auto') {
        try { model = pickAutoReferenceModel({ prompt: prompt(), hasReferences: fromImage }); } catch { return model; } // why it cannot run is said before it is sent
    }
    return fromImage && !readsImages(model) ? (editModelForImageModel(model) as ReferenceImageModel | null) ?? model : model;
};

/** For the clay there is no image to keep. Always by the same words: the price shown is the one of what runs. */
export const clayModelOf = (choice: string = hub.get().clayImageModel) => resolveSheetModel(choice, () => 'A grey clay sculpture', false);

export const sheetModelOf = (reference: ReferenceItem, choice: string = hub.get().sheetImageModel) =>
    resolveSheetModel(choice, () => sheetPrompt(reference, Boolean(reference.imageUrl)), Boolean(reference.imageUrl));

/** Why this model is not one for a sheet or a clay, or ''. Its key is another matter. Asked by the window, the agents and the render. */
export const sheetModelMismatch = (model: ReferenceImageModel, fromImage: boolean): string => {
    const label = REFERENCE_MODEL_LABELS[model];
    if (!label) return 'This model does not make these images. Pick another model.';
    if (isOnlyForAngles(model)) return `${label} only makes angles. Pick another model.`;
    return !fromImage && needsAnImage(model) ? `${label} needs an image to start from. Pick another model.` : '';
};

export const assertSheetModel = <T extends ReferenceImageModel>(model: T, fromImage: boolean): T => {
    const mismatch = sheetModelMismatch(model, fromImage);
    if (mismatch) throw new Error(`${mismatch} Nothing was sent.`);
    return model;
};

/** The images that go with it: the main one and the moodboard. The clay has neither. */
export const sheetInputs = (model: ReferenceImageModel, base: string | undefined) =>
    conceptInputs(model, base, [...new Set(getMoodboardItems().map(({ url }) => url).filter((url) => url && url !== base))]);

/** What is said beside the picker: the model, its price, why it cannot run, and what to know before paying. */
export const describeSheetModel = (model: ReferenceImageModel, base: string | undefined, isClay = false) => {
    const label = REFERENCE_MODEL_LABELS[model] || model;
    const blocked = imageModelBlockReason(model, liveImageModelEnv(), REFERENCE_MODEL_OPTIONS.map(({ id }) => id));
    const problem = blocked ? `${label} cannot run: ${blocked}.` : sheetModelMismatch(model, Boolean(base));
    const sent = isClay ? [] : sheetInputs(model, base);
    return {
        label,
        problem,
        warning: !problem && base && !sent.includes(base) ? `${label} reads only the text: the person will not be the one of the main image.` : '',
        priceOf: (aspectRatio: AspectRatioOption) => (problem ? null : projectImagePrice(model, aspectRatio, sent.length)),
    };
};

/** The model of a photo in the Creature Workshop: a face, a material. */
export const creaturePhotoModel = () => (hasHiggsfieldApiKey() ? 'soul-2-hf' : 'seedream-v55-fal') as ReferenceImageModel;
export const CREATURE_COMBINE_MODEL = 'seedream-v55-edit-fal';

/** What the paid steps after the clay cost, with the images each one sends (#239). */
export const creaturePrices = ({ creature }: ReferenceItem) => {
    const photo = creaturePhotoModel();
    const { imagesFor } = creatureCombineInputs(creature || {}, '');
    return {
        photo: projectImagePrice(photo, '1:1', sheetInputs(photo, undefined).length),
        combine: projectImagePrice(CREATURE_COMBINE_MODEL, creature?.claySheetUrl ? '16:9' : '3:4', imagesFor([]).length),
    };
};
