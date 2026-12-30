import type { MediaItem, ReferenceItem } from '../types';
import type { FilmingReviewImage, FilmingReviewRequest } from '../utils/filmingReview';
import type { RunwayImageModelId } from '../services/runwayImageRequest';
import type { AspectRatioOption } from './types.ts';
import type { AngleImageModel, ReferenceImageModel } from './models.ts';
import { providerJobs } from '../services/providerTasks';
import { adaptPromptForModel } from '../services/promptStyle';
import { isRunwayImageModel, RUNWAY_IMAGE_SPECS, runwayImageRequestProblem } from '../services/runwayImageRequest';
import { BASE_REQUIRED, conceptInputProblem } from '../utils/conceptImageInputs';
import { directImageRequest } from '../utils/directImageReview';
import { isGeminiStoryboardModel, storyboardOutputSize } from '../utils/storyboardImageReview';
import { imagePriceTitle } from '../utils/imagePrices';
import { conceptInputs, getIsMultiAngleModel, isReferenceModelMultiAngleMode, projectImagePrice } from './referenceModels.ts';
import { rememberStart } from '../state/store.ts';
import { editModelInputs, imageLoader, projectSwitched } from './paidImages.ts';
import { handleError, pushUiStatus } from './status.ts';
import { LOCAL_START_IMAGE_STRENGTH } from './editModels.ts';
import { generateAngles, generateImage } from '../services/imageGenerationDispatch.ts';
import {
    angleModelLabel,
    assertImageModelCanRun,
    pickAutoReferenceModel,
    REFERENCE_MODEL_LABELS,
    resolveModelAspectRatio,
} from './models.ts';
import { applyCinemascopeCrop, stabilizeReferenceImageUrl } from './images.ts';
import { hub } from './state.ts';
import { getMoodboardItems } from './moodboard.ts';
import { isCinemascopeRatio } from './prompts/style.ts';
import { projectStore } from '../project/session.ts';
import { app } from '../app/appState.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { openSetting } from './setting.ts';
import { getStylePrompt } from './personas.ts';
import { isWritingPrompt, writeReferencePromptWithAi } from './promptWriting.ts';
import { reviewGate } from './reviewGate.ts';
import { applyReferenceVersion } from './versions.ts';
import { composeReferencePrompt } from './prompts/references.ts';
import { swimwearProblem } from '../utils/characterAge';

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
    const loadImage = imageLoader();
    const moodUrls = opts?.moodboardUrls ?? moodboardItems.map((item) => item.url);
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
    // Every model reads prompts differently (Gemini prose vs. Seedream directives…).
    if (!opts?.exactPrompt) prompt = adaptPromptForModel(selectedReferenceModel, prompt, { kind: 'image', aspectRatio, hasReferences: Boolean(baseImageUrl) });
    const loraOptions = referenceLoraUrl.trim()
        ? { loraUrl: referenceLoraUrl.trim(), loraScale: Number.isFinite(referenceLoraScale) ? referenceLoraScale : 0.75 }
        : undefined;
    if (BASE_REQUIRED.has(selectedReferenceModel) && !baseImageUrl) throw new Error(`${REFERENCE_MODEL_LABELS[selectedReferenceModel]} requires a base image. Upload or generate an image first.`);
    // Only the images that are sent are loaded: one left out cannot stop the render.
    const sentUrls = conceptInputs(selectedReferenceModel, baseImageUrl, moodUrls);
    const offered = moodUrls.length + (baseImageUrl ? 1 : 0);
    if (isRunwayImageModel(selectedReferenceModel) && offered > sentUrls.length) {
        pushUiStatus(`${RUNWAY_IMAGE_SPECS[selectedReferenceModel].label} takes up to ${sentUrls.length} reference images: the first ${sentUrls.length} of ${offered} (base image, then moodboard) are sent.`);
    }
    const image = await generateImage({
        model: selectedReferenceModel,
        prompt,
        aspectRatio: modelAspectRatio,
        // Runway makes the model's ratio, and the app crops it.
        frame: isRunwayImageModel(selectedReferenceModel) ? undefined : aspectRatio,
        size: imageSize,
        references: await Promise.all(sentUrls.map((url) => loadImage(url))),
        lora: loraOptions,
        strength: LOCAL_START_IMAGE_STRENGTH,
        scope: jobScope,
    });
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

    const baseImage = await imageLoader()(baseImageUrl);
    const images = await generateAngles(selectedReferenceModel, prompt, [baseImage]);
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
    /** The moodboard has nothing to say in it: only a shape is wanted. */
    withoutMoodboard?: boolean;
    ownText: string;
    lockedText?: string;
    /** Why a text is not sent, or ''. Also asked for the text edited in the review. */
    refuse?: (text: string) => string;
}) => {
    const { referenceImageModel, imageSize } = hub.get();
    const check = (text: string) => { const refused = input.refuse?.(text); if (refused) throw new Error(refused); };
    const moodboardItems = input.withoutMoodboard ? [] : getMoodboardItems();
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
    const moodUrls = [...new Set(moodboardItems.map((item) => item.url).filter((url) => url && url !== base?.url))];
    const baseFor = (excluded: readonly string[]) => (base && (fixed || !excluded.includes(base.url)) ? base.url : undefined);
    const moodFor = (excluded: readonly string[]) => moodUrls.filter((url) => !excluded.includes(url));
    const sentFor = (excluded: readonly string[]) => conceptInputs(model, baseFor(excluded), moodFor(excluded));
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
        problemFor: (excluded, text) => input.refuse?.(text) || conceptInputProblem(model, sentFor(excluded)) || (isRunwayImageModel(model)
            ? runwayImageRequestProblem({ model: model as RunwayImageModelId, prompt: text, referenceCount: sentFor(excluded).length })
            : null),
        notes: [
            base && !sentFor([]).includes(base.url) ? `${modelLabel} reads only the text: it will not see "${base.label}". Pick a model that takes images to keep the look.` : '',
        ].filter(Boolean),
        ownText: input.ownText,
        lockedText: input.lockedText,
    });
    check(request.prompt);
    return {
        request,
        render: async (approved: { text: string; excluded: string[] }) => {
            check(approved.text);
            return asStarted(() => generateReferenceImage(approved.text, input.aspectRatio, baseFor(approved.excluded), model, {
                keepBaseAsIdentity: true,
                moodboardUrls: moodFor(approved.excluded),
                exactPrompt: true,
            }));
        },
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
    /** Why a text is not sent, or ''. */
    refuse?: (text: string) => string;
}) => {
    const refused = input.refuse?.(input.prompt([]));
    if (refused) throw new Error(refused);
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
        problemFor: (excluded, text) => input.refuse?.(text) || (sentFor(excluded).length === 0 ? 'This model edits images: tick at least one.' : conceptInputProblem(input.model, sentFor(excluded))),
        ownText: input.ownText,
        lockedText: input.lockedText,
        warning: input.warning,
    });
};

/**
 * "Generate" writes the prompt with AI first when the card has none — the step
 * behind ⋯ → "Write prompt with AI", done automatically and in the voice of the
 * selected image model. A written prompt on the card is respected as is.
 */
export const ensureReferencePrompt = async (referenceId: string, stillCurrent: () => boolean = () => true, useSetting?: boolean): Promise<ReferenceItem | 'cancelled' | undefined> => {
    const find = () => projectStore.now().references.find((ref) => ref.id === referenceId);
    const reference = find();
    if (!reference || reference.prompt?.trim() || !app.now().apiKeyReady) return reference;
    const outcome = await writeReferencePromptWithAi(referenceId, openSetting(`prompt:${referenceId}`, useSetting));
    // Another project opened meanwhile: nothing is written there.
    if (outcome === 'gone' || !stillCurrent()) return undefined;
    if (outcome === 'cancelled') return 'cancelled';
    const now = find();
    // Said on screen too (#54): the review then shows the description as the text.
    if (now && !now.prompt?.trim()) pushUiStatus('Writing the prompt with AI failed; the description is used instead. The card says why.');
    return now;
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
        /** An agent says whether AI reads Setting when it writes the prompt. */
        useSetting?: boolean;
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
        if (options?.review === false) throw new Error('This reference is already being generated.'); // for the agent
        pushUiStatus('This reference is already being generated.');
        return;
    }
    if (isWritingPrompt(referenceId)) {
        const problem = 'Its prompt is still being written. Wait for it, or cancel it.';
        if (options?.review === false) throw new Error(problem);
        pushUiStatus(problem);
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
        const reference = await ensureReferencePrompt(referenceId, sameProject, options?.useSetting);
        if (reference === 'cancelled') {
            setBusy(false);
            if (options?.review === false) throw new Error('Writing its prompt was cancelled.');
            return;
        }
        if (!reference || !sameProject()) {
            setBusy(false);
            if (options?.review === false) throw reference ? projectSwitched() : new Error('Unknown reference.');
            return;
        }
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
        const baseFor = (excluded: readonly string[]) => (previous && (baseRequired || !excluded.includes(previous)) ? previous : undefined);
        const moodFor = (excluded: readonly string[]) => moodUrls.filter((url) => !excluded.includes(url));
        const sentFor = (excluded: readonly string[]) => conceptInputs(model, baseFor(excluded), moodFor(excluded));
        // The text the model reads: the multi-angle edit takes it as written, the rest are shaped per model.
        const textFor = (excluded: readonly string[]) => (multiAngle
            ? text
            : adaptPromptForModel(model, text, { kind: 'image', aspectRatio: referenceAspectRatio, hasReferences: Boolean(baseFor(excluded)) }));
        const initiallyExcluded = previous && !baseRequired && !keepPrevious ? [previous] : [];
        let excluded: string[] = initiallyExcluded;
        let finalText = textFor(excluded);
        let edited = false;
        const inputProblem = (list: readonly string[], typed: string) => swimwearProblem(reference, typed) || conceptInputProblem(model, sentFor(list));
        const refused = swimwearProblem(reference, finalText);
        if (refused) throw new Error(refused);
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
                problemFor: (list, typed) => inputProblem(list, typed) || (isRunwayImageModel(model)
                    ? runwayImageRequestProblem({ model: model as RunwayImageModelId, prompt: typed, referenceCount: sentFor(list).length })
                    : null),
                editNote: 'Edit it to send your text for this image. The reference\'s own prompt is not changed.',
                editedNote: 'Your edited text is sent as written, for this image only. The reference\'s own prompt is not changed.',
                notes: [
                    isGeminiStoryboardModel(model) ? 'When images are sent, Gemini also reads a fixed label before them: "Use the following images as Style/Character/Environment/Product References:".' : '',
                ].filter(Boolean),
            };
            const approval = await reviewGate.ask(request);
            if (!approval || !sameProject()) { setBusy(false); return; }
            excluded = approval.excluded;
            edited = approval.editedText !== null;
            finalText = approval.editedText ?? textFor(excluded);
            const changed = swimwearProblem(reference, finalText);
            if (changed) throw new Error(changed);
        } else {
            const problem = inputProblem(excluded, finalText);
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
            if (options?.review === false) throw projectSwitched();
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
        if (options?.review === false) throw error; // the agent hears about its own image
        if (sameProject()) handleError(error);
        else console.warn('Concept image failed after another project was opened.', error);
    }
};

/** The whole text of a reference that is not a character. Subject first: most image models weight the opening words most. */
export const composeReferenceImagePrompt = (reference: ReferenceItem, options?: { promptSuffix?: string; includeCamera?: boolean }) =>
    [composeReferencePrompt(reference, { includeCamera: options?.includeCamera ?? getIsMultiAngleModel() }), options?.promptSuffix, getStylePrompt()].filter(Boolean).join('. ');

export const regenerateReferenceImage = async (
    referenceId: string,
    options?: { promptSuffix?: string; includeCamera?: boolean; review?: boolean; keepPrevious?: boolean; useSetting?: boolean }
) => {
    await generateConceptReferenceImage(
        referenceId,
        (reference) => composeReferenceImagePrompt(reference, options),
        { review: options?.review, useSetting: options?.useSetting, keepPrevious: options?.keepPrevious ?? (Boolean(options?.promptSuffix) || options?.review === false) },
    );
};
