import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { comparePrices, differencesFrom, hostName, isSameModel, modelName, priceHint, priceText, priceTitle, shownResolution, shownUsd, takeText, type PriceComparison, type PriceOption, type PriceOptions } from '../utils/cheaperModels.ts';
import { dismissSuggestion, isSuggestionDismissed, noteDearerChoice, setShowsPriceSuggestions, showsPriceSuggestions, subscribeSuggestions, suggestionsVersion, wasDearerChoice } from '../services/priceSuggestions.ts';
import { openSettingsAt } from '../app/appState.ts';
import { settingsPlaceOfOption } from './settingsPlace.ts';
import { useDialogKeys } from './useDialogKeys';

const save = (amount: number) => `saves ${shownUsd(amount)}`;

type RowsProps = { comparison: PriceComparison; isImage: boolean; onUse: (option: PriceOption) => void; onLeave: () => void };

const Row: React.FC<RowsProps & { option: PriceOption }> = ({ comparison: { current }, option, onUse, onLeave }) => {
  const isOne = isSameModel(current, option);
  const isKeyed = option.access !== 'key';
  const details = [option.credits ? `${option.credits} credits` : '', ...differencesFrom(current, option)].filter(Boolean).join(' · ');
  const settings = () => { onLeave(); openSettingsAt(settingsPlaceOfOption(option)); };
  return (
    <li className={`price-row ${isOne && isKeyed ? 'price-row--same' : ''} ${isKeyed ? '' : 'price-row--no-key'}`} data-testid="price-compare.row" data-model-id={option.id} data-host={option.host}>
      <div className="price-row__what">
        <span className="price-row__name">{modelName(option.label)}</span> <span className="price-row__host">{hostName(option.host)}</span>
        {isOne && <span className="price-row__host">Same model</span>}
        {details && <div className="price-row__details">{details}</div>}
      </div>
      <div className="price-row__price" title={priceTitle(option)}>
        <div>{option.usd === null ? 'Price not in app' : shownUsd(option.usd)}</div>
        {isOne && isKeyed && current.usd !== null && option.usd !== null && differencesFrom(current, option).length === 0 && <div className="price-hint__save">{save(current.usd - option.usd)}</div>}
      </div>
      {option.access === 'ready' ? <button type="button" className="app-button app-secondary price-row__action" aria-label={`Use ${modelName(option.label)} on ${hostName(option.host)}`} onClick={() => onUse(option)}>Use</button>
        : <button type="button" className="price-link price-row__action" aria-label={option.access === 'route' ? `Route via ${hostName(option.host)} in Settings` : `Add a ${hostName(option.host)} API key in Settings`} onClick={settings}>{option.access === 'route' ? `Route via ${hostName(option.host)}…` : 'Add key…'}</button>}
    </li>
  );
};

const SHOWN = 3;
const Bucket: React.FC<RowsProps & { title: string; options: PriceOption[]; most?: number }> = ({ title, options, most = 5, ...rest }) => {
  const [all, setAll] = useState(false);
  if (!options.length) return null;
  return (
    <section>
      <h4 className="price-compare__title">{title}</h4>
      <ul className="price-compare__list">{(all ? options : options.slice(0, most)).map((option) => <Row key={`${option.id} ${option.host}`} option={option} {...rest} />)}</ul>
      {options.length > most && <button type="button" className="price-link" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${options.length}`}</button>}
    </section>
  );
};

/** Every cheaper way to make it: with the keys there are, and apart, with the ones that are not. */
const CompareRows: React.FC<RowsProps> = (props) => {
  const { current, same, similar, lower, needKey, local, unpriced, fits } = props.comparison;
  const none = !same.length && !similar.length && !lower.length;
  const noun = props.isImage ? 'image' : 'take';
  return (
    <div className="price-compare__rows">
      <div className="price-compare__current" title={priceTitle(current)}><span>Now: <strong>{modelName(current.label)}</strong> ({hostName(current.host)})</span><strong>{priceText(current)}</strong></div>
      {current.usd === null
        ? <p className="price-compare__note">{current.partial ? 'Only a part of the current price is known, so nothing is subtracted from it. Known list prices:' : `The current model has no price in the app. Models with a known list price for this ${noun}:`}</p>
        : none && <p className="price-compare__note" data-testid="price-compare.cheapest">{fits === 0 ? `No other model that you have a key for can make this ${noun}.` : `${modelName(current.label)} (${hostName(current.host)}) is the lowest-priced match among your keys.`}</p>}
      <Bucket {...props} title="Same model, other provider" options={same} />
      <Bucket {...props} title="Similar features, different look" options={similar} />
      <Bucket {...props} title="Lower-cost and fast models" options={lower} />
      <Bucket {...props} title="With another API key" options={needKey} most={SHOWN} />
      {unpriced.length > 0 && <p className="price-compare__note">Also fit, with no price in the app: {unpriced.map(({ label }) => modelName(label)).join(', ')}.</p>}
      {local.length > 0 && <p className="price-compare__note">On your computer (no API fee): {local.map(({ label }) => modelName(label)).join(', ')}. Download them in Local AI first.</p>}
    </div>
  );
};

const Foot: React.FC<{ comparison: PriceComparison; onHide: () => void }> = ({ comparison, onHide }) => {
  const { current, same, similar, lower, needKey } = comparison;
  const dates = [current, ...same, ...similar, ...lower, ...needKey].map(({ priceDate }) => priceDate).filter((date): date is string => Boolean(date && /^\d{4}-/.test(date))).sort();
  const [from, to] = [dates[0], dates.at(-1)];
  return (
    <div className="price-compare__foot">
      <span>Provider list prices{from ? ` · updated ${from === to ? from : `between ${from} and ${to}`}` : ''}. The providers bill the final amount.</span>
      {showsPriceSuggestions() && <button type="button" className="price-link" onClick={onHide}>Hide price hints</button>}
    </div>
  );
};

/** Beside the button that opened it, or at the foot of a phone. */
const Popover: React.FC<{ label: string; about: string; anchor: DOMRect; onClose: () => void; children: React.ReactNode }> = ({ label, about, anchor, onClose, children }) => {
  const box = useDialogKeys<HTMLDivElement>(onClose);
  useEffect(() => {
    const onPointer = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) onClose(); };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [box, onClose]);
  const { clientWidth: width, clientHeight: height } = document.documentElement;
  const isPhone = width <= 640;
  const below = height - anchor.bottom - 20;
  const isBelow = below >= 340 || below >= anchor.top;
  const place: React.CSSProperties = isPhone ? {} : {
    left: Math.max(12, Math.min(anchor.left, width - 472)),
    maxHeight: Math.min(height * 0.75, (isBelow ? below : anchor.top - 20)),
    ...(isBelow ? { top: anchor.bottom + 6 } : { bottom: height - anchor.top + 6 }),
  };
  return createPortal(
    <div className="studio-workspace price-compare__layer">
      <div ref={box} role="dialog" aria-modal="true" aria-label={label} className={`price-compare ${isPhone ? 'price-compare--sheet' : ''}`} style={place} data-testid="price-compare">
        <div className="price-compare__head">
          <div><h3>{label}</h3><div className="price-compare__about">{about}</div></div>
          <button type="button" className="price-hint__close" aria-label="Close" onClick={onClose}>×</button>
        </div>
        {children}
      </div>
    </div>, document.body);
};

export type PriceCompareProps = {
  /** Null: nothing to compare (Auto, or a model on this computer). */
  options: PriceOptions | null;
  /** Names what is dismissed here. */
  page: string;
  isPro: boolean;
  isImage?: boolean;
  /** "start frame · sound on": what else the take has. */
  about?: string;
  /** How many are made with one click, and their name ("19 images with this model"). */
  count?: number;
  /** Changes the model; gives the way back. */
  onUse: (option: PriceOption) => (() => void) | void;
  /** In a window that asks before paying: the list opens inside it, and there is no way back to offer. */
  isInside?: boolean;
  /** Before Settings opens over this window. */
  onLeave?: () => void;
  /** Only the button: the bar of a page. */
  isButtonOnly?: boolean;
  /** The price itself opens the list, where there is no room for a button beside it. */
  children?: React.ReactElement | false | '' | null;
};

/** The line under a price that says when the same costs less, and the list behind it (#285). It changes nothing by itself. */
export const PriceCompare: React.FC<PriceCompareProps> = ({ options, page, isPro, isImage = false, about, count = 1, onUse, isInside, onLeave, isButtonOnly, children }) => {
  useSyncExternalStore(subscribeSuggestions, suggestionsVersion);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [switched, setSwitched] = useState<{ id: string; text: string; undo: () => void } | null>(null);
  const before = useRef<PriceOption | null>(null);
  const current = options?.current ?? null;
  const currentId = current?.id;
  useEffect(() => {
    const last = before.current;
    if (last && current && last.id !== current.id && last.usd !== null && current.usd !== null && current.usd > last.usd && !isSameModel(last, current)) noteDearerChoice(page, current.id);
    before.current = current;
    setSwitched((now) => (now && now.id !== currentId ? null : now));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId, current?.usd]);
  const opener = useRef<HTMLButtonElement>(null);
  const isOpenInside = Boolean(anchor && isInside);
  useEffect(() => {
    if (!isOpenInside) return undefined;
    // Escape closes the list, and not the window that it is in.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('[data-testid="backend-question"]')) return;
      event.preventDefault();
      setAnchor(null);
      opener.current?.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpenInside]);
  if (!options || !current || current.host === 'local') return children || null;

  const comparison = comparePrices(current, options.others);
  const shows = showsPriceSuggestions() && !isButtonOnly;
  const hint = shows && !switched ? priceHint(comparison, {
    isPro, least: isImage ? 0.01 : 0.05, count, choseDearer: wasDearerChoice(page, current.id),
    isDismissed: (option) => isSuggestionDismissed(page, current.id, `${option.id} ${option.host}`),
  }) : null;
  const leave = () => { setAnchor(null); onLeave?.(); };
  const use = (option: PriceOption) => {
    setAnchor(null);
    // Chosen here with the prices in sight: no other look is proposed on top of it.
    noteDearerChoice(page, option.id);
    const undo = onUse(option);
    if (undo) setSwitched({ id: option.id, text: `Switched to ${modelName(option.label)} on ${hostName(option.host)} (${[option.usd === null ? priceText(option) : shownUsd(option.usd), option.credits ? `${option.credits} credits` : '', isImage ? 'per image' : option.seconds ? `${option.seconds} s` : ''].filter(Boolean).join(', ')}).`, undo: () => { undo(); setSwitched(null); } });
  };
  const compare = (text: React.ReactNode) => (
    <button ref={opener} type="button" className="price-link" aria-expanded={Boolean(anchor)} aria-haspopup={isInside ? undefined : 'dialog'} data-testid="price-compare.open"
      onClick={(event) => setAnchor(anchor ? null : event.currentTarget.getBoundingClientRect())}>{isOpenInside ? 'Hide comparison' : text}</button>
  );
  const label = `Compare prices for this ${isImage ? 'image' : 'take'}`;
  const facts = [current.seconds === null ? '' : `${Number(current.seconds.toFixed(1))} s`, current.resolution ? shownResolution(current.resolution) : '', about ?? ''].filter(Boolean).join(' · ');
  const rows = <><CompareRows comparison={comparison} isImage={isImage} onUse={use} onLeave={leave} /><Foot comparison={comparison} onHide={() => setShowsPriceSuggestions(false)} /></>;
  const option = hint?.option;
  const size = option && takeText(option);
  const settings = () => { leave(); openSettingsAt(settingsPlaceOfOption(option!)); };
  return (
    <>
      {switched && <div className="price-hint" role="status" aria-live="polite" data-testid="price-hint.switched"><span className="price-hint__text">{switched.text}</span><button type="button" className="price-link" onClick={switched.undo}>Undo</button></div>}
      {hint && option && (
        <div className={`price-hint ${hint.kind === 'same' ? 'price-hint--same' : ''}`} data-testid="price-hint" data-kind={hint.kind}>
          <span className="price-hint__text">
            {hint.kind === 'same' ? <>Same model on <strong>{hostName(option.host)}</strong>: </> : hint.kind === 'key' ? <>Same model on {hostName(option.host)}, which has no key here: </> : <>Lower-cost option: {modelName(option.label)} ({hostName(option.host)}) </>}
            <strong title={priceTitle(option)}>{priceText(option)}</strong>{count > 1 ? ' each' : size ? isImage ? ` at ${size}` : ` for ${size}` : ''}
            {hint.kind === 'same' ? <> — <span className="price-hint__save">{save(hint.saves)}{count > 1 ? ` on ${count} images` : ''}</span>.</> : hint.kind === 'similar' ? ' (different look).' : '.'}
          </span>
          <span className="price-hint__actions">
            {hint.kind === 'same' && (option.access === 'ready'
              ? <button type="button" className="app-button app-secondary text-xs" data-testid="price-hint.use" onClick={() => use(option)}>Use {hostName(option.host)}</button>
              : <button type="button" className="app-button app-secondary text-xs" data-testid="price-hint.route" onClick={settings}>Route via {hostName(option.host)}…</button>)}
            {isPro && compare(hint.kind === 'similar' ? `Compare (${hint.more})` : 'Compare')}
            <button type="button" className="price-hint__close" aria-label="Dismiss price suggestion" data-testid="price-hint.dismiss" onClick={() => dismissSuggestion(page, current.id, `${option.id} ${option.host}`)}>×</button>
          </span>
        </div>
      )}
      {(!hint || !isPro) && compare(children ? <>{children}<span className="sr-only">. Compare prices</span></> : 'Compare prices')}
      {anchor && (isInside
        ? <div className="price-compare price-compare--inside" role="region" data-takes-escape aria-label={label} data-testid="price-compare">{rows}</div>
        : <Popover label={label} about={[facts, 'provider list prices'].filter(Boolean).join(' · ')} anchor={anchor} onClose={() => setAnchor(null)}>{rows}</Popover>)}
    </>
  );
};
