import { useSyncExternalStore } from 'react';
import { pricesVersion, subscribePrices } from '../utils/providerPrices';

/** Renders the component again when the provider prices change (#73). */
export const usePricesVersion = () => useSyncExternalStore(subscribePrices, pricesVersion);
