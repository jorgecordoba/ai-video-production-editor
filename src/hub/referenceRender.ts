import type { MediaItem, ReferenceItem } from '../types';
import type { FilmingReviewImage, FilmingReviewRequest } from '../utils/filmingReview';
import type { RunwayImageModelId } from '../services/runwayImageRequest';
import type { AspectRatioOption } from './types.ts';
import type { AngleImageModel, ReferenceImageModel } from './models.ts';
import {
    editImageWithFalFlux3,
    editImageWithFalGptImage2,
    editImageWithFalKrea3,
    editImageWithFalNanoBanana2,
    editImageWithFalQwenMultiAngle,
    editImageWithFalSeedreamV5Pro,
    editImageWithFalWanV27Pro,
    generateImageWithFalFlux3,
    generateImageWithFalGptImage2,
    generateImageWithFalGrokImagine,
    generateImageWithFalIdeogramV4,
    generateImageWithFalKrea2,
    generateImageWithFalKrea3,
    generateImageWithFalNanoBanana2,
    generateImageWithFalQwenImageMax,
    generateImageWithFalSeedreamV5Lite,
    generateImageWithFalSeedreamV5Pro,
    generateImageWithFalWanV27Pro,
    toFlux3Options,
} from '../services/falAiService';
import {
    editImageWithFireRed,
    editImageWithQwen,
    editImageWithQwenMultiAngle,
    generateImageWithFlux,
    generateImageWithFlux2Turbo,
    generateImageWithFluxKlein,
    generateImageWithGptImage15,
    generateImageWithQwenImage,
    generateImageWithSeedream,
    generateImageWithSeedreamReferences,
    generateImageWithWan27ImagePro,
    generateImageWithZImage,
    generateImageWithZTurbo,
} from '../services/replicateService';
import { providerJobs } from '../services/providerTasks';
import { adaptPromptForModel, promptStyleGuide } from '../services/promptStyle';
import { generateImageWithHiggsfield, isHiggsfieldImageModel } from '../services/higgsfieldService';
import { isRunwayImageModel, RUNWAY_IMAGE_SPECS, runwayImageRequestProblem } from '../services/runwayImageRequest';
import { generateImageWithRunway } from '../services/runwayService';
import {
    GEMINI_NANO_BANANA_21_IMAGE_MODEL,
    GEMINI_NANO_BANANA_3_IMAGE_MODEL,
    generateImageWithGemini3Pro,
    generateImageWithImagen,
    generateImageWithNano,
    generateImageWithReferences,
    generateReferenceDetails,
} from '../services/geminiService';
import { generateImageWithGrok } from '../services/xaiService';
import { getBase64FromUrl } from '../utils/helpers';
import { BASE_REQUIRED, conceptInputProblem, conceptSentInputs } from '../utils/conceptImageInputs';
import { getLocalModel } from '../services/localModelService';
import { directImageRequest } from '../utils/directImageReview';
import { redactSecrets } from '../utils/rejectionBar';
import { isGeminiStoryboardModel, storyboardOutputSize } from '../utils/storyboardImageReview';
import { imagePriceTitle } from '../utils/imagePrices';
import { excludableUrls, reviewPromptOverride } from '../utils/filmingReview';
import { getIsMultiAngleModel, getUseFalMultiAngle, isReferenceModelMultiAngleMode, projectImagePrice } from './referenceModels.ts';
import { rememberStart } from '../state/store.ts';
import { editModelInputs, imageLoader } from './paidImages.ts';
import { handleError, pushUiStatus } from './status.ts';
import { generateWithLocalImageModel, renderMachgenImage, renderQwenImage21 } from './editModels.ts';
import {
    angleModelLabel,
    assertImageModelCanRun,
    isLocalImageModel,
    pickAutoReferenceModel,
    REFERENCE_MODEL_LABELS,
    resolveModelAspectRatio,
    seedreamVersionOf,
} from './models.ts';
import { applyCinemascopeCrop, stabilizeReferenceImageUrl } from './images.ts';
import { hub, setSkipImageReview } from './state.ts';
import { getMoodboardItems } from './moodboard.ts';
import { getSeedreamSize } from './filmingSettings.ts';
import { isCinemascopeRatio } from './prompts/style.ts';
import { projectStore } from '../project/session.ts';
import { app } from '../app/appState.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { getStylePrompt } from './personas.ts';
import { askFilmingReview } from './reviews.ts';
import { applyReferenceVersion } from './versions.ts';
import { composeReferencePrompt } from './prompts/references.ts';

export const editMultiAngleImages = async (
    prompt: string,
    baseImage: { base64: string; mimeType: string } | Array<{ base64: string; mimeType: string }>,
    // useFal: which route to take; defaults to the Concept/Storyboard reference model.
    opts?: { numOutputs?: number; useFal?: boolean }
) => {
    const useFalMultiAngle = getUseFalMultiAngle();
    const { useFal = useFalMultiAngle, ...editOpts } = opts || {};
    if (useFal) {
        return editImageWithFalQwenMultiAngle(prompt, baseImage, editOpts);
    }
    const [firstImage] = Array.isArray(baseImage) ? baseImage : [baseImage];
    if (!firstImage) {
        throw new Error('Qwen Multi-Angle requires at least one reference image.');
    }
    return editImageWithQwenMultiAngle(prompt, firstImage, editOpts);
};

export const generateReferenceImage = async (
    prompt: string,
    aspectRatio: AspectRatioOption,
    baseImageUrl?: string,
    modelOverride?: ReferenceImageModel,
    opts?: {
        keepBaseAsIdentity?: boolean;
        /** The moodboard images to send (the review's ticks; #54). Default: the whole moodboard. */
        moodboardUrls?: string[];
        /** The text is final (shaped or edited in the review): no per-model shaping here. */
        exactPrompt?: boolean;
    },
): Promise<MediaItem> => {
    const { referenceImageModel, referenceLoraUrl, referenceLoraScale, imageSize } = hub.get();
    const moodboardItems = getMoodboardItems();
    const seedreamSize = getSeedreamSize();
    const asStarted = rememberStart();
    const loadImage = imageLoader();
    const moodUrls = opts?.moodboardUrls ?? moodboardItems.map((item) => item.url);
    const loadMood = async (base?: string) => [
        ...(base ? [await loadImage(base)] : []),
        ...(await Promise.all(moodUrls.map((url) => loadImage(url)))),
    ];
    const moodFallback = async () => (moodUrls[0] ? loadImage(moodUrls[0]) : undefined);
    // The project open when this started (before references load): a Runway task is kept there (#35 review).
    const jobScope = providerJobs.scope();
    const modelAspectRatio = resolveModelAspectRatio(aspectRatio);
    const requestedReferenceModel = modelOverride || referenceImageModel;
    assertImageModelCanRun(requestedReferenceModel, REFERENCE_MODEL_LABELS[requestedReferenceModel]);
    // Auto picks a model per prompt, like the Storyboard render.
    const selectedReferenceModel = requestedReferenceModel === 'auto'
        ? pickAutoReferenceModel({ prompt, hasReferences: Boolean(baseImageUrl) })
        : requestedReferenceModel;
    if (requestedReferenceModel === 'auto') console.info(`Auto model: ${selectedReferenceModel}`);
    const selectedIsMultiAngleModel = isReferenceModelMultiAngleMode(selectedReferenceModel);
    // Every model reads prompts differently (Gemini prose vs. Seedream directives…).
    if (!opts?.exactPrompt) prompt = adaptPromptForModel(selectedReferenceModel, prompt, { kind: 'image', aspectRatio, hasReferences: Boolean(baseImageUrl) });
    const loraOptions = referenceLoraUrl.trim()
        ? { loraUrl: referenceLoraUrl.trim(), loraScale: Number.isFinite(referenceLoraScale) ? referenceLoraScale : 0.75 }
        : undefined;
    let image: MediaItem;
    if (isHiggsfieldImageModel(selectedReferenceModel)) {
        image = await generateImageWithHiggsfield(selectedReferenceModel, prompt, { aspectRatio });
    } else if (isRunwayImageModel(selectedReferenceModel)) {
        // The base image and the moodboard as references (#34); over the model's limit they are not sent.
        // Only the images that are sent are loaded: one left out cannot stop the render.
        const refUrls = [baseImageUrl, ...moodUrls].filter((url): url is string => Boolean(url));
        const maxRefs = RUNWAY_IMAGE_SPECS[selectedReferenceModel].maxReferences;
        if (refUrls.length > maxRefs) pushUiStatus(`${RUNWAY_IMAGE_SPECS[selectedReferenceModel].label} takes up to ${maxRefs} reference images: the first ${maxRefs} of ${refUrls.length} (base image, then moodboard) are sent.`);
        const refs = await Promise.all(refUrls.slice(0, maxRefs).map((url) => loadImage(url)));
        image = await generateImageWithRunway({ model: selectedReferenceModel, prompt, aspectRatio: modelAspectRatio, size: imageSize, references: refs, scope: jobScope });
    } else if (selectedReferenceModel === 'imagen') {
        image = await generateImageWithImagen(prompt, modelAspectRatio);
    } else if (selectedReferenceModel === 'gemini-pro') {
        const refs = await loadMood(baseImageUrl);
        image = refs.length > 0
            ? await generateImageWithReferences(
                prompt,
                refs,
                undefined,
                'gemini-3-pro-image',
                { aspectRatio: modelAspectRatio, imageSize }
            )
            : await generateImageWithGemini3Pro(prompt, modelAspectRatio, imageSize);
    } else if (selectedReferenceModel === 'grok-image') {
        image = await generateImageWithGrok(prompt);
    } else if (selectedReferenceModel === 'grok-image-fal') {
        image = await generateImageWithFalGrokImagine(prompt, { aspectRatio: modelAspectRatio });
    } else if (selectedReferenceModel === 'wan-2.7-image-pro') {
        const refs = await loadMood(baseImageUrl);
        image = await generateImageWithWan27ImagePro(
            prompt,
            modelAspectRatio,
            imageSize,
            refs.length > 0 ? refs : undefined
        );
    } else if (selectedReferenceModel === 'wan-2.7-pro-fal') {
        const refs = await loadMood(baseImageUrl);
        if (refs.length > 0) {
            const edited = await editImageWithFalWanV27Pro(prompt, refs.slice(0, 4), {
                aspectRatio: modelAspectRatio,
                numOutputs: 1,
            });
            if (!edited.length) {
                throw new Error('FAL WAN 2.7 Pro Edit returned no images.');
            }
            image = edited[0];
        } else {
            image = await generateImageWithFalWanV27Pro(prompt, { aspectRatio: modelAspectRatio });
        }
    } else if (selectedReferenceModel === 'nano-banana-2-fal' || selectedReferenceModel === 'nano-banana-21-fal') {
        const version = selectedReferenceModel === 'nano-banana-21-fal' ? '2.1' : '2';
        const refs = await loadMood(baseImageUrl);
        if (refs.length > 0) {
            const edited = await editImageWithFalNanoBanana2(prompt, refs, {
                aspectRatio: modelAspectRatio,
                resolution: imageSize,
                numOutputs: 1,
                version,
            });
            if (!edited.length) {
                throw new Error(`FAL Nano Banana ${version} Edit returned no images.`);
            }
            image = edited[0];
        } else {
            image = await generateImageWithFalNanoBanana2(prompt, {
                aspectRatio: modelAspectRatio,
                resolution: imageSize,
                version,
            });
        }
    } else if (selectedReferenceModel === 'firered') {
        const refs = await loadMood(baseImageUrl);
        if (refs.length === 0) {
            throw new Error('FireRed Edit requires a base image or at least one moodboard reference.');
        }
        image = await editImageWithFireRed(prompt, refs, { aspectRatio: modelAspectRatio });
    } else if (selectedReferenceModel === 'z-image') {
        image = await generateImageWithZImage(prompt, modelAspectRatio, loraOptions);
    } else if (selectedReferenceModel === 'qwen-image-21-fal') {
        const mood = await loadMood(baseImageUrl);
        image = await asStarted(() => renderQwenImage21(prompt, mood, modelAspectRatio));
    } else if (selectedReferenceModel === 'machgen-flux2-dev' || selectedReferenceModel === 'machgen-hidream-o1') {
        const mood = await loadMood(baseImageUrl);
        image = await asStarted(() => renderMachgenImage(selectedReferenceModel, prompt, mood, modelAspectRatio));
    } else if (isLocalImageModel(selectedReferenceModel)) {
        const baseRef = baseImageUrl ? [await loadImage(baseImageUrl)] : [];
        image = await asStarted(() => generateWithLocalImageModel(selectedReferenceModel, prompt, modelAspectRatio, baseRef));
    } else if (selectedReferenceModel === 'nano' || selectedReferenceModel === 'nano-21' || selectedReferenceModel === 'nano-3') {
        const nanoModel = selectedReferenceModel === 'nano-3' ? GEMINI_NANO_BANANA_3_IMAGE_MODEL : selectedReferenceModel === 'nano-21' ? GEMINI_NANO_BANANA_21_IMAGE_MODEL : 'gemini-3.1-flash-image';
        const refs = await loadMood(baseImageUrl);
        image = refs.length > 0
            ? await generateImageWithReferences(
                prompt,
                refs,
                undefined,
                nanoModel,
                { aspectRatio: modelAspectRatio, imageSize }
            )
            : await generateImageWithNano(prompt, { aspectRatio: modelAspectRatio, imageSize, model: nanoModel });
    } else if (selectedReferenceModel === 'qwen-2512') {
        const baseImage = baseImageUrl ? await loadImage(baseImageUrl) : await moodFallback();
        image = await generateImageWithQwenImage(prompt, modelAspectRatio, baseImage);
    } else if (selectedReferenceModel === 'qwen-max-fal') {
        image = await generateImageWithFalQwenImageMax(prompt, { aspectRatio: modelAspectRatio });
    } else if (selectedIsMultiAngleModel) {
        if (!baseImageUrl) {
            throw new Error('Qwen Multi-Angle requires a base image. Upload or generate an image first.');
        }
        const baseImage = await loadImage(baseImageUrl);
        const images = await asStarted(() => editMultiAngleImages(prompt, baseImage, { numOutputs: 1, useFal: selectedReferenceModel === 'qwen-multiangle-fal' }));
        image = images[0];
    } else if (selectedReferenceModel === 'qwen') {
        if (!baseImageUrl) {
            throw new Error('Qwen 2511 requires a base image. Upload or generate an image first.');
        }
        const baseImage = await loadImage(baseImageUrl);
        image = await editImageWithQwen(prompt, baseImage, { aspectRatio: modelAspectRatio });
    } else if (selectedReferenceModel === 'z-turbo') {
        image = await generateImageWithZTurbo(prompt, modelAspectRatio, loraOptions);
    } else if (selectedReferenceModel === 'flux') {
        image = await generateImageWithFlux(prompt, modelAspectRatio, loraOptions);
    } else if (selectedReferenceModel === 'flux-klein') {
        const baseImage = baseImageUrl ? await loadImage(baseImageUrl) : await moodFallback();
        image = await generateImageWithFluxKlein(prompt, modelAspectRatio, baseImage, loraOptions);
    } else if (selectedReferenceModel === 'flux-2-turbo') {
        const baseImage = baseImageUrl ? await loadImage(baseImageUrl) : await moodFallback();
        image = await generateImageWithFlux2Turbo(prompt, modelAspectRatio, baseImage, loraOptions);
    } else if (selectedReferenceModel === 'gpt-image-2-fal') {
        const refs = await loadMood(baseImageUrl);
        if (refs.length === 0) {
            throw new Error('GPT Image 2 needs a base image or at least one moodboard reference for concept generation.');
        }
        const edited = await editImageWithFalGptImage2(prompt, refs.slice(0, 4), {
            aspectRatio: modelAspectRatio,
            numOutputs: 1,
            quality: 'high',
            outputFormat: 'png',
        });
        if (!edited.length) {
            throw new Error('FAL GPT Image 2 returned no concept images.');
        }
        image = edited[0];
    } else if (selectedReferenceModel === 'gpt-image-1.5') {
        image = await generateImageWithGptImage15(prompt, modelAspectRatio);
    } else if (selectedReferenceModel === 'seedream-v5-lite-fal') {
        image = await generateImageWithFalSeedreamV5Lite(prompt, { aspectRatio: modelAspectRatio });
    } else if (selectedReferenceModel === 'seedream') {
        const refs = await loadMood(baseImageUrl);
        image = refs.length > 0
            ? await generateImageWithSeedreamReferences(prompt, refs, modelAspectRatio, seedreamSize)
            : await generateImageWithSeedream(prompt, modelAspectRatio, seedreamSize);
    } else if (selectedReferenceModel === 'gpt-image-2-fal-t2i') {
        image = await generateImageWithFalGptImage2(prompt, {
            aspectRatio: modelAspectRatio,
            numOutputs: 1,
            quality: 'high',
            outputFormat: 'png',
        });
    } else if (selectedReferenceModel === 'seedream-v5-pro-fal' || selectedReferenceModel === 'seedream-v55-fal') {
        image = await generateImageWithFalSeedreamV5Pro(prompt, { version: seedreamVersionOf(selectedReferenceModel), aspectRatio: modelAspectRatio, resolution: imageSize === '1K' ? '1K' : '2K', outputFormat: 'png' });
    } else if (selectedReferenceModel === 'seedream-v5-pro-edit-fal' || selectedReferenceModel === 'seedream-v55-edit-fal') {
        const refs = await loadMood(baseImageUrl);
        if (refs.length > 0) {
            const edited = await editImageWithFalSeedreamV5Pro(prompt, refs.slice(0, 10), { version: seedreamVersionOf(selectedReferenceModel), aspectRatio: modelAspectRatio, numOutputs: 1, outputFormat: 'png' });
            if (!edited.length) {
                throw new Error('Seedream Edit returned no images.');
            }
            image = edited[0];
        } else {
            image = await generateImageWithFalSeedreamV5Pro(prompt, { version: seedreamVersionOf(selectedReferenceModel), aspectRatio: modelAspectRatio, resolution: imageSize === '1K' ? '1K' : '2K', outputFormat: 'png' });
        }
    } else if (selectedReferenceModel === 'krea-2-large-fal' || selectedReferenceModel === 'krea-2-turbo-fal') {
        const kreaAspect = modelAspectRatio === '3:4' ? '4:5' : modelAspectRatio;
        const styleRefs = selectedReferenceModel === 'krea-2-large-fal' ? (await loadMood(baseImageUrl)).slice(0, 3) : [];
        image = await generateImageWithFalKrea2(prompt, {
            variant: selectedReferenceModel === 'krea-2-large-fal' ? 'large' : 'turbo',
            aspectRatio: kreaAspect,
            styleReferences: styleRefs.length > 0 ? styleRefs : undefined,
        });
    } else if (selectedReferenceModel === 'ideogram-v4-fal') {
        image = await generateImageWithFalIdeogramV4(prompt, { aspectRatio: modelAspectRatio, renderingSpeed: imageSize === '1K' ? 'TURBO' : 'QUALITY' });
    } else if (selectedReferenceModel === 'krea-3-fal' || selectedReferenceModel === 'krea-3-edit-fal') {
        const krea3Options = { aspectRatio: modelAspectRatio, variant: imageSize === '1K' ? 'jam' as const : 'berry' as const };
        const refs = selectedReferenceModel === 'krea-3-edit-fal' ? await loadMood(baseImageUrl) : [];
        if (refs.length > 0) {
            const edited = await editImageWithFalKrea3(prompt, refs.slice(0, 8), krea3Options);
            if (!edited.length) {
                throw new Error('FAL Krea 3 Edit returned no images.');
            }
            image = edited[0];
        } else {
            image = await generateImageWithFalKrea3(prompt, krea3Options);
        }
    } else if (selectedReferenceModel === 'flux-3-fal' || selectedReferenceModel === 'flux-3-edit-fal') {
        const refs = selectedReferenceModel === 'flux-3-edit-fal' ? await loadMood(baseImageUrl) : [];
        if (refs.length > 0) {
            const edited = await editImageWithFalFlux3(prompt, refs.slice(0, 10), toFlux3Options(aspectRatio, imageSize));
            if (!edited.length) {
                throw new Error('FAL FLUX.3 Edit returned no images.');
            }
            image = edited[0];
        } else {
            image = await generateImageWithFalFlux3(prompt, toFlux3Options(aspectRatio, imageSize));
        }
    } else {
        // A stale or agent-supplied id: refuse instead of billing Nano Banana 2 (#32).
        throw new Error(`Unknown image model "${String(selectedReferenceModel)}". Nothing was sent.`);
    }
    return await applyCinemascopeCrop(image, aspectRatio);
};

export const finalizeReferenceImage = async (
    reference: ReferenceItem,
    image: MediaItem,
    angleUrls?: string[]
): Promise<Pick<ReferenceItem, 'imageUrl' | 'multiAngleUrls'>> => {
    const stableUrl = await stabilizeReferenceImageUrl(reference, image.url);
    const stableAngles = angleUrls
        ? await Promise.all(angleUrls.map(url => stabilizeReferenceImageUrl(reference, url)))
        : undefined;
    return {
        imageUrl: stableUrl,
        multiAngleUrls: stableAngles,
    };
};

export const generateReferenceImageWithAngles = async (
    reference: ReferenceItem,
    prompt: string,
    aspectRatio: AspectRatioOption,
    baseImageUrl?: string,
    modelOverride?: ReferenceImageModel,
): Promise<{ image: MediaItem; angleUrls?: string[] }> => {
    const { referenceImageModel } = hub.get();
    const asStarted = rememberStart();
    const selectedReferenceModel = modelOverride || referenceImageModel;
    const selectedIsMultiAngleModel = isReferenceModelMultiAngleMode(selectedReferenceModel);
    if (!selectedIsMultiAngleModel) {
        const image = await generateReferenceImage(prompt, aspectRatio, baseImageUrl, selectedReferenceModel);
        return { image };
    }
    assertImageModelCanRun(selectedReferenceModel, REFERENCE_MODEL_LABELS[selectedReferenceModel]);
    if (!baseImageUrl) {
        throw new Error('Qwen Multi-Angle requires a base image. Upload or generate an image first.');
    }

    const baseImage = await getBase64FromUrl(baseImageUrl);
    const images = await asStarted(() => editMultiAngleImages(prompt, baseImage, { useFal: selectedReferenceModel === 'qwen-multiangle-fal' }));
    if (images.length === 0) {
        throw new Error('Qwen multi-angle returned no images.');
    }
    if (!isCinemascopeRatio(aspectRatio)) {
        return { image: images[0], angleUrls: images.map(img => img.url) };
    }
    const croppedAngles = await Promise.all(
        images.map(img => applyCinemascopeCrop(img, aspectRatio))
    );
    return {
        image: croppedAngles[0],
        angleUrls: croppedAngles.map(img => img.url)
    };
};

export const applyCinemascopeCropToImages = async (images: MediaItem[], aspectRatio: AspectRatioOption) => {
    if (!isCinemascopeRatio(aspectRatio)) return images;
    return Promise.all(images.map(img => applyCinemascopeCrop(img, aspectRatio)));
};

/** One image through generateReferenceImage: what it will send, and the render of what was approved (#38). */
export const planReferenceRender = (input: {
    subject: string;
    /** The text for the images that are sent. */
    prompt: (sent: readonly string[]) => string;
    aspectRatio: AspectRatioOption;
    model?: ReferenceImageModel;
    base?: { url: string; label: string; purpose: string; /** Always sent: the image is made from it. */ fixed?: boolean };
    ownText: string;
    lockedText?: string;
}) => {
    const { referenceImageModel, imageSize } = hub.get();
    const moodboardItems = getMoodboardItems();
    const asStarted = rememberStart();
    const requested = input.model || referenceImageModel;
    assertImageModelCanRun(requested, REFERENCE_MODEL_LABELS[requested]);
    const base = input.base;
    const model: ReferenceImageModel = requested === 'auto'
        ? pickAutoReferenceModel({ prompt: input.prompt(base ? [base.url] : []), hasReferences: Boolean(base) })
        : requested;
    const modelLabel = REFERENCE_MODEL_LABELS[model] || model;
    assertImageModelCanRun(model, modelLabel);
    const baseRequired = BASE_REQUIRED.has(model);
    if (baseRequired && !base) throw new Error(`${modelLabel} edits an existing image, and this one starts from text only. Pick another model.`);
    const fixed = Boolean(base?.fixed) || baseRequired;
    const localCanEdit = isLocalImageModel(model) && (model === 'draw-things' || Boolean(getLocalModel(model)?.workflows.edit));
    const moodUrls = [...new Set(moodboardItems.map((item) => item.url).filter((url) => url && url !== base?.url))];
    const baseFor = (excluded: readonly string[]) => (base && (fixed || !excluded.includes(base.url)) ? base.url : undefined);
    const moodFor = (excluded: readonly string[]) => moodUrls.filter((url) => !excluded.includes(url));
    const sentFor = (excluded: readonly string[]) => {
        const baseUrl = baseFor(excluded);
        return conceptSentInputs(model, baseUrl, moodFor(excluded), {
            runwayMax: isRunwayImageModel(model) ? RUNWAY_IMAGE_SPECS[model].maxReferences : null,
            textOnly: isHiggsfieldImageModel(model) || (isLocalImageModel(model) && !localCanEdit),
            isLocal: localCanEdit,
        });
    };
    const request = directImageRequest({
        subject: input.subject,
        requestedModel: requested,
        model,
        modelLabel,
        aspectRatio: input.aspectRatio,
        imageSize,
        images: [
            ...(base ? [{ url: base.url, kind: (fixed ? 'composition' : 'reference') as FilmingReviewImage['kind'], label: base.label, purpose: base.purpose }] : []),
            ...moodUrls.map((url, index) => ({ url, kind: 'reference' as const, label: `Moodboard ${index + 1}`, purpose: 'Style', source: 'Moodboard' })),
        ],
        sentFor,
        textFor: (excluded) => adaptPromptForModel(model, input.prompt(sentFor(excluded)), { kind: 'image', aspectRatio: input.aspectRatio, hasReferences: Boolean(baseFor(excluded)) }),
        priceFor: (sentCount) => asStarted(() => projectImagePrice(model, input.aspectRatio, sentCount)),
        problemFor: (excluded, text) => conceptInputProblem(model, sentFor(excluded)) || (isRunwayImageModel(model)
            ? runwayImageRequestProblem({ model: model as RunwayImageModelId, prompt: text, referenceCount: sentFor(excluded).length })
            : null),
        notes: [
            base && !sentFor([]).includes(base.url) ? `${modelLabel} reads only the text: it will not see "${base.label}". Pick a model that takes images to keep the look.` : '',
        ].filter(Boolean),
        ownText: input.ownText,
        lockedText: input.lockedText,
    });
    return {
        request,
        render: (approved: { text: string; excluded: string[] }) => asStarted(() => generateReferenceImage(approved.text, input.aspectRatio, baseFor(approved.excluded), model, {
            keepBaseAsIdentity: true,
            moodboardUrls: moodFor(approved.excluded),
            exactPrompt: true,
        })),
    };
};

/** One image through an edit model (outfits, garments, angles): what it will send (#38). */
export const editImageReview = (input: {
    subject: string;
    requestedModel: string;
    model: Exclude<AngleImageModel, 'same'>;
    aspectRatio?: AspectRatioOption;
    images: FilmingReviewImage[];
    prompt: (excluded: readonly string[]) => string;
    ownText: string;
    lockedText?: string;
    warning?: string;
    focusCancel?: boolean;
}) => {
    const { referenceAspectRatio, imageSize } = hub.get();
    const asStarted = rememberStart();
    const aspectRatio = input.aspectRatio || referenceAspectRatio;
    assertImageModelCanRun(input.model, angleModelLabel(input.model));
    const sentFor = (excluded: readonly string[]) => editModelInputs(input.model, input.images.map((image) => image.url).filter((url) => !excluded.includes(url)));
    return directImageRequest({
        subject: input.subject,
        requestedModel: input.requestedModel,
        model: input.model,
        modelLabel: angleModelLabel(input.model),
        aspectRatio,
        imageSize,
        images: input.images,
        sentFor,
        textFor: input.prompt,
        priceFor: (sentCount) => asStarted(() => projectImagePrice(input.model, aspectRatio, sentCount)),
        problemFor: (excluded) => (sentFor(excluded).length === 0 ? 'This model edits images: tick at least one.' : conceptInputProblem(input.model, sentFor(excluded))),
        ownText: input.ownText,
        lockedText: input.lockedText,
        warning: input.warning,
        focusCancel: input.focusCancel,
    });
};

/**
 * "Generate" writes the prompt with AI first when the card has none — the step
 * behind ⋯ → "Write prompt with AI", done automatically and in the voice of the
 * selected image model. A written prompt on the card is respected as is.
 */
export const ensureReferencePrompt = async (referenceId: string, stillCurrent: () => boolean = () => true): Promise<ReferenceItem | undefined> => {
    const { references, storyBible } = projectStore.get();
    const { apiKeyReady } = app.get();
    const { referenceImageModel } = hub.get();
    const setReferences = getSessionWriters().setReferences;
    const stylePrompt = getStylePrompt();
    const reference = references.find((ref) => ref.id === referenceId);
    if (!reference) return undefined;
    if (reference.prompt?.trim() || !apiKeyReady) return reference;
    setReferences((prev) => prev.map((ref) => ref.id === referenceId ? { ...ref, isGenerating: true } : ref));
    try {
        const { prompt, tags } = await generateReferenceDetails(
            reference.type,
            reference.name,
            reference.description,
            storyBible.script,
            `${stylePrompt}\n${promptStyleGuide(referenceImageModel, 'image')}`,
        );
        const nextTags = tags && tags.length ? tags : reference.tags;
        // Another project opened meanwhile: nothing is written there.
        if (!stillCurrent()) return undefined;
        setReferences((prev) => prev.map((ref) => ref.id === referenceId ? { ...ref, prompt, tags: nextTags } : ref));
        return { ...reference, prompt, tags: nextTags };
    } catch (error) {
        console.warn('AI prompt pre-step failed; generating from the description instead.', error);
        if (!stillCurrent()) return undefined;
        // Said on screen too (#54): the review then shows the description as the text.
        pushUiStatus(`Writing the prompt with AI failed (${redactSecrets(error instanceof Error ? error.message : String(error)).slice(0, 160)}); the description is used instead.`);
        return reference;
    }
};

/** Concept cards with a render or a prompt step running: a second click on the same card is ignored. */
export const conceptBusyIds = { current: new Set<string>() };

/** The project session a Concept action started in (Save As keeps it; opening another project does not). */
export const conceptSessionGuard = () => {
    const isProjectSessionCurrent = getSessionWriters().isCurrent;
    const current = isProjectSessionCurrent;
    return () => current?.() ?? true;
};

/**
 * Concept Generate / Generate again (#54). Writes the prompt with AI when the reference has
 * none, then shows the review (model, final text, images) unless the project skips it, and
 * sends exactly what was approved. On Generate again the previous version starts unticked:
 * a fresh take unless you tick it (sent, it pulls the new image towards the old one).
 */
export const generateConceptReferenceImage = async (
    referenceId: string,
    compose: (reference: ReferenceItem) => string,
    options?: {
        subjectLabel?: string;
        /** false: no review (Studio Agent). */
        review?: boolean;
        /** Variants (state, time of day, branding) start from the previous version, ticked. */
        keepPrevious?: boolean;
    },
) => {
    const { referenceImageModel, referenceAspectRatio, skipImageReview, imageSize } = hub.get();
    const setReferences = getSessionWriters().setReferences;
    const moodboardItems = getMoodboardItems();
    const asStarted = rememberStart();
    const busyIds = conceptBusyIds.current;
    if (busyIds.has(referenceId)) {
        pushUiStatus('This reference is already being generated.');
        return;
    }
    const sameProject = conceptSessionGuard();
    const setBusy = (busy: boolean) => {
        if (!busy) busyIds.delete(referenceId);
        if (sameProject()) setReferences(prev => prev.map(ref => ref.id === referenceId ? { ...ref, isGenerating: busy } : ref));
    };
    busyIds.add(referenceId);
    setBusy(true);
    try {
        const requested = referenceImageModel;
        // A model that cannot run (no key, switched off) stops before the AI prompt step and the review.
        assertImageModelCanRun(requested, REFERENCE_MODEL_LABELS[requested] || requested);
        const reference = await ensureReferencePrompt(referenceId, sameProject);
        if (!reference || !sameProject()) { setBusy(false); return; }
        const text = compose(reference);
        const previous = reference.imageUrl || undefined;
        const keepPrevious = options?.keepPrevious ?? options?.review === false;
        const moodUrls = [...new Set(moodboardItems.map((item) => item.url).filter((url) => url && url !== previous))];
        // Auto picks for what is sent by default; an edit-only pick is not used for a fresh take.
        const sendsByDefault = Boolean(previous && keepPrevious) || moodUrls.length > 0;
        let model: ReferenceImageModel = requested === 'auto'
            ? pickAutoReferenceModel({ prompt: text, hasReferences: sendsByDefault })
            : requested;
        if (requested === 'auto' && BASE_REQUIRED.has(model) && !(previous && keepPrevious)) {
            model = pickAutoReferenceModel({ prompt: text, hasReferences: false });
        }
        assertImageModelCanRun(model, REFERENCE_MODEL_LABELS[model]);
        const multiAngle = isReferenceModelMultiAngleMode(model);
        const baseRequired = BASE_REQUIRED.has(model);
        if (baseRequired && !previous) throw new Error(`${REFERENCE_MODEL_LABELS[model] || model} edits an existing image: upload or generate one first.`);
        const localCanEdit = isLocalImageModel(model) && (model === 'draw-things' || Boolean(getLocalModel(model)?.workflows.edit));
        const inputOptions = {
            runwayMax: isRunwayImageModel(model) ? RUNWAY_IMAGE_SPECS[model].maxReferences : null,
            textOnly: isHiggsfieldImageModel(model) || (isLocalImageModel(model) && !localCanEdit),
            isLocal: localCanEdit,
        };
        const baseFor = (excluded: readonly string[]) => (previous && (baseRequired || !excluded.includes(previous)) ? previous : undefined);
        const moodFor = (excluded: readonly string[]) => moodUrls.filter((url) => !excluded.includes(url));
        const sentFor = (excluded: readonly string[]) => conceptSentInputs(model, baseFor(excluded), moodFor(excluded), inputOptions);
        // The text the model reads: the multi-angle edit takes it as written, the rest are shaped per model.
        const textFor = (excluded: readonly string[]) => (multiAngle
            ? text
            : adaptPromptForModel(model, text, { kind: 'image', aspectRatio: referenceAspectRatio, hasReferences: Boolean(baseFor(excluded)) }));
        const initiallyExcluded = previous && !baseRequired && !keepPrevious ? [previous] : [];
        let excluded: string[] = initiallyExcluded;
        let finalText = textFor(excluded);
        let edited = false;
        const inputProblem = (list: readonly string[]) => conceptInputProblem(model, sentFor(list));
        if (options?.review !== false && !skipImageReview) {
            const images: FilmingReviewImage[] = [
                ...(previous ? [{
                    url: previous,
                    kind: (baseRequired ? 'composition' : 'reference') as FilmingReviewImage['kind'],
                    label: baseRequired ? 'Image to edit' : 'Previous version',
                    purpose: baseRequired ? 'This model edits it' : 'Tick to keep its look; unticked, this is a fresh take',
                    source: 'This reference',
                }] : []),
                ...moodUrls.map((url, index) => ({ url, kind: 'reference' as const, label: `Moodboard ${index + 1}`, purpose: 'Style', source: 'Moodboard' })),
            ];
            const outputFor = (list: readonly string[]) => `${referenceAspectRatio} · ${storyboardOutputSize(model, imageSize, sentFor(list).length > 0, referenceAspectRatio)} · 1 image`;
            const priceFor = (list: readonly string[]) => asStarted(() => projectImagePrice(model, referenceAspectRatio, sentFor(list).length));
            const request: FilmingReviewRequest = {
                variant: 'image',
                subject: options?.subjectLabel || `${reference.type} · ${reference.name || 'Untitled'}`,
                shotLabel: '',
                output: outputFor(excluded),
                outputFor: (list) => outputFor(list),
                requestedModel: requested,
                model,
                modelLabel: REFERENCE_MODEL_LABELS[model] || model,
                durationSeconds: 0,
                prompt: textFor(excluded),
                promptFor: (list) => textFor(list),
                sentFor: (list) => sentFor(list),
                images,
                initiallyExcluded,
                motionReferences: [],
                boundElements: [],
                extraPasses: 0,
                costPerTake: priceFor(excluded)?.label ?? null,
                costFor: (list) => priceFor(list)?.label ?? null,
                costTitle: imagePriceTitle(priceFor(excluded)),
                problemFor: (list, typed) => inputProblem(list) || (isRunwayImageModel(model)
                    ? runwayImageRequestProblem({ model: model as RunwayImageModelId, prompt: typed, referenceCount: sentFor(list).length })
                    : null),
                editNote: 'Edit it to send your text for this image. The reference\'s own prompt is not changed.',
                editedNote: 'Your edited text is sent as written, for this image only. The reference\'s own prompt is not changed.',
                notes: [
                    isGeminiStoryboardModel(model) ? 'When images are sent, Gemini also reads a fixed label before them: "Use the following images as Style/Character/Environment/Product References:".' : '',
                ].filter(Boolean),
            };
            const decision = await askFilmingReview(request);
            if (!decision.approved || !sameProject()) { setBusy(false); return; }
            if (decision.dontAskAgain) setSkipImageReview(true);
            excluded = excludableUrls(request, decision.excludedUrls);
            const override = reviewPromptOverride(request, decision);
            edited = override !== null;
            finalText = override ?? textFor(excluded);
        } else {
            const problem = inputProblem(excluded);
            if (problem) throw new Error(problem);
        }
        const base = baseFor(excluded);
        const sentMood = moodFor(excluded);
        const { image, angleUrls } = multiAngle
            ? await asStarted(() => generateReferenceImageWithAngles(reference, finalText, referenceAspectRatio, previous, model))
            : { image: await asStarted(() => generateReferenceImage(finalText, referenceAspectRatio, base, model, { moodboardUrls: sentMood, exactPrompt: true })), angleUrls: undefined };
        const late = () => {
            busyIds.delete(referenceId);
            console.warn('Concept image finished after another project was opened; it was not added.');
            pushUiStatus(`A Concept image (${reference.name || 'reference'}) finished after another project was opened; it was not added.`);
        };
        if (!sameProject()) { late(); return; }
        const finalImage = await finalizeReferenceImage(reference, image, angleUrls);
        busyIds.delete(referenceId);
        if (!sameProject()) { late(); return; }
        const modelLabel = REFERENCE_MODEL_LABELS[model] || model;
        setReferences(prev => prev.map(ref => ref.id === referenceId ? {
            ...ref,
            ...applyReferenceVersion(ref, finalImage.imageUrl, finalImage.multiAngleUrls, modelLabel),
            isGenerating: false
        } : ref));
    } catch (error) {
        setBusy(false);
        if (sameProject()) handleError(error);
        else console.warn('Concept image failed after another project was opened.', error);
    }
};

export const regenerateReferenceImage = async (
    referenceId: string,
    options?: { promptSuffix?: string; includeCamera?: boolean; review?: boolean; keepPrevious?: boolean }
) => {
    const isMultiAngleModel = getIsMultiAngleModel();
    const stylePrompt = getStylePrompt();
    const includeCamera = options?.includeCamera ?? isMultiAngleModel;
    // Subject first: most image models weight the opening words most.
    await generateConceptReferenceImage(
        referenceId,
        (reference) => [composeReferencePrompt(reference, { includeCamera }), options?.promptSuffix, stylePrompt].filter(Boolean).join('. '),
        { review: options?.review, keepPrevious: options?.keepPrevious ?? (Boolean(options?.promptSuffix) || options?.review === false) },
    );
};

/** "Write prompt with AI" on a Concept card: errors are reported, not left to crash the app (#54). */
export const writeReferencePromptWithAi = async (referenceId: string) => {
    const { references, storyBible } = projectStore.get();
    const { referenceImageModel } = hub.get();
    const setReferences = getSessionWriters().setReferences;
    const stylePrompt = getStylePrompt();
    const reference = references.find((ref) => ref.id === referenceId);
    if (!reference) return;
    const busyIds = conceptBusyIds.current;
    if (busyIds.has(referenceId)) {
        pushUiStatus('This reference is already being generated.');
        return;
    }
    const sameProject = conceptSessionGuard();
    busyIds.add(referenceId);
    setReferences(prev => prev.map(ref => ref.id === referenceId ? { ...ref, isGenerating: true } : ref));
    try {
        const { prompt, tags } = await generateReferenceDetails(
            reference.type,
            reference.name,
            reference.description,
            storyBible.script,
            `${stylePrompt}\n${promptStyleGuide(referenceImageModel, 'image')}`,
        );
        if (!sameProject()) return;
        setReferences(prev => prev.map(ref => ref.id === referenceId ? { ...ref, prompt, tags: tags?.length ? tags : ref.tags, isGenerating: false } : ref));
        pushUiStatus(`Prompt written for ${reference.name || 'the reference'}.`);
    } catch (error) {
        if (!sameProject()) return;
        setReferences(prev => prev.map(ref => ref.id === referenceId ? { ...ref, isGenerating: false } : ref));
        handleError(error);
    } finally {
        busyIds.delete(referenceId);
    }
};
