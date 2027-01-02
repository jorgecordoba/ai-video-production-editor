import type { FilmingBatchSummary, FilmingReviewDecision, FilmingReviewRequest } from '../utils/filmingReview';
import type { ReferenceImageModel } from './models.ts';
import { createReviewQueue, excludableUrls, reviewPromptOverride } from '../utils/filmingReview';
import { getProjectSession, projectStore } from '../project/session.ts';
import { setOpenReview, setSkipFilmingReview, setSkipImageReview } from './state.ts';

/** What the user approved: the images and audio left out, and their own text when they changed it. */
export type Approval = { excluded: string[]; editedText: string | null };

/** What waits for an answer now; HubWindows.tsx draws it, on any page. */
export type OpenReview = { key: number } & (
    | { kind: 'one'; request: FilmingReviewRequest; resolve: (decision: FilmingReviewDecision) => void }
    | { kind: 'batch'; summary: FilmingBatchSummary; variant: 'video' | 'image'; resolve: (approved: boolean) => void }
);

/**
 * The one door before anything is paid (#25, #33, #38, #54): a step of any phase asks here and waits for the answer.
 * Reviews open one at a time (a second click waits for the first panel), each with its own panel. An open or waiting
 * one holds what it would pay for: another project, or leaving Project Hub, answers no to all of them, so nothing stays held.
 * Agents and the items of an approved batch do not ask.
 */
const createReviewGate = () => {
    const queue = createReviewQueue();
    let last = 0;
    return {
        /** One paid step. Null: the user said no, or another project was opened. "Don't ask again" is kept for this project. */
        ask: async (request: FilmingReviewRequest): Promise<Approval | null> => {
            const session = projectStore.get().projectSession; // of the click, also after waiting (asStarted)
            if (session !== getProjectSession()) return null;
            const decision = await queue.ask<FilmingReviewDecision>(
                (resolve) => setOpenReview({ key: ++last, kind: 'one', request, resolve }),
                { approved: false },
                () => setOpenReview(null),
            );
            if (!decision.approved || session !== getProjectSession()) return null;
            if (decision.dontAskAgain) (request.variant === 'image' ? setSkipImageReview : setSkipFilmingReview)(true);
            return { excluded: excludableUrls(request, decision.excludedUrls), editedText: reviewPromptOverride(request, decision) };
        },
        /** Several paid steps with one answer. */
        askBatch: async (summary: FilmingBatchSummary, variant: 'video' | 'image' = 'video'): Promise<boolean> => {
            const session = projectStore.get().projectSession;
            if (session !== getProjectSession()) return false;
            const approved = await queue.ask<boolean>(
                (resolve) => setOpenReview({ key: ++last, kind: 'batch', summary, variant, resolve }),
                false,
                () => setOpenReview(null),
            );
            return approved && session === getProjectSession();
        },
        /** No to the open one and to all that wait; later ones are asked as usual. */
        cancelAll: () => {
            queue.cancelAll();
            queue.reopen();
        },
    };
};

export const reviewGate = createReviewGate();

/** Shots whose review closes only to open again with another model (#285): that no is not a cancelled filming. */
export const shotsAskedAgain = new Set<number>();

// Shot → what the user approved for its render (references left out, the model), carried into
// the one reverse-angle re-render that render may queue (#33). `project`: getProjectSession() when it was approved.
export const pendingReverseRendersRef: { current: Map<number, { excludedUrls: string[]; model: ReferenceImageModel; project: number }> } = { current: new Map() };
