/** What other modules announce, kept as state of the window. Connected once, when this module loads. */
import { setTimelineGestureListener } from '../hooks/timelineGesture.ts';
import { batchTimelineClips } from '../project/session.ts';
import { loadSavedPrices } from '../services/priceUpdateService.ts';
import { pricesVersion, subscribePrices } from '../utils/providerPrices.ts';
import { unsavedDeliveries } from '../utils/runwayTaskJournal.ts';
import { subscribeUsage } from '../utils/usageTracker.ts';
import { recordUsage } from './usage.ts';
import { setCurrentPrices, setUnsavedResults } from './appState.ts';

loadSavedPrices();
setCurrentPrices(pricesVersion());
subscribePrices(() => setCurrentPrices(pricesVersion()));
unsavedDeliveries.subscribe(() => setUnsavedResults(unsavedDeliveries.current()));
subscribeUsage(recordUsage);
// A drag or trim in the timeline is one undo step (see hooks/timelineGesture).
setTimelineGestureListener(batchTimelineClips);
