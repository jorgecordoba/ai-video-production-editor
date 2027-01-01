import type { ReferenceItem } from '../types';
import { conceptInputProblem } from '../utils/conceptImageInputs';
import { imagesTotal, type ImagePrice } from '../utils/imagePrices';
import { redactSecrets } from '../utils/rejectionBar';
import { storyboardOutputSize } from '../utils/storyboardImageReview';
import { findLookalikes } from '../utils/sameReference.ts';
import { anglesRow, GROUPS } from './conceptBatchRows.ts';
import { projectStore } from '../project/session.ts';
import { derived, rememberStart } from '../state/store.ts';
import { angleModelLabel, assertImageModelCanRun, REFERENCE_MODEL_LABELS } from './models.ts';
import { getAnglePrice, resolveAngleModel } from './angles.ts';
import { conceptBase, generateAllConceptsInternal } from './concepts.ts';
import { getMoodboardItems } from './moodboard.ts';
import { generateMissingAngles, planMissingAngles } from './outfitAngles.ts';
import { cancelPromptWriting, needsPrompt, promptWritingOf, undoPromptWriting } from './promptWriting.ts';
import { conceptInputs, isReferenceModelBaseImageOnly, projectImagePrice } from './referenceModels.ts';
import { conceptSessionGuard } from './referenceRender.ts';
import { hub } from './state.ts';
import { pushUiStatus } from './status.ts';
import type { BatchFailure, BatchRun, ConceptBatch } from './types.ts';

/** Batch in Concept (#237): what is chosen, its prompts and its images. */
const change = (to: Partial<ConceptBatch>) => hub.patch({ conceptBatch: { ...hub.now().conceptBatch, ...to } });

/** Angles are of the time they were asked for: opened again for something else, they are not in it. */
export const openConceptBatch = (angles: string[] = []) => change({ isOpen: true, step: 'prompts', writeEmpty: false, ...(hub.now().conceptBatch.making ? {} : { angles }) });
export const closeConceptBatch = () => change({ isOpen: false, writeEmpty: false });
export const setBatchStep = (step: ConceptBatch['step']) => change({ step, writeEmpty: false });
export const setWriteEmpty = (writeEmpty: boolean) => change({ writeEmpty });
export const dismissBatchResult = () => change({ result: null });
export const dismissAskedPrompts = () => change({ asked: [] });

/** Its image is made: without the user's word, when it has none. */
export const isChosen = ({ choice }: ConceptBatch, { id, imageUrl }: ReferenceItem) => (Object.hasOwn(choice, id) ? choice[id] : !imageUrl);
export const chooseReferences = (ids: readonly string[], isIn: boolean) => change({ choice: { ...hub.now().conceptBatch.choice, ...Object.fromEntries(ids.map((id) => [id, isIn])) } });
export const chooseAngles = (ids: readonly string[], isIn: boolean) => {
    const { angles } = hub.now().conceptBatch;
    change({ angles: isIn ? [...new Set([...angles, ...ids])] : angles.filter((id) => !ids.includes(id)) });
};

/** The size that is asked for: a model can have one of its own, whatever the page says (#283). */
export const getBatchSize = (isOnlyAngles: boolean) => {
    const { referenceImageModel, referenceAspectRatio, imageSize } = hub.get();
    const sendsImages = isOnlyAngles || getChosen().chosen.some((reference) => sentWith(reference).length > 0);
    return storyboardOutputSize(isOnlyAngles ? resolveAngleModel() : referenceImageModel, imageSize, referenceAspectRatio, sendsImages);
};

/** What one image costs, with the images it sends. */
export const priceInBatch = (reference: ReferenceItem): ImagePrice | null => {
    const { referenceImageModel, referenceAspectRatio } = hub.get();
    return projectImagePrice(referenceImageModel, referenceAspectRatio, sentWith(reference).length);
};
/** Another version of its image: the one of now goes with it, as `regenerateReferenceImage` sends it. */
export const priceOfVariant = ({ imageUrl }: ReferenceItem): ImagePrice | null => {
    const { referenceImageModel, referenceAspectRatio } = hub.get();
    return projectImagePrice(referenceImageModel, referenceAspectRatio, conceptInputs(referenceImageModel, imageUrl, getMoodboardItems().map(({ url }) => url).filter((url) => url !== imageUrl)).length);
};
const sentWith = (reference: ReferenceItem) => {
    const { referenceImageModel } = hub.get();
    return conceptInputs(referenceImageModel, conceptBase(reference, referenceImageModel), getMoodboardItems().map(({ url }) => url));
};

/** The characters that lack some of the usual views, with what each would send. */
export const getAnglesToMake = derived(() => projectStore.get().references.filter(({ type }) => type === 'character')
    .map((character) => ({ character, ...planMissingAngles(character) })).filter(({ jobs }) => jobs.length > 0));

const getChosen = derived(() => {
    const { conceptBatch } = hub.get();
    // Of a kind that the window lists: the rest could not be read nor taken out there.
    const chosen = projectStore.get().references.filter((reference) => GROUPS.some(({ type }) => type === reference.type) && isChosen(conceptBatch, reference));
    const empty = chosen.filter(needsPrompt);
    const angles = getAnglesToMake().filter(({ character, problem }) => !problem && conceptBatch.angles.includes(character.id));
    const views = angles.reduce((sum, { jobs }) => sum + jobs.length, 0);
    const prices = [...chosen.map(priceInBatch), ...Array<ImagePrice | null>(views).fill(views ? getAnglePrice() : null)];
    return { chosen, empty, angles, count: chosen.length + views, prices, total: imagesTotal(prices) };
});

/** What Generate would make now, what it costs, and why it cannot. The reason is always looked for again: keys and switched off models are in no store. */
export const getBatchPlan = () => {
    const { referenceImageModel, promptBatch } = hub.get();
    const plan = getChosen();
    return { ...plan, problem: promptBatch ? 'The prompts are still being written.' : problemOf(referenceImageModel, plan.chosen, plan.angles.length > 0) };
};

const problemOf = (model: ReturnType<typeof hub.get>['referenceImageModel'], chosen: ReferenceItem[], hasAngles: boolean) => {
    try {
        if (chosen.length) assertImageModelCanRun(model, REFERENCE_MODEL_LABELS[model]);
        if (hasAngles) assertImageModelCanRun(resolveAngleModel(), angleModelLabel(resolveAngleModel()));
    } catch (error) {
        return redactSecrets(error instanceof Error ? error.message : String(error));
    }
    const without = isReferenceModelBaseImageOnly(model) ? chosen.filter(({ imageUrl }) => !imageUrl).length : 0;
    if (without) return `${REFERENCE_MODEL_LABELS[model]} edits an image, and ${without} of these ${without === 1 ? 'has' : 'have'} none. Pick another model, or leave ${without === 1 ? 'it' : 'them'} out.`;
    return chosen.map((reference) => conceptInputProblem(model, sentWith(reference))).find(Boolean) || '';
};

export const getLookalikes = derived(() => findLookalikes(projectStore.get().references));

export type BatchState = 'making' | 'writing' | 'failed' | 'written' | 'out' | 'image' | 'empty' | 'ready';
/** Where a reference is, for its row. */
export const stateInBatch = (reference: ReferenceItem): BatchState => {
    const { conceptBatch, promptWriting } = hub.get();
    const writing = promptWritingOf(promptWriting, reference.id);
    if (reference.isGenerating) return 'making';
    if (writing?.state === 'writing') return 'writing';
    if (!isChosen(conceptBatch, reference)) return reference.imageUrl ? 'image' : 'out';
    if (writing?.state === 'failed' || conceptBatch.result?.failed.some(({ id }) => id === reference.id)) return 'failed';
    if (needsPrompt(reference)) return 'empty';
    return writing?.state === 'written' && writing.prompt === reference.prompt ? 'written' : 'ready';
};

/** How the prompts asked for together went. */
export const getAskedPrompts = derived(() => {
    const { conceptBatch, promptWriting } = hub.get();
    const ids = new Set(conceptBatch.asked);
    const asked = projectStore.get().references.filter(({ id }) => ids.has(id))
        .map((reference) => ({ reference, writing: promptWritingOf(promptWriting, reference.id) }));
    const written = asked.flatMap(({ reference, writing }) => (writing?.state === 'written' ? [{ reference, by: writing.by }] : []));
    const failed = asked.filter(({ writing }) => writing?.state === 'failed').map(({ reference }) => reference);
    return {
        written: written.map(({ reference }) => reference),
        by: [...new Set(written.map(({ by }) => by))].join(' and '),
        failed,
        left: asked.filter(({ reference, writing }) => !writing && needsPrompt(reference)).length,
    };
});

/** Takes back what AI wrote, except where the image is made from it already or the user changed it. */
export const undoAskedPrompts = () => {
    for (const { id, imageUrl } of getAskedPrompts().written) if (!imageUrl) undoPromptWriting(id);
    change({ asked: [] });
};

let running: { isStopped: boolean; now: string } | null = null;

/** Makes what is chosen, one image after another. The window has shown it with its price: this is the answer to it. */
export const generateBatch = async () => {
    const asStarted = rememberStart(); // also takes what is still being typed
    const { chosen, empty, angles, count, problem } = getBatchPlan();
    const { writeEmpty } = hub.now().conceptBatch;
    if (running || problem || count === 0 || (empty.length > 0 && !writeEmpty)) return;
    const own = { isStopped: false, now: '' };
    running = own;
    const sameProject = conceptSessionGuard();
    const isMine = () => running === own && sameProject();
    const failed: BatchFailure[] = [];
    let made = 0;
    const madeNow = new Set<string>();
    let index = 0;
    let total = count;
    const run: BatchRun = {
        writeEmpty,
        isStopped: () => own.isStopped,
        isWanted: (id) => {
            const { conceptBatch } = hub.now();
            const reference = projectStore.now().references.find((item) => id === item.id || id === anglesRow(item.id));
            return Boolean(reference) && (id === reference!.id ? isChosen(conceptBatch, reference!) : conceptBatch.angles.includes(reference!.id));
        },
        skipped: (wasStarted) => {
            total -= 1;
            if (wasStarted) index -= 1;
        },
        next: (id, name) => {
            own.now = id;
            index += 1;
            if (isMine()) change({ making: { index, total, name: name || 'Untitled', isStopping: own.isStopped } });
        },
        made: (id) => {
            made += 1;
            madeNow.add(id);
            if (!isMine()) return;
            // It has its image: another one is asked for again.
            const { [id]: _done, ...choice } = hub.now().conceptBatch.choice;
            change({ choice });
        },
        failed: (id, name, message, isPaid) => {
            failed.push({ id: isPaid ? '' : id, name: name || 'Untitled', message });
            if (!isPaid || !isMine()) return;
            chooseReferences([id], false);
            chooseAngles([id], false);
        },
    };
    // Going on is the answer to the prompts just written; each card keeps its Undo.
    change({ writeEmpty: false, asked: [], result: null, making: { index: 0, total: count, name: '', isStopping: false } });
    try {
        if (chosen.length) {
            const { error } = await asStarted(() => generateAllConceptsInternal(chosen, { run }));
            if (error && made === 0 && failed.length === 0 && !own.isStopped) failed.push({ id: '', name: '', message: redactSecrets(error).slice(0, 300) });
        }
        for (const { character: { id, name, imageUrl }, jobs } of angles) {
            if (own.isStopped || !sameProject()) break;
            // Its image may be one of those just made: the angles are of that one.
            const isRemade = chosen.some((reference) => reference.id === id);
            const character = projectStore.now().references.find((reference) => reference.id === id);
            if (!character) { total -= jobs.length; continue; }
            if (isRemade ? !madeNow.has(id) : character.imageUrl !== imageUrl) {
                failed.push({ id, name: name || 'Untitled', message: isRemade ? 'Its new image was not made, so its angles were not either.' : 'Its main image was changed meanwhile, so its angles were not made.' });
                continue;
            }
            await asStarted(() => generateMissingAngles(character, jobs, run));
            const after = projectStore.now().references.find((reference) => reference.id === id);
            if (isMine() && after && planMissingAngles(after).jobs.length === 0) chooseAngles([id], false);
        }
    } catch (error) {
        failed.push({ id: '', name: '', message: redactSecrets(error instanceof Error ? error.message : String(error)).slice(0, 300) });
    } finally {
        if (isMine()) {
            change({ making: null, result: { made, total, isStopped: own.isStopped, failed } });
            if (!hub.now().conceptBatch.isOpen) pushUiStatus(`${made} of ${total} image${total === 1 ? '' : 's'} made.${failed.length ? ` ${failed.length} failed: Batch says why.` : ''}`);
        }
        if (running === own) running = null;
    }
};

/** Nothing else is started. The image that is being made is paid for, so it is kept. */
export const stopBatch = () => {
    if (!running) return;
    running.isStopped = true;
    cancelPromptWriting(running.now);
    const { making } = hub.now().conceptBatch;
    if (making) change({ making: { ...making, isStopping: true } });
};

/** Another project opens, or this one is read again: its images go nowhere. */
export const stopConceptBatch = () => {
    if (running) running.isStopped = true;
    running = null;
    change({ making: null, asked: [], writeEmpty: false });
};
