/**
 * Filming model settings: the toolbar values are the project default, and a shot can override any
 * of them (its own model, duration, Kling/LTX/P-Video/Veo/Runway options) from the shot's
 * Advanced window. Pure, so the render path and the window share one definition.
 */

import { isGeminiVeoModel } from './geminiVeo.ts';
import type { VideoSettingsGroup } from '../services/videoModelSpecs.ts';
import { modelTable } from './modelTable.ts';
import { VIDEO_MODELS, videoModelSpec } from '../services/videoModels.ts';
import { RUNWAY_API_MODEL, RUNWAY_ASPECT_RATIOS, RUNWAY_VIDEO_MODEL_IDS, runwayHasAudioToggle, runwayHasDraft } from '../services/runwayVideoOptions.ts';
import { runwayImageModes, RUNWAY_VIDEO_SPECS } from '../services/runwayVideoRequest.ts';
import { GEMINI_OMNI_ASPECT_RATIOS, GEMINI_OMNI_RESOLUTIONS, type GeminiOmniAspect, type GeminiOmniResolution } from '../services/geminiOmniVideo.ts';

export type FilmingModelSettings = {
  videoModel: string;
  durationSeconds: number;
  ltxAspectRatio: '16:9' | '9:16';
  ltxResolution: '1080p' | '2k' | '4k';
  ltxFps: 24 | 25 | 48 | 50;
  ltxCameraMotion: 'none' | 'low' | 'medium' | 'high';
  ltxGenerateAudio: boolean;
  ltxAudioResolution: '720p' | '1080p' | '1440p' | '2160p';
  pVideoAspectRatio: '16:9' | '9:16' | '4:3' | '3:4' | '3:2' | '2:3' | '1:1';
  pVideoResolution: '720p' | '1080p';
  pVideoFps: 24 | 48;
  pVideoDraftMode: boolean;
  pVideoPromptUpsampling: boolean;
  klingAspectRatio: '16:9' | '9:16' | '1:1';
  klingGenerateAudio: boolean;
  klingShotType: 'static' | 'dynamic' | 'customize' | 'intelligent';
  klingNegativePrompt: string;
  klingCfgScale: number;
  klingVoiceIdsText: string;
  klingMultiPromptText: string;
  klingBindConceptElements: boolean;
  klingUseReferenceVideoForO3: boolean;
  veoElementsText: string;
  veoBindConceptElements: boolean;
  /** Runway: resolution (per model), keyframes or references, audio on models with a switch. */
  runwayResolution: string;
  runwayImageMode: 'keyframes' | 'references';
  runwayAudio: boolean;
  runwayAspectRatio: '16:9' | '9:16';
  /** Runway Seedance 2.5: film a 480p draft that can be upscaled to 1080p later. */
  runwayDraft: boolean;
  /** Gemini Omni Flash 1.2 on the Gemini API (#22). Optional: projects saved before it have neither. */
  geminiOmniResolution?: GeminiOmniResolution;
  geminiOmniAspectRatio?: GeminiOmniAspect;
};

/** What a shot stores: only the settings it changes. */
export type ShotFilmingOverride = Partial<FilmingModelSettings>;

/** The shot's effective settings: its override on top of the project default. Empty values never override. */
export const mergeFilmingSettings = (base: FilmingModelSettings, override?: ShotFilmingOverride | null): FilmingModelSettings => {
  if (!override) return base;
  const merged = { ...base } as Record<string, unknown>;
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined || value === null) continue;
    if (key === 'videoModel' && value === '') continue;
    // A stale or hand-edited Omni value never overrides (it would show one size and send another).
    if (key === 'geminiOmniResolution' && !(GEMINI_OMNI_RESOLUTIONS as readonly unknown[]).includes(value)) continue;
    if (key === 'geminiOmniAspectRatio' && !(GEMINI_OMNI_ASPECT_RATIOS as readonly unknown[]).includes(value)) continue;
    merged[key] = value;
  }
  return merged as FilmingModelSettings;
};

/** Drop override entries that equal the project default, so a shot only stores real changes. */
export const pruneFilmingOverride = (base: FilmingModelSettings, override: ShotFilmingOverride): ShotFilmingOverride | undefined => {
  const pruned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined || value === null) continue;
    if ((base as Record<string, unknown>)[key] === value) continue;
    pruned[key] = value;
  }
  return Object.keys(pruned).length > 0 ? (pruned as ShotFilmingOverride) : undefined;
};

export const RUNWAY_FILMING_MODEL_IDS = RUNWAY_VIDEO_MODEL_IDS;
const isRunwayFilmingModel = (model: string): model is typeof RUNWAY_VIDEO_MODEL_IDS[number] => (RUNWAY_FILMING_MODEL_IDS as readonly string[]).includes(model);
const runwaySpec = (model: typeof RUNWAY_VIDEO_MODEL_IDS[number]) => RUNWAY_VIDEO_SPECS[RUNWAY_API_MODEL[model]];

/** Filming sends at most this many references (the shot's reference picker caps at 9). */
const FILMING_REFERENCE_CAP = 9;

/** Models that take reference images (cast, location, props) as separate inputs in Filming. */
const REFERENCE_IMAGE_LIMITS: Record<string, number> = modelTable({
  // Gemini Omni Flash: frames included (#71).
  ...Object.fromEntries(VIDEO_MODELS.map((spec) => [spec.id, Math.min(FILMING_REFERENCE_CAP, spec.references ?? 0)])),
  ...Object.fromEntries(RUNWAY_FILMING_MODEL_IDS
    .filter((model) => runwaySpec(model).maxReferences > 0)
    .map((model) => [model, Math.min(FILMING_REFERENCE_CAP, runwaySpec(model).maxReferences)])),
});

/** Models whose request carries an end frame. */
const END_FRAME_MODELS = new Set([
  ...VIDEO_MODELS.filter((spec) => spec.end).map((spec) => spec.id),
  ...RUNWAY_FILMING_MODEL_IDS.filter((model) => runwaySpec(model).endFrame),
]);

/** Runway models that take keyframes OR references (Kling 4.0 and O3 take both, Gen-4.5 a start frame only). */
const RUNWAY_CHOOSE_MODE = new Set<string>(RUNWAY_FILMING_MODEL_IDS.filter((model) => runwayImageModes(RUNWAY_API_MODEL[model]) === 'choose'));

export type FilmingModelFlags = {
  isKlingFalVideoModel: boolean;
  isKlingFalV3Model: boolean;
  isTextOnlyVideoModel: boolean;
  supportsAudioDrivenFilmingModel: boolean;
  requiresShotAudio: boolean;
  isSeedanceStoryboardPanelModel: boolean;
  /** A clip to follow; 'when chosen': its switch is klingUseReferenceVideoForO3. */
  followsVideo?: 'optional' | 'required' | 'when chosen';
  /** Films with no start frame, storyboard image or end frame. */
  startFrameOptional: boolean;
  isRunway: boolean;
  /** Reference images (beyond the start frame) the model takes, after the Runway image mode; 0 = none. */
  referenceImageLimit: number;
  /** Is an end frame sent? */
  usesEndFrame: boolean;
  /** Is the start frame sent as a keyframe (not just as a reference)? */
  usesStartFrame: boolean;
  /** Runway models that make the user pick keyframes or references. */
  runwayChoosesImageMode: boolean;
  /** Can film from reference images with no start frame (Kling O3 needs a start frame for them). */
  filmsFromReferencesAlone: boolean;
  /** Can film from an end frame alone, with no start frame (Runway Seedance 2.x/2.5, HappyWan; keyframes mode). */
  filmsFromEndFrameAlone: boolean;
};

export const filmingModelFlags = (model: string, settings?: Pick<FilmingModelSettings, 'runwayImageMode'>): FilmingModelFlags => {
  const isRunway = isRunwayFilmingModel(model);
  const runwayChoosesImageMode = RUNWAY_CHOOSE_MODE.has(model);
  const runwayReferences = runwayChoosesImageMode && settings?.runwayImageMode === 'references';
  const runwayKeyframes = runwayChoosesImageMode && !runwayReferences;
  const referenceImageLimit = runwayKeyframes ? 0 : REFERENCE_IMAGE_LIMITS[model] || 0;
  const spec = videoModelSpec(model);
  const isTextOnlyVideoModel = Boolean(spec && (spec.filmingStart === 'none' || spec.modes.every((mode) => mode === 't2v')));
  const filmsFromReferencesAlone = referenceImageLimit > 0 && !(isRunway && runwaySpec(model).referencesNeedStart);
  return {
    isKlingFalVideoModel: spec?.settings === 'kling-o3' || spec?.settings === 'kling-v3',
    isKlingFalV3Model: spec?.settings === 'kling-v3',
    isTextOnlyVideoModel,
    supportsAudioDrivenFilmingModel: Boolean(spec?.audio),
    requiresShotAudio: spec?.audio === 'required',
    isSeedanceStoryboardPanelModel: Boolean(spec?.storyboardCollage),
    followsVideo: spec?.video,
    startFrameOptional: isTextOnlyVideoModel || spec?.filmingStart === 'optional' || (isRunway && filmsFromReferencesAlone),
    isRunway,
    referenceImageLimit,
    usesEndFrame: END_FRAME_MODELS.has(model) && !runwayReferences,
    usesStartFrame: !isTextOnlyVideoModel && !runwayReferences,
    runwayChoosesImageMode,
    filmsFromReferencesAlone,
    filmsFromEndFrameAlone: isRunway && Boolean(runwaySpec(model).endOnly) && !runwayReferences,
  };
};

/** One editable model option in the Advanced window. */
export type FilmingSettingControl =
  | { key: keyof FilmingModelSettings; label: string; type: 'select'; options: Array<{ value: string | number; label: string }> }
  | { key: keyof FilmingModelSettings; label: string; type: 'toggle' }
  | { key: keyof FilmingModelSettings; label: string; type: 'text'; placeholder?: string; multiline?: boolean }
  | { key: keyof FilmingModelSettings; label: string; type: 'number'; min: number; max: number; step: number };

const opts = (values: Array<string | number>, label = (value: string | number) => String(value)) => values.map((value) => ({ value, label: label(value) }));

const KLING_FAL_CONTROLS: FilmingSettingControl[] = [
  { key: 'klingAspectRatio', label: 'Aspect ratio', type: 'select', options: opts(['16:9', '9:16', '1:1']) },
  { key: 'klingGenerateAudio', label: 'Generate audio', type: 'toggle' },
  { key: 'klingShotType', label: 'Shot type', type: 'select', options: opts(['dynamic', 'static', 'customize', 'intelligent']) },
  { key: 'klingMultiPromptText', label: 'Multi-shot (one line per segment, e.g. 2|Close-up tracking left)', type: 'text', multiline: true },
  { key: 'klingBindConceptElements', label: 'Bind Concept images (cast, props, location)', type: 'toggle' },
];
const KLING_V3_EXTRA: FilmingSettingControl[] = [
  { key: 'klingNegativePrompt', label: 'Negative prompt', type: 'text' },
  { key: 'klingCfgScale', label: 'CFG scale', type: 'number', min: 0, max: 1, step: 0.05 },
  { key: 'klingVoiceIdsText', label: 'Voice IDs (comma-separated)', type: 'text' },
];
const LTX_CONTROLS: FilmingSettingControl[] = [
  { key: 'ltxAspectRatio', label: 'Aspect ratio', type: 'select', options: opts(['16:9', '9:16']) },
  { key: 'ltxResolution', label: 'Resolution', type: 'select', options: opts(['1080p', '2k', '4k']) },
  { key: 'ltxFps', label: 'FPS', type: 'select', options: opts([24, 25, 48, 50]) },
];

const SETTING_CONTROLS: Partial<Record<VideoSettingsGroup, FilmingSettingControl[]>> = {
  'kling-o3': [...KLING_FAL_CONTROLS, { key: 'klingUseReferenceVideoForO3', label: 'Use the motion reference video', type: 'toggle' }],
  'kling-v3': [...KLING_FAL_CONTROLS, ...KLING_V3_EXTRA],
  'ltx-2.3-fast': LTX_CONTROLS,
  'ltx-2.3-pro': [...LTX_CONTROLS,
    { key: 'ltxCameraMotion', label: 'Camera motion', type: 'select', options: opts(['none', 'low', 'medium', 'high']) },
    { key: 'ltxGenerateAudio', label: 'Generate audio', type: 'toggle' }],
  'ltx-audio': [{ key: 'ltxAudioResolution', label: 'Resolution', type: 'select', options: opts(['720p', '1080p', '1440p', '2160p']) }],
  'p-video': [
    { key: 'pVideoAspectRatio', label: 'Aspect ratio', type: 'select', options: opts(['16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '1:1']) },
    { key: 'pVideoResolution', label: 'Resolution', type: 'select', options: opts(['720p', '1080p']) },
    { key: 'pVideoFps', label: 'FPS', type: 'select', options: opts([24, 48]) },
    { key: 'pVideoDraftMode', label: 'Draft mode', type: 'toggle' },
    { key: 'pVideoPromptUpsampling', label: 'Prompt upsampling', type: 'toggle' },
  ],
  veo: [
    { key: 'veoElementsText', label: 'Elements (one per line or comma-separated)', type: 'text', multiline: true },
    { key: 'veoBindConceptElements', label: 'Add Concept names as elements', type: 'toggle' },
  ],
  'gemini-omni': [
    { key: 'geminiOmniAspectRatio', label: 'Aspect ratio', type: 'select', options: opts([...GEMINI_OMNI_ASPECT_RATIOS]) },
    { key: 'geminiOmniResolution', label: 'Resolution (1080p and 4K are upscaled)', type: 'select', options: opts([...GEMINI_OMNI_RESOLUTIONS], (value) => String(value).replace(/k$/, 'K')) },
  ],
};

/** The options shown for a model; duration is handled separately. */
export const filmingSettingControls = (model: string, runwayResolutions: string[] = []): FilmingSettingControl[] => {
  const group = videoModelSpec(model)?.settings;
  if (group && Object.hasOwn(SETTING_CONTROLS, group)) return SETTING_CONTROLS[group]!;
  if (isRunwayFilmingModel(model)) {
    const controls: FilmingSettingControl[] = [{ key: 'runwayAspectRatio', label: 'Aspect ratio', type: 'select', options: opts(RUNWAY_ASPECT_RATIOS[model]) }];
    if (runwayResolutions.length > 1) controls.push({ key: 'runwayResolution', label: 'Resolution', type: 'select', options: opts(runwayResolutions, (value) => String(value).replace(/k$/, 'K')) });
    if (RUNWAY_CHOOSE_MODE.has(model)) controls.push({ key: 'runwayImageMode', label: 'Images', type: 'select', options: [
      { value: 'keyframes', label: runwaySpec(model).endFrame ? 'Keyframes: start and end frame' : 'Keyframes: start frame' },
      { value: 'references', label: 'References: cast, location and prop images' },
    ] });
    if (runwayHasAudioToggle(model)) controls.push({ key: 'runwayAudio', label: 'Generate audio', type: 'toggle' });
    if (runwayHasDraft(model)) controls.push({ key: 'runwayDraft', label: 'Draft: 480p preview, upscale to 1080p later', type: 'toggle' });
    return controls;
  }
  return [];
};

/**
 * Why a shot cannot be filmed with its own model and settings (its override, else the toolbar's),
 * or null when it can. "Film all" checks every shot with this instead of the toolbar model, so a
 * per-shot override is honoured and a shot that cannot be filmed is skipped with its reason
 * (review 4, #17). Mirrors the checks at the start of filming one shot.
 */
export const filmingBlocker = (input: {
  model: string;
  modelLabel: string;
  settings: Pick<FilmingModelSettings, 'runwayImageMode' | 'klingUseReferenceVideoForO3'>;
  hasVoiceover: boolean;
  hasStartFrame: boolean;
  /** The shot asks for its end frame alone (no start frame) and has one. */
  endFrameOnly?: boolean;
  burstReferenceCount: number;
  burstReferenceModels: readonly string[];
  hasMotionReference: boolean;
  canAutoResolveMotionReference: boolean;
  /** Google models do not run through Replicate, so Veo cannot run (review 4, L9). */
  veoUnavailable?: boolean;
}): string | null => {
  const { model, modelLabel, settings } = input;
  if (input.veoUnavailable && isGeminiVeoModel(model)) return `${modelLabel} needs Google models set to run through Replicate (Google shut Veo down in the Gemini API)`;
  const flags = filmingModelFlags(model, settings);
  if (flags.requiresShotAudio && !input.hasVoiceover) return `${modelLabel} needs a voiceover audio track`;
  const burstFromReferences = !input.hasStartFrame && input.burstReferenceCount > 0;
  if (burstFromReferences && !input.burstReferenceModels.includes(model) && !flags.filmsFromReferencesAlone) {
    return `its Burst Frame has no start frame and ${modelLabel} cannot film from references`;
  }
  const needsFrame = !flags.startFrameOptional;
  const fromEndFrame = Boolean(input.endFrameOnly) && flags.filmsFromEndFrameAlone;
  if (needsFrame && !input.hasStartFrame && !burstFromReferences && !fromEndFrame) return 'no storyboard or start frame';
  const needsMotionReference = flags.followsVideo === 'required' || (flags.followsVideo === 'when chosen' && settings.klingUseReferenceVideoForO3);
  if (needsMotionReference && !input.hasMotionReference && !input.canAutoResolveMotionReference) return `${modelLabel} needs a reference video`;
  return null;
};

/**
 * What a disabled Film / Re-Film tells the user (#27): the blocker and what to do about it.
 * `endFrameAlone`: the model can film from the end frame alone; `hasEndFrame`: the shot has one.
 */
export const filmingBlockerAdvice = (reason: string, opts: { hasEndFrame: boolean; endFrameAlone: boolean }): string => {
  if (reason !== 'no storyboard or start frame') return `Can't film: ${reason}.`;
  if (opts.endFrameAlone && opts.hasEndFrame) return 'Can\'t film: no storyboard or start frame. Add a start frame, or tick "No start frame: film from the end frame alone" under Frames.';
  return 'Can\'t film: no storyboard or start frame. Add a start frame under Frames (or a storyboard image).';
};
