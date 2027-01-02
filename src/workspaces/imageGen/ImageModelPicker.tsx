import React, { useEffect, useMemo, useRef, useState } from 'react';
import { groupImageModels, matchesImageModelQuery, type ImageModelOptionLike } from './imageGenModelUtils.ts';
import { BLOCKED_MARKS, type GroupedModels, type ModelHost } from '../../utils/modelHosts';
import { useModelTogglesVersion } from '../../components/useModelTogglesVersion';
import { CheaperWithKey, PriceSort, pricesById, sortedByPrice } from '../../components/pickerPrices';
import { priceText, priceTitle as optionTitle, type PriceOptions } from '../../utils/cheaperModels.ts';

export type ImageModelPickerOption = ImageModelOptionLike & { icon?: string };

type Props<T extends ImageModelPickerOption> = {
  options: T[];
  value: string;
  onChange: (id: T['id']) => void;
  referenceLimits: Record<string, number | undefined>;
  /** Number of reference images currently attached; models that ignore them get flagged. */
  referenceCount: number;
  /** Short price hint per model, e.g. "~$0.04" or "local". */
  priceHint?: (id: string) => string | null;
  /** Hover text of the price: whose it is and the day it was read. */
  priceTitle?: (id: string) => string | undefined;
  /** What this image costs with each model that can make it: shown instead of `priceHint`, and to sort by (#285). */
  prices?: PriceOptions | null;
  /**
   * Groups by the provider that runs each model and hides providers that cannot run (no key), like
   * the shared ModelPicker. Without it, models are grouped by family and all are listed.
   */
  hostGroup?: (options: readonly T[], selectedId: string) => GroupedModels<T>;
};

const ModelIcon: React.FC<{ option: ImageModelPickerOption; size: 'sm' | 'md' }> = ({ option, size }) => {
  const cls = size === 'sm' ? 'w-5 h-5 rounded' : 'w-8 h-8 rounded-md';
  return option.icon ? (
    <img src={option.icon} className={`${cls} object-contain bg-black/40 flex-shrink-0`} alt="" />
  ) : (
    <div className={`${cls} bg-gray-800 border border-gray-700 flex items-center justify-center flex-shrink-0`}>
      <span className="text-[10px] uppercase font-bold text-gray-400">{option.provider[0]}</span>
    </div>
  );
};

/** Searchable, grouped model picker for the Images page. */
export function ImageModelPicker<T extends ImageModelPickerOption>({ options, value, onChange, referenceLimits, referenceCount, priceHint, priceTitle, prices, hostGroup }: Props<T>) {
  const [open, setOpen] = useState(false);
  useModelTogglesVersion(); // re-render when Settings → Models changes
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const [byPrice, setByPrice] = useState(false);
  const [hostFilter, setHostFilter] = useState<ModelHost | 'all'>('all');
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const selected = options.find((option) => option.id === value);

  // Not memoised for hostGroup: keys live in localStorage, so every render sees Settings changes.
  const byHost = hostGroup ? hostGroup(options, value) : null;
  const activeHost = byHost && hostFilter !== 'all' && byHost.groups.some((group) => group.host === hostFilter) ? hostFilter : 'all';
  const familyGroups = useMemo(() => groupImageModels(options, query), [options, query]);
  const priceOf = pricesById(prices);
  const groupsByHost = byHost
    ? byHost.groups
      .filter((group) => activeHost === 'all' || group.host === activeHost)
      .map((group) => ({ id: group.host, label: group.label, models: group.options.filter((option) => matchesImageModelQuery(option, query)) }))
      .filter((group) => group.models.length > 0)
    : familyGroups;
  const isAuto = ({ id }: T) => id === 'auto';
  const sorted = sortedByPrice(groupsByHost.flatMap((group) => group.models), priceOf);
  const groups = prices && byPrice
    ? [{ id: 'auto', label: 'Auto', models: sorted.filter(isAuto) }, { id: 'price', label: 'Lowest price first', models: sorted.filter((option) => !isAuto(option)) }].filter(({ models }) => models.length)
    : groupsByHost;
  const hiddenCount = byHost ? byHost.hidden.reduce((sum, entry) => sum + entry.count, 0) : 0;
  const flat = groups.flatMap((group) => group.models);

  useEffect(() => {
    if (!open) return;
    setHighlight(Math.max(0, flat.findIndex((option) => option.id === value)));
    const handle = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', handle);
    requestAnimationFrame(() => searchRef.current?.focus());
    return () => document.removeEventListener('pointerdown', handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => { setHighlight(0); }, [query, activeHost, byPrice]);

  const choose = (option: T) => {
    onChange(option.id);
    setOpen(false);
    setQuery('');
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); setHighlight((h) => Math.min(flat.length - 1, h + 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setHighlight((h) => Math.max(0, h - 1)); }
    else if (event.key === 'Enter') { event.preventDefault(); if (flat[highlight]) choose(flat[highlight]); }
    else if (event.key === 'Escape') { event.preventDefault(); setOpen(false); }
  };

  const referenceBadge = (id: string) => {
    const limit = referenceLimits[id] ?? 0;
    if (limit <= 0) {
      return (
        <span className={`text-[9px] px-1.5 py-0.5 rounded-full border ${referenceCount > 0 ? 'border-amber-400/40 text-amber-300' : 'border-white/10 text-gray-500'}`}>
          text only
        </span>
      );
    }
    return <span className="text-[9px] px-1.5 py-0.5 rounded-full border border-emerald-400/30 text-emerald-300">refs ≤{limit}</span>;
  };

  return (
    <div ref={rootRef} className="relative" data-automation-id="image-gen.model-picker">
      <button
        type="button"
        className="app-input w-full flex items-center justify-between gap-3 text-left hover:border-indigo-500/50"
        onClick={() => setOpen((prev) => !prev)}
        data-automation-id="image-gen.model-picker.toggle"
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="flex items-center gap-3 min-w-0">
          {selected && <ModelIcon option={selected} size="sm" />}
          <span className="text-gray-100 text-sm font-medium truncate">{selected?.label ?? value}</span>
          {selected && <span className="text-[10px] text-gray-500 truncate">{selected.provider}</span>}
          {byHost?.selectedUnavailable && <span className="text-[10px] font-bold text-amber-300 whitespace-nowrap" title={byHost.selectedUnavailable.reason}>{BLOCKED_MARKS[byHost.selectedUnavailable.blockedBy]}</span>}
        </span>
        <span className="flex items-center gap-2 flex-shrink-0">
          {referenceBadge(value)}
          <span className="text-gray-500 text-xs">▼</span>
        </span>
      </button>
      {open && (
        <div
          className="absolute top-full left-0 right-0 mt-2 z-30 app-menu border border-indigo-500/20 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[min(70vh,560px)]"
          // Escape also works from the filter chips, not only from the search box.
          onKeyDown={(event) => { if (event.key === 'Escape' && event.target !== searchRef.current) { event.preventDefault(); setOpen(false); } }}
        >
          <div className="p-2 border-b border-white/5">
            <input
              ref={searchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onKeyDown}
              placeholder={`Search ${byHost ? byHost.groups.reduce((sum, group) => sum + group.options.length, 0) : options.length} models… (e.g. "seedream edit", "flux", "local")`}
              className="app-input w-full"
              data-automation-id="image-gen.model-picker.search"
            />
          </div>
          {byHost && byHost.groups.length > 1 && (
            <div className="flex flex-wrap gap-1 px-2 pb-2 border-b border-white/5" data-automation-id="image-gen.model-picker.filters">
              {[{ host: 'all' as const, label: 'All' }, ...byHost.groups.map((group) => ({ host: group.host, label: `${group.label} (${group.options.length})` }))].map((chip) => (
                <button
                  key={chip.host}
                  type="button"
                  data-host={chip.host}
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${activeHost === chip.host ? 'bg-indigo-600/40 border-indigo-400/60 text-indigo-100' : 'border-white/10 text-gray-400 hover:text-gray-200'}`}
                  aria-pressed={activeHost === chip.host}
                  onClick={() => { setHostFilter(chip.host); searchRef.current?.focus(); }}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          )}
          {prices && <PriceSort isByPrice={byPrice} onChange={setByPrice} />}
          <div className="min-h-[9rem] max-h-[420px] overflow-y-auto" role="listbox">
            {byHost?.selectedUnavailable && (
              <div data-host="selected">
                <div className="px-3 pt-3 pb-1 text-[10px] uppercase tracking-[0.18em] text-amber-300">Selected, cannot run</div>
                <div className="px-3 py-2 flex items-start gap-3 text-gray-300" aria-selected="true" role="option">
                  <ModelIcon option={byHost.selectedUnavailable.option} size="md" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium">{byHost.selectedUnavailable.option.label}</div>
                    <div className="text-[11px] text-amber-300">{byHost.selectedUnavailable.reason}</div>
                  </div>
                </div>
              </div>
            )}
            {groups.length === 0 && <div className="p-4 text-sm text-gray-500">{query.trim() ? <>No model matches “{query}”.</> : 'No model can run: add an API key in Settings → API keys or turn one on in Settings → Models.'}</div>}
            {groups.map((group) => (
              <div key={group.id} data-host={group.id}>
                <div className="px-3 pt-3 pb-1 text-[10px] uppercase tracking-[0.18em] text-gray-500">{group.label}</div>
                {group.models.map((option) => {
                  const index = flat.indexOf(option);
                  const isSelected = option.id === value;
                  const here = priceOf.get(option.id);
                  const price = here && here.host !== 'local' && here.usd !== null ? priceText(here) : byPrice && isAuto(option) ? 'price varies' : priceHint?.(option.id);
                  return (
                    <div
                      key={option.id}
                      role="option"
                      aria-selected={isSelected}
                      className={`px-3 py-2 cursor-pointer flex items-start gap-3 transition-colors ${index === highlight ? 'bg-indigo-500/12' : ''} ${isSelected ? 'text-indigo-200' : 'text-gray-200'}`}
                      onMouseEnter={() => setHighlight(index)}
                      onClick={() => choose(option)}
                      data-automation-id={`image-gen.model-picker.option.${option.id}`}
                    >
                      <ModelIcon option={option} size="md" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium">{option.label}</span>
                          {referenceBadge(option.id)}
                          {price && <span className="text-[10px] text-gray-500" title={here && here.usd ? optionTitle(here) : priceTitle?.(option.id)}>{price}</span>}
                          {isSelected && <span className="text-[10px] text-indigo-300">✓</span>}
                        </div>
                        {option.goodFor && <div className="text-[11px] text-gray-400 leading-snug line-clamp-2">{option.goodFor}</div>}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          {prices && <CheaperWithKey prices={prices} onLeave={() => setOpen(false)} />}
          {byHost && (hiddenCount > 0 || byHost.routeReasons.length > 0 || byHost.turnedOff > 0) && (
            <div className="px-3 py-2 text-[10px] text-gray-500 border-t border-white/5 space-y-0.5" data-automation-id="image-gen.model-picker.hidden">
              {hiddenCount > 0 && <div>{hiddenCount} model{hiddenCount === 1 ? '' : 's'} hidden: no API key for {byHost.hidden.map((entry) => entry.label).join(', ')}. Add keys in Settings → API keys.</div>}
              {byHost.routeReasons.map((reason) => <div key={reason}>Hidden: {reason}.</div>)}
              {byHost.turnedOff > 0 && <div>{byHost.turnedOff} model{byHost.turnedOff === 1 ? '' : 's'} turned off in Settings → Models.</div>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
