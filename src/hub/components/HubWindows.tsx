import React, { useEffect } from 'react';
import { FilmingBatchReviewPanel, FilmingReviewPanel } from '../../components/filming/FilmingReviewPanel';
import { observer } from '../../state/observer.ts';
import { closeHubWindows } from '../projectChange.ts';
import { app } from '../../app/appState.ts';
import { hub } from '../state.ts';
import { reviewGate } from '../reviewGate.ts';

/**
 * What a paid step sends, before it is paid. It belongs to the window, not to the Project Hub page: a step
 * that is ready after the user went to another page is asked there, and nothing is paid until they answer.
 */
export const HubReviews = observer(function HubReviews() {
    const { openReview } = hub.get();
    if (!openReview) return null;
    return openReview.kind === 'one'
        ? <FilmingReviewPanel key={openReview.key} request={openReview.request} onDecide={openReview.resolve} />
        : <FilmingBatchReviewPanel key={openReview.key} summary={openReview.summary} onDecide={openReview.resolve} variant={openReview.variant} />;
});

/** The page was left: its windows are closed and an open review is a no, so nothing covers the next page. */
export const HubPageLeft = () => {
    useEffect(() => () => {
        reviewGate.cancelAll();
        closeHubWindows();
    }, []);
    return null;
};
