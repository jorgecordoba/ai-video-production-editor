/**
 * Reads the providers' prices again when the desktop app starts (#73): in the background, without
 * asking, with a status message. What cannot be read keeps its last price and its date.
 */
import { parseSavedPrices, readPrices, type PricePages } from '../utils/livePrices.ts';
import { backend } from '../backend/client.ts';
import { allLivePrices, setLivePrices } from '../utils/providerPrices.ts';

const STORAGE_KEY = 'provider_prices_v1';

export type PriceUpdateStatus = { state: 'updating' | 'done' | 'failed'; message: string };

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

/** The prices of the last start, until the pages are read again. */
export const loadSavedPrices = () => {
  try { setLivePrices(parseSavedPrices(localStorage.getItem(STORAGE_KEY), today())); } catch { /* no storage: the prices written in the app */ }
};

/** The status line when the pages were read. `failed`: pages that did not load. */
export const priceUpdateMessage = (found: number, failed: number, missing: number): PriceUpdateStatus => {
  if (!found) return { state: 'failed', message: 'Could not update the API prices. The last known prices are shown, with their date.' };
  return failed + missing > 0
    ? { state: 'done', message: 'API prices updated. The ones that could not be read keep their last date.' }
    : { state: 'done', message: 'API prices updated.' };
};

let started = false;
/** Once per start of the app; does nothing in the browser version, which cannot read other sites. */
export const updatePricesOnStart = async (onStatus: (status: PriceUpdateStatus) => void) => {
  const fetchPages = backend().prices?.fetchPages;
  if (started || !fetchPages) return;
  started = true;
  onStatus({ state: 'updating', message: 'Updating latest API prices…' });
  try {
    const { pages, failed }: { pages: PricePages; failed: string[] } = await fetchPages();
    const { prices, missing } = readPrices(pages, today());
    if (missing.length || failed.length) console.info(`Prices not read: ${[...failed, ...missing].join(', ')}`);
    if (prices.size) {
      const merged = new Map([...allLivePrices(), ...prices]);
      setLivePrices(merged);
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(merged))); } catch { /* shown now, read again next time */ }
    }
    onStatus(priceUpdateMessage(prices.size, failed.length, missing.length));
  } catch (error) {
    console.warn('Price update failed:', error);
    onStatus(priceUpdateMessage(0, 0, 0));
  }
};
