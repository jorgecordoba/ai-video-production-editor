import type { AngleMetadata, CharacterOutfit, MediaItem, ReferenceItem } from '../types';
import type { CreatureStep } from '../components/CharacterSheetTabs';
import type { FilmingReviewRequest } from '../utils/filmingReview';
import type { AnglePreset } from './prompts/presets.ts';
import type { AngleJob } from './angles.ts';
import type { ReferenceImageModel } from './models.ts';
import type { AspectRatioOption } from './types.ts';
import { buildAngleEditPrompt } from '../utils/anglePrompt';
import { getBase64FromUrl } from '../utils/helpers';
import { baseOutfitForMinor, isKnownAdult, isLikelyChildReference, swimwearProblem } from '../utils/characterAge';
import {
    buildCharacterSheetPrompt,
    buildClaySculptPrompt,
    buildClaySheetPrompt,
    buildCreatureFacePrompt,
    buildMaterialSwatchPrompt,
    creatureClayModel,
    creatureCombineInputs,
} from '../utils/characterSheet';
import { hasHiggsfieldApiKey } from '../services/higgsfieldService';
import { cleanReviewText } from '../utils/directImageReview';
import { editImageWithFalSeedreamV5Pro } from '../services/falAiService';
import { formatCameraAngleHintFromAngles, resolveBaseReferenceMode } from './prompts/references.ts';
import { buildAngleMetaFromPresets, CHARACTER_ANGLE_PRESETS, DEFAULT_CHARACTER_ANGLE_IDS, getReferenceAngleMeta } from './prompts/presets.ts';
import { rememberStart } from '../state/store.ts';
import { applyCinemascopeCropToImages, conceptSessionGuard, editImageReview, finalizeReferenceImage, planReferenceRender } from './referenceRender.ts';
import { imageLoader, projectSwitched, reviewDirectImage, runPaidImages, runPaidImagesForAgent } from './paidImages.ts';
import { editAngleImages } from './editModels.ts';
import { hub } from './state.ts';
import { convertBlobUrlToDataUrl } from './images.ts';
import { patchReference } from './references.ts';
import { projectStore } from '../project/session.ts';
import { assertImageModelCanRun } from './models.ts';
import { pushUiStatus } from './status.ts';
import { reviewAngles } from './angles.ts';
import { applyReferenceVersion } from './versions.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { getReferenceModelLabel } from './referenceModels.ts';

// Angles come from the base image alone: no visual style or description (see utils/anglePrompt).
export const buildCharacterAnglePrompt = (character: ReferenceItem, angle: AnglePreset) => buildAngleEditPrompt({
    cameraHint: formatCameraAngleHintFromAngles(angle.yaw, angle.pitch),
    framing: [
        angle.id === 'face-closeup'
            ? 'tight close-up portrait of the face (head and shoulders only), neutral expression, keep facial structure exact'
            : 'full-body framing, keep full silhouette visible',
        'single still image',
    ],
    locks: character.consistencyLocks,
});

export const buildOutfitAnglePrompt = (character: ReferenceItem, outfit: CharacterOutfit) =>
        buildAngleEditPrompt({
            cameraHint: formatCameraAngleHintFromAngles(outfit.cameraYaw ?? 0, outfit.cameraPitch ?? 0),
            framing: ['multi-angle turntable, same outfit and character identity'],
            locks: character.consistencyLocks,
        });

/** The views asked for (the default set without a choice), each with its text (#38). */
export const planCharacterAngles = (character: ReferenceItem, angles?: AnglePreset[]): AngleJob[] => {
    if (!character.imageUrl) {
        throw new Error(`Add a base image before generating angles for ${character.name}.`);
    }
    const selected = angles && angles.length > 0
        ? angles
        : CHARACTER_ANGLE_PRESETS.filter((preset) => DEFAULT_CHARACTER_ANGLE_IDS.has(preset.id));
    return selected.map((preset) => ({ label: preset.label, preset, prompt: buildCharacterAnglePrompt(character, preset) }));
};

export const generateAnglesForCharacter = async (character: ReferenceItem, jobs: AngleJob[]) => {
    const { referenceAspectRatio } = hub.get();
    const asStarted = rememberStart();
    const refused = jobs.map(({ prompt }) => swimwearProblem(character, prompt)).find(Boolean);
    if (refused) throw new Error(refused);
    const sameProject = conceptSessionGuard();
    const baseImage = await getBase64FromUrl(character.imageUrl!);
    const results: MediaItem[] = [];
    const successfulAngles: AnglePreset[] = [];
    for (const job of jobs) {
        if (!sameProject()) throw projectSwitched();
        try {
            const images = await asStarted(() => editAngleImages(job.prompt, baseImage, { numOutputs: 1 }));
            if (images[0]) {
                results.push(images[0]);
                successfulAngles.push(job.preset as AnglePreset);
            }
        } catch (error) {
            console.error(`Angle generation failed for ${character.name} (${job.label})`, error);
        }
    }
    if (results.length === 0) {
        throw new Error('No angles were generated. Try a different selection.');
    }
    const cropped = await applyCinemascopeCropToImages(results, referenceAspectRatio);
    const finalImage = await finalizeReferenceImage(character, cropped[0], cropped.map(img => img.url));
    const angleUrls = finalImage.multiAngleUrls || cropped.map(img => img.url);
    const angleMeta = buildAngleMetaFromPresets(successfulAngles, angleUrls);
    return { finalImage, angleUrls, angleMeta };
};

/** Three-view sheet: full-body front (face hidden), full-body back, front close-up. Returns the stored URL. */
export const planCharacterSheet = (reference: ReferenceItem, modelChoice: string = hub.get().sheetImageModel) => {
    const { referenceImageModel } = hub.get();
    const firstOutfit = !isKnownAdult(reference) ? baseOutfitForMinor(reference.outfits) : reference.outfits?.[0];
    const baseUrl = reference.imageUrl || undefined;
    const prompt = (sent: readonly string[]) => buildCharacterSheetPrompt({
        name: reference.name,
        identity: [reference.prompt || reference.description, reference.consistencyNotes].filter(Boolean).join('. '),
        outfit: resolveBaseReferenceMode(reference) === 'outfit' ? (firstOutfit?.description || firstOutfit?.prompt || '') : '',
        locks: reference.consistencyLocks,
        hasBaseImage: Boolean(baseUrl && sent.includes(baseUrl)),
    });
    const model = (modelChoice === 'project' ? referenceImageModel : modelChoice) as ReferenceImageModel;
    return planReferenceRender({
        subject: `${reference.name || 'Character'} · Character sheet`,
        prompt,
        aspectRatio: '16:9',
        model,
        base: baseUrl ? { url: baseUrl, label: 'Base reference', purpose: 'Identity' } : undefined,
        ownText: 'The character\'s own prompt',
        refuse: (text) => swimwearProblem(reference, text),
    });
};

/** Agents: no window. */
export const renderCharacterSheet = async (reference: ReferenceItem, modelChoice: string = hub.get().sheetImageModel): Promise<string> => {
    const plan = planCharacterSheet(reference, modelChoice);
    const image = await plan.render({ text: plan.request.prompt, excluded: [] });
    return convertBlobUrlToDataUrl(image.url);
};

export const handleGenerateCharacterSheet = async (characterId: string) => {
    const { references } = projectStore.get();
    const asStarted = rememberStart();
    await runPaidImages(`sheet:${characterId}`, async (sameProject) => {
        const reference = references.find((ref) => ref.id === characterId);
        if (!reference) return;
        asStarted(() => patchReference(characterId, { isGeneratingSheet: true }));
        try {
            const plan = asStarted(() => planCharacterSheet(reference));
            const approved = await asStarted(() => reviewDirectImage(plan.request));
            if (!approved) { asStarted(() => patchReference(characterId, { isGeneratingSheet: false })); return; }
            const url = await convertBlobUrlToDataUrl((await plan.render(approved)).url);
            asStarted(() => patchReference(characterId, (ref) => ({ isGeneratingSheet: false, characterSheetUrl: url, characterSheetVersions: [...(ref.characterSheetVersions || []), url] })));
        } catch (error) {
            asStarted(() => patchReference(characterId, { isGeneratingSheet: false }));
            throw error;
        }
    });
};

/**
 * One creature-workshop step on an explicit creature state (so an agent can chain
 * steps without waiting for React state). Returns the fields that changed.
 */
export const creaturePhotoModel = () => (hasHiggsfieldApiKey() ? 'soul-2-hf' : 'seedream-v55-fal') as ReferenceImageModel;

const clayModel = () => { const { clayImageModel, referenceImageModel } = hub.get(); return creatureClayModel(clayImageModel, referenceImageModel, hasHiggsfieldApiKey()); };

/** The model of each creature step. No clay when its model cannot run: the other steps still can, and are paid. */
export const chosenCreatureModels = () => {
    let clay: string | null = null;
    try { clay = clayModel(); } catch { /* the step says why */ }
    return { clay, photo: creaturePhotoModel(), combine: 'seedream-v55-edit-fal' };
};

/** The model of each creature step, for agents; throws when the clay model cannot run (#9 of the fork). */
export const creatureStepModels = () => {
    const models = { ...chosenCreatureModels(), clay: clayModel() };
    // Provider and model switches (Settings → Models) too, before anything is paid.
    assertImageModelCanRun(models.clay, models.clay);
    return models;
};

/** What one step will send, and the render of what was approved (#38). */
export const planCreatureStep = (
    reference: ReferenceItem,
    creature: NonNullable<ReferenceItem['creature']>,
    step: CreatureStep,
    opts?: { materialId?: string },
): {
    request: FilmingReviewRequest;
    render: (approved: { text: string; excluded: string[] }) => Promise<Partial<NonNullable<ReferenceItem['creature']>>>;
} => {
    const { clayImageModel, referenceImageModel } = hub.get();
    const asStarted = rememberStart();
    const concept = (creature.concept || reference.prompt || reference.description || reference.name).trim();
    const name = reference.name || 'Creature';
    const ownText = 'The text in the workshop';
    // A monster may be called naked; a child marked as a creature may not.
    const refuse = (text: string) => (isLikelyChildReference(reference) ? swimwearProblem(reference, text) : '');
    const fromText = (label: string, prompt: string, aspectRatio: AspectRatioOption, model: ReferenceImageModel, store: (url: string) => Partial<NonNullable<ReferenceItem['creature']>>) => {
        const plan = asStarted(() => planReferenceRender({ subject: `${name} · ${label}`, prompt: () => prompt, aspectRatio, model, ownText, refuse }));
        return {
            request: plan.request,
            render: async (approved: { text: string; excluded: string[] }) => {
                const image = await plan.render(approved);
                return store(await convertBlobUrlToDataUrl(image.url));
            },
        };
    };
    if (step === 'clay' || step === 'claySheet') {
        // The picked model or an error, never a silent swap (#9 of the fork).
        const clayModel = creatureClayModel(clayImageModel, referenceImageModel, hasHiggsfieldApiKey()) as ReferenceImageModel;
        return step === 'clay'
            ? fromText('Clay bust', buildClaySculptPrompt(concept, creature.shapeDetails), '3:4', clayModel, (url) => ({ clayUrl: url }))
            : fromText('Clay turnaround', buildClaySheetPrompt(concept, creature.shapeDetails), '16:9', clayModel, (url) => ({ claySheetUrl: url }));
    }
    // Soul 2 is the real-photo model; without a Higgsfield key Seedream 5.5 stands in (the buttons say so).
    const photoModel = creaturePhotoModel();
    if (step === 'face') {
        const prompt = buildCreatureFacePrompt(creature.faceSource || `a real animal whose face suits ${concept}`, concept);
        return fromText('Face', prompt, '1:1', photoModel, (url) => ({ faceUrl: url }));
    }
    if (step === 'material') {
        const material = (creature.materials || []).find((item) => item.id === opts?.materialId);
        if (!material) throw new Error('No such material on this creature.');
        if (!(material.material || material.part || '').trim()) throw new Error('Describe the material or the body part first.');
        return fromText(`Material · ${material.part || material.material}`, buildMaterialSwatchPrompt(material.material || material.part), '1:1', photoModel,
            (url) => ({ materials: (creature.materials || []).map((item) => (item.id === material.id ? { ...item, url } : item)) }));
    }
    const shapeUrl = creature.claySheetUrl || creature.clayUrl;
    if (!shapeUrl) throw new Error(`Sculpt or upload the clay for ${reference.name} first.`);
    const { images, imagesFor, promptFor } = creatureCombineInputs(creature, concept);
    const aspectRatio: AspectRatioOption = creature.claySheetUrl ? '16:9' : '3:4';
    const request = asStarted(() => editImageReview({
        subject: `${name} · Combine`,
        requestedModel: 'seedream-v55-edit-fal',
        model: 'seedream-v55-edit-fal',
        aspectRatio,
        images: images.map((image) => ({
            url: image.url,
            kind: image.role === 'shape' ? 'composition' as const : 'reference' as const,
            label: cleanReviewText(image.label),
            purpose: image.role === 'shape' ? 'Shape' : image.role === 'face' ? 'Face' : 'Material',
            source: 'Creature Workshop',
        })),
        prompt: promptFor,
        ownText,
        refuse,
    }));
    return {
        request,
        render: async (approved) => {
            const refused = refuse(approved.text);
            if (refused) throw new Error(refused);
            assertImageModelCanRun('seedream-v55-edit-fal', 'Seedream 5.5 Edit');
            const refs = await Promise.all(imagesFor(approved.excluded).map((image) => image.url).map(asStarted(() => imageLoader())));
            const [image] = await editImageWithFalSeedreamV5Pro(approved.text, refs, { version: '5.5', aspectRatio, numOutputs: 1, outputFormat: 'png' });
            if (!image) throw new Error('Seedream 5.5 returned no image.');
            return { finalUrl: await convertBlobUrlToDataUrl(image.url) };
        },
    };
};

/** For agents: no window. */
export const runCreatureStep = async (
    reference: ReferenceItem,
    creature: NonNullable<ReferenceItem['creature']>,
    step: CreatureStep,
    opts?: { materialId?: string },
): Promise<Partial<NonNullable<ReferenceItem['creature']>>> => {
    const asStarted = rememberStart();
    return runPaidImagesForAgent(`creature:${reference.id}`, async () => {
        const plan = asStarted(() => planCreatureStep(reference, creature, step, opts));
        return plan.render({ text: plan.request.prompt, excluded: [] });
    });
};

export const handleCreatureStep = async (characterId: string, step: CreatureStep, opts?: { materialId?: string }) => {
    const { references } = projectStore.get();
    const asStarted = rememberStart();
    await runPaidImages(`creature:${characterId}`, async (sameProject) => {
        const reference = references.find((ref) => ref.id === characterId);
        if (!reference) return;
        const plan = asStarted(() => planCreatureStep(reference, reference.creature || {}, step, opts));
        asStarted(() => patchReference(characterId, { creatureBusyStep: step === 'material' ? `material:${opts?.materialId}` : step }));
        try {
            const approved = await asStarted(() => reviewDirectImage(plan.request));
            if (!approved) return;
            const updates = await plan.render(approved);
            if (!sameProject()) {
                pushUiStatus(`The image for ${cleanReviewText(reference.name) || 'the creature'} was made after another project was opened, so it was not added here.`);
                return;
            }
            asStarted(() => patchReference(characterId, (ref) => ({
                creature: {
                    ...(ref.creature || {}),
                    ...updates,
                    // Keep text edits made while the step ran; take only the new swatch URL.
                    ...(updates.materials ? { materials: (ref.creature?.materials || []).map((item) => (item.id === opts?.materialId ? { ...item, url: updates.materials!.find((m) => m.id === item.id)?.url ?? item.url } : item)) } : {}),
                },
            })));
        } finally {
            if (sameProject()) asStarted(() => patchReference(characterId, { creatureBusyStep: null }));
        }
    });
};

export const handleGenerateCharacterAngles = async (
    characterId: string,
    options?: { angles?: AnglePreset[]; replaceAngleIds?: string[] }
) => {
    const { references } = projectStore.get();
    const setReferences = getSessionWriters().setReferences;
    const referenceModelLabel = getReferenceModelLabel();
    const asStarted = rememberStart();
    await runPaidImages(`angles:${characterId}`, async (sameProject) => {
        const character = references.find(ref => ref.id === characterId);
        if (!character) return;
        setReferences(prev => prev.map(ref => ref.id === characterId ? { ...ref, isGeneratingAngles: true } : ref));
        try {
            const replaceIds = options?.replaceAngleIds?.filter(Boolean) || [];
            const existingMeta = getReferenceAngleMeta(character);
            const fallbackAngles = existingMeta
                .filter((meta) => replaceIds.includes(meta.id))
                .map((meta) => ({
                    id: meta.angleId || meta.id,
                    label: meta.label || 'Angle',
                    yaw: typeof meta.yaw === 'number' ? meta.yaw : 0,
                    pitch: typeof meta.pitch === 'number' ? meta.pitch : 0,
                }));
            const approved = await asStarted(() => reviewAngles([{
                name: character.name,
                baseUrl: character.imageUrl || '',
                jobs: planCharacterAngles(character, options?.angles || (fallbackAngles.length > 0 ? fallbackAngles : undefined)),
            }], (text) => swimwearProblem(character, text)));
            if (!approved) {
                setReferences(prev => prev.map(ref => ref.id === characterId ? { ...ref, isGeneratingAngles: false } : ref));
                return;
            }
            const jobs = approved[0].jobs;
            if (replaceIds.length > 0) {
                if (existingMeta.length === 0) {
                    const { finalImage, angleMeta } = await asStarted(() => generateAnglesForCharacter(character, jobs));
                    setReferences(prev => prev.map(ref => ref.id === characterId ? {
                        ...ref,
                        ...applyReferenceVersion(ref, ref.imageUrl || finalImage.imageUrl, finalImage.multiAngleUrls, ref.imageUrl ? undefined : referenceModelLabel, angleMeta),
                        isGeneratingAngles: false
                    } : ref));
                    return;
                }
                const { angleMeta } = await asStarted(() => generateAnglesForCharacter(character, jobs));
                const existingById = new Map(existingMeta.map((meta) => [meta.id, meta]));
                const replacementMap = new Map<string, AngleMetadata>();
                angleMeta.forEach((replacement) => {
                    const id = replacement.id;
                    if (!replaceIds.includes(id)) return;
                    const existing = existingById.get(id);
                    replacementMap.set(id, {
                        ...replacement,
                        id,
                        label: existing?.label ?? replacement.label,
                    });
                });
                const mergedMeta = existingMeta.map((meta) => replacementMap.get(meta.id) || meta);
                const mergedUrls = mergedMeta.map((meta) => meta.url);
                let nextImageUrl = character.imageUrl || null;
                if (character.imageUrl) {
                    const replacedId = replaceIds.find((id) => existingById.get(id)?.url === character.imageUrl);
                    const replacement = replacedId ? replacementMap.get(replacedId) : undefined;
                    if (replacement?.url) {
                        nextImageUrl = replacement.url;
                    }
                }
                setReferences(prev => prev.map(ref => ref.id === characterId ? {
                    ...ref,
                    ...applyReferenceVersion(ref, nextImageUrl, mergedUrls, referenceModelLabel, mergedMeta),
                    // Some views were redone: the others are as current (or stale) as before (#66).
                    multiAngleStale: ref.multiAngleStale,
                    isGeneratingAngles: false
                } : ref));
                return;
            }
            const { finalImage, angleMeta } = await asStarted(() => generateAnglesForCharacter(character, jobs));
            setReferences(prev => prev.map(ref => ref.id === characterId ? {
                ...ref,
                ...applyReferenceVersion(ref, ref.imageUrl || finalImage.imageUrl, finalImage.multiAngleUrls, ref.imageUrl ? undefined : referenceModelLabel, angleMeta),
                isGeneratingAngles: false
            } : ref));
        } catch (error) {
            setReferences(prev => prev.map(ref => ref.id === characterId ? { ...ref, isGeneratingAngles: false } : ref));
            throw error;
        }
    });
};
