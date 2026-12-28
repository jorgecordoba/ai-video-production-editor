import type { FilmingReviewRequest } from '../utils/filmingReview';
import { redactSecrets } from '../utils/rejectionBar';
import { getBase64FromUrl } from '../utils/helpers';
import { excludableUrls, reviewPromptOverride } from '../utils/filmingReview';
import { getLocalModel } from '../services/localModelService';
import { editSentInputs } from '../utils/directImageReview';
import { handleError, pushUiStatus } from './status.ts';
import { conceptSessionGuard } from './referenceRender.ts';
import { paidImageRunsOf } from './paidWork.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { askFilmingReview } from './reviews.ts';
import { hub, setSkipImageReview } from './state.ts';
import { isLocalImageModel } from './models.ts';

/**
 * Runs a click's paid images once (#38): a second click while it plans, asks or renders does
 * nothing. An error after another project was opened stays in the console.
 */
export const runPaidImages = async (keys: string | string[], task: (sameProject: () => boolean) => Promise<void>, options?: { /** Agents get an error instead of a message. */ throwWhenBusy?: boolean }) => {
    const isProjectSessionCurrent = getSessionWriters().isCurrent;
    const busy = paidImageRunsOf(isProjectSessionCurrent);
    const wanted = Array.isArray(keys) ? keys : [keys];
    if (wanted.some((key) => busy.has(key))) {
        if (options?.throwWhenBusy) throw new Error('This is already being generated.');
        pushUiStatus('This is already being generated; wait until it finishes.');
        return;
    }
    wanted.forEach((key) => busy.add(key));
    const sameProject = conceptSessionGuard();
    try {
        await task(sameProject);
    } catch (error) {
        if (sameProject()) handleError(error);
        else console.warn('An image failed after another project was opened.', redactSecrets(error instanceof Error ? error.message : String(error)));
    } finally {
        wanted.forEach((key) => busy.delete(key));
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
    const sameProject = conceptSessionGuard();
    const decision = await askFilmingReview(request);
    if (!decision.approved || !sameProject()) return null;
    if (decision.dontAskAgain) setSkipImageReview(true);
    const excluded = excludableUrls(request, decision.excludedUrls);
    const override = request.lockedText ? null : reviewPromptOverride(request, decision);
    return { text: override ?? request.promptFor?.(excluded) ?? request.prompt, excluded, edited: override !== null };
};

/** The images an edit model receives; a local workflow takes as many as it has inputs. */
export const editModelInputs = (model: string, urls: readonly string[]) => {
    const local = model !== 'draw-things' && isLocalImageModel(model) ? getLocalModel(model) : undefined;
    return editSentInputs(model, urls, local ? Math.max(1, local.workflows.edit?.bindings.images?.length || 0) : undefined);
};
