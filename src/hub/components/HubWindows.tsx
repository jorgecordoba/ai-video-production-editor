import React, { useEffect } from 'react';
import { FilmingBatchReviewPanel, FilmingReviewPanel } from '../../components/filming/FilmingReviewPanel';
import { observer } from '../../state/observer.ts';
import { closeHubWindows } from '../projectChange.ts';
import { app } from '../../app/appState.ts';
import { hub } from '../state.ts';
import { reviewGate } from '../reviewGate.ts';
import { PriceCompare } from '../../components/PriceCompare';
import { pricesOfTake, reviewWithModel } from '../filmingPrices.ts';

/**
 * What a paid step sends, before it is paid. It belongs to the window, not to the Project Hub page: a step
 * that is ready after the user went to another page is asked there, and nothing is paid until they answer.
 */
export const HubReviews = observer(function HubReviews() {
    const { openReview } = hub.get();
    const { uiMode } = app.get();
    if (!openReview) return null;
    if (openReview.kind === 'one') {
        const { request, resolve } = openReview;
        const { take } = request;
        const no = () => resolve({ approved: false });
        return <FilmingReviewPanel key={openReview.key} request={request} onDecide={resolve} comparison={take && ((excludedUrls) => (
            <PriceCompare options={pricesOfTake(take, excludedUrls)} page="filming" isPro={uiMode === 'pro'} isInside onLeave={no}
                onUse={(option) => { no(); void reviewWithModel(take.shotNumber, option); }} />
        ))} />;
    }
    return <FilmingBatchReviewPanel key={openReview.key} summary={openReview.summary} onDecide={openReview.resolve} variant={openReview.variant} />;
});

/** The page was left: its windows are closed and an open review is a no, so nothing covers the next page. */
export const HubPageLeft = () => {
    useEffect(() => () => {
        reviewGate.cancelAll();
        closeHubWindows();
    }, []);
    return null;
};
