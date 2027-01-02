import { LeftOutsideError } from '../utils/outsideFiles.ts';
import type { CharacterOutfit, GarmentCategory, MediaItem, OutfitGarmentPiece, ReferenceItem } from '../types';
import type { FilmingReviewImage } from '../utils/filmingReview';
import type { OutfitImageModel } from './models.ts';
import { imageDataUrls } from './imageFiles.ts';
import { getBase64FromUrl } from '../utils/helpers';
import { redactSecrets } from '../utils/rejectionBar';
import { generateCharacterOutfitPlan } from '../services/geminiService';
import { bodyBaseProblem, isKnownAdult, outfitPictureProblem, outfitProblem, showsAdultGarment, showsAdultOutfit } from '../utils/characterAge';
import { cleanReviewText, directImageBatchSummary, directImageRequest } from '../utils/directImageReview';
import { editImageWithFalNanoBanana2 } from '../services/falAiService';
import { rememberStart } from '../state/store.ts';
import { changeOutfit, updateCharacterOutfit, updateCharacterReference } from './references.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { buildAngleMetaFromUrls, getGarmentCategoryLabel } from './prompts/presets.ts';
import { getStylePrompt } from './personas.ts';
import { hub, setOutfitImageModelState } from './state.ts';
import {
    assertImageModelCanRun,
    OUTFIT_MODEL_STORAGE_KEY,
    outfitModelForImageModel,
    outfitModelLabel,
    REFERENCE_MODEL_LABELS,
    resolveModelAspectRatio,
} from './models.ts';
import { editModelInputs, projectSwitched, reviewDirectImage, runPaidImages, runPaidImagesForAgent } from './paidImages.ts';
import { conceptSessionGuard, editImageReview, planReferenceRender } from './referenceRender.ts';
import { renderWithEditModel } from './editModels.ts';
import { projectStore } from '../project/session.ts';
import { applyCinemascopeCrop } from './images.ts';
import { composeCharacterBaseReferencePrompt, composeReferencePrompt } from './prompts/references.ts';
import { handleError, pushUiStatus, setError } from './status.ts';
import { projectImagePrice } from './referenceModels.ts';
import { extractCharacterWardrobeMomentsFromScript } from './wardrobe.ts';
import { claimPaidImages } from './paidWork.ts';
import { reviewGate } from './reviewGate.ts';

export const appendOutfitReferenceFiles = async (characterId: string, outfit: CharacterOutfit, files: FileList | null) => {
    const asStarted = rememberStart();
    if (!files || files.length === 0) return;
    const uploaded = await imageDataUrls(files);
    const nextUrls = Array.from(new Set([...(outfit.clothingReferenceUrls || []), ...uploaded]));
    asStarted(() => updateCharacterOutfit(characterId, outfit.id, { clothingReferenceUrls: nextUrls }));
};

export const removeOutfitReference = (characterId: string, outfit: CharacterOutfit, url: string) => {
    const nextUrls = (outfit.clothingReferenceUrls || []).filter((item) => item !== url);
    updateCharacterOutfit(characterId, outfit.id, { clothingReferenceUrls: nextUrls });
};

export const upsertOutfitGarmentPiece = (
    characterId: string,
    outfitId: string,
    category: GarmentCategory,
    updates: Partial<OutfitGarmentPiece>
) => {
    const setReferences = getSessionWriters().setReferences;
    setReferences(prev => prev.map(ref => {
        if (ref.id !== characterId) return ref;
        const outfits = (ref.outfits || []).map(outfit => {
            if (outfit.id !== outfitId) return outfit;
            const pieces = [...(outfit.garmentPieces || [])];
            const existingIndex = pieces.findIndex(piece => piece.category === category);
            if (existingIndex >= 0) {
                const merged = { ...pieces[existingIndex], ...updates, category };
                const refs = (merged.referenceUrls || []).filter(Boolean);
                if (refs.length === 0) {
                    merged.selectedReferenceIndex = undefined;
                } else {
                    const currentIndex = merged.selectedReferenceIndex ?? 0;
                    merged.selectedReferenceIndex = Math.max(0, Math.min(currentIndex, refs.length - 1));
                }
                pieces[existingIndex] = merged;
            } else {
                pieces.push({
                    id: `garment-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
                    category,
                    referenceUrls: [],
                    selectedReferenceIndex: 0,
                    ...updates,
                });
            }
            return { ...outfit, garmentPieces: pieces };
        });
        return { ...ref, outfits };
    }));
};

export const appendGarmentPieceReferenceFiles = async (
    characterId: string,
    outfit: CharacterOutfit,
    category: GarmentCategory,
    files: FileList | null
) => {
    const asStarted = rememberStart();
    if (!files || files.length === 0) return;
    const piece = (outfit.garmentPieces || []).find(item => item.category === category);
    const uploaded = await imageDataUrls(files);
    const nextUrls = Array.from(new Set([...(piece?.referenceUrls || []), ...uploaded]));
    const selectedReferenceIndex = typeof piece?.selectedReferenceIndex === 'number'
        ? Math.max(0, Math.min(piece.selectedReferenceIndex, nextUrls.length - 1))
        : 0;
    asStarted(() => upsertOutfitGarmentPiece(characterId, outfit.id, category, {
        referenceUrls: nextUrls,
        selectedReferenceIndex,
    }));
};

export const removeGarmentPieceReference = (
    characterId: string,
    outfit: CharacterOutfit,
    category: GarmentCategory,
    url: string
) => {
    const piece = (outfit.garmentPieces || []).find(item => item.category === category);
    const currentRefs = piece?.referenceUrls || [];
    const nextUrls = currentRefs.filter((item) => item !== url);
    const prevIndex = piece?.selectedReferenceIndex ?? 0;
    const selectedReferenceIndex = nextUrls.length > 0
        ? Math.max(0, Math.min(prevIndex, nextUrls.length - 1))
        : undefined;
    upsertOutfitGarmentPiece(characterId, outfit.id, category, {
        referenceUrls: nextUrls,
        selectedReferenceIndex,
    });
};

export const setGarmentPieceSelectedReference = (
    characterId: string,
    outfit: CharacterOutfit,
    category: GarmentCategory,
    index: number
) => {
    const piece = (outfit.garmentPieces || []).find(item => item.category === category);
    const refs = (piece?.referenceUrls || []).filter(Boolean);
    if (refs.length === 0) return;
    upsertOutfitGarmentPiece(characterId, outfit.id, category, {
        selectedReferenceIndex: Math.max(0, Math.min(index, refs.length - 1)),
    });
};

export const getGarmentPieceSelectedReference = (piece?: OutfitGarmentPiece) => {
    if (!piece) return undefined;
    const refs = (piece.referenceUrls || []).filter(Boolean);
    if (refs.length === 0) return undefined;
    const index = typeof piece.selectedReferenceIndex === 'number'
        ? Math.max(0, Math.min(piece.selectedReferenceIndex, refs.length - 1))
        : 0;
    return refs[index];
};

export const collectOutfitReferenceUrls = (character: ReferenceItem, outfit: CharacterOutfit) => {
    const clothingRefs = (outfit.clothingReferenceUrls || [])
        .map((url) => (typeof url === 'string' ? url.trim() : ''))
        .filter(Boolean);
    const garmentPieces = (outfit.garmentPieces || []).filter(Boolean);
    const garmentPieceRefs = garmentPieces
        .map((piece) => getGarmentPieceSelectedReference(piece))
        .filter((url): url is string => Boolean(url));
    // One made before the age was known is not sent for a child.
    const shouldUseSwimsuitBase = !bodyBaseProblem(character) && (clothingRefs.length > 0 || garmentPieceRefs.length > 0);
    const urls = [
        character.imageUrl || '',
        ...(shouldUseSwimsuitBase ? [character.swimsuitBaseUrl || ''] : []),
        ...garmentPieceRefs,
        ...clothingRefs,
    ]
        .map((url) => (typeof url === 'string' ? url.trim() : ''))
        .filter(Boolean);
    return Array.from(new Set(urls)).slice(0, 8);
};

/** `strict`: images approved in the review must all load; otherwise a broken one is skipped. */
export const resolveImageReferencePayloads = async (urls: string[], strict = false) => {
    const payloads: Array<{ base64: string; mimeType: string }> = [];
    const sameProject = conceptSessionGuard();
    for (const url of urls) {
        try {
            payloads.push(await getBase64FromUrl(url));
        } catch (error) {
            if (error instanceof LeftOutsideError) throw error; // not one to skip and pay without
            if (strict) throw new Error('An image you approved could not be loaded, so nothing was sent. Untick it or remove it, and try again.');
            console.warn('Skipping an outfit reference image that could not be loaded:', redactSecrets(error instanceof Error ? error.message : String(error)));
        }
    }
    if (!sameProject()) throw projectSwitched();
    return payloads;
};

export const buildOutfitRenderPrompt = (
    character: ReferenceItem,
    outfit: CharacterOutfit,
    basePrompt: string,
    contextNotes: string
) => {
    const stylePrompt = getStylePrompt();
    const clothingRefCount = (outfit.clothingReferenceUrls || []).filter(Boolean).length;
    const garmentPieces = (outfit.garmentPieces || []).filter(piece =>
        Boolean(piece?.prompt?.trim()) || Boolean((piece?.referenceUrls || []).some(Boolean))
    );
    const garmentRefCount = garmentPieces.reduce((sum, piece) => sum + (piece.referenceUrls || []).filter(Boolean).length, 0);
    const totalOutfitRefCount = clothingRefCount + garmentRefCount;
    const garmentPromptSummary = garmentPieces
        .map((piece) => {
            const label = getGarmentCategoryLabel(piece.category);
            const prompt = (piece.prompt || piece.name || '').trim();
            return prompt ? `${label}: ${prompt}` : `${label}: reference-driven`;
        })
        .filter(Boolean)
        .join('; ');
    const garmentSlotCount = garmentPieces.length;
    const hasSwimsuitBase = Boolean(character.swimsuitBaseUrl);
    return [
        outfit.prompt,
        garmentPromptSummary ? `garment slots: ${garmentPromptSummary}` : '',
        'single character only, no other people',
        'reference sheet style, plain seamless white studio background, no scene environment',
        `identity from the base reference: ${basePrompt}`,
        'replace the clothing shown in the base reference image with the target outfit',
        contextNotes,
        'full body shot to show outfit',
        'same character identity and face, consistent hair, proportions, skin tone, and body type',
        hasSwimsuitBase
            ? 'use the body base reference as body guide, then dress the same character with the target outfit'
            : 'keep body silhouette consistent and dress the same character with the target outfit',
        garmentSlotCount > 0
            ? `apply all selected garment slots and accessory props consistently (${garmentSlotCount} slot${garmentSlotCount === 1 ? '' : 's'})`
            : '',
        totalOutfitRefCount > 0
            ? `strictly use the outfit reference images for garments, fabrics, and accessories (${totalOutfitRefCount} reference image${totalOutfitRefCount === 1 ? '' : 's'})`
            : 'generate the requested outfit from text while preserving character identity',
        totalOutfitRefCount > 0
            ? 'outfit references must be garment-only product references; do not transfer any human identity from these refs'
            : '',
        totalOutfitRefCount > 0
            ? 'if any outfit reference contains a person or mannequin, ignore body, face, pose, and skin; extract only garment shape, fabric, color, print, and details'
            : '',
        'never replace the base character identity with any person from outfit references',
        'straight standing full-body t-pose, arms extended horizontally, neutral expression',
        'no camera tilt or dramatic perspective, centered subject framing',
        'final image must show the character wearing the complete outfit',
        isKnownAdult(character) ? '' : 'the character is fully dressed, in clothing right for their age',
        stylePrompt ? `rendering look (lighting and colour only): ${stylePrompt}` : '',
    ].filter(Boolean).join('. ');
};

export const setOutfitImageModel = (model: OutfitImageModel) => {
    setOutfitImageModelState(model);
    try {
        localStorage.setItem(OUTFIT_MODEL_STORAGE_KEY, model);
    } catch {
        /* storage unavailable */
    }
};

export const resolveOutfitModel = (): Exclude<OutfitImageModel, 'same'> =>
    {
    const { outfitImageModel, referenceImageModel } = hub.get();
    return outfitImageModel === 'same' ? outfitModelForImageModel(referenceImageModel) : outfitImageModel;
};

/** Another picture of the outfit takes its place: the one before stays with its other pictures. `text` is what a new one was made from. */
export const setOutfitImage = (characterId: string, outfitId: string, imageUrl: string, text?: string) => changeOutfit(characterId, outfitId, (outfit) => {
    const urls = [...new Set([...(outfit.multiAngleUrls || []), outfit.imageUrl || ''])].filter((url) => url && url !== imageUrl);
    return { imageUrl, isGenerating: false, multiAngleUrls: urls, multiAngleMeta: buildAngleMetaFromUrls(urls), ...(text !== undefined && showsAdultOutfit(outfit, text) ? { hasSwimwearPicture: true } : {}) };
});

/** An earlier picture is chosen by the user. */
export const pickOutfitImage = (character: ReferenceItem, outfit: CharacterOutfit, imageUrl: string) => {
    const refused = outfitPictureProblem(character, outfit);
    if (refused) setError(refused);
    else setOutfitImage(character.id, outfit.id, imageUrl);
};

/** Whether something of it is being made: until then it is not taken away, or what is paid would have no place. */
export const isOutfitBusy = (outfit: CharacterOutfit) => Boolean(outfit.isGenerating || outfit.isGeneratingAngles || outfit.garmentPieces?.some((piece) => piece.isGenerating));

/** Before anything is paid: a plan takes the place of the outfits that are there. */
const assertNotBusy = (characterId: string) => {
    const character = projectStore.now().references.find(({ id }) => id === characterId);
    if (character?.outfits?.some(isOutfitBusy)) throw new Error(`Something of ${cleanReviewText(character.name)}'s outfits is being made. Plan them again when it finishes.`);
};

/** Of one piece of clothing: with pictures it is made with the outfit model, without them with the image model. */
export const getGarmentPrice = (piece?: OutfitGarmentPiece) => {
    const { referenceAspectRatio, referenceImageModel } = hub.get();
    const count = new Set((piece?.referenceUrls || []).filter(Boolean)).size;
    const model = resolveOutfitModel();
    return count > 0 ? projectImagePrice(model, referenceAspectRatio, editModelInputs(model, [...new Set(piece!.referenceUrls!.filter(Boolean))].slice(0, 4)).length) : projectImagePrice(referenceImageModel, referenceAspectRatio, 0);
};

/** Of one outfit, with the images that it sends. Without one, of an outfit that sends only the character. */
export const getOutfitPrice = (character?: ReferenceItem, outfit?: CharacterOutfit) => {
    const model = resolveOutfitModel();
    return projectImagePrice(model, hub.get().referenceAspectRatio, character && outfit ? editModelInputs(model, collectOutfitReferenceUrls(character, outfit)).length : 1);
};

/** An outfit of the user, still without an image. It has no name yet: a shot does not pick one with nothing in it. */
export const addOutfit = (characterId: string) => {
    const outfit: CharacterOutfit = { id: `outfit-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`, name: '', description: '', prompt: '', clothingReferenceUrls: [] };
    getSessionWriters().setReferences((all) => all.map((ref) => (ref.id === characterId ? { ...ref, outfits: [...(ref.outfits || []), outfit] } : ref)));
};

export const removeOutfit = (characterId: string, outfitId: string) =>
    getSessionWriters().setReferences((all) => all.map((ref) => (ref.id === characterId ? { ...ref, outfits: (ref.outfits || []).filter(({ id }) => id !== outfitId) } : ref)));

export const handleGenerateOutfitGarmentPiece = async (
    characterId: string,
    outfitId: string,
    category: GarmentCategory
) => {
    const { references } = projectStore.get();
    const { outfitImageModel, referenceAspectRatio } = hub.get();
    const stylePrompt = getStylePrompt();
    const asStarted = rememberStart();
    await runPaidImages(`garment:${outfitId}:${category}`, async (sameProject) => {
        const character = references.find(ref => ref.id === characterId);
        const outfit = character?.outfits?.find(item => item.id === outfitId);
        if (!character || !outfit) return;
        const piece = (outfit.garmentPieces || []).find(item => item.category === category);
        const categoryLabel = getGarmentCategoryLabel(category);
        asStarted(() => upsertOutfitGarmentPiece(characterId, outfitId, category, { isGenerating: true }));
        try {
            const textPrompt = (piece?.prompt || '').trim();
            const imagePrompt = [
                stylePrompt,
                `Garment category: ${categoryLabel}`,
                textPrompt || `${categoryLabel} for ${character.name}, matching outfit style`,
                outfit.prompt,
                'single garment product shot, full item visible, clear textile details',
                'no human, no model, no mannequin, no body parts, no face, and not worn by a person',
                'isolated garment only, plain white studio background'
            ].filter(Boolean).join('. ');
            const pieceUrls = [...new Set((piece?.referenceUrls || []).filter(Boolean))].slice(0, 4);
            const subject = `${character.name} · ${outfit.name} · ${categoryLabel}`;
            const ownText = 'The garment\'s own prompt';
            // Its picture is sent with the outfit, where no word says what it shows.
            const refuse = (text: string) => outfitProblem(character, outfit, text);
            const refused = refuse(imagePrompt);
            if (refused) throw new Error(refused);
            let finalPieceImage: MediaItem;
            let sentText = '';
            if (pieceUrls.length > 0) {
                const model = asStarted(() => resolveOutfitModel());
                const approved = await asStarted(() => reviewDirectImage(editImageReview({
                    subject,
                    requestedModel: outfitImageModel,
                    model,
                    images: pieceUrls.map((url, index) => ({ url, label: `${categoryLabel} ${index + 1}`, purpose: 'Garment', kind: 'reference' })),
                    prompt: () => imagePrompt,
                    ownText,
                    refuse,
                })));
                if (!approved) { asStarted(() => upsertOutfitGarmentPiece(characterId, outfitId, category, { isGenerating: false })); return; }
                sentText = approved.text;
                const refs = await resolveImageReferencePayloads(editModelInputs(model, pieceUrls.filter((url) => !approved.excluded.includes(url))), true);
                finalPieceImage = await applyCinemascopeCrop(await asStarted(() => renderWithEditModel(model, approved.text, refs, resolveModelAspectRatio(referenceAspectRatio))), referenceAspectRatio);
            } else {
                const plan = asStarted(() => planReferenceRender({ subject, prompt: () => imagePrompt, aspectRatio: referenceAspectRatio, ownText, refuse }));
                const approved = await asStarted(() => reviewDirectImage(plan.request));
                if (!approved) { asStarted(() => upsertOutfitGarmentPiece(characterId, outfitId, category, { isGenerating: false })); return; }
                sentText = approved.text;
                finalPieceImage = await plan.render(approved);
            }
            const pieceNow = projectStore.now().references.find((ref) => ref.id === characterId)?.outfits?.find((item) => item.id === outfitId)?.garmentPieces?.find((item) => item.category === category);
            const nextUrls = Array.from(new Set([...((pieceNow || piece)?.referenceUrls || []), finalPieceImage.url]));
            asStarted(() => upsertOutfitGarmentPiece(characterId, outfitId, category, {
                imageUrl: finalPieceImage.url,
                referenceUrls: nextUrls,
                selectedReferenceIndex: Math.max(0, nextUrls.length - 1),
                ...(showsAdultGarment([sentText]) ? { hasSwimwearPicture: true } : {}),
                isGenerating: false,
            }));
        } catch (error) {
            asStarted(() => upsertOutfitGarmentPiece(characterId, outfitId, category, { isGenerating: false }));
            throw error;
        }
    });
};

export const generateOutfitImage = async (
    character: ReferenceItem,
    outfit: CharacterOutfit,
    outfitPrompt: string,
    /** What the review approved: exactly these images and this model. */
    approved?: { urls: string[]; model: Exclude<OutfitImageModel, 'same'> },
) => {
    const refused = outfitProblem(character, outfit, outfitPrompt);
    if (refused) throw new Error(refused);
    const { referenceAspectRatio } = hub.get();
    const asStarted = rememberStart();
    const referenceUrls = approved?.urls ?? collectOutfitReferenceUrls(character, outfit);
    if (referenceUrls.length === 0) throw new Error('At least one character reference image is required.');
    const referencePayloads = await resolveImageReferencePayloads(referenceUrls, Boolean(approved));
    if (referencePayloads.length === 0) throw new Error('Could not load character/outfit reference images.');
    const modelAspectRatio = resolveModelAspectRatio(referenceAspectRatio);
    const imageMedia = await asStarted(() => renderWithEditModel(approved?.model ?? resolveOutfitModel(), outfitPrompt, referencePayloads, modelAspectRatio));
    return applyCinemascopeCrop(imageMedia, referenceAspectRatio);
};

/** The outfit's prompt for the images that are sent: it counts and describes only those (#38). */
export const outfitPromptFor = (character: ReferenceItem, outfit: CharacterOutfit, sentUrls: readonly string[]) => {
    const sent = new Set(sentUrls);
    const basePrompt = composeReferencePrompt({ ...character, characterPerspective: 'full_body' }, { includeCamera: false });
    const contextNotes = character.designNotes ? `Design notes: ${character.designNotes}` : '';
    return buildOutfitRenderPrompt(
        { ...character, swimsuitBaseUrl: character.swimsuitBaseUrl && sent.has(character.swimsuitBaseUrl.trim()) ? character.swimsuitBaseUrl : undefined },
        {
            ...outfit,
            clothingReferenceUrls: (outfit.clothingReferenceUrls || []).filter((url) => typeof url === 'string' && sent.has(url.trim())),
            garmentPieces: (outfit.garmentPieces || []).filter(Boolean).map((piece) => {
                const selected = getGarmentPieceSelectedReference(piece);
                return { ...piece, referenceUrls: selected && sent.has(selected.trim()) ? [selected] : [], selectedReferenceIndex: 0 };
            }),
        },
        basePrompt,
        contextNotes,
    );
};

/** Each image of an outfit render with what it is for. */
export const outfitReviewImages = (character: ReferenceItem, outfit: CharacterOutfit): FilmingReviewImage[] => {
    const pieces = (outfit.garmentPieces || []).filter(Boolean);
    return collectOutfitReferenceUrls(character, outfit).map((url) => {
        if (url === character.imageUrl?.trim()) return { url, kind: 'composition', label: character.name || 'Character', purpose: 'Identity', source: 'Base reference' };
        if (url === character.swimsuitBaseUrl?.trim()) return { url, kind: 'reference', label: 'Body base', purpose: 'Body guide', source: 'Character' };
        const piece = pieces.find((item) => getGarmentPieceSelectedReference(item)?.trim() === url);
        return { url, kind: 'reference', label: piece ? getGarmentCategoryLabel(piece.category) : 'Clothing reference', purpose: 'Garment', source: outfit.name };
    });
};

export const handleGenerateCharacterSwimsuitBase = async (characterId: string) => {
    const { references } = projectStore.get();
    const { referenceAspectRatio, imageSize } = hub.get();
    const stylePrompt = getStylePrompt();
    const asStarted = rememberStart();
    await runPaidImages(`body:${characterId}`, async (sameProject) => {
        const character = references.find(ref => ref.id === characterId);
        if (!character) return;
        if (!character.imageUrl) {
            setError('Upload or generate a character image before generating a swimsuit base.');
            return;
        }
        const refused = bodyBaseProblem(character);
        if (refused) {
            setError(refused);
            return;
        }

        asStarted(() => updateCharacterReference(characterId, { isGeneratingSwimsuitBase: true }));
        try {
            const modelAspectRatio = resolveModelAspectRatio(referenceAspectRatio);
            const basePrompt = composeCharacterBaseReferencePrompt(character, { includeCamera: false });
            const safetyPrompt = 'plain studio swimsuit reference outfit, neutral and non-sexualized';
            const finalPrompt = [
                stylePrompt,
                basePrompt,
                safetyPrompt,
                'single character only, no additional people, no props, no scene background elements'
            ].filter(Boolean).join('. ');

            const model = 'nano-banana-2-fal';
            const modelLabel = REFERENCE_MODEL_LABELS[model] || model;
            assertImageModelCanRun(model, modelLabel);
            const sentUrls = [character.imageUrl];
            const approved = await asStarted(() => reviewDirectImage(directImageRequest({
                subject: `${character.name || 'Character'} · Body base`,
                requestedModel: model,
                model,
                modelLabel,
                aspectRatio: referenceAspectRatio,
                imageSize,
                images: sentUrls.map((url) => ({ url, kind: 'composition', label: 'Character image', purpose: 'Identity' })),
                sentFor: () => sentUrls,
                textFor: () => finalPrompt,
                priceFor: (sentCount) => asStarted(() => projectImagePrice(model, referenceAspectRatio, sentCount)),
                ownText: 'The character\'s own prompt',
                lockedText: 'This text cannot be edited: its lines about coverage always go.',
            })));
            if (!approved) { asStarted(() => updateCharacterReference(characterId, { isGeneratingSwimsuitBase: false })); return; }

            const baseImage = await getBase64FromUrl(character.imageUrl);
            if (!sameProject()) throw projectSwitched();
            const edited = await editImageWithFalNanoBanana2(finalPrompt, baseImage, {
                aspectRatio: modelAspectRatio,
                resolution: imageSize,
                numOutputs: 1,
            });
            if (!edited.length) {
                throw new Error('FAL Nano Banana 2 edit returned no images.');
            }

            const finalImage = await applyCinemascopeCrop(edited[0], referenceAspectRatio);
            asStarted(() => updateCharacterReference(characterId, {
                swimsuitBaseUrl: finalImage.url,
                isGeneratingSwimsuitBase: false,
            }));
        } catch (error) {
            asStarted(() => updateCharacterReference(characterId, { isGeneratingSwimsuitBase: false }));
            throw error;
        }
    });
};

export const inferCharacterOutfitCountFromScript = (character: ReferenceItem) => {
    const looks = extractCharacterWardrobeMomentsFromScript(character);
    return looks.length > 0 ? looks.length : 1;
};

/** Outfits planned from the script (one text call); nothing is stored or rendered yet. */
export const planCharacterOutfits = async (character: ReferenceItem, count?: number): Promise<CharacterOutfit[]> => {
    const { storyBible } = projectStore.get();
    // Before the text AI is paid for the plan.
    assertImageModelCanRun(resolveOutfitModel(), outfitModelLabel(resolveOutfitModel()));
    const requestedCount = Math.max(1, Math.min(count ?? 4, 8));
    const wardrobeMoments = extractCharacterWardrobeMomentsFromScript(character);
    const inferredCount = inferCharacterOutfitCountFromScript(character);
    const desiredCount = inferredCount
        ? Math.max(1, Math.min(Math.min(requestedCount, inferredCount), 8))
        : requestedCount;
    const outfitPlan = await generateCharacterOutfitPlan({
        name: character.name,
        description: character.description || character.prompt,
        basePrompt: composeReferencePrompt({ ...character, characterPerspective: 'full_body' }, { includeCamera: false }),
        script: storyBible.script,
        count: desiredCount,
        wardrobeMoments,
    });
    return outfitPlan.slice(0, desiredCount).map((outfit) => ({
        id: `outfit-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
        name: outfit.name,
        description: outfit.description,
        prompt: outfit.prompt,
        imageUrl: undefined,
        clothingReferenceUrls: [],
        isGenerating: true,
        multiAngleUrls: undefined,
        cameraYaw: 0,
        cameraPitch: 0,
        isGeneratingAngles: false
    }));
};

export type ApprovedOutfit = { urls: string[]; model: Exclude<OutfitImageModel, 'same'>; prompt: string };

/** Asks for the planned outfits (#38): one opens the full review, several one list. Returns what to send per outfit id, or null. */
export const confirmPlannedOutfits = async (plans: Array<{ character: ReferenceItem; outfits: CharacterOutfit[] }>): Promise<Map<string, ApprovedOutfit> | null> => {
    const { outfitImageModel, referenceAspectRatio } = hub.get();
    const asStarted = rememberStart();
    const model = resolveOutfitModel();
    assertImageModelCanRun(model, outfitModelLabel(model));
    plans.forEach(({ character }) => assertNotBusy(character.id));
    const planned = plans.flatMap(({ character, outfits }) => outfits.map((outfit) => {
        const urls = editModelInputs(model, collectOutfitReferenceUrls(character, outfit));
        return { character, outfit, urls, prompt: outfitPromptFor(character, outfit, urls) };
    }));
    const refused = planned.map(({ character, outfit, prompt }) => outfitProblem(character, outfit, prompt));
    const items = planned.filter((_, index) => !refused[index]);
    const notMade = refused.filter(Boolean).map(cleanReviewText);
    if (items.length === 0 && notMade.length > 0) throw new Error(notMade.join(' '));
    const warnings = plans.flatMap(({ character, outfits }) => {
        const count = projectStore.now().references.find((ref) => ref.id === character.id)?.outfits?.length || 0;
        return outfits.length > 0 && count > 0
            ? [`${cleanReviewText(character.name)}'s ${count === 1 ? 'current outfit is' : `${count} current outfits are`} replaced by the new ${outfits.length === 1 ? 'one' : 'ones'}.`]
            : [];
    }).concat(notMade);
    if (items.length === 1) {
        const [{ character, outfit, urls, prompt }] = items;
        const approved = await reviewDirectImage(editImageReview({
            subject: `${character.name} · ${outfit.name}`,
            requestedModel: outfitImageModel,
            model,
            images: outfitReviewImages(character, outfit),
            prompt: () => prompt,
            ownText: 'The planned outfit',
            refuse: (text) => outfitProblem(character, outfit, text),
            warning: warnings.join(' ') || undefined,
        }), { always: warnings.length > 0 });
        return approved ? new Map([[outfit.id, { urls, model, prompt: approved.text }]]) : null;
    }
    const approved = await reviewGate.askBatch(directImageBatchSummary({
        what: 'outfit image',
        modelLabel: outfitModelLabel(model),
        lines: items.map(({ character, outfit, urls, prompt }) => ({
            label: `${character.name} · ${outfit.name}`,
            price: asStarted(() => projectImagePrice(model, referenceAspectRatio, urls.length)),
            text: prompt,
        })),
        note: 'Each outfit sends the character\'s base image and its text, planned by the AI from the script. Use Generate again on a single outfit to review and change what it sends.',
        warnings,
    }), 'image');
    return approved ? new Map(items.map(({ outfit, urls, prompt }) => [outfit.id, { urls, model, prompt }])) : null;
};

/** Stores the planned outfits and renders them; `approved` is missing when an agent asked. Returns which ones failed, in words. */
export const renderPlannedOutfits = async (character: ReferenceItem, outfits: CharacterOutfit[], stillCurrent: () => boolean, approved?: Map<string, ApprovedOutfit>) => {
    const setReferences = getSessionWriters().setReferences;
    const asStarted = rememberStart();
    assertNotBusy(character.id);
    setReferences(prev => prev.map(ref => ref.id === character.id ? { ...ref, outfits } : ref));
    const failed: string[] = [];
    // The keys of each one's own Regenerate: one that waits its turn here is not paid for there too (#113).
    const release = claimPaidImages(outfits.map(({ id }) => `outfit:${id}`));
    if (!release) throw new Error('These outfits are already being generated.');
    try {
        for (const outfit of outfits) {
            if (!stillCurrent()) return null;
            let outfitPrompt = '';
            try {
                const plan = approved?.get(outfit.id);
                outfitPrompt = plan?.prompt ?? asStarted(() => outfitPromptFor(character, outfit, collectOutfitReferenceUrls(character, outfit)));
                const imageMedia = await asStarted(() => generateOutfitImage(character, outfit, outfitPrompt, plan));
                asStarted(() => setOutfitImage(character.id, outfit.id, imageMedia.url, outfitPrompt));
            } catch (error) {
                asStarted(() => updateCharacterOutfit(character.id, outfit.id, { isGenerating: false }));
                console.error('Outfit generation failed:', error);
                failed.push(cleanReviewText(outfitProblem(character, outfit, outfitPrompt) || outfit.name));
            }
        }
    } finally {
        release();
    }
    const problem = failed.length > 0 ? `${failed.length} outfit image${failed.length === 1 ? '' : 's'} of ${cleanReviewText(character.name)} failed: ${failed.join(', ')}.` : null;
    if (problem && stillCurrent()) pushUiStatus(problem);
    return problem;
};

export const handleGenerateCharacterOutfits = async (characterId: string, options?: { count?: number; /** false: an agent asked. */ review?: boolean }) => {
    const { references } = projectStore.get();
    const setReferences = getSessionWriters().setReferences;
    const asStarted = rememberStart();
    const run = options?.review === false ? runPaidImagesForAgent : runPaidImages;
    await run(`outfits:${characterId}`, async (sameProject) => {
        const character = references.find(ref => ref.id === characterId);
        if (!character) throw new Error('Unknown character.');
        if (!character.imageUrl) {
            throw new Error('Generate a base character image before creating outfits.');
        }
        setReferences(prev => prev.map(ref => ref.id === characterId ? { ...ref, isGeneratingOutfits: true } : ref));
        try {
            const outfits = await asStarted(() => planCharacterOutfits(character, options?.count));
            if (!sameProject()) throw projectSwitched();
            if (outfits.length === 0) throw new Error(`No outfits were planned for ${character.name}.`);
            if (options?.review === false) {
                const problem = await asStarted(() => renderPlannedOutfits(character, outfits, sameProject));
                if (problem) throw new Error(problem);
                if (!sameProject()) throw projectSwitched();
                return;
            }
            const approved = await asStarted(() => confirmPlannedOutfits([{ character, outfits }]));
            if (!approved || !sameProject()) return;
            await asStarted(() => renderPlannedOutfits(character, outfits, sameProject, approved));
        } finally {
            setReferences(prev => prev.map(ref => ref.id === characterId ? { ...ref, isGeneratingOutfits: false } : ref));
        }
    });
};

export const handleRegenerateOutfitImage = async (characterId: string, outfitId: string) => {
    const { references } = projectStore.get();
    const { outfitImageModel } = hub.get();
    const asStarted = rememberStart();
    await runPaidImages(`outfit:${outfitId}`, async (sameProject) => {
        const character = references.find(ref => ref.id === characterId);
        const outfit = character?.outfits?.find(item => item.id === outfitId);
        if (!character || !outfit) return;
        asStarted(() => updateCharacterOutfit(characterId, outfitId, { isGenerating: true }));
        try {
            const model = asStarted(() => resolveOutfitModel());
            const images = outfitReviewImages(character, outfit);
            const kept = (excluded: readonly string[]) => images.map((image) => image.url).filter((url) => !excluded.includes(url));
            const approved = await asStarted(() => reviewDirectImage(editImageReview({
                subject: `${character.name} · ${outfit.name || 'New outfit'}`,
                requestedModel: outfitImageModel,
                model,
                images,
                // The character's own image always goes: the text dresses that person.
                prompt: (excluded) => asStarted(() => outfitPromptFor(character, outfit, editModelInputs(model, kept(excluded)))),
                ownText: 'The outfit\'s own prompt',
                refuse: (text) => outfitProblem(character, outfit, text),
            })));
            if (!approved) { asStarted(() => updateCharacterOutfit(characterId, outfitId, { isGenerating: false })); return; }
            const imageMedia = await asStarted(() => generateOutfitImage(character, outfit, approved.text, { urls: editModelInputs(model, kept(approved.excluded)), model }));
            asStarted(() => setOutfitImage(characterId, outfitId, imageMedia.url, approved.text));
        } catch (error) {
            asStarted(() => updateCharacterOutfit(characterId, outfitId, { isGenerating: false }));
            throw error;
        }
    });
};
