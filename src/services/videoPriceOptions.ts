/** What the same video take costs on each model that can make it (#285), with the settings that it would really be made with. */
import type { CostRate } from '../types.ts';
import { resolveVideoModelHost, type VideoHostEnv } from '../utils/videoModelHosts.ts';
import { sameModelKey, type PriceAccess, type PriceOption, type PriceOptions } from '../utils/cheaperModels.ts';
import type { KeyedHost, ModelHost } from '../utils/modelHosts.ts';
import { takeFollows, takePrice } from '../utils/takePrice.ts';
import { modelTable } from '../utils/modelTable.ts';
import { geminiOmniDuration, geminiOmniPriceDate, geminiOmniUsdPerSecond, type GeminiOmniResolution } from './geminiOmniVideo.ts';
import { staysOnFal, videoRateOn } from './higgsfieldVideoModels.ts';
import { billsClip, pickVideoDuration, videoModelSpec, type VideoModelSpec } from './videoModels.ts';
import type { VideoSettingsGroup } from './videoModelSpecs.ts';
import { effectiveRunwayResolution, isRunwayVideoModel, RUNWAY_API_MODEL, RUNWAY_ASPECT_RATIOS, RUNWAY_DURATION_OPTIONS, runwayHasAudioToggle, runwayHasDraft, type RunwayVideoModelId } from './runwayVideoOptions.ts';
import { estimateRunwayVideoCost } from './runwayVideoPricing.ts';
import { runwayBilledInputs, runwayInputImageCount, runwayUsesReferences, RUNWAY_VIDEO_SPECS, type RunwayResolution } from './runwayVideoRequest.ts';

/** What the take is made from. A model that would leave some of it out is not an alternative. */
export type VideoTake = {
  hasStart: boolean;
  hasEnd: boolean;
  /** Images to follow, without the frames. */
  references: number;
  /** A voice or track that the picture follows. */
  hasAudio?: boolean;
  /** Clips to hear how somebody speaks (Runway's reference audio). */
  audioClips?: number;
  hasClip?: boolean;
  isBurst?: boolean;
  /** Unset: whatever the model makes from its start frame. */
  aspectRatio?: string;
  seconds: number;
  /** Of the files that can decide the length. Null: nobody could measure it. */
  audioSeconds?: number | null;
  clipSeconds?: number | null;
  /** On the page, and not used by the model of now: one that would use it makes another take. */
  unused?: { start?: boolean; end?: boolean; references?: boolean; audio?: boolean; audioClips?: boolean; clip?: boolean };
  /** The page makes one picture of the references and the start frame, for the models that take that. */
  allowsCollage?: boolean;
};

/** The choices of the page that reach the request. */
export type VideoPriceSettings = {
  /** Undefined: the resolution of its price. */
  resolutionOf: (group: VideoSettingsGroup | undefined) => string | undefined;
  /** Whether a model with a switch makes sound. */
  soundOf: (group: VideoSettingsGroup | undefined) => boolean | undefined;
  omniResolution: GeminiOmniResolution;
  /** Kling O3 follows the clip only with its switch on. */
  followsChosenClip?: boolean;
  runway: { resolution: string; draft: boolean; audio: boolean };
};

/** What the ones with no resolution to choose give, by the name of their tier. */
const MADE_AT: Readonly<Record<string, string>> = modelTable({
  'kling-v3-std-fal': '720p', 'kling-v3-pro-i2v-fal': '1080p', 'kling-v3-pro-t2v-fal': '1080p', 'kling-v3-4k-fal': '4k', 'kling-o3-pro-fal': '1080p', 'kling-v2.5-turbo-pro': '1080p',
  'minimax-h3-reference-fal': '768p', 'hailuo-2.3-fal': '768p', 'magi-2': '1080p',
});
const resolutionOf = (spec: VideoModelSpec, settings: VideoPriceSettings): string | null => {
  const made = settings.resolutionOf(spec.settings) ?? spec.request?.defaultResolution ?? spec.pricedAt ?? MADE_AT[spec.id] ?? (spec.machgen && `${spec.machgen.heights[0]}p`);
  return made ? made.toLowerCase() : null;
};

/** The collage has nine tiles, the start frame among them. */
const COLLAGE_TILES = 9;
const canMake = (spec: VideoModelSpec, take: VideoTake, followsChosenClip = false): boolean => {
  const { unused = {} } = take;
  const followsClip = spec.video === 'when chosen' ? followsChosenClip : Boolean(spec.video);
  const isCollage = Boolean(take.allowsCollage && spec.storyboardCollage);
  if (unused.start && spec.modes.some((mode) => mode !== 't2v')) return false;
  if (unused.end && take.hasStart && spec.end) return false;
  if (unused.references && (spec.references || isCollage)) return false;
  if ((unused.audio && spec.audio) || (unused.clip && followsClip)) return false;
  const mode = take.hasStart ? 'i2v' : take.references > 0 ? 'reference' : 't2v';
  return spec.modes.includes(mode)
    && !(take.hasStart && spec.filmingStart === 'none')
    && !(take.hasStart && take.references > 0 && !(isCollage && take.references < COLLAGE_TILES))
    && (take.hasStart || take.references <= (spec.references ?? 0))
    && (!take.hasEnd || Boolean(spec.end))
    && (take.hasAudio ? Boolean(spec.audio) : spec.audio !== 'required')
    && !take.audioClips
    && (take.hasClip ? followsClip : spec.video !== 'required')
    && (!take.isBurst || Boolean(spec.burst))
    && (!take.aspectRatio || spec.aspectRatios.includes(take.aspectRatio));
};
const canMakeOnRunway = (id: RunwayVideoModelId, take: VideoTake): boolean => {
  const spec = RUNWAY_VIDEO_SPECS[RUNWAY_API_MODEL[id]];
  const frames = Number(take.hasStart) + Number(take.hasEnd);
  const { unused = {} } = take;
  if (unused.start || (unused.end && take.hasStart && spec.endFrame) || (unused.references && spec.maxReferences > 0 && spec.framesWithReferences)) return false;
  if (unused.audioClips && take.references > 0 && spec.referenceAudio) return false;
  return !take.hasAudio && !take.hasClip && !take.isBurst
    && (!take.hasEnd || spec.endFrame)
    && (take.references === 0 || (take.references + (spec.referencesIncludeFrames ? frames : 0) <= spec.maxReferences && (take.hasStart ? spec.framesWithReferences : !spec.referencesNeedStart)))
    && (!take.audioClips || Boolean(spec.referenceAudio && take.references > 0 && take.audioClips <= spec.referenceAudio.maxItems))
    && (!take.aspectRatio || (RUNWAY_ASPECT_RATIOS[id] as readonly string[]).includes(take.aspectRatio));
};

const nearest = (options: readonly number[], wanted: number) => options.reduce((best, option) => (Math.abs(option - wanted) < Math.abs(best - wanted) ? option : best), options[0]);

type Entry = { id: string; label: string };

const runwayOption = ({ id, label }: Entry & { id: RunwayVideoModelId }, take: VideoTake, settings: VideoPriceSettings, resolution: string | null, keep: boolean): Omit<PriceOption, 'host' | 'access'> => {
  const model = RUNWAY_API_MODEL[id];
  const spec = RUNWAY_VIDEO_SPECS[model];
  const imageMode = take.references > 0 ? 'references' as const : 'keyframes' as const;
  // The size of the take on screen when it has that one; else the one chosen for Runway.
  const wanted = keep || !resolution ? settings.runway.resolution : (spec.resolutions as readonly string[]).includes(resolution) ? resolution : settings.runway.resolution;
  let size = effectiveRunwayResolution(id, wanted as RunwayResolution);
  const most = runwayUsesReferences(model, imageMode) && spec.referencesMaxResolution;
  if (most && spec.resolutions.indexOf(size) > spec.resolutions.indexOf(most)) size = most;
  const draft = runwayHasDraft(id) && settings.runway.draft;
  const sound = spec.audio === 'always' || (runwayHasAudioToggle(id) && settings.runway.audio);
  const seconds = nearest(RUNWAY_DURATION_OPTIONS[id].options, take.seconds);
  const images = runwayInputImageCount(model, imageMode, { hasStart: take.hasStart, hasEnd: take.hasEnd, referenceCount: take.references });
  const cost = estimateRunwayVideoCost(model, size, seconds, { draft, imageCount: runwayBilledInputs(model, images, take.audioClips ?? 0), audio: runwayHasAudioToggle(id) ? settings.runway.audio : undefined });
  return {
    id, label, seconds, sound, resolution: draft ? '480p' : size, usd: cost?.providerUsd ?? null, credits: cost?.credits, priceDate: cost?.rate.priceDate,
    ...(keep ? {} : { runway: { resolution: size, imageMode } }),
  };
};

const specOption = (spec: VideoModelSpec, { id, label }: Entry, host: ModelHost, take: VideoTake, settings: VideoPriceSettings, rates: readonly CostRate[]): Omit<PriceOption, 'host' | 'access'> => {
  const named = { id, label, ...(id === spec.id ? {} : { modelId: spec.id }) };
  const wanted = pickVideoDuration(spec, take.seconds);
  if (spec.price && 'byResolution' in spec.price) {
    const seconds = geminiOmniDuration(wanted, take.hasStart && take.hasEnd);
    return { ...named, seconds, sound: true, resolution: settings.omniResolution, usd: geminiOmniUsdPerSecond(settings.omniResolution) * seconds, priceDate: geminiOmniPriceDate(settings.omniResolution) };
  }
  const isSwitched = settings.soundOf(spec.settings);
  const follows = takeFollows(spec, Boolean(take.hasAudio));
  const measured = follows === 'audio' ? take.audioSeconds : take.clipSeconds;
  const seconds = follows ? measured || null : wanted;
  const resolution = resolutionOf(spec, settings);
  const withClip = Boolean(take.hasClip) && billsClip(spec);
  const isSilent = take.isBurst || (isSwitched === false && ['kling-o3', 'kling-v3', 'pixverse'].includes(spec.settings ?? ''));
  const row = videoRateOn(spec, host, { seconds: seconds ?? undefined, silent: isSilent, withClip });
  const rate = row && rates.find((entry) => entry.id === row.id);
  const price = rate && rate.unitLabel === 'second' && rate.unitCost > 0
    ? takePrice({ spec, usdPerSecond: rate.unitCost, seconds, follows, resolution: settings.resolutionOf(spec.settings), images: take.references + Number(take.hasStart) + Number(take.hasEnd), clipSeconds: withClip ? take.clipSeconds ?? null : undefined })
    : null;
  return {
    ...named, seconds, resolution, sound: take.isBurst ? false : isSwitched ?? (spec.nativeAudio ? true : spec.request?.audioField ? true : null),
    usd: price?.usd ?? null, ...(price && price.usd === null ? { partial: price.text } : {}), priceDate: rate?.priceDate,
  };
};

/** The other provider of a model that two of them have. */
const otherHost = (spec: VideoModelSpec, host: ModelHost): KeyedHost | null => {
  if (spec.host === 'fal or byteplus') return host === 'byteplus' ? 'fal' : 'byteplus';
  return spec.host === 'fal' && spec.request?.higgsfield ? (host === 'higgsfield' ? 'fal' : 'higgsfield') : null;
};

/**
 * The take on screen with its model, and every other way to make the same one. No current one with Auto.
 * `entries`: the models of the page, by the names that it gives them. `rates`: list prices only, never those of a project.
 */
export const videoPriceOptions = (currentId: string, entries: readonly Entry[], take: VideoTake, settings: VideoPriceSettings, env: VideoHostEnv, rates: readonly CostRate[]): PriceOptions => {
  const chosen = currentId === 'auto' ? undefined : entries.find(({ id }) => id === currentId);
  const isOff = (host: ModelHost) => Boolean(env.toggles?.offHosts.includes(host));
  const optionOf = (entry: Entry, host: ModelHost, resolution: string | null, keep: boolean) => {
    if (isRunwayVideoModel(entry.id)) return runwayOption(entry as Entry & { id: RunwayVideoModelId }, take, settings, resolution, keep);
    const spec = videoModelSpec(entry.id);
    return spec ? specOption(spec, entry, host, take, settings, rates) : null;
  };
  const followed = { withClip: take.hasClip, withAudio: take.hasAudio || Boolean(take.audioClips) };
  /** Where a model films this take: Seedance 2.5 with something to follow stays on fal. */
  const hostOf = (id: string) => {
    const found = resolveVideoModelHost(id, env);
    if (found.host !== 'byteplus' || !staysOnFal(followed)) return found;
    return resolveVideoModelHost(id, { ...env, byteDanceOnBytePlus: () => false });
  };
  const here = hostOf(currentId);
  const own = chosen && optionOf(chosen, here.host, null, true);
  const current: PriceOption | null = own ? { ...own, host: here.host, access: here.available ? 'ready' : 'key' } : null;
  const currentKey = current && sameModelKey(current.modelId ?? current.id);
  const others: PriceOption[] = [];
  for (const entry of entries) {
    if (entry.id === 'auto') continue;
    const spec = videoModelSpec(entry.id);
    if (!(isRunwayVideoModel(entry.id) ? canMakeOnRunway(entry.id, take) : spec && canMake(spec, take, settings.followsChosenClip))) continue;
    const { host, available, blockedBy } = hostOf(entry.id);
    if (blockedBy === 'off' || blockedBy === 'removed') continue;
    const add = (at: ModelHost, access: PriceAccess) => {
      const option = optionOf(entry, at, current?.resolution ?? null, false);
      if (option) others.push({ ...option, host: at, access });
    };
    // A model that only another setting lets run (Veo, through Replicate).
    const access: PriceAccess = available ? 'ready' : blockedBy === 'route' && host !== 'studio' && host !== 'local' && env.hasKey(host) ? 'route' : 'key';
    if (entry.id !== currentId) add(host, access);
    // The same model at its other provider. Only for this one: the setting moves every model of the two.
    const other = spec && sameModelKey(spec.id) === currentKey && otherHost(spec, host);
    if (other === 'byteplus' && staysOnFal(followed)) continue;
    if (other && !isOff(other) && (entry.id === currentId || other !== current?.host)) add(other, env.hasKey(other) ? 'route' : 'key');
  }
  return { current, others };
};
