import { imagePriceTitle, type ImagePrice } from '../../utils/imagePrices';

/** "$0.03 per angle", always in sight beside what it is the price of. */
export const PriceTag = ({ price, per }: { price: ImagePrice | null; per: string }) => (price?.label
    ? <span className="char-price" title={imagePriceTitle(price)}>{price.label}{price.usd ? ` per ${per}` : ''}</span>
    : null);
