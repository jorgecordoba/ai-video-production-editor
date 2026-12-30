import type { ReferenceItem } from '../../types';
import { observer } from '../../state/observer.ts';
import { priceOfVariant } from '../conceptBatch.ts';
import { NO_PRICE, PriceTag } from './PriceTag.tsx';

/** What another version of this image costs, and what happens to the one there is (#239). */
export const VariantPrice = observer(function VariantPrice({ reference, note = 'The current image stays in History.' }: { reference: ReferenceItem; note?: string }) {
    return (
        <span className="help-pair">
            <PriceTag price={priceOfVariant(reference)} per="image" unknown={NO_PRICE} />
            <span className="pk-hint">{note}</span>
        </span>
    );
});
