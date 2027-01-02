/** Questions about the video models of `videoModelSpecs.ts`. Pure: no storage, no browser imports. */
import { runwayPromptProblem } from './runwayVideoRequest.ts';
import { isRunwayVideoModel, RUNWAY_API_MODEL } from './runwayVideoOptions.ts';
import { VIDEO_MODEL_SPECS, type TakePrices, type VideoModelSpec, type VideoRequestSchema } from './videoModelSpecs.ts';

export type { VideoModelSpec, VideoRequestSchema } from './videoModelSpecs.ts';
type Spec = (typeof VIDEO_MODEL_SPECS)[number];
type PageIdOf<T> = T extends { only: 'filming' } ? never : T extends { pageId: infer Id extends string } ? Id : T extends { id: infer Id extends string } ? Id : never;
export type SpecVideoModelId = Spec['id'];
export type FilmingSpecModelId = Exclude<Spec, { only: 'video' }>['id'];
export type VideoPageSpecModelId = PageIdOf<Spec>;
/** Models with a body of their own: each needs its function in `videoGenerationDispatch.ts`. */
export type OwnRequestModelId = Exclude<Spec, { request: object } | { host: 'machgen' | 'local' | 'veo' }>['id'];
export type MachgenVideoModelId = Extract<Spec, { machgen: object }>['machgen']['model'];

export const VIDEO_MODELS: readonly VideoModelSpec[] = VIDEO_MODEL_SPECS;
export const videoPageId = (spec: VideoModelSpec): string => spec.pageId ?? spec.id;
export const FILMING_SPECS = VIDEO_MODELS.filter((spec) => spec.only !== 'video');
export const VIDEO_PAGE_SPECS = VIDEO_MODELS.filter((spec) => spec.only !== 'filming');

const byName = new Map(VIDEO_MODELS.flatMap((spec) => [[spec.id, spec], [videoPageId(spec), spec]] as const));
/** By the name of either page. Undefined: Auto, a Runway model or an unknown name. */
export const videoModelSpec = (id: string | null | undefined): VideoModelSpec | undefined => (id ? byName.get(id) : undefined);

const PROVIDERS: Record<VideoModelSpec['host'], string> = {
  fal: 'FAL', 'fal or byteplus': 'FAL', higgsfield: 'Higgsfield', replicate: 'Replicate', veo: 'Google', gemini: 'Google', xai: 'xAI', machgen: 'MachGen', 'sandai or wavespeed': 'Sand AI', local: 'Local',
};
export const videoModelProvider = (spec: VideoModelSpec): string => PROVIDERS[spec.host];

export const needsStartFrame = (spec: VideoModelSpec): boolean => spec.modes.every((mode) => mode === 'i2v');
export const videoLength = (spec: VideoModelSpec) => ({ supported: !spec.fixedLength, options: [...spec.durations], fallback: spec.defaultDuration });

const RATE_PROVIDERS = { fal: 'fal', 'fal or byteplus': 'fal', higgsfield: null, replicate: 'replicate', veo: 'gemini', gemini: 'gemini', xai: 'xai', machgen: 'machgen', 'sandai or wavespeed': 'sandai', local: null } as const;
/** What decides the price per second of a take. */
export type Take = { seconds?: number; /** Without sound. */ silent?: boolean; /** With a clip to follow. */ withClip?: boolean; /** With sound to follow. */ withAudio?: boolean };

/** The rows of a price: its own, and one more for each kind of take with another price per second. */
const rowsOf = <R extends { id: string; model: string; label: string; unitCost: number }>(row: R, price: TakePrices): R[] => {
  const other = (suffix: string, what: string, unitCost: number): R => ({ ...row, id: `${row.id}${suffix}`, model: `${row.model}${what}`, label: `${row.label}${what}`, unitCost });
  return [
    row,
    ...(price.silent ? [other('-silent', ' (no sound)', price.silent)] : []),
    ...(price.longer ? [other('-long', ` (${price.longer.seconds} s)`, price.longer.usdPerSecond)] : []),
    ...(price.withClip ? [other('-clip', ' (with a clip)', price.withClip)] : []),
  ];
};
const suffixOf = (price: TakePrices | undefined, { seconds = 0, silent, withClip }: Take) =>
  (withClip && price?.withClip ? '-clip' : silent && price?.silent ? '-silent' : price?.longer && seconds >= price.longer.seconds ? '-long' : '');

/** The prices of a model on its own host: one for each address. */
const ownPrices = (spec: VideoModelSpec) => {
  const provider = RATE_PROVIDERS[spec.host];
  if (!provider || !spec.price || 'byResolution' in spec.price) return [];
  const entry = (rate: TakePrices & { rateId: string; model: string; label: string; provider?: string }) => ({
    price: rate as TakePrices,
    row: { id: rate.rateId, provider: (rate.provider ?? provider) as Exclude<typeof provider, null> | 'byteplus' | 'wavespeed', model: rate.model, kind: 'video' as const, unitCost: rate.usdPerSecond, unitLabel: 'second' as const, label: rate.label },
  });
  const { price } = spec;
  if ('rateId' in price) return [price, ...(price.others ?? [])].map(entry);
  const paths = [...new Set([spec.request?.paths?.text, spec.request?.paths?.image].filter((path): path is string => Boolean(path)))];
  const ends = paths.map((path) => path.split('/').pop());
  // Two endpoints can end alike (…/text-to-video/pro and …/image-to-video/pro).
  return paths.map((path, index) => entry({ ...price, rateId: `${provider}-catalog-${spec.id}-${ends[index]}${ends.indexOf(ends[index]) < index ? '-image' : ''}`, model: path, label: spec.label }));
};

/** A name for a model in Usage & Cost: its address there without the part that says what it starts from. */
const higgsfieldName = (path: string) => path.replace(/\/(?:text|image)-to-video/, '');
const higgsfieldRows = (spec: VideoModelSpec) => {
  const { text, image, price } = spec.request?.higgsfield ?? {};
  const path = image ?? text;
  if (!path || !price) return [];
  return rowsOf({ id: `higgsfield-${spec.id}`, provider: 'higgsfield' as const, model: higgsfieldName(path), kind: 'video' as const, unitCost: price.usdPerSecond, unitLabel: 'second' as const, label: `${spec.label.replace(/ \((?:FAL|Higgsfield)\)$/, '')} on Higgsfield` }, price);
};

/** The rows of Usage & Cost of a model. */
export const videoModelRates = (spec: VideoModelSpec) => [...ownPrices(spec).flatMap(({ row, price }) => rowsOf(row, price)), ...higgsfieldRows(spec)];

/** The one that bills this take. Undefined: its price there is not known, and the one of another provider is not its price. */
export const higgsfieldRate = (spec: VideoModelSpec, take: Take = {}) =>
  higgsfieldRows(spec).find(({ id }) => id === `higgsfield-${spec.id}${suffixOf(spec.request?.higgsfield?.price, take)}`);
/** What Usage & Cost writes down for a job there, by the address it was sent to. */
export const higgsfieldUsageModel = (path: string, take: Take = {}): string => {
  const spec = VIDEO_MODELS.find(({ request }) => request?.higgsfield && [request.higgsfield.text, request.higgsfield.image].includes(path));
  return (spec && higgsfieldRate(spec, take)?.model) ?? path;
};

/** Its price counts the seconds of the clip it follows too. */
export const billsClip = (spec: VideoModelSpec | undefined): boolean => Boolean(spec?.price && 'withClip' in spec.price && spec.price.withClip);

const takeRow = ({ row, price }: ReturnType<typeof ownPrices>[number], take: Take) => rowsOf(row, price).find(({ id }) => id === `${row.id}${suffixOf(price, take)}`)!;
/** The row an estimate uses: the one from a start frame when there are two. */
export const videoModelRate = (spec: VideoModelSpec, take: Take = {}) => {
  const prices = ownPrices(spec);
  const own = prices.find(({ row }) => row.model === spec.request?.paths?.image) ?? prices[0];
  return own && takeRow(own, take);
};
/** The same for a job on the own host of a model. */
export const videoUsageModel = (path: string, take: Take = {}): string => {
  for (const spec of VIDEO_MODELS) {
    const own = ownPrices(spec).find(({ row }) => row.model === path);
    if (own) return takeRow(own, take).model;
  }
  return path;
};

/** Any project ratio as one the model makes. */
export const pickVideoAspect = (spec: VideoModelSpec, requested: string | undefined): string => {
  const { aspectRatios } = spec;
  const wanted = (requested || '16:9').replace(/\s/g, '');
  const first = (...ratios: string[]) => ratios.find((ratio) => aspectRatios.includes(ratio)) ?? aspectRatios[0];
  if (/^(9:16|3:4|2:3|4:5)$/.test(wanted)) return first(wanted, '9:16', '3:4');
  return wanted === '1:1' ? first('1:1') : first(wanted, '16:9');
};

/** Why this model does not take a text of this length, or null. Nothing is shortened by the app: the end of the text may be what matters. */
export const promptLengthProblem = (model: string, prompt: string): string | null => {
  if (isRunwayVideoModel(model)) { const problem = runwayPromptProblem(RUNWAY_API_MODEL[model], prompt); return problem && `${problem} Shorten it to continue.`; }
  const spec = videoModelSpec(model);
  const limit = spec?.promptBytes ?? spec?.promptLimit;
  if (!spec || !limit) return null;
  const length = spec.promptBytes ? new TextEncoder().encode(prompt).length : prompt.length;
  if (length <= limit) return null;
  const count = (value: number) => value.toLocaleString('en-US');
  const name = spec.label.replace(/ \(FAL\)$/, '');
  return spec.promptBytes
    ? `${name} allows up to ${count(limit)} characters in plain English (accented or non-Latin letters count as more); this prompt is ${count(length - limit)} over the limit. Shorten it to continue.`
    : `${name} allows up to ${count(limit)} characters; this prompt has ${count(length)} (${count(length - limit)} over). Shorten it to continue.`;
};

export const pickVideoDuration = (spec: VideoModelSpec, requested: number | undefined): number => {
  if (!requested || !Number.isFinite(requested)) return spec.defaultDuration;
  return spec.durations.reduce((best, option) => (Math.abs(option - requested) < Math.abs(best - requested) ? option : best), spec.durations[0]);
};

export type SchemaVideoOptions = { imageUrl?: string; endImageUrl?: string; duration?: number; aspectRatio?: string; resolution?: string; audio?: boolean; negativePrompt?: string };

/** The body of a model with a `request`. `fields`: the names another provider gives to the same inputs. */
export const buildSchemaVideoInput = (spec: VideoModelSpec, prompt: string, options: SchemaVideoOptions, fields: Partial<VideoRequestSchema> = {}) => {
  if (!spec.request) throw new Error(`${spec.label} has no request described. Nothing was sent.`);
  const request = { ...spec.request, ...fields };
  const { imageUrl, endImageUrl, audio, negativePrompt } = options;
  const duration = pickVideoDuration(spec, options.duration);
  const input: Record<string, unknown> = { prompt, ...request.extra };
  if (imageUrl) input[request.imageField] = imageUrl;
  if (imageUrl && request.endField && endImageUrl) input[request.endField] = endImageUrl;
  if (!request.noAspect && (!request.aspectOnlyForText || !imageUrl)) input.aspect_ratio = pickVideoAspect(spec, options.aspectRatio);
  if (request.resolutions) input.resolution = options.resolution && request.resolutions.includes(options.resolution) ? options.resolution : request.defaultResolution || request.resolutions[0];
  if (!spec.fixedLength) input.duration = request.durationAsString ? String(duration) : duration;
  if (request.audioField) input[request.audioField.name] = request.audioField.kind === 'onoff' ? (audio === false ? 'off' : 'on') : audio !== false;
  if (request.negativePrompt && negativePrompt) input.negative_prompt = negativePrompt;
  return { input, duration };
};

/** The endpoint for a take with or without a start frame. */
export const schemaVideoPath = (spec: VideoModelSpec, paths: { text?: string; image?: string } | undefined, hasStart: boolean): string => {
  const path = hasStart ? paths?.image : paths?.text;
  if (!path) throw new Error(`${spec.label} ${hasStart ? 'does not film from a start frame' : 'requires a start frame'}. Nothing was sent.`);
  return path;
};
