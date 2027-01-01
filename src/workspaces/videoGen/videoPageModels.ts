/** The models of the Video page: Auto, Runway's and those of `videoModelSpecs.ts` (#126). */
import type { CostRate } from '../../types';
import type { ModelPickerOption } from '../../components/ModelPicker';
import { RUNWAY_ASPECT_RATIOS, RUNWAY_DURATION_OPTIONS, RUNWAY_MODEL_OPTIONS, RUNWAY_PRICING, type RunwayVideoModelId } from '../../services/runwayVideoOptions.ts';
import { registerModelList } from '../../services/modelToggles.ts';
import { videoTakeRate } from '../../services/higgsfieldVideoModels';
import { VIDEO_PAGE_SPECS, needsStartFrame, videoLength, videoModelProvider, videoPageId, type VideoModelSpec, type VideoPageSpecModelId } from '../../services/videoModels.ts';
import { geminiOmniRateModel, type GeminiOmniResolution } from '../../services/geminiOmniVideo.ts';
import { autoMayPickVideo } from '../../utils/videoModelHosts.ts';
import { modelTable } from '../../utils/modelTable.ts';

export type VideoModelId = 'auto' | RunwayVideoModelId | VideoPageSpecModelId;
export type VideoPageModelOption = {
  id: VideoModelId;
  label: string;
  provider: string;
  supportsImage?: boolean;
  requiresImage?: boolean;
  supportsAudio?: boolean;
  requiresAudio?: boolean;
  supportsEndFrame?: boolean;
};
export type VideoModelPricing = Pick<CostRate, 'provider' | 'kind' | 'model'>;
export const ASPECT_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3', '21:9', '2.39:1'] as const;
export type AspectRatioOption = (typeof ASPECT_RATIOS)[number];

const pageId = (spec: VideoModelSpec) => videoPageId(spec) as VideoPageSpecModelId;
/** A table by page id, with Auto's row and Runway's. */
const table = <T>(auto: T, runway: Partial<Record<RunwayVideoModelId, T>>, of: (spec: VideoModelSpec) => T) =>
  modelTable({ auto, ...runway, ...Object.fromEntries(VIDEO_PAGE_SPECS.map((spec) => [pageId(spec), of(spec)])) } as Record<VideoModelId, T>);

const optionOf = (spec: VideoModelSpec): VideoPageModelOption => ({
  id: pageId(spec),
  label: spec.label,
  provider: videoModelProvider(spec),
  supportsImage: spec.modes.some((mode) => mode !== 't2v'),
  requiresImage: needsStartFrame(spec),
  supportsAudio: Boolean(spec.audio),
  requiresAudio: spec.audio === 'required',
  supportsEndFrame: Boolean(spec.end),
});

export const MODEL_OPTIONS: VideoPageModelOption[] = [
  { id: 'auto', label: 'Auto (best for the shot)', provider: 'Studio', supportsImage: true, supportsAudio: true, supportsEndFrame: true },
  ...RUNWAY_MODEL_OPTIONS,
  ...VIDEO_PAGE_SPECS.map(optionOf),
];
registerModelList('Video workspace', 'video', MODEL_OPTIONS); // Settings → Models lists it

const pickerOption = (spec: VideoModelSpec): ModelPickerOption => ({ id: pageId(spec), label: spec.label, provider: videoModelProvider(spec), goodFor: spec.goodFor });

export const VIDEO_ENGINE_OPTIONS: ModelPickerOption[] = [
  { id: 'auto', label: 'Auto (best for the shot)', provider: 'Studio', badge: '✨ Auto' },
  ...RUNWAY_MODEL_OPTIONS.map((option) => ({ id: option.id, label: option.label, provider: option.provider, goodFor: option.hint })),
  ...VIDEO_PAGE_SPECS.filter((spec) => !spec.unlisted).map(pickerOption),
];

/**
 * The engine list, plus the current model when it is not in it (a saved preference or an agent can
 * set one of the models the list leaves out): it then shows with its label and any "cannot run" note.
 */
export const videoEngineOptionsFor = (current: VideoModelId): ModelPickerOption[] => {
  const unlisted = VIDEO_PAGE_SPECS.find((spec) => spec.unlisted && pageId(spec) === current);
  return unlisted ? [...VIDEO_ENGINE_OPTIONS, pickerOption(unlisted)] : VIDEO_ENGINE_OPTIONS;
};

/** Auto's candidates: not Runway's (Gen-4.5 refuses long prompts) nor the local ones (they may not be downloaded). */
export const AUTO_CANDIDATES: VideoModelId[] = VIDEO_PAGE_SPECS.filter((spec) => spec.host !== 'local').map(pageId).filter((id) => autoMayPickVideo(id));

export const MODEL_ASPECT_RATIOS: Record<VideoModelId, AspectRatioOption[]> = table<AspectRatioOption[]>(
  ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'], RUNWAY_ASPECT_RATIOS, (spec) => [...spec.aspectRatios] as AspectRatioOption[]);

export const VIDEO_DURATION_OPTIONS: Record<VideoModelId, { supported: boolean; options: number[]; fallback: number }> = table(
  { supported: true, options: [4, 5, 6, 8, 10, 12, 15], fallback: 5 }, RUNWAY_DURATION_OPTIONS, videoLength);

const pricingOf = (spec: VideoModelSpec, omniResolution: GeminiOmniResolution = '720p', seconds?: number): VideoModelPricing | undefined => {
  // Google bills it by resolution.
  if (spec.price && 'byResolution' in spec.price) return { provider: 'gemini', kind: 'video', model: geminiOmniRateModel(omniResolution) };
  const rate = videoTakeRate(spec, { seconds });
  return rate && { provider: rate.provider, kind: rate.kind, model: rate.model };
};

/** Undefined: it costs nothing (a local model). */
export const VIDEO_MODEL_PRICING = table<VideoModelPricing | undefined>(
  { provider: 'fal', kind: 'video', model: 'bytedance/seedance-2.5/image-to-video' }, RUNWAY_PRICING, (spec) => pricingOf(spec));

/** The price row of a model, at the resolution chosen for Gemini Omni Flash, where a take of this length runs. */
export const videoPagePricing = (id: VideoModelId, omniResolution: GeminiOmniResolution, seconds?: number): VideoModelPricing | undefined => {
  const spec = VIDEO_PAGE_SPECS.find((entry) => pageId(entry) === id);
  return spec ? pricingOf(spec, omniResolution, seconds) : VIDEO_MODEL_PRICING[id];
};
