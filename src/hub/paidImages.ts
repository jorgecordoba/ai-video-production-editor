import type { FilmingReviewRequest } from '../utils/filmingReview';
import { redactSecrets } from '../utils/rejectionBar';
import { getBase64FromUrl } from '../utils/helpers';
import { getLocalModel } from '../services/localModelService';
import { editSentInputs } from '../utils/directImageReview';
import { handleError, pushUiStatus } from './status.ts';
import { conceptSessionGuard } from './referenceRender.ts';
import { claimPaidImages } from './paidWork.ts';
import { reviewGate } from './reviewGate.ts';
import { hub } from './state.ts';
import { isLocalImageModel } from './models.ts';

/**
 * Runs a click's paid images once (#38): a second click while it plans, asks or renders does
 * nothing. An error after another project was opened stays in the console.
 */
export const runPaidImages = async (keys: string | string[], task: (sameProject: () => boolean) => Promise<void>) => {
    const release = claimPaidImages(keys);
    if (!release) {
        pushUiStatus('This is already being generated; wait until it finishes.');
        return;
    }
    const sameProject = conceptSessionGuard();
    try {
        await task(sameProject);
    } catch (error) {
        if (sameProject()) handleError(error);
        else console.warn('An image failed after another project was opened.', redactSecrets(error instanceof Error ? error.message : String(error)));
    } finally {
        release();
    }
};

/** The same for an agent, with the same keys as the buttons, so that a click and an agent never pay for one image twice (#113). What goes wrong is thrown. */
export const runPaidImagesForAgent = async <T>(keys: string | string[], task: (sameProject: () => boolean) => Promise<T>): Promise<T> => {
    const release = claimPaidImages(keys);
    if (!release) throw new Error('This is already being generated.');
    try {
        return await task(conceptSessionGuard());
    } finally {
        release();
    }
};

/** Loads the images of one paid request; after a project switch meanwhile it throws, so nothing is sent (#38). */
export const imageLoader = () => {
    const sameProject = conceptSessionGuard();
    return async (url: string) => {
        const data = await getBase64FromUrl(url);
        if (!sameProject()) throw projectSwitched();
        return data;
    };
};

export const projectSwitched = () => new Error('Another project was opened; the rest was not generated.');

/**
 * The review of one paid image outside Storyboard and Concept cards (#38). Null = cancelled (or
 * another project was opened meanwhile). Agents and the items of an approved batch never call it.
 */
export const reviewDirectImage = async (request: FilmingReviewRequest, options?: { /** Asks also after "Don't ask again". */ always?: boolean }): Promise<{ text: string; excluded: string[]; edited: boolean } | null> => {
    const { skipImageReview } = hub.get();
    if (skipImageReview && !options?.always) {
        const problem = request.problemFor?.([], request.prompt);
        if (problem) throw new Error(problem);
        return { text: request.prompt, excluded: [], edited: false };
    }
    const approval = await reviewGate.ask(request);
    if (!approval) return null;
    const { excluded } = approval;
    const editedText = request.lockedText ? null : approval.editedText;
    return { text: editedText ?? request.promptFor?.(excluded) ?? request.prompt, excluded, edited: editedText !== null };
};

/** The images an edit model receives; a local workflow takes as many as it has inputs. */
export const editModelInputs = (model: string, urls: readonly string[]) => {
    const local = model !== 'draw-things' && isLocalImageModel(model) ? getLocalModel(model) : undefined;
    return editSentInputs(model, urls, local ? Math.max(1, local.workflows.edit?.bindings.images?.length || 0) : undefined);
};
