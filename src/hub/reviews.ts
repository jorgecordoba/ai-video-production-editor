import type { FilmingBatchSummary, FilmingReviewDecision, FilmingReviewRequest } from '../utils/filmingReview';
import type { ReferenceImageModel } from './models.ts';
import { createReviewQueue } from '../utils/filmingReview';
import { getProjectSession } from '../project/session.ts';
import { setFilmingBatchReview, setFilmingReview } from './state.ts';

// Shot → what the user approved for its render (references left out, the model), carried into
// the one reverse-angle re-render that render may queue (#33).
export const pendingReverseRendersRef: { current: Map<number, { excludedUrls: string[]; model: ReferenceImageModel; scope: string }> } = { current: new Map() };

// Reviews open one at a time (a second Film click waits for the first panel), each with its own
// panel instance (HubWindows.tsx, on any page). An open or waiting review holds its shot's filming guard:
// opening another project, also before the panel opened, cancels it so the shot is not left locked.
export const filmingReviewQueue = createReviewQueue();

export const filmingReviewSeq = { current: 0 };

/**
 * Another project opened: its reviews are not the old project's. Open and waiting ones are cancelled
 * (projectChange.ts), and a film started in the old project does not open one. A reload of the same folder counts too.
 */
export const filmingReviewScope = { get current() { return String(getProjectSession()); } };

export const queueFilmingReview = filmingReviewQueue.ask;

export const askFilmingReview = (request: FilmingReviewRequest) => queueFilmingReview<FilmingReviewDecision>(
    (settle) => setFilmingReview({ key: ++filmingReviewSeq.current, request, resolve: settle }),
    { approved: false },
    () => setFilmingReview(null),
);

export const askFilmingBatchReview = (summary: FilmingBatchSummary, variant: 'video' | 'image' = 'video') => queueFilmingReview<boolean>(
    (settle) => setFilmingBatchReview({ key: ++filmingReviewSeq.current, summary, resolve: settle, variant }),
    false,
    () => setFilmingBatchReview(null),
);
