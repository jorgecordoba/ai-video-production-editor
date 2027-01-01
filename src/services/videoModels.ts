/** Questions about the video models of `videoModelSpecs.ts`. Pure: no storage, no browser imports. */
import { VIDEO_MODEL_SPECS, type VideoModelSpec, type VideoRequestSchema } from './videoModelSpecs.ts';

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
/** The rows of Usage & Cost of a model. */
export const videoModelRates = (spec: VideoModelSpec) => [...ownRates(spec), ...higgsfieldRows(spec)];
const ownRates = (spec: VideoModelSpec) => {
  const provider = RATE_PROVIDERS[spec.host];
  if (!provider || !spec.price || 'byResolution' in spec.price) return [];
  const row = (rate: { rateId: string; model: string; usdPerSecond: number; label: string; provider?: string }) =>
    ({ id: rate.rateId, provider: (rate.provider ?? provider) as Exclude<typeof provider, null> | 'byteplus' | 'wavespeed', model: rate.model, kind: 'video' as const, unitCost: rate.usdPerSecond, unitLabel: 'second' as const, label: rate.label });
  const { price } = spec;
  if ('rateId' in price) return [price, ...(price.others ?? [])].map(row);
  const paths = [...new Set([spec.request?.paths?.text, spec.request?.paths?.image].filter((path): path is string => Boolean(path)))];
  const ends = paths.map((path) => path.split('/').pop());
  // Two endpoints can end alike (…/text-to-video/pro and …/image-to-video/pro).
  return paths.map((path, index) => row({ rateId: `${provider}-catalog-${spec.id}-${ends[index]}${ends.indexOf(ends[index]) < index ? '-image' : ''}`, model: path, usdPerSecond: price.usdPerSecond, label: spec.label }));
};

/** A name for a model in Usage & Cost: its address there without the part that says what it starts from. */
const higgsfieldName = (path: string) => path.replace(/\/(?:text|image)-to-video/, '');
type Take = { seconds?: number; silent?: boolean };
/** Its rows on Higgsfield: one, and one more for takes without sound or for long ones when they cost another price. */
const higgsfieldRows = (spec: VideoModelSpec) => {
  const { text, image, price } = spec.request?.higgsfield ?? {};
  const path = image ?? text;
  if (!path || !price) return [];
  const row = (suffix: string, what: string, unitCost: number) =>
    ({ id: `higgsfield-${spec.id}${suffix}`, provider: 'higgsfield' as const, model: `${higgsfieldName(path)}${what}`, kind: 'video' as const, unitCost, unitLabel: 'second' as const, label: `${spec.label.replace(/ \((?:FAL|Higgsfield)\)$/, '')} on Higgsfield${what}` });
  return [
    row('', '', price.usdPerSecond),
    ...(price.silent ? [row('-silent', ' (no sound)', price.silent)] : []),
    ...(price.longer ? [row('-long', ` (${price.longer.seconds} s)`, price.longer.usdPerSecond)] : []),
  ];
};
/** The one that bills this take. Undefined: its price there is not known, and the one of another provider is not its price. */
export const higgsfieldRate = (spec: VideoModelSpec, { seconds = 0, silent = false }: Take = {}) => {
  const price = spec.request?.higgsfield?.price;
  const suffix = silent && price?.silent ? '-silent' : price?.longer && seconds >= price.longer.seconds ? '-long' : '';
  return higgsfieldRows(spec).find(({ id }) => id === `higgsfield-${spec.id}${suffix}`);
};
/** What Usage & Cost writes down for a job there, by the address it was sent to. */
export const higgsfieldUsageModel = (path: string, take: Take = {}): string => {
  const spec = VIDEO_MODELS.find(({ request }) => request?.higgsfield && [request.higgsfield.text, request.higgsfield.image].includes(path));
  return (spec && higgsfieldRate(spec, take)?.model) ?? path;
};

/** The row an estimate uses: the one from a start frame when there are two. */
export const videoModelRate = (spec: VideoModelSpec) => {
  const rates = ownRates(spec);
  return rates.find(({ model }) => model === spec.request?.paths?.image) ?? rates[0];
};

/** Any project ratio as one the model makes. */
export const pickVideoAspect = (spec: VideoModelSpec, requested: string | undefined): string => {
  const { aspectRatios } = spec;
  const wanted = (requested || '16:9').replace(/\s/g, '');
  const first = (...ratios: string[]) => ratios.find((ratio) => aspectRatios.includes(ratio)) ?? aspectRatios[0];
  if (/^(9:16|3:4|2:3|4:5)$/.test(wanted)) return first(wanted, '9:16', '3:4');
  return wanted === '1:1' ? first('1:1') : first(wanted, '16:9');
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
