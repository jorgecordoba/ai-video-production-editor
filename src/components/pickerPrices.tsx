import React, { useState } from 'react';
import { openSettingsAt } from '../app/appState.ts';
import { comparePrices, hostName, isSameModel, modelName, priceText, priceTitle, type PriceOption, type PriceOptions } from '../utils/cheaperModels.ts';
import { settingsPlaceOf } from './settingsPlace.ts';

/** What the lists of models share about prices (#285). */

/** The price of each model where it runs now. */
export const pricesById = (prices: PriceOptions | null | undefined): Map<string, PriceOption> => {
  const found = new Map<string, PriceOption>();
  for (const option of [...(prices?.current ? [prices.current] : []), ...(prices?.others ?? [])]) if (option.access === 'ready' && !found.has(option.id)) found.set(option.id, option);
  return found;
};
/** Auto first, then the cheapest; the ones with no price after them, and last the ones that cannot make it. */
export const sortedByPrice = <T extends { id: string }>(options: readonly T[], prices: ReadonlyMap<string, PriceOption>): T[] => {
  const rank = ({ id }: T) => (id === 'auto' ? -1 : !prices.has(id) ? Number.MAX_VALUE : prices.get(id)!.usd ?? Number.MAX_SAFE_INTEGER);
  return [...options].sort((a, b) => rank(a) - rank(b));
};

export const PriceSort: React.FC<{ isByPrice: boolean; onChange: (isByPrice: boolean) => void }> = ({ isByPrice, onChange }) => (
  <div className="picker-sort" role="group" aria-label="Sort models by" data-testid="picker-sort">
    <span>Sort:</span>
    {[false, true].map((byPrice) => <button key={String(byPrice)} type="button" aria-pressed={isByPrice === byPrice} onClick={() => onChange(byPrice)}>{byPrice ? 'Price' : 'Provider'}</button>)}
  </div>
);

/** The cheaper ones of providers with no key here: said once, closed, and below everything that works. */
export const CheaperWithKey: React.FC<{ prices: PriceOptions; onLeave: () => void }> = ({ prices, onLeave }) => {
  const [open, setOpen] = useState(false);
  const list = prices.current && prices.current.usd !== null ? comparePrices(prices.current, prices.others).needKey.sort((a, b) => Number(isSameModel(prices.current!, b)) - Number(isSameModel(prices.current!, a)) || a.usd! - b.usd!) : [];
  if (!list.length) return null;
  const cheapest = list.reduce((best, option) => (option.usd! < best.usd! ? option : best));
  return (
    <div className="picker-keys" data-testid="picker-keys">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '▾' : '▸'} {list.length} cheaper option{list.length === 1 ? ' needs' : 's need'} another API key (from {priceText(cheapest)} on {hostName(cheapest.host)})</button>
      {open && <ul>{list.slice(0, 5).map((option) => (
        <li key={`${option.id} ${option.host}`}>
          <span>{modelName(option.label)} · {hostName(option.host)}</span><span title={priceTitle(option)}>{priceText(option)}</span>
          <button type="button" className="price-link" aria-label={`Add a ${hostName(option.host)} API key in Settings`} onClick={() => { onLeave(); openSettingsAt(settingsPlaceOf(option.host)); }}>Add key…</button>
        </li>
      ))}</ul>}
    </div>
  );
};
