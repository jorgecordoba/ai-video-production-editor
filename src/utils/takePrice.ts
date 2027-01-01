/** The price of one video take in words, when the chosen length or the model's list price is not the whole truth (#267). */
import type { VideoModelSpec } from '../services/videoModelSpecs.ts';

const HEIGHTS: Readonly<Record<string, number>> = { '360p': 360, '480p': 480, '720p': 720, '1080p': 1080, '2k': 1440, '4k': 2160 };

/** "4K", as in the rest of the app. */
export const resolutionName = (resolution: string | undefined): string => (resolution ?? '').replace(/k$/, 'K');
/** The amount without its reasons, for a button: those are beside it. */
export const shortPrice = (text: string): string => (text.length > 40 ? text.split(' (')[0] : text);

/** What decides how long the take is, in place of the chosen length; null: the chosen length does. */
export const takeFollows = (spec: VideoModelSpec | undefined, hasAudio: boolean): 'audio' | 'video' | null => {
  if (!spec?.lastsAs) return null;
  return spec.lastsAs === 'video' || spec.audio === 'required' || hasAudio ? spec.lastsAs : null;
};

export type TakePrice = {
  /** Null when only a part of it is known: a sum with it would look like the whole price. */
  usd: number | null;
  text: string;
};

/** Above the resolution of the list price. One that is not in the list can cost more too. */
export const costsMore = (spec: VideoModelSpec | undefined, resolution: string | undefined) =>
  Boolean(resolution && spec?.pricedAt && !(HEIGHTS[resolution] <= HEIGHTS[spec.pricedAt]));

/** `seconds`: null when the length is that of a file nobody could measure. `usdPerSecond`: the list price. */
export const takePrice = ({ spec, usdPerSecond, seconds, follows, resolution, images = 0, clipSeconds }: { spec: VideoModelSpec | undefined; usdPerSecond: number; seconds: number | null; follows: 'audio' | 'video' | null; resolution?: string; /** The references it sends. */ images?: number; /** Of the clip it follows, when its seconds are billed as well (`usdPerSecond` is then that price). Null: not known. */ clipSeconds?: number | null }): TakePrice => {
  const what = follows === 'audio' ? 'its audio' : 'its reference video';
  const isAbove = costsMore(spec, resolution);
  const dearer = isAbove ? `; ${spec!.pricedAt} price, ${resolutionName(resolution)} costs more` : '';
  if (seconds === null) return { usd: null, text: `${isAbove ? 'more than ' : ''}US$ ${usdPerSecond} per second (as long as ${what}, whose length is not known${dearer})` };
  const extraImages = Math.max(0, images - (spec?.imagesIncluded ?? images));
  const billed = (spec?.wholeSeconds ? Math.ceil(seconds - 1e-6) : seconds) + (clipSeconds ?? 0);
  const usd = Math.round((usdPerSecond * billed + (spec?.usdPerTake ?? 0) + extraImages * (spec?.usdPerExtraImage ?? 0)) * 1e5) / 1e5; // 0.473 × 5 is 2.3649999…, and the Video page says 2.37
  const clip = clipSeconds === undefined ? '' : clipSeconds === null ? ', not counting its reference video, which is billed per second too' : ` + ${Number(clipSeconds.toFixed(1))} s of reference video`;
  const length = `${Number(seconds.toFixed(1))} s${follows ? `, as long as ${what}` : ''}${clip}${extraImages ? `, ${images} images counting frames: ${spec!.imagesIncluded} included, US$ ${spec!.usdPerExtraImage ?? 0} per extra image` : ''}`;
  return isAbove || clipSeconds === null ? { usd: null, text: `more than US$ ${usd.toFixed(2)} (${length}${dearer})` } : { usd, text: `about US$ ${usd.toFixed(2)} (${length}, list price)` };
};
