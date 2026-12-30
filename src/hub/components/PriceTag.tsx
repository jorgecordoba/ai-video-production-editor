import { imagePriceTitle, type ImagePrice } from '../../utils/imagePrices';

/** "$0.03 per angle", always in sight beside what it is the price of. `unknown`: what is said without one. */
export const PriceTag = ({ price, per, unknown }: { price: ImagePrice | null; per: string; unknown?: string }) => (price?.label
    ? <span className="char-price" title={imagePriceTitle(price)}>{price.label}{price.usd ? ` per ${per}` : ''}</span>
    : unknown ? <span className="char-price">{unknown}</span> : null);

export const NO_PRICE = '1 paid image, price not known';
