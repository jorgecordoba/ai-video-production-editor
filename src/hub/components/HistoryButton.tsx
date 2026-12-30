import type { ReferenceItem } from '../../types';
import { setActiveHistoryId } from '../state.ts';
import { buildVersionList } from '../versions.ts';

/** Over the main image, when there were others: opens the window where they are seen and brought back. */
export const HistoryButton = ({ reference }: { reference: ReferenceItem }) => {
    const versions = buildVersionList(reference.imageVersions, reference.imageUrl);
    if (versions.length < 2) return null;
    return (
        <button type="button" className="ref-card__history" onClick={() => setActiveHistoryId(reference.id)} title="See the earlier images">
            v{Math.max(0, versions.indexOf(reference.imageUrl ?? '')) + 1} of {versions.length}
        </button>
    );
};
