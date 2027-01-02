import { askToUse } from '../services/projectService';
import { readableToSend } from '../utils/outsideFiles.ts';
import { fileDownload } from '../utils/imageLink';
import { addressNumber, fileKey, fileLabel, quotedName } from '../utils/quotedName.ts';
import { allowLibraryItem } from '../mcp/libraryItem';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LibraryImagePicker, ReferenceImageAdder } from '../components/LibraryImagePicker';
import { addReferenceImages, agentMediaUrl, imageUploadProblem, isOfferableLibraryUrl, libraryImagesFromAssets, safeReferenceName, urlForState } from '../utils/libraryImages';
import { stillOffered } from '../utils/removedModels';
import { CostRate, MediaItem, RecentProject, ReferenceItem, RunwayPendingTask, ShotPrompt } from '../types';
import { UploadIcon, SparklesIcon, DownloadIcon, VideoIcon } from '../components/icons';
import { geminiOmniAudioWarning, GEMINI_OMNI_LABEL, GEMINI_OMNI_MAX_IMAGES, GEMINI_OMNI_MIX_NOTE, GEMINI_OMNI_RESOLUTIONS, geminiOmniDuration, geminiOmniDurationOptions, geminiOmniResolutionOrDefault, type GeminiOmniResolution } from '../services/geminiOmniVideo';
import { hasRunwayApiKey, isRunwayVideoModel, runwayApiReadiness, runwayReferenceCap, runwaySettingsProblem } from '../services/runwayVideoModels';
import { useRunwayImageMode, useRunwayVideo } from '../hooks/useRunwayVideo';
import { RunwayDraftEnhanceButton, RunwayModelOptions } from '../components/RunwayVideoControls';
import { ModelPicker } from '../components/ModelPicker';
import { liveModelEnv } from '../services/modelAvailability';
import { videoPriceOptions } from '../services/videoPriceOptions.ts';
import { priceSummary, type PriceOption } from '../utils/cheaperModels.ts';
import { PriceCompare } from '../components/PriceCompare';
import type { UIMode } from '../config/uiModes.ts';
import { autoVideoModelPool, groupVideoModels, pickWithRankingIds, resolveVideoModelHost, VIDEO_WORKSPACE_RANKING_IDS } from '../utils/videoModelHosts';
import type { ModelEnv } from '../utils/modelHosts';
import { RunwayPendingTasksNotice } from '../components/filming/RunwayPendingTasksNotice';
import { fileToBase64, getBase64FromUrl } from '../utils/helpers';
import { audioReferenceLimitText, audioReferencePayloads, planAudioReferences, type AudioReference } from '../utils/audioReferences';
import { AudioReferenceList } from '../components/AudioReferenceList';
import { isOfferableLibraryAudioUrl } from '../utils/libraryImages';
import { RUNWAY_API_MODEL } from '../services/runwayVideoOptions';
import { RUNWAY_VIDEO_SPECS as RUNWAY_API_SPECS, runwayImageModes, runwayInputImageCount } from '../services/runwayVideoRequest';
import { useLibraryAssets } from '../hooks/useLibraryAssets';
import { getReadinessLine, type GenerationReadinessItem } from '../utils/generationReadiness';
import { estimateGenerationCost, formatUnitSummary, formatUsd, rateTitle, projectRateNote } from '../utils/generationPricing';
import { structurePromptForModel } from '../utils/modelPromptGuides';
import { pickVideoModel } from '../utils/modelAutoSelect';
import { describeMagi2Cost } from '../services/magi2Editor';
import { getMachgenApiKey } from '../services/machgenService';
import { generateVideo } from '../services/videoGenerationDispatch';
import { parseKlingMultiPrompt } from '../utils/klingText';
import { videoPageJob } from './videoGen/videoJob';
import { billsClip, needsStartFrame, videoModelSpec } from '../services/videoModels';
import { nameEveryPixverseImage } from '../utils/filmingShotReferences.ts';
import { costsMore, takeFollows, takePrice, resolutionName } from '../utils/takePrice.ts';
import { measureMedia } from '../utils/measureMedia.ts';
import { readAudioDuration } from '../utils/audioReferences.ts';
import { ASPECT_RATIOS, AUTO_CANDIDATES, MODEL_ASPECT_RATIOS, MODEL_OPTIONS, VIDEO_DURATION_OPTIONS, videoEngineOptionsFor, videoPagePricing, type AspectRatioOption, type VideoModelId } from './videoGen/videoPageModels';

/** Auto's fallbacks here, in order; without a start frame the text-to-video model comes first. */
const autoVideoFallbacksHere = (hasStartFrame: boolean): VideoModelId[] =>
  hasStartFrame ? ['seedance-25-i2v-fal', 'seedance-25-t2v-fal'] : ['seedance-25-t2v-fal', 'seedance-25-i2v-fal'];
/** Without a choice of the user: the first of the usual models that can run here, so that the page does not offer one without a key (#159). */
const startVideoModel = (): VideoModelId => {
  const env = liveModelEnv();
  if (resolveVideoModelHost('veo-fast', env).available) return 'veo-fast';
  try { return autoVideoModelPool(AUTO_CANDIDATES, env, autoVideoFallbacksHere(false)).fallback; } catch { return 'veo-fast'; }
};

import { getProductionFormat, type ProductionFormatId } from '../data/productionFormats';
import { adaptPromptForModel } from '../services/promptStyle';
import PromptPreview from '../components/PromptPreview';
import BurstFramePanel from '../components/BurstFramePanel';
import { useLivePage } from '../mcp/livePage';
import { analyzeImage } from '../services/geminiService';
import { KLING_SHOT_TYPES, KLING_SHOT_TYPE_LABELS, type KlingShotType } from '../services/klingRequest.ts';
import { LTX_CAMERA_MOTIONS, ltxCameraLabel, type LtxCameraMotion } from '../utils/ltxCamera.ts';
import { BURST_ANALYSIS_INSTRUCTION, buildBurstFramePrompt, checkBurstFramePrompt, parseBurstAnalysis, type BurstLighting, type BurstSubjectKind } from '../services/burstFrame';
import { buildBurstPromptForModel, getBurstModel, nearestBurstDuration } from '../services/burstModels';

interface VideoGenerationWorkspaceProps {
  onAddGeneratedMedia: (item: MediaItem) => void;
  apiKeyReady?: boolean;
  mediaItems?: MediaItem[];
  references?: ReferenceItem[];
  shotPrompts?: ShotPrompt[];
  recentProjects?: RecentProject[];
  currentProjectName?: string | null;
  currentProjectPath?: string | null;
  costRates?: CostRate[];
  /** The provider's prices alone, for the questions to the user. */
  listRates?: CostRate[];
  uiMode?: UIMode;
  seedImage?: MediaItem | null;
  onConsumeSeed?: () => void;
  productionFormatId?: ProductionFormatId | null;
  /** Runway tasks started here whose result is not collected yet (saved with the project). */
  runwayPendingTasks?: RunwayPendingTask[];
  onRunwayPendingTasksChange?: (update: (prev: RunwayPendingTask[]) => RunwayPendingTask[]) => void;
}

const REQUIRED_GUIDE_READINESS_LABELS = new Set(['Start frame', 'Reference', 'Motion ref', 'Ref video', 'Audio']);

/** Seedance from a start frame, from references, and the 2.5 family (it also runs on BytePlus). */
const isSeedanceI2V = (modelId: string) => { const spec = videoModelSpec(modelId); return spec?.settings === 'seedance' && needsStartFrame(spec); };
const isSeedanceOmni = (modelId: string) => videoModelSpec(modelId)?.settings === 'seedance-omni';
const isSeedance25 = (modelId: string) => videoModelSpec(modelId)?.host === 'fal or byteplus';
type SeedanceResolution = '480p' | '720p' | '1080p' | '4k';

const VIDEO_WORKSPACE_UI_PREFS_KEY = 'video_workspace_ui_prefs_v1';

type VideoWorkspaceUiPrefs = {
  modelId?: VideoModelId;
};

const isVideoModelId = (value: string): value is VideoModelId =>
  MODEL_OPTIONS.some((option) => option.id === value);

const buildWorkspaceUiPrefsScope = (projectPath?: string | null, projectName?: string | null) =>
  (projectPath || projectName || 'default').trim().toLowerCase();

const readVideoWorkspaceUiPrefs = (scope: string): VideoWorkspaceUiPrefs => {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(VIDEO_WORKSPACE_UI_PREFS_KEY);
    if (!raw) return {};
    const all = JSON.parse(raw) as Record<string, VideoWorkspaceUiPrefs>;
    const scoped = all?.[scope];
    if (!scoped || typeof scoped !== 'object') return {};
    if (typeof scoped.modelId === 'string' && isVideoModelId(scoped.modelId)) {
      return { modelId: scoped.modelId };
    }
    return {};
  } catch {
    return {};
  }
};

const writeVideoWorkspaceUiPrefs = (scope: string, patch: VideoWorkspaceUiPrefs) => {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(VIDEO_WORKSPACE_UI_PREFS_KEY);
    const all = raw ? JSON.parse(raw) as Record<string, VideoWorkspaceUiPrefs> : {};
    all[scope] = { ...(all[scope] || {}), ...patch };
    window.localStorage.setItem(VIDEO_WORKSPACE_UI_PREFS_KEY, JSON.stringify(all));
  } catch {
    // ignore storage errors
  }
};

const closestDurationOption = (options: number[], requested: number, fallback: number) => {
  if (!Array.isArray(options) || options.length === 0) return fallback;
  return options.reduce((closest, value) =>
    Math.abs(value - requested) < Math.abs(closest - requested) ? value : closest,
  options[0]);
};

const parseAspectRatioNumber = (ratio: AspectRatioOption | 'auto') => {
  if (ratio === 'auto') return 16 / 9;
  if (ratio.includes(':')) {
    const [left, right] = ratio.split(':').map((value) => Number(value));
    if (Number.isFinite(left) && Number.isFinite(right) && left > 0 && right > 0) {
      return left / right;
    }
  }
  return 16 / 9;
};

const loadImageForStoryboardPanel = async (url: string): Promise<HTMLImageElement> => {
  const response = await fetch(readableToSend(url));
  if (!response.ok) {
    throw new Error(`Could not load storyboard source image (${response.status}).`);
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode storyboard source image.'));
    };
    image.src = objectUrl;
  });
};

const drawCoverImage = (
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  width: number,
  height: number,
) => {
  const imageRatio = image.width / Math.max(1, image.height);
  const targetRatio = width / Math.max(1, height);
  let drawWidth = width;
  let drawHeight = height;
  let offsetX = x;
  let offsetY = y;

  if (imageRatio > targetRatio) {
    drawHeight = height;
    drawWidth = height * imageRatio;
    offsetX = x - ((drawWidth - width) / 2);
  } else {
    drawWidth = width;
    drawHeight = width / Math.max(imageRatio, 0.001);
    offsetY = y - ((drawHeight - height) / 2);
  }

  ctx.drawImage(image, offsetX, offsetY, drawWidth, drawHeight);
};

const buildStoryboardCollage = async (
  items: Array<{ url: string; name: string }>,
  aspectRatio: AspectRatioOption | 'auto',
): Promise<{ dataUrl: string; base64: string; mimeType: string }> => {
  const sources = items.filter((item) => !!item.url).slice(0, 9);
  if (sources.length === 0) {
    throw new Error('No storyboard frames available for the collage.');
  }

  const images = await Promise.all(sources.map((item) => loadImageForStoryboardPanel(item.url)));
  const ratio = parseAspectRatioNumber(aspectRatio);
  const isLandscape = ratio >= 1;
  const width = isLandscape ? 2048 : Math.max(1152, Math.round(1792 * ratio));
  const height = isLandscape ? Math.max(1152, Math.round(width / ratio)) : 1792;
  const columns = sources.length <= 2 ? sources.length : sources.length <= 4 ? 2 : 3;
  const rows = Math.ceil(sources.length / columns);
  const padding = Math.round(Math.min(width, height) * 0.035);
  const gap = Math.round(Math.min(width, height) * 0.018);
  const cellWidth = Math.floor((width - (padding * 2) - (gap * (columns - 1))) / columns);
  const cellHeight = Math.floor((height - (padding * 2) - (gap * (rows - 1))) / rows);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is not available for the storyboard collage.');
  }

  ctx.fillStyle = '#020617';
  ctx.fillRect(0, 0, width, height);

  images.forEach((image, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const x = padding + (col * (cellWidth + gap));
    const y = padding + (row * (cellHeight + gap));

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, cellWidth, cellHeight);
    ctx.clip();
    drawCoverImage(ctx, image, x, y, cellWidth, cellHeight);
    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = Math.max(2, Math.round(Math.min(width, height) * 0.003));
    ctx.strokeRect(x, y, cellWidth, cellHeight);

    const label = sources[index]?.name || `Frame ${index + 1}`;
    const fontSize = Math.max(18, Math.round(Math.min(width, height) * 0.02));
    ctx.font = `700 ${fontSize}px Arial`;
    const textWidth = Math.ceil(ctx.measureText(label).width);
    const badgeWidth = Math.min(cellWidth - 24, textWidth + 28);
    const badgeHeight = Math.max(30, Math.round(fontSize * 1.8));
    ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
    ctx.fillRect(x + 12, y + 12, badgeWidth, badgeHeight);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(label, x + 20, y + 12 + Math.round(badgeHeight * 0.68));
  });

  const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
  const [, base64 = ''] = dataUrl.split(',');
  return {
    dataUrl,
    base64,
    mimeType: 'image/jpeg',
  };
};

const dedupeStoryboardSourceItems = (items: Array<{ url: string; name: string }>) => {
  const seen = new Set<string>();
  return items.filter((item) => {
    const url = item.url?.trim();
    if (!url || seen.has(url)) return false;
    seen.add(url);
    return true;
  });
};

const VideoGenerationWorkspace: React.FC<VideoGenerationWorkspaceProps> = ({
  onAddGeneratedMedia,
  apiKeyReady,
  mediaItems = [],
  references = [],
  shotPrompts = [],
  recentProjects = [],
  currentProjectName,
  currentProjectPath,
  costRates = [],
  listRates = costRates,
  uiMode = 'pro',
  seedImage,
  onConsumeSeed,
  productionFormatId,
  runwayPendingTasks,
  onRunwayPendingTasksChange,
}) => {
  const uiPrefsScope = useMemo(
    () => buildWorkspaceUiPrefsScope(currentProjectPath, currentProjectName),
    [currentProjectName, currentProjectPath],
  );
  const storedUiPrefs = useMemo(() => readVideoWorkspaceUiPrefs(uiPrefsScope), [uiPrefsScope]);
  const [modelId, setModelId] = useState<VideoModelId>(() => storedUiPrefs.modelId || startVideoModel());
  const [prompt, setPrompt] = useState('');
  // Burst Frame (Phil Langer): prompt is sent verbatim, 5 s, audio off.
  const [burstMode, setBurstMode] = useState(false);
  const [smartPromptStructure, setSmartPromptStructure] = useState(true);
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>('16:9');
  useEffect(() => {
    if (!productionFormatId) return;
    const target = getProductionFormat(productionFormatId).videoAspectRatio as AspectRatioOption;
    if ((ASPECT_RATIOS as readonly string[]).includes(target)) setAspectRatio(target);
  }, [productionFormatId]);
  const [referenceFile, setReferenceFile] = useState<File | null>(null);
  const [referenceUrl, setReferenceUrl] = useState<string | null>(null);
  const [endFrameFile, setEndFrameFile] = useState<File | null>(null);
  const [endFrameUrl, setEndFrameUrl] = useState<string | null>(null);
  const [motionReferenceFile, setMotionReferenceFile] = useState<File | null>(null);
  const [motionReferenceUrl, setMotionReferenceUrl] = useState<string | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  /** Seconds of the file that decides how long the take is; null while nobody could read them. */
  const [followedSeconds, setFollowedSeconds] = useState<number | null>(null);
  const [elementsInput, setElementsInput] = useState('');
  const [elements, setElements] = useState<string[]>([]);
  const [elementReferenceAssets, setElementReferenceAssets] = useState<Array<{ id: string; name: string; url: string }>>([]);
  const [storyboardReferenceAssets, setStoryboardReferenceAssets] = useState<Array<{ id: string; name: string; url: string }>>([]);
  /** Reference audio for Runway models (#58). */
  const [runwayAudioClips, setRunwayAudioClips] = useState<AudioReference[]>([]);
  // Uploaded clips are object URLs this workspace made: freed when it closes.
  const runwayAudioClipsRef = useRef(runwayAudioClips);
  runwayAudioClipsRef.current = runwayAudioClips;
  useEffect(() => () => {
    runwayAudioClipsRef.current.forEach((clip) => { if (clip.source === 'upload' && clip.url.startsWith('blob:')) URL.revokeObjectURL(clip.url); });
  }, []);
  const [videoDurationSeconds, setVideoDurationSeconds] = useState<number>(5);
  const [ltxResolution, setLtxResolution] = useState<'1080p' | '2k' | '4k'>('1080p');
  const [ltxFps, setLtxFps] = useState<24 | 25 | 48 | 50>(24);
  const [ltxCameraMotion, setLtxCameraMotion] = useState<LtxCameraMotion>('none');
  const [ltxGenerateAudio, setLtxGenerateAudio] = useState<boolean>(true);
  const [pVideoResolution, setPVideoResolution] = useState<'720p' | '1080p'>('720p');
  const [omniResolution, setOmniResolution] = useState<GeminiOmniResolution>('720p');
  const [pVideoFps, setPVideoFps] = useState<24 | 48>(24);
  const [pVideoDraftMode, setPVideoDraftMode] = useState<boolean>(false);
  const [pVideoPromptUpsampling, setPVideoPromptUpsampling] = useState<boolean>(true);
  const [seedanceGenerateAudio, setSeedanceGenerateAudio] = useState<boolean>(true);
  const [seedanceResolution, setSeedanceResolution] = useState<SeedanceResolution>('720p');
  // Seedance 2.5 Omni with a video or audio reference always runs on fal: BytePlus takes those only
  // as hosted URLs (falAiService.generateVideoWithFalSeedance25Reference).
  const runHostEnv = (runModelId: VideoModelId): ModelEnv => {
    const env = liveModelEnv();
    if (isSeedance25(runModelId) && isSeedanceOmni(runModelId) && (motionReferenceFile || motionReferenceUrl || audioFile)) {
      return { ...env, byteDanceOnBytePlus: () => false };
    }
    return env;
  };
  const [seedanceOmniGenerateAudio, setSeedanceOmniGenerateAudio] = useState<boolean>(true);
  const [pixverseGenerateAudio, setPixverseGenerateAudio] = useState<boolean>(false);
  const [klingGenerateAudio, setKlingGenerateAudio] = useState<boolean>(true);
  const [klingShotType, setKlingShotType] = useState<KlingShotType>('customize');
  const [klingNegativePrompt, setKlingNegativePrompt] = useState<string>('');
  const [klingCfgScale, setKlingCfgScale] = useState<number>(0.5);
  const [klingMultiPromptText, setKlingMultiPromptText] = useState<string>('');
  const [klingUseReferenceVideoForO3, setKlingUseReferenceVideoForO3] = useState<boolean>(false);
  const [status, setStatus] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generated, setGenerated] = useState<MediaItem[]>([]);
  const [librarySearch, setLibrarySearch] = useState('');
  const [libraryFrameTarget, setLibraryFrameTarget] = useState<'start' | 'end'>('start');
  const [assetPreview, setAssetPreview] = useState<{ url: string; kind: 'image' | 'video'; title?: string } | null>(null);
  const [guidesOpen, setGuidesOpen] = useState(false);

  const { assets: libraryAssets, isLoading: libraryLoading, error: libraryError } = useLibraryAssets({
    currentProjectName,
    currentProjectPath,
    mediaItems,
    references,
    shotPrompts,
    recentProjects,
  });

  const modelOption = useMemo(() => MODEL_OPTIONS.find((option) => option.id === modelId), [modelId]);
  /** Why the chosen model cannot run here (no key, turned off), or null. */
  const findEngineProblem = (): string | null => {
    const env = runHostEnv(modelId);
    if (modelId !== 'auto') { const host = resolveVideoModelHost(modelId, env); return host.available ? null : host.reason || 'it has no provider here'; }
    try { autoVideoModelPool(AUTO_CANDIDATES, env, autoVideoFallbacksHere(true)); return null; } catch (error) { return error instanceof Error ? error.message : String(error); }
  };
  const engineProblem = findEngineProblem();
  const modelSpec = videoModelSpec(modelId);
  const settingsGroup = modelSpec?.settings;
  const isOmniFlash = settingsGroup === 'gemini-omni';
  const readyForGeneration = apiKeyReady !== false;
  const availableAspectRatios = MODEL_ASPECT_RATIOS[modelId] || ASPECT_RATIOS;
  const supportsVeoElements = settingsGroup === 'veo';
  const supportsKlingAdvanced = settingsGroup === 'kling-o3' || settingsGroup === 'kling-v3';
  const runwayImages = useRunwayImageMode(modelId);
  const supportsStoryboardRefs = Boolean(modelSpec?.storyboardCollage || modelSpec?.references) || runwayImages.usesReferences;
  const usesStoryboardCollageFallback = Boolean(modelSpec?.storyboardCollage);
  const supportsElements = supportsVeoElements || supportsKlingAdvanced;
  const klingSegmentsNow = supportsKlingAdvanced && !burstMode ? parseKlingMultiPrompt(klingMultiPromptText) : [];
  const needsMotionRef = modelSpec?.video === 'required' || (modelSpec?.video === 'when chosen' && klingUseReferenceVideoForO3);
  const supportsMotionReference = Boolean(modelSpec?.video);
  const needsAudio = modelOption?.requiresAudio === true;
  const supportsAudioInput = modelOption?.supportsAudio === true;
  const supportsEndFrame = modelOption?.supportsEndFrame === true || runwayImages.usesEndFrame;
  const hasPrompt = prompt.trim().length > 0;
  const hasStartFrame = Boolean(referenceFile || referenceUrl);
  const hasEndFrame = Boolean(endFrameFile || endFrameUrl);
  // Gemini Omni Flash offers up to 10 s between a start and an end frame (#22).
  const durationConfig = isOmniFlash && hasStartFrame && hasEndFrame
    ? { ...VIDEO_DURATION_OPTIONS[modelId], options: geminiOmniDurationOptions(true) }
    : VIDEO_DURATION_OPTIONS[modelId];
  const hasMotionReference = Boolean(motionReferenceFile || motionReferenceUrl);
  const hasAudioTrack = Boolean(audioFile);
  const omniAudioWarning = isOmniFlash
    ? geminiOmniAudioWarning({ attached: [...(hasAudioTrack ? ['the audio track'] : []), ...(runwayAudioClips.length ? ['the reference audio'] : [])], prompt })
    : null;
  const hasStoryboardReferences = storyboardReferenceAssets.length > 0;
  const hasRequiredImageReference = hasStartFrame || (supportsStoryboardRefs && hasStoryboardReferences);
  const hasSeedanceOmniReference = hasStartFrame || hasMotionReference || hasStoryboardReferences;
  const chosenDurationSeconds = durationConfig.supported
    ? closestDurationOption(durationConfig.options, Number(videoDurationSeconds) || durationConfig.fallback, durationConfig.fallback)
    : durationConfig.fallback;
  // Gemini Omni Flash makes at most 10 s between two frames (#22): the estimate, the prompt and the request use the same length.
  const normalizedDurationSeconds = isOmniFlash
    ? geminiOmniDuration(chosenDurationSeconds, hasStartFrame && hasEndFrame)
    : chosenDurationSeconds;
  const estimatedDurationSeconds = useMemo(() => {
    return normalizedDurationSeconds;
  }, [normalizedDurationSeconds]);
  // Same picks the generate call will send (start frame, end frame, storyboard references).
  const runwayPickedImages = {
    hasStart: Boolean(referenceFile || referenceUrl),
    hasEnd: Boolean(endFrameFile || endFrameUrl),
    // Not referencePreviewUrl: it is declared further down, and reading it here crashed the page as
    // soon as a storyboard reference was added. An uploaded start frame's object URL never equals a
    // reference, so only a picked start frame URL is left out (as generate's dedupe does).
    referenceCount: storyboardReferenceAssets.filter((item) => item.url && item.url !== (referenceFile ? null : referenceUrl)).length,
  };
  // Reference audio (#58): what this model and mode would send, and why the other clips would not.
  const runwayApiModel = isRunwayVideoModel(modelId) ? RUNWAY_API_MODEL[modelId] : null;
  const takesReferenceAudio = Boolean(runwayApiModel && RUNWAY_API_SPECS[runwayApiModel].referenceAudio);
  const runwayAudioPlan = planAudioReferences(runwayAudioClips, runwayApiModel, runwayImages.mode, runwayApiModel ? runwayInputImageCount(runwayApiModel, runwayImages.mode, runwayPickedImages) : 0);
  const libraryAudio = useMemo(() => libraryAssets.flatMap((asset) => (asset.kind === 'audio' && asset.url && isOfferableLibraryAudioUrl(asset.url, asset.origin, asset.projectPath) ? [{ id: asset.id, name: asset.name, url: asset.url }] : [])), [libraryAssets]);
  // At most 9 storyboard references; Runway models allow fewer for some modes and frames.
  // What each path really sends: the storyboard collage has 9 tiles, the start frame among them; Runway models allow
  // fewer for some modes and frames.
  const startFrameTakesSlot = Boolean(referenceFile || referenceUrl);
  const storyboardReferenceCap = modelSpec?.storyboardCollage || modelSpec?.references
    ? Math.min(9, (modelSpec.references ?? 9) - (startFrameTakesSlot ? 1 : 0) - (isOmniFlash && hasEndFrame ? 1 : 0))
    : Math.min(9, runwayReferenceCap(modelId, runwayImages.mode, runwayPickedImages) ?? 9);
  // Runway image tasks share the project's task list but are collected in Images, into the Library (#35).
  const videoPendingTasks = useMemo(() => runwayPendingTasks?.filter((task) => task.kind !== 'image'), [runwayPendingTasks]);
  const runway = useRunwayVideo({ modelId, images: runwayImages, durationSeconds: estimatedDurationSeconds, pickedImages: { ...runwayPickedImages, audioCount: runwayAudioPlan.sent.length }, projectPath: currentProjectPath, setStatus, setIsGenerating, onAdd: (item) => { onAddGeneratedMedia(item); setGenerated((prev) => [item, ...prev].slice(0, 12)); }, pendingTasks: videoPendingTasks, onPendingTasksChange: onRunwayPendingTasksChange, projectMedia: mediaItems, projectShots: shotPrompts });
  // Auto starts with Seedance 2.5, whose price is the one shown.
  const pricedSpec = modelId === 'auto' ? videoModelSpec('seedance-2.5-i2v-fal') : modelSpec;
  const follows = takeFollows(pricedSpec, hasAudioTrack);
  const makesSound = ({ 'kling-o3': klingGenerateAudio, 'kling-v3': klingGenerateAudio, 'ltx-2.3-fast': ltxGenerateAudio, 'ltx-2.3-pro': ltxGenerateAudio, seedance: seedanceGenerateAudio, 'seedance-omni': seedanceOmniGenerateAudio, pixverse: pixverseGenerateAudio } as Record<string, boolean>)[settingsGroup ?? ''] ?? false;
  const takeSeconds = follows ? followedSeconds : estimatedDurationSeconds;
  const pricedGroup = pricedSpec?.settings;
  const pricedResolution = pricedGroup === 'seedance' || pricedGroup === 'seedance-omni' ? seedanceResolution
    : pricedGroup === 'ltx-2.3-fast' || pricedGroup === 'ltx-2.3-pro' ? ltxResolution
    : pricedGroup === 'p-video' ? pVideoResolution : pricedGroup === 'gemini-omni' ? omniResolution : undefined;
  // Without sound, or with a clip, some cost another price; the clip's own seconds are billed too.
  const withClip = hasMotionReference && billsClip(pricedSpec);
  const isSilent = ['kling-o3', 'kling-v3', 'pixverse'].includes(pricedGroup ?? '') && !makesSound;
  const pricing = videoPagePricing(modelId, omniResolution, { seconds: takeSeconds ?? undefined, silent: isSilent, withClip, withAudio: hasAudioTrack && Boolean(pricedSpec?.audio) });
  const billedSeconds = (pricedSpec?.wholeSeconds ? Math.ceil((takeSeconds ?? 1) - 1e-6) : takeSeconds ?? 1) + (withClip ? followedSeconds ?? 0 : 0);
  const pricingKey = pricing && `${pricing.provider} ${pricing.model}`;
  const [generationCostEstimate, listCostEstimate] = useMemo(() => {
    if (runway.costEstimate) return [runway.costEstimate, runway.costEstimate];
    if (!pricing) return [null, null];
    return [costRates, listRates].map((rates) => estimateGenerationCost({
      rates,
      provider: pricing.provider,
      kind: pricing.kind,
      model: pricing.model,
      units: billedSeconds,
    }));
  }, [costRates, listRates, billedSeconds, pricingKey, runway.costEstimate]);
  /** The list price in words, and what of it is not known: for the question of an agent, and for the note here. */
  const listPrice = modelId === 'auto' ? { usd: null, text: 'not known until Auto picks a model; the provider bills it' }
    : !listCostEstimate ? null
    : runway.costEstimate ? { usd: listCostEstimate.providerUsd, text: `about ${formatUsd(listCostEstimate.providerUsd)} (${estimatedDurationSeconds} s, list price)` }
    : takePrice({ spec: pricedSpec, usdPerSecond: listCostEstimate.rate.unitCost, seconds: takeSeconds, follows, resolution: pricedResolution, clipSeconds: withClip ? followedSeconds : undefined });
  /** What can change the price, or what a free model needs: always on screen, as hover does not exist on touch. */
  const generationCostNote = useMemo(() => {
    if (modelSpec?.host === 'local') return 'Download the model in Local AI first.';
    if (!generationCostEstimate) return '';
    return [
      runway.costDetail(formatUnitSummary(generationCostEstimate.units, generationCostEstimate.unitLabel)),
      follows && `The video lasts as long as ${follows === 'audio' ? 'its audio' : 'its reference video'}${takeSeconds === null ? ', and is paid by the second' : ''}.`,
      modelId === 'auto' && 'This is the price of Seedance 2.5: Auto can pick another model, with another price.',
      withClip && (followedSeconds === null ? 'The seconds of the reference video are billed too. Its length could not be read, so this is not the whole price.' : `The ${Number(followedSeconds.toFixed(1))} s of the reference video are billed too, and are in this price.`),
      modelId !== 'auto' && listPrice?.usd === null && takeSeconds !== null && costsMore(pricedSpec, pricedResolution) && `This is the price at ${pricedSpec?.pricedAt}: ${resolutionName(pricedResolution)} costs more.`,
      projectRateNote(generationCostEstimate, listCostEstimate),
    ].filter(Boolean).join(' ');
  }, [modelId, generationCostEstimate, listCostEstimate, listPrice?.usd, follows, takeSeconds, pricedSpec, pricedResolution, modelSpec, runway, withClip, followedSeconds]);
  /** The same take with every model that can make it, by the list prices (#285). */
  const takesStart = modelOption?.supportsImage !== false;
  // In References mode the start frame is the first of them, as in the request (pickRunwayImages).
  const isStartReference = Boolean(runwayApiModel && hasStartFrame && runwayImageModes(runwayApiModel) === 'choose' && runwayImages.usesReferences);
  const otherReferences = runwayPickedImages.referenceCount;
  const followsClip = Boolean(modelSpec?.video) && (modelSpec?.video !== 'when chosen' || klingUseReferenceVideoForO3);
  const takePrices = videoPriceOptions(modelId, videoEngineOptionsFor(modelId), {
    hasStart: hasStartFrame && takesStart && !isStartReference, hasEnd: hasEndFrame && supportsEndFrame && !isStartReference,
    references: supportsStoryboardRefs ? otherReferences + Number(isStartReference) : 0, allowsCollage: true,
    hasAudio: hasAudioTrack && Boolean(modelSpec?.audio), audioClips: runwayAudioPlan.sent.length, hasClip: hasMotionReference && followsClip,
    unused: {
      start: hasStartFrame && !takesStart, end: hasEndFrame && !supportsEndFrame, references: otherReferences > 0 && !supportsStoryboardRefs,
      audio: hasAudioTrack && !modelSpec?.audio, audioClips: runwayAudioClips.length > runwayAudioPlan.sent.length, clip: hasMotionReference && !followsClip,
    },
    isBurst: burstMode, aspectRatio, seconds: chosenDurationSeconds, audioSeconds: follows === 'audio' ? followedSeconds : null, clipSeconds: follows === 'audio' ? null : followedSeconds,
  }, {
    resolutionOf: (group) => (group === 'seedance' || group === 'seedance-omni' ? seedanceResolution : group?.startsWith('ltx-2.3') ? ltxResolution : group === 'p-video' ? pVideoResolution : undefined),
    soundOf: (group) => (group ? ({ 'kling-o3': klingGenerateAudio, 'kling-v3': klingGenerateAudio, 'ltx-2.3-fast': ltxGenerateAudio, 'ltx-2.3-pro': ltxGenerateAudio, seedance: seedanceGenerateAudio, 'seedance-omni': seedanceOmniGenerateAudio, pixverse: pixverseGenerateAudio, veo: true } as Record<string, boolean>)[group] : undefined),
    omniResolution, followsChosenClip: klingUseReferenceVideoForO3, runway: { resolution: runway.resolution, draft: runway.draft, audio: runway.audio },
  }, liveModelEnv(), listRates);
  const takeOtherModel = ({ id, runway: on }: PriceOption) => {
    const [before, resolution, mode] = [modelId, runway.resolution, runwayImages.mode];
    setModelId(id as VideoModelId);
    if (on) { runway.setResolution(on.resolution as typeof resolution); runwayImages.setMode(on.imageMode); }
    return () => { setModelId(before); runway.setResolution(resolution); runwayImages.setMode(mode); };
  };
  const selectedModelBadges = useMemo(() => {
    const durationLabel = durationConfig.supported
      ? `${durationConfig.options[0]}-${durationConfig.options[durationConfig.options.length - 1]}s`
      : follows ? `As long as its ${follows}` : `${durationConfig.fallback}s fixed`;
    const badges = [modelOption?.provider || 'Provider', durationLabel];
    if (modelOption?.requiresImage) {
      badges.push('Start frame required');
    } else if (modelOption?.supportsImage === false) {
      badges.push('Prompt only');
    } else {
      badges.push('Start frame optional');
    }
    if (supportsEndFrame) badges.push('End frame');
    if (needsAudio) {
      badges.push('Audio required');
    } else if (supportsAudioInput) {
      badges.push('Audio optional');
    }
    if (modelSpec?.nativeAudio) badges.push('Native audio');
    return badges;
  }, [durationConfig, modelId, modelOption, needsAudio, supportsAudioInput, supportsEndFrame, follows]);
  const selectedModelGuidance = useMemo(() => {
    if (!modelOption) return 'Select a model to see required inputs before you generate.';
    if (modelSpec?.host === 'local') {
      return 'Runs on your GPU through ComfyUI (download it in Local AI first). Add a start frame for image-to-video, leave it empty for text-to-video. The first run loads the model and takes a while.';
    }
    if (modelSpec?.host === 'machgen') {
      const keyHint = getMachgenApiKey() ? '' : ' Add your MachGen key in Settings → AI providers first.';
      return `${modelSpec.guidance ?? 'Runs on MachGen. Prompt only for text-to-video; add a start frame for image-to-video.'}${keyHint}`;
    }
    if (modelSpec?.guidance) return modelSpec.guidance;
    if (modelOption.requiresImage && supportsEndFrame) {
      return 'Add a start frame; add an end frame only when the final composition needs to land on a specific image.';
    }
    if (modelOption.requiresImage) return 'Add a start frame before generating.';
    if (modelOption.supportsImage === false) return 'Prompt-only model: frame guides are ignored for this engine.';
    if (supportsAudioInput) return 'A prompt is enough; add a frame or audio track only when you need tighter control.';
    return 'A prompt is enough for the first pass. Add a frame when composition or character continuity matters.';
  }, [modelId, modelOption, supportsAudioInput, supportsEndFrame]);
  const generationReadinessItems = useMemo<GenerationReadinessItem[]>(() => {
    const items: GenerationReadinessItem[] = [
      {
        label: 'Prompt',
        detail: hasPrompt ? `${Math.min(prompt.trim().length, 2500)} chars ready` : 'Add the scene description',
        state: hasPrompt ? 'ready' : 'needed',
      },
      {
        label: 'Engine',
        detail: modelOption?.label || 'Choose model',
        state: modelOption ? 'ready' : 'needed',
      },
    ];

    if (isSeedanceOmni(modelId)) {
      items.push({
        label: 'Reference',
        detail: hasSeedanceOmniReference ? 'Reference attached' : 'Add image, video, or storyboard ref',
        state: hasSeedanceOmniReference ? 'ready' : 'needed',
      });
    } else if (modelSpec?.modes.every((mode) => mode === 'reference') || modelOption?.requiresImage) {
      items.push({
        label: 'Start frame',
        detail: hasRequiredImageReference ? 'Image guide ready' : 'Required for this engine',
        state: hasRequiredImageReference ? 'ready' : 'needed',
      });
    } else if (modelOption?.supportsImage === false) {
      items.push({
        label: 'Frame guide',
        detail: 'Not used by this engine',
        state: 'optional',
      });
    } else {
      items.push({
        label: 'Frame guide',
        detail: hasStartFrame ? 'Start frame attached' : 'Optional',
        state: hasStartFrame ? 'ready' : 'optional',
      });
    }

    if (supportsEndFrame) {
      items.push({
        label: 'End frame',
        detail: hasEndFrame ? 'End frame attached' : 'Optional landing frame',
        state: hasEndFrame ? 'ready' : 'optional',
      });
    }

    if (supportsMotionReference) {
      const requiredMotion = needsMotionRef;
      items.push({
        label: isSeedanceOmni(modelId) ? 'Ref video' : 'Motion ref',
        detail: hasMotionReference ? 'Video reference attached' : requiredMotion ? 'Required for this mode' : 'Optional',
        state: hasMotionReference ? 'ready' : requiredMotion ? 'needed' : 'optional',
      });
    }

    if (supportsAudioInput) {
      items.push({
        label: 'Audio',
        detail: hasAudioTrack ? 'Audio attached' : needsAudio ? 'Required for this engine' : 'Optional',
        state: hasAudioTrack ? 'ready' : needsAudio ? 'needed' : 'optional',
      });
    }

    items.push({
      label: 'API',
      detail: runwayApiReadiness(modelId)?.detail ?? engineProblem ?? (readyForGeneration ? 'Keys connected' : 'Connect API keys'),
      state: runwayApiReadiness(modelId)?.state ?? (readyForGeneration && !engineProblem ? 'ready' : 'needed'),
    });

    if (generationCostEstimate) {
      items.push({
        label: 'Cost',
        detail: `${formatUsd(generationCostEstimate.providerUsd)} provider${takeSeconds === null ? ' per second' : ''}`,
        title: rateTitle(generationCostEstimate.rate),
        state: 'ready',
      });
    } else {
      items.push({
        label: 'Cost',
        detail: 'Estimate unavailable',
        state: 'optional',
      });
    }

    return items;
  }, [
    engineProblem,
    generationCostEstimate,
    hasAudioTrack,
    hasEndFrame,
    hasMotionReference,
    hasPrompt,
    hasRequiredImageReference,
    hasSeedanceOmniReference,
    hasStartFrame,
    modelId,
    modelOption,
    needsAudio,
    needsMotionRef,
    prompt,
    readyForGeneration,
    supportsAudioInput,
    supportsEndFrame,
    supportsMotionReference,
  ]);
  const generationBlockers = useMemo(
    () => generationReadinessItems.filter((item) => item.state === 'needed'),
    [generationReadinessItems],
  );
  const readinessLine = useMemo(() => getReadinessLine(generationReadinessItems), [generationReadinessItems]);
  const generationGuideBlockers = useMemo(
    () => generationBlockers.filter((item) => REQUIRED_GUIDE_READINESS_LABELS.has(item.label)),
    [generationBlockers],
  );
  const guideDisclosureStatus = generationGuideBlockers.length > 0
    ? `${generationGuideBlockers.length} required`
    : supportsElements || supportsEndFrame || supportsMotionReference || supportsAudioInput || supportsStoryboardRefs
      ? 'Controls ready'
      : 'Optional';
  const canStartGeneration = generationBlockers.length === 0 && !isGenerating;

  const referencePreviewUrl = useMemo(() => {
    if (referenceFile) return URL.createObjectURL(referenceFile);
    return referenceUrl;
  }, [referenceFile, referenceUrl]);
  const allowFrameGuides = modelOption?.supportsImage !== false;
  const primaryReferenceSourceUrl = allowFrameGuides ? (referencePreviewUrl || referenceUrl || '') : '';
  const storyboardSourceItems = supportsStoryboardRefs
    ? dedupeStoryboardSourceItems([
      ...(primaryReferenceSourceUrl ? [{ url: primaryReferenceSourceUrl, name: 'Start frame' }] : []),
      ...storyboardReferenceAssets.map((item, index) => ({
        url: item.url,
        name: item.name || `Storyboard ${index + 1}`,
      })),
    ])
    : [];
  // PixVerse follows the references that its text names: what is added for it is shown and said (#283).
  const namesImages = pricedGroup === 'pixverse' && !burstMode ? (text: string) => nameEveryPixverseImage(text, Math.min(storyboardSourceItems.length, modelSpec?.references ?? 0)) : undefined;

  const endFramePreviewUrl = useMemo(() => {
    if (endFrameFile) return URL.createObjectURL(endFrameFile);
    return endFrameUrl;
  }, [endFrameFile, endFrameUrl]);

  const motionReferencePreviewUrl = useMemo(() => {
    if (motionReferenceFile) return URL.createObjectURL(motionReferenceFile);
    return motionReferenceUrl;
  }, [motionReferenceFile, motionReferenceUrl]);

  const audioPreviewUrl = useMemo(() => {
    if (audioFile) return URL.createObjectURL(audioFile);
    return null;
  }, [audioFile]);

  const followedUrl = follows === 'audio' ? audioPreviewUrl : follows === 'video' || withClip ? motionReferencePreviewUrl : null;
  useEffect(() => {
    let isCurrent = true;
    setFollowedSeconds(null);
    if (followedUrl) {
      const reading = follows === 'audio' ? readAudioDuration(followedUrl) : measureMedia(followedUrl, 'video').then((file) => file?.seconds);
      void reading.then((seconds) => { if (isCurrent && seconds && Number.isFinite(seconds)) setFollowedSeconds(seconds); });
    }
    return () => { isCurrent = false; };
  }, [followedUrl, follows]);

  useEffect(() => {
    return () => {
      if (referenceFile && referencePreviewUrl) {
        URL.revokeObjectURL(referencePreviewUrl);
      }
    };
  }, [referenceFile, referencePreviewUrl]);

  useEffect(() => {
    return () => {
      if (endFrameFile && endFramePreviewUrl) {
        URL.revokeObjectURL(endFramePreviewUrl);
      }
    };
  }, [endFrameFile, endFramePreviewUrl]);

  useEffect(() => {
    return () => {
      if (motionReferenceFile && motionReferencePreviewUrl) {
        URL.revokeObjectURL(motionReferencePreviewUrl);
      }
    };
  }, [motionReferenceFile, motionReferencePreviewUrl]);

  useEffect(() => {
    return () => {
      if (audioFile && audioPreviewUrl) {
        URL.revokeObjectURL(audioPreviewUrl);
      }
    };
  }, [audioFile, audioPreviewUrl]);

  useEffect(() => {
    if (generationGuideBlockers.length > 0) {
      setGuidesOpen(true);
    }
  }, [generationGuideBlockers.length, modelId]);

  useEffect(() => {
    const prefs = readVideoWorkspaceUiPrefs(uiPrefsScope);
    if (prefs.modelId) {
      setModelId(prefs.modelId);
    }
  }, [uiPrefsScope]);

  useEffect(() => {
    writeVideoWorkspaceUiPrefs(uiPrefsScope, { modelId });
  }, [modelId, uiPrefsScope]);

  useEffect(() => {
    if (!availableAspectRatios.includes(aspectRatio)) {
      setAspectRatio(availableAspectRatios[0]);
    }
  }, [availableAspectRatios, aspectRatio]);

  useEffect(() => {
    const config = VIDEO_DURATION_OPTIONS[modelId];
    if (!config) return;
    const nextValue = config.supported
      ? closestDurationOption(config.options, Number(videoDurationSeconds) || config.fallback, config.fallback)
      : config.fallback;
    if (nextValue !== videoDurationSeconds) {
      setVideoDurationSeconds(nextValue);
    }
  }, [modelId, videoDurationSeconds]);

  useEffect(() => {
    if (!seedImage?.url) return;
    setReferenceUrl(seedImage.url);
    setReferenceFile(null);
    onConsumeSeed?.();
  }, [seedImage, onConsumeSeed]);

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      setStatus('Please enter a prompt.');
      return;
    }
    if (isRunwayVideoModel(modelId) && !hasRunwayApiKey()) {
      setStatus('Add your Runway API key in Settings.');
      return;
    }
    // Same check as the Video Engine picker: stop before anything is sent when the model cannot run.
    const problem = findEngineProblem();
    if (problem) {
      setStatus(modelId === 'auto' ? problem : `${MODEL_OPTIONS.find((option) => option.id === modelId)?.label || modelId} cannot run: ${problem}. Nothing was sent.`);
      return;
    }
    // An audio track attached for another model would be ignored: refused before paying, like reference audio (#70).
    if (isOmniFlash && hasAudioTrack) {
      setStatus(`${omniAudioWarning} Remove the audio track to generate without it. Nothing was sent.`);
      return;
    }
    if (isOmniFlash && hasEndFrame && !hasStartFrame) {
      setStatus(`${GEMINI_OMNI_LABEL} takes an end frame only with a start frame. Add a start frame or remove the end frame. Nothing was sent.`);
      return;
    }
    if (!readyForGeneration && !isRunwayVideoModel(modelId)) {
      setStatus('Connect your API keys to generate video.');
      return;
    }
    if (modelOption?.requiresImage && !referenceFile && !referenceUrl && !(supportsStoryboardRefs && storyboardReferenceAssets.length > 0)) {
      setStatus(`${modelOption.label} requires ${supportsStoryboardRefs ? 'a start frame or storyboard references' : 'a reference image'}.`);
      return;
    }
    const runwayProblem = runwaySettingsProblem(modelId, runwayImages.mode, runway.resolution);
    if (runwayProblem) {
      setStatus(`${runwayProblem} Nothing was sent.`);
      return;
    }
    if (runwayImages.usesReferences && runwayPickedImages.referenceCount > storyboardReferenceCap) {
      setStatus(`${modelOption?.label || 'This model'} takes ${storyboardReferenceCap} storyboard reference${storyboardReferenceCap === 1 ? '' : 's'} here${hasStartFrame ? ' next to the start frame' : ''}; remove ${runwayPickedImages.referenceCount - storyboardReferenceCap}. Nothing was sent.`);
      return;
    }
    // The other reference models cut the list to what they send; say so instead (the cap drops when
    // a start frame is set or the model changes after the list was filled).
    if (supportsStoryboardRefs && !runwayImages.usesReferences && runwayPickedImages.referenceCount > storyboardReferenceCap) {
      setStatus(`${modelOption?.label || 'This model'} takes ${storyboardReferenceCap} storyboard reference${storyboardReferenceCap === 1 ? '' : 's'}${hasStartFrame ? ` next to the start${isOmniFlash && hasEndFrame ? ' and end frames' : ' frame'}` : ''}; remove ${runwayPickedImages.referenceCount - storyboardReferenceCap}. Nothing was sent.`);
      return;
    }
    // Reference audio that would not be sent: refused before paying instead of filming without it.
    const audioBlocked = runwayAudioClips.map((clip) => runwayAudioPlan.notSent[clip.id]).find(Boolean);
    if (audioBlocked) {
      setStatus(`${audioBlocked.replace(/^Not sent: /, '')} Remove the audio clips or change the model or Images mode. Nothing was sent.`);
      return;
    }
    if (isSeedanceOmni(modelId) && !referenceFile && !referenceUrl && !motionReferenceFile && !motionReferenceUrl && storyboardReferenceAssets.length === 0) {
      setStatus(`${modelOption?.label} requires at least one image or video reference.`);
      return;
    }
    if (modelSpec?.modes.every((mode) => mode === 'reference') && !isSeedanceOmni(modelId) && !referenceFile && !referenceUrl && storyboardReferenceAssets.length === 0) {
      setStatus(`${modelOption?.label} requires at least one image reference.`);
      return;
    }
    if (needsAudio && !audioFile) {
      setStatus(`${modelOption?.label || 'This model'} requires an audio track.`);
      return;
    }
    if (needsMotionRef && !motionReferenceFile && !motionReferenceUrl) {
      setStatus(`${modelOption?.label} requires a reference video.`);
      return;
    }

    const burstLimit = burstMode ? getBurstModel(modelId)?.promptLimit : undefined;
    if (burstLimit && prompt.trim().length > burstLimit) {
      setStatus(`Burst Frame prompt has ${prompt.trim().length} characters; ${modelOption?.label || modelId} allows ${burstLimit}. Click "Use Burst prompt" again to fit it.`);
      return;
    }

    setIsGenerating(true);
    setStatus('Starting video generation...');
    try {
      const reference = allowFrameGuides && referenceFile
        ? {
          base64: await fileToBase64(referenceFile),
          mimeType: referenceFile.type || 'image/png',
        }
        : allowFrameGuides && referenceUrl
          ? await getBase64FromUrl(referenceUrl)
          : undefined;
      // One left from another model is neither read nor announced in the prompt.
      const takesEndFrame = allowFrameGuides && supportsEndFrame;
      const endFrameReference = takesEndFrame && endFrameFile
        ? {
          base64: await fileToBase64(endFrameFile),
          mimeType: endFrameFile.type || 'image/png',
        }
        : takesEndFrame && endFrameUrl
          ? await getBase64FromUrl(endFrameUrl)
          : undefined;
      const motionReference = motionReferenceFile
        ? {
          base64: await fileToBase64(motionReferenceFile),
          mimeType: motionReferenceFile.type || 'video/mp4',
        }
        : motionReferenceUrl
          ? await getBase64FromUrl(motionReferenceUrl)
          : undefined;
      const audioReference = needsAudio && audioFile
        ? {
          base64: await fileToBase64(audioFile),
          mimeType: audioFile.type || 'audio/mpeg',
        }
        : undefined;
      const optionalAudioReference = !needsAudio && supportsAudioInput && audioFile
        ? {
          base64: await fileToBase64(audioFile),
          mimeType: audioFile.type || 'audio/mpeg',
        }
        : undefined;
      const storyboardReferencePayloads = storyboardSourceItems.length > 0
        ? await Promise.all(storyboardSourceItems.map((item) => (
          reference && item.url === primaryReferenceSourceUrl
            ? Promise.resolve(reference)
            : getBase64FromUrl(item.url)
        )))
        : [];
      const storyboardCollageReference = usesStoryboardCollageFallback && storyboardSourceItems.length > 1
        ? await buildStoryboardCollage(
          storyboardSourceItems,
          availableAspectRatios.includes(aspectRatio) ? aspectRatio : 'auto',
        )
        : undefined;
      const veoElementReferences = supportsVeoElements && elementReferenceAssets.length > 0
        ? await Promise.all(
          elementReferenceAssets.slice(0, 3).map((item) => getBase64FromUrl(item.url))
        )
        : [];
      const startImage = usesStoryboardCollageFallback
        ? (storyboardCollageReference
          ? { base64: storyboardCollageReference.base64, mimeType: storyboardCollageReference.mimeType }
          : reference || storyboardReferencePayloads[0])
        : reference || veoElementReferences[0];
      const elementHint = supportsElements && elements.length > 0
        ? `Include elements: ${elements.join(', ')}.`
        : '';
      const elementReferenceHint = supportsVeoElements && elementReferenceAssets.length > 0
        ? `Element reference anchors: ${elementReferenceAssets.slice(0, 3).map((item, index) => `${index + 1}) ${safeReferenceName(item.name) || `Reference ${index + 1}`}`).join('; ')}.`
        : '';
      // They take the place of the text: only when their box is on screen, and never in a Burst Frame.
      const klingMultiPrompt = klingSegmentsNow;
      // Runway models in reference mode (and Gen-4.5) send no end frame, so they get no end-frame hint.
      const endFrameHint = endFrameReference
        ? 'End frame reference provided; match the ending composition and lighting.'
        : '';
      const activeFormat = productionFormatId ? getProductionFormat(productionFormatId) : null;
      const structured = !burstMode && smartPromptStructure && prompt.trim()
        ? structurePromptForModel(`${modelId} ${modelOption?.label || ''}`, prompt.trim(), 'video', { formatSuffix: activeFormat?.lookSuffix, appendDefaultStyle: !activeFormat })
        : null;
      // Burst Frame prompts carry their own numbered shot list: never append or reshape.
      const finalPrompt = burstMode
        ? prompt.trim()
        : [structured ? structured.prompt : [prompt.trim(), activeFormat?.lookSuffix].filter(Boolean).join('. '), elementHint, elementReferenceHint, endFrameHint].filter(Boolean).join(' ');
      if (structured && structured.notes.length > 0) setStatus(structured.notes.join(' '));

      let item: MediaItem;
      // Auto picks only cloud models that can run with the saved keys (see autoVideoModelPool).
      const autoHasStartFrame = Boolean(reference || startImage);
      const autoPool = modelId === 'auto'
        ? autoVideoModelPool(AUTO_CANDIDATES, runHostEnv('auto'), autoVideoFallbacksHere(autoHasStartFrame))
        : null;
      // The ranking knows models by their Filming ids; pickWithRankingIds translates.
      const autoPick = autoPool
        ? pickWithRankingIds(autoPool.pool, autoPool.fallback, VIDEO_WORKSPACE_RANKING_IDS, (available, fallback) => pickVideoModel({
          prompt: finalPrompt,
          hasStartFrame: autoHasStartFrame,
          referenceCount: storyboardReferencePayloads.length,
          durationSeconds: normalizedDurationSeconds,
        }, available, fallback))
        : null;
      const resolvedModelId: VideoModelId = autoPick ? autoPick.model : modelId;
      // Auto may have picked a model that takes no end frame.
      const pickedPrompt = endFrameHint && autoPick && !videoModelSpec(resolvedModelId)?.end ? finalPrompt.replace(endFrameHint, '').trim() : finalPrompt;
      // Per-model shaping happens last, once the model is known (see PromptPreview under the prompt box).
      const shapedPrompt = burstMode ? finalPrompt : adaptPromptForModel(resolvedModelId, pickedPrompt, { kind: 'video', aspectRatio, hasReferences: Boolean(reference || startImage), durationSeconds: normalizedDurationSeconds });
      if (autoPick) setStatus(`Auto picked ${MODEL_OPTIONS.find((option) => option.id === resolvedModelId)?.label || resolvedModelId}: ${autoPick.reason}`);
      if (isRunwayVideoModel(resolvedModelId)) {
        const referenceAudio = runwayAudioPlan.sent.length ? await audioReferencePayloads(runwayAudioPlan.sent, getBase64FromUrl) : undefined;
        item = await runway.generate(resolvedModelId, { prompt: shapedPrompt, image: reference, endImage: endFrameReference, referenceImages: storyboardReferencePayloads, referenceAudio, aspectRatio, duration: normalizedDurationSeconds });
      } else {
        if (videoModelSpec(resolvedModelId)?.settings === 'magi') setStatus(`MAGI-2: ${describeMagi2Cost(normalizedDurationSeconds)} will be billed by the provider…`);
        item = await generateVideo(videoPageJob({
          modelId: resolvedModelId,
          prompt: shapedPrompt,
          duration: normalizedDurationSeconds,
          aspectRatio,
          availableAspectRatios,
          startImage,
          startImageSource: primaryReferenceSourceUrl,
          startImageUrl: referenceUrl,
          endImage: endFrameReference,
          supportsEndFrame,
          references: storyboardSourceItems.map((source, index) => ({ ...source, payload: storyboardReferencePayloads[index] })),
          motionVideo: motionReference,
          audio: audioReference ?? optionalAudioReference,
          burstMode,
          kling: { negativePrompt: klingNegativePrompt.trim(), cfgScale: klingCfgScale, multiPrompt: klingMultiPrompt, shotType: klingShotType, useReferenceVideo: klingUseReferenceVideoForO3 },
          settings: {
            ltxResolution, ltxFps, ltxCameraMotion, ltxGenerateAudio, pVideoResolution, pVideoFps, pVideoDraftMode, pVideoPromptUpsampling, omniResolution,
            seedanceResolution, seedanceGenerateAudio, seedanceOmniGenerateAudio, pixverseGenerateAudio, klingGenerateAudio,
          },
          onStatus: setStatus,
        }));
      }

      const itemWithMeta = { ...item, generatedBy: isRunwayVideoModel(resolvedModelId) ? item.generatedBy : modelOption?.label };
      onAddGeneratedMedia(itemWithMeta);
      setGenerated((prev) => [itemWithMeta, ...prev].slice(0, 12));
      setStatus('Video generated and added to your project.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Video generation failed.');
    } finally {
      setIsGenerating(false);
    }
  };

  const latestResults = useMemo(() => {
    const projectVideos = mediaItems.filter((item) => item.type === 'video');
    const combined = [...generated, ...projectVideos];
    const seen = new Set<string>();
    const unique: MediaItem[] = [];
    for (const item of combined) {
      if (seen.has(item.url)) continue;
      seen.add(item.url);
      unique.push(item);
    }
    return unique.slice(0, 12);
  }, [generated, mediaItems]);

  // "From library" under the Start/End frame slots: images and Concept references, this project first.
  const [framePickerFor, setFramePickerFor] = useState<'start' | 'end' | null>(null);
  // A frame set or cleared any other way (upload, Library assets, MCP) closes a picker left open,
  // so it does not pop up again when the frame is cleared later.
  useEffect(() => { setFramePickerFor(null); }, [referenceFile, referenceUrl, endFrameFile, endFrameUrl]);
  const libraryImages = useMemo(() => libraryImagesFromAssets(libraryAssets), [libraryAssets]);

  const filteredLibraryAssets = useMemo(() => {
    const term = librarySearch.trim().toLowerCase();
    return libraryAssets.filter((asset) => {
      // Same URL rules as the pickers: a recent project's files only from inside its own folder.
      if (asset.url && !isOfferableLibraryUrl(asset.url, asset.origin, asset.projectPath)) return false;
      if (term && !asset.name.toLowerCase().includes(term) && !asset.projectName.toLowerCase().includes(term)) {
        return false;
      }
      return true;
    });
  }, [libraryAssets, librarySearch]);

  /** Burst Frame "Apply": prompt verbatim, 5 s (or the model's nearest length), audio off, matching aspect. */
  const applyBurstPrompt = ({ prompt: burstPrompt, aspectRatio: burstAspect, durationSeconds = 5 }: { prompt: string; aspectRatio?: string; durationSeconds?: number }) => {
    setPrompt(burstPrompt);
    setVideoDurationSeconds(durationSeconds);
    setSeedanceGenerateAudio(false);
    setSeedanceOmniGenerateAudio(false);
    setKlingGenerateAudio(false);
    setLtxGenerateAudio(false);
    setPixverseGenerateAudio(false);
    if (burstAspect && (availableAspectRatios as string[]).includes(burstAspect)) setAspectRatio(burstAspect as AspectRatioOption);
  };

  // MCP (video_gen_* tools): settings and buttons of this page as live commands.
  const fileFromUrl = async (url: string, name: string, fallbackType: string) => {
    const response = await fetch(readableToSend(url));
    if (!response.ok) throw new Error(`Could not load ${url}.`);
    const blob = await response.blob();
    return new File([blob], name, { type: blob.type || fallbackType });
  };
  const libraryRef = async (assetId: unknown) => {
    const asset = libraryAssets.find((item) => item.id === assetId) ?? mediaItems.find((item) => item.id === assetId);
    if (!asset?.url) throw new Error(`Library asset ${String(assetId)} not found.`);
    await allowLibraryItem(asset.url);
    return { id: asset.id, name: asset.name, url: asset.url };
  };
  useLivePage('video_gen', {
    settings: {
      prompt: { value: prompt, set: setPrompt, type: 'string' },
      modelId: { value: modelId, set: setModelId, type: 'string', options: stillOffered(MODEL_OPTIONS).map((option) => option.id) },
      aspectRatio: { value: aspectRatio, set: setAspectRatio, type: 'string', options: ASPECT_RATIOS },
      videoDurationSeconds: { value: videoDurationSeconds, set: setVideoDurationSeconds, type: 'number', min: 1, max: 60 },
      burstMode: { value: burstMode, set: setBurstMode, type: 'boolean' },
      referenceUrl: { value: referenceFile ? 'local file' : referenceUrl, set: ((value: string) => { const url = agentMediaUrl(value, currentProjectPath); setReferenceFile(null); setReferenceUrl(url); }) as never, type: 'string' },
      endFrameUrl: { value: endFrameFile ? 'local file' : endFrameUrl, set: ((value: string) => { const url = agentMediaUrl(value, currentProjectPath); setEndFrameFile(null); setEndFrameUrl(url); }) as never, type: 'string' },
      motionReferenceUrl: { value: motionReferenceFile ? 'local file' : motionReferenceUrl, set: ((value: string) => { const url = agentMediaUrl(value, currentProjectPath, 'video'); setMotionReferenceFile(null); setMotionReferenceUrl(url); }) as never, type: 'string' },
      elements: { value: elements, set: setElements, type: 'json' },
      ltxResolution: { value: ltxResolution, set: setLtxResolution, type: 'string', options: ['1080p', '2k', '4k'] },
      ltxFps: { value: ltxFps, set: setLtxFps, type: 'number', options: [24, 25, 48, 50] },
      ltxCameraMotion: { value: ltxCameraMotion, set: setLtxCameraMotion, type: 'string', options: [...LTX_CAMERA_MOTIONS] },
      ltxGenerateAudio: { value: ltxGenerateAudio, set: setLtxGenerateAudio, type: 'boolean' },
      pVideoResolution: { value: pVideoResolution, set: setPVideoResolution, type: 'string', options: ['720p', '1080p'] },
      omniResolution: { value: omniResolution, set: setOmniResolution, type: 'string', options: [...GEMINI_OMNI_RESOLUTIONS] },
      pVideoFps: { value: pVideoFps, set: setPVideoFps, type: 'number', options: [24, 48] },
      pVideoDraftMode: { value: pVideoDraftMode, set: setPVideoDraftMode, type: 'boolean' },
      pVideoPromptUpsampling: { value: pVideoPromptUpsampling, set: setPVideoPromptUpsampling, type: 'boolean' },
      seedanceGenerateAudio: { value: seedanceGenerateAudio, set: setSeedanceGenerateAudio, type: 'boolean' },
      seedanceResolution: { value: seedanceResolution, set: setSeedanceResolution, type: 'string', options: ['480p', '720p', '1080p', '4k'] },
      seedanceOmniGenerateAudio: { value: seedanceOmniGenerateAudio, set: setSeedanceOmniGenerateAudio, type: 'boolean' },
      pixverseGenerateAudio: { value: pixverseGenerateAudio, set: setPixverseGenerateAudio, type: 'boolean' },
      klingGenerateAudio: { value: klingGenerateAudio, set: setKlingGenerateAudio, type: 'boolean' },
      klingShotType: { value: klingShotType, set: setKlingShotType, type: 'string', options: [...KLING_SHOT_TYPES] },
      klingNegativePrompt: { value: klingNegativePrompt, set: setKlingNegativePrompt, type: 'string' },
      klingCfgScale: { value: klingCfgScale, set: setKlingCfgScale, type: 'number', min: 0, max: 1 },
      klingMultiPromptText: { value: klingMultiPromptText, set: setKlingMultiPromptText, type: 'string' },
      klingUseReferenceVideoForO3: { value: klingUseReferenceVideoForO3, set: setKlingUseReferenceVideoForO3, type: 'boolean' },
      librarySearch: { value: librarySearch, set: setLibrarySearch, type: 'string' },
    },
    info: () => ({
      status,
      isGenerating,
      normalizedDurationSeconds,
      costEstimate: generationCostEstimate,
      listPrice,
      priceComparison: priceSummary(takePrices),
      // What goes with the request and is no setting: read before paying.
      sends: [
        `Length: ${takeSeconds === null ? 'as long as its' : `${Number(takeSeconds.toFixed(1))} s${follows ? ', as long as its' : ''}`}${follows ? ` ${follows === 'audio' ? 'audio' : 'reference video'}` : ''}`,
        ...(pricedResolution ? [`Resolution: ${pricedResolution}`] : []),
        ...(makesSound ? ['Sound: on'] : []),
        ...(audioFile ? [`Audio: ${quotedName(audioFile.name)} (${Math.round(audioFile.size / 1024)} KB)`] : []),
        ...(storyboardReferenceAssets.length ? [`Reference images: ${storyboardReferenceAssets.map((item) => quotedName(item.name)).join(', ')}`] : []),
        ...(elementReferenceAssets.length ? [`Elements: ${elementReferenceAssets.map((item) => quotedName(item.name)).join(', ')}`] : []),
        ...(runwayAudioClips.length ? [`Reference audio: ${runwayAudioClips.map((clip) => quotedName(clip.label)).join(', ')}`] : []),
        ...(referenceFile || referenceUrl ? [`Start frame: ${fileLabel(referenceFile, referenceUrl)}`] : []),
        ...(endFrameFile || endFrameUrl ? [`End frame: ${fileLabel(endFrameFile, endFrameUrl)}`] : []),
        ...(motionReferenceFile || motionReferenceUrl ? [`Reference video: ${fileLabel(motionReferenceFile, motionReferenceUrl)}`] : []),
        ...(supportsElements && elements.length ? [`Elements named in the text: ${elements.map(quotedName).join(', ')}`] : []),
        ...(supportsKlingAdvanced && klingNegativePrompt.trim() ? [`Negative prompt: ${klingNegativePrompt.trim()}`] : []),
      ],
      sendsKey: [
        [audioFile, referenceFile, endFrameFile, motionReferenceFile].map(fileKey),
        [storyboardReferenceAssets, elementReferenceAssets, runwayAudioClips].map((items) => items.map(({ url }) => addressNumber(url))),
      ],
      // Kling films its segments instead of the prompt (handleGenerate).
      ...(klingSegmentsNow.length ? { promptSent: [`Kling films these ${klingSegmentsNow.length} segments, not the prompt:`, ...klingSegmentsNow.map(({ prompt: text, duration }, index) => `Segment ${index + 1}${duration ? ` (${duration} s)` : ''}: ${text}`)] } : {}),
      ...(namesImages ? { promptSent: [namesImages(prompt.trim())] } : {}),
      readiness: generationReadinessItems,
      audioTrack: audioFile ? audioFile.name : null,
      elementReferences: elementReferenceAssets.map((item) => ({ ...item, url: urlForState(item.url) })),
      storyboardReferences: storyboardReferenceAssets.map((item) => ({ ...item, url: urlForState(item.url) })),
      latestResults: latestResults.map(({ id, name, url, generatedBy }) => ({ id, name, url, generatedBy })),
      library: filteredLibraryAssets.slice(0, 40).map(({ id, name, url, kind, projectName }) => ({ id, name, url, kind, projectName })),
      catalogs: {
        models: stillOffered(MODEL_OPTIONS).map((option) => ({ ...option, aspectRatios: MODEL_ASPECT_RATIOS[option.id] ?? ASPECT_RATIOS, durations: VIDEO_DURATION_OPTIONS[option.id] ?? null, pricing: videoPagePricing(option.id, omniResolution) ?? null })),
      },
    }),
    actions: {
      generate: () => handleGenerate(),
      set_frame: async (args) => {
        const target = String(args.target ?? 'start');
        const source = String(args.url ?? args.imagePath ?? args.videoPath ?? '');
        const asset = args.mediaId ? await libraryRef(args.mediaId) : null;
        const url = asset?.url ?? agentMediaUrl(source, currentProjectPath, target === 'motion' ? 'video' : 'image');
        if (target === 'start') { setReferenceFile(null); setReferenceUrl(url || null); }
        else if (target === 'end') { setEndFrameFile(null); setEndFrameUrl(url || null); }
        else if (target === 'motion') { setMotionReferenceFile(null); setMotionReferenceUrl(url || null); }
        else throw new Error('target must be start, end or motion.');
        return { target, url: url || null };
      },
      set_audio: async (args) => {
        const url = agentMediaUrl(String(args.url ?? args.audioPath ?? ''), currentProjectPath, 'audio') || (args.mediaId ? (await libraryRef(args.mediaId)).url : '');
        if (!url) { setAudioFile(null); return { audio: null }; }
        const file = await fileFromUrl(url, String(args.name ?? 'audio-track'), 'audio/mpeg');
        setAudioFile(file);
        return { audio: file.name };
      },
      add_storyboard_reference: async (args) => {
        const asset = await libraryRef(args.mediaId);
        // Refuse when full; never drop references already picked.
        setStoryboardReferenceAssets((prev) => (prev.some((item) => item.id === asset.id) || prev.length >= storyboardReferenceCap ? prev : [...prev, asset]));
      },
      remove_storyboard_reference: (args) => setStoryboardReferenceAssets((prev) => prev.filter((item) => item.id !== args.mediaId)),
      add_element_reference: async (args) => {
        const asset = await libraryRef(args.mediaId);
        setElementReferenceAssets((prev) => (prev.some((item) => item.id === asset.id) ? prev : [...prev, asset].slice(0, 3)));
      },
      remove_element_reference: (args) => setElementReferenceAssets((prev) => prev.filter((item) => item.id !== args.mediaId)),
      burst_analyze: async () => {
        const source = referenceFile
          ? { base64: await fileToBase64(referenceFile), mimeType: referenceFile.type || 'image/png' }
          : referenceUrl ? await getBase64FromUrl(referenceUrl) : null;
        if (!source) throw new Error('Set a start frame first (set_frame).');
        const parsed = parseBurstAnalysis(await analyzeImage(BURST_ANALYSIS_INSTRUCTION, { base64: source.base64, mimeType: source.mimeType || 'image/png' }));
        if (!parsed) throw new Error('The image analysis returned no usable result.');
        return parsed;
      },
      burst_apply: (args) => {
        const base = {
          continuity: String(args.continuity ?? ''),
          style: String(args.style ?? ''),
          shots: Array.isArray(args.shots) ? (args.shots as string[]) : undefined,
          subjectKind: (args.subjectKind as BurstSubjectKind) || 'person',
          lighting: (args.lighting as BurstLighting) || 'continuous',
          compact: args.compact === true,
        };
        const requestedAspect = typeof args.aspectRatio === 'string' ? args.aspectRatio : undefined;
        // MiniMax and other limited models: their clip length, numbering and prompt limit.
        const profile = getBurstModel(modelId);
        const fitted = profile ? buildBurstPromptForModel(profile.id, base, { aspectRatio: requestedAspect }) : null;
        const durationSeconds = fitted ? fitted.params.durationSeconds : durationConfig.supported ? nearestBurstDuration(durationConfig.options) : 5;
        const burstPrompt = fitted ? fitted.prompt : buildBurstFramePrompt({ ...base, durationSeconds });
        setBurstMode(true);
        applyBurstPrompt({ prompt: burstPrompt, aspectRatio: requestedAspect, durationSeconds });
        return { prompt: burstPrompt, durationSeconds, promptFormat: fitted?.format ?? (base.compact ? 'compact' : 'full'), promptLimit: profile?.promptLimit ?? null, check: checkBurstFramePrompt(burstPrompt, { maxChars: profile?.promptLimit }) };
      },
    },
  });

  return (
    <div className="studio-workspace p-6 h-full overflow-auto">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
          <section className="app-panel p-6 space-y-5">
            <div className="workspace-hero">
              <div className="workspace-hero__content">
                <div className="workspace-hero__eyebrow">AI video generation</div>
                <h2 className="workspace-hero__title">Create Videos</h2>
                <p className="workspace-hero__body">
                  Compose the scene, choose the engine, then add only the guides the model needs.
                </p>
              </div>
              <div className="workspace-hero__icon apple-symbol">
                <VideoIcon className="w-6 h-6" />
              </div>
            </div>

            <div className="grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.9fr)]">
              <div className="app-card p-5 space-y-4">
                <div>
                  <div className="text-xs uppercase tracking-[0.12em] text-gray-500">Main Idea</div>
                  <p className="mt-1 text-sm text-gray-400">
                    Write what should happen in the clip. This should be enough for a first result.
                  </p>
                </div>
                <label className="flex items-start gap-2 text-xs text-gray-300" data-automation-id="burst-frame.toggle">
                  <input type="checkbox" className="mt-0.5" checked={burstMode} onChange={(event) => setBurstMode(event.target.checked)} />
                  <span>
                    20 camera angles from one image (Burst Frame)
                    <span className="block text-[11px] text-gray-500">One silent clip of about 5 seconds with hard cuts. You pay for one video.</span>
                  </span>
                </label>
                {burstMode && (
                  <BurstFramePanel
                    startImage={{ file: referenceFile, url: referenceUrl }}
                    prompt={prompt}
                    aspectOptions={availableAspectRatios as string[]}
                    modelLabel={modelOption?.label}
                    modelId={modelId}
                    durationOptions={durationConfig.supported ? durationConfig.options : undefined}
                    modelSupportsImage={modelId === 'auto' || Boolean(modelOption?.supportsImage)}
                    analysisReady={readyForGeneration}
                    onPickImageModel={() => setModelId('seedance-25-i2v-fal')}
                    onApply={applyBurstPrompt}
                  />
                )}
                <div>
                  <label className="text-xs uppercase tracking-[0.12em] text-gray-500">What Should The Video Show?</label>
                  <textarea
                    value={prompt}
                    onChange={(event) => setPrompt(event.target.value)}
                    placeholder="Describe the action, subject, mood, and camera feel..."
                    className="app-textarea mt-2 h-32"
                  />
                  {!burstMode && <PromptPreview modelId={modelId} modelLabel={modelOption?.label} prompt={prompt} kind="video" aspectRatio={aspectRatio} hasReferences={Boolean(referenceFile)} durationSeconds={normalizedDurationSeconds} finish={namesImages} />}
                </div>
              </div>

              <div className="app-card p-5 space-y-4">
                <div>
                  <div className="text-xs uppercase tracking-[0.12em] text-gray-500">Quick Setup</div>
                  <p className="mt-1 text-sm text-gray-400">
                    Choose the engine, clip format, and duration. Model-specific controls stay below.
                  </p>
                </div>
              <div>
                <label className="text-xs uppercase tracking-[0.12em] text-gray-500">Video Engine</label>
                <div className="mt-2">
                  <ModelPicker
                    options={videoEngineOptionsFor(modelId)}
                    value={modelId}
                    onChange={(id) => setModelId(id as VideoModelId)}
                    group={(list, selected) => groupVideoModels(list, selected, liveModelEnv(), (id) => AUTO_CANDIDATES.includes(id as VideoModelId))}
                    prices={takePrices}
                    testId="video-model-picker"
                    minWidthClass="min-w-0"
                  />
                </div>
              </div>
              <RunwayModelOptions runway={runway} />
              <div className="video-model-summary">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] uppercase tracking-[0.14em] text-gray-500">Selected model</div>
                    <div className="text-sm font-semibold text-gray-100">{modelOption?.label || 'Unknown model'}</div>
                  </div>
                </div>
                <p className="mt-2 text-sm text-gray-300">{selectedModelGuidance}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {selectedModelBadges.map((badge) => (
                    <span key={badge} className="video-model-tag">{badge}</span>
                  ))}
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="text-xs uppercase tracking-[0.12em] text-gray-500">Format</label>
                <div className="flex flex-wrap gap-2 mt-2">
                  {availableAspectRatios.map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => setAspectRatio(ratio)}
                      className={`app-button ${aspectRatio === ratio ? 'app-primary' : 'app-secondary'} text-xs`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
                {MODEL_ASPECT_RATIOS[modelId]?.length !== ASPECT_RATIOS.length && (
                  <p className="text-[11px] text-gray-500 mt-2">Aspect ratios vary by model.</p>
                )}
              </div>
              <div>
                <label className="text-xs uppercase tracking-[0.12em] text-gray-500">Duration</label>
                <select
                  value={normalizedDurationSeconds}
                  onChange={(event) => setVideoDurationSeconds(Number(event.target.value) || durationConfig.fallback)}
                  disabled={!durationConfig.supported || Boolean(follows)}
                  className="app-select mt-2 disabled:opacity-60"
                >
                  {durationConfig.options.map((seconds) => (
                    <option key={seconds} value={seconds}>
                      {!follows ? `${seconds}s` : takeSeconds === null ? `As long as its ${follows}` : `${Number(takeSeconds.toFixed(1))}s`}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-gray-500 mt-2">
                  {follows ? `The same length as its ${follows === 'audio' ? 'audio' : 'reference video'}.` : durationConfig.supported
                    ? 'Adjustable for this model.'
                    : `Fixed by provider (uses ${durationConfig.fallback}s).`}
                </p>
              </div>
              </div>
            </div>
            </div>

            <details
              className="guides-disclosure group"
              open={guidesOpen}
              onToggle={(event) => setGuidesOpen(event.currentTarget.open)}
            >
              <summary className="guides-disclosure__summary">
                <div className="guides-disclosure__label">
                  <svg className="guides-disclosure__chevron transition-transform group-open:rotate-90" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z" clipRule="evenodd" /></svg>
                  <span>Guides, References & Advanced Controls</span>
                  <span className="guides-disclosure__hint">frames, elements, motion, model-specific settings</span>
                </div>
                <span className={`guides-disclosure__status ${generationGuideBlockers.length > 0 ? 'guides-disclosure__status--needed' : 'guides-disclosure__status--ready'}`}>
                  {guideDisclosureStatus}
                </span>
              </summary>
              <div className="mt-3 space-y-5 animate-in fade-in slide-in-from-top-2 duration-300">

            {supportsElements && (
              <div className="app-panel p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs uppercase tracking-[0.2em] text-gray-400">Elements</div>
                  <span className="text-[10px] text-gray-500">{supportsVeoElements ? 'Added to the text of Veo and Kling' : 'Added to the text'}</span>
                </div>
                <div className="flex gap-2">
                  <input
                    value={elementsInput}
                    onChange={(event) => setElementsInput(event.target.value)}
                    placeholder="Add element (e.g., neon signs, rain)"
                    className="app-input flex-1"
                  />
                  <button
                    className="app-button app-secondary text-xs"
                    type="button"
                    onClick={() => {
                      const next = elementsInput.trim();
                      if (!next) return;
                      setElements((prev) => [...prev, next]);
                      setElementsInput('');
                    }}
                  >
                    Add
                  </button>
                </div>
                {elements.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {elements.map((item, index) => (
                      <button
                        key={`${item}-${index}`}
                        className="text-xs bg-indigo-600/30 text-indigo-200 px-3 py-1 rounded-full"
                        onClick={() => setElements((prev) => prev.filter((_, i) => i !== index))}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                )}
                {supportsVeoElements && (
                  <div className="rounded-lg border border-gray-700 bg-gray-900/40 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[11px] uppercase tracking-[0.2em] text-gray-500">Veo Element References</div>
                      <span className="text-[10px] text-gray-500">{elementReferenceAssets.length}/3</span>
                    </div>
                    <div className="text-[11px] text-gray-500">
                      Up to 3 images (library, upload, or “Add as Element Ref” in Library assets). Veo takes one image: without a start frame the first one becomes the start frame; the others only add their names to the prompt.
                    </div>
                    <ReferenceImageAdder
                      images={libraryImages}
                      remaining={3 - elementReferenceAssets.length}
                      selectedUrls={elementReferenceAssets.map((item) => item.url)}
                      pickerTitle="Add Veo element references"
                      testIdPrefix="video-gen.element-refs"
                      onAdd={(items) => setElementReferenceAssets((prev) => [...addReferenceImages(prev, items.map((item, index) => ({ id: `picked-element-${Date.now()}-${index}`, name: item.name, url: item.url })), 3)])}
                    />
                    {elementReferenceAssets.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {elementReferenceAssets.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            className="text-xs bg-cyan-600/20 text-cyan-200 px-3 py-1 rounded-full"
                            onClick={() => setElementReferenceAssets((prev) => prev.filter((entry) => entry.id !== item.id))}
                          >
                            {item.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {supportsKlingAdvanced && (
              <div className="app-panel p-4 space-y-3">
                <div className="text-xs uppercase tracking-[0.2em] text-gray-400">Kling Advanced</div>
                <div className="grid gap-3 md:grid-cols-2">
                  <div>
                    <label className="text-[10px] text-gray-400">Shot Type</label>
                    <select
                      value={klingShotType}
                      onChange={(event) => setKlingShotType(event.target.value as KlingShotType)}
                      className="app-select mt-1"
                    >
                      {KLING_SHOT_TYPES.map((type) => <option key={type} value={type}>{KLING_SHOT_TYPE_LABELS[type]}</option>)}
                    </select>
                  </div>
                  <label className="text-xs text-gray-300 flex items-center gap-2 mt-5">
                    <input
                      type="checkbox"
                      checked={klingGenerateAudio}
                      onChange={(event) => setKlingGenerateAudio(event.target.checked)}
                    />
                    Generate audio
                  </label>
                </div>
                <textarea
                  value={klingMultiPromptText}
                  onChange={(event) => setKlingMultiPromptText(event.target.value)}
                  placeholder="Multi-shot (optional), filmed instead of the text: one segment per line, e.g. 2|Push in to subject"
                  className="app-textarea h-20"
                />
                {settingsGroup === 'kling-o3' && (
                  <label className="text-xs text-gray-300 flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={klingUseReferenceVideoForO3}
                      onChange={(event) => setKlingUseReferenceVideoForO3(event.target.checked)}
                    />
                    Use motion reference video in O3 reference mode
                  </label>
                )}
                {settingsGroup === 'kling-v3' && (
                  <div className="grid gap-3 md:grid-cols-3">
                    <input
                      value={klingNegativePrompt}
                      onChange={(event) => setKlingNegativePrompt(event.target.value)}
                      placeholder="Negative prompt"
                      className="app-input"
                    />
                    <input
                      type="number"
                      min={0}
                      max={1}
                      step={0.05}
                      value={klingCfgScale}
                      onChange={(event) => setKlingCfgScale(Number(event.target.value))}
                      placeholder="CFG scale"
                      className="app-input"
                    />
                  </div>
                )}
              </div>
            )}

            {supportsStoryboardRefs && (
              <div className="app-panel p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs uppercase tracking-[0.2em] text-gray-400">Storyboard References</div>
                  <span className="text-[10px] text-gray-500">{storyboardReferenceAssets.length}/{storyboardReferenceCap}</span>
                </div>
                <p className="text-[11px] text-gray-500">
                  {usesStoryboardCollageFallback
                    ? 'Add multiple library frames to auto-build a storyboard collage for Seedance multi-shot prompting.'
                    : isOmniFlash
                      ? `Sent to Gemini as reference images (cast, location, props), up to ${GEMINI_OMNI_MAX_IMAGES} images with the frames. A line saying what each image is, by its name here, is added to the prompt.`
                    : isRunwayVideoModel(modelId)
                      ? 'Sent to Runway as reference images (cast, location, props).'
                      : isSeedanceOmni(modelId)
                      ? 'Start frame, storyboard frames, optional reference video, and optional audio are sent as native Seedance Omni references.'
                      : 'Image 1 (your start frame, or the first reference image) is the subject; the others are backgrounds. Mention them in the prompt as Image 1, Image 2…; any you leave out are added at the end of the prompt.'}
                </p>
                {storyboardReferenceAssets.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {storyboardReferenceAssets.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="text-xs bg-emerald-600/20 text-emerald-200 px-3 py-1 rounded-full"
                        onClick={() => setStoryboardReferenceAssets((prev) => prev.filter((entry) => entry.id !== item.id))}
                      >
                        {item.name}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-gray-700 p-3 text-[11px] text-gray-500">
                    Add images from the library or upload them to build the reference stack.
                  </div>
                )}
                <ReferenceImageAdder
                  images={libraryImages}
                  remaining={storyboardReferenceCap - storyboardReferenceAssets.length}
                  selectedUrls={storyboardReferenceAssets.map((item) => item.url)}
                  pickerTitle="Add storyboard references"
                  testIdPrefix="video-gen.storyboard-refs"
                  onAdd={(items) => setStoryboardReferenceAssets((prev) => [...addReferenceImages(prev, items.map((item, index) => ({ id: `picked-storyboard-${Date.now()}-${index}`, name: item.name, url: item.url })), storyboardReferenceCap)])}
                />
              </div>
            )}

            {(takesReferenceAudio || runwayAudioClips.length > 0) && (
              <div className="app-panel p-4 space-y-3" data-testid="video-gen.reference-audio-panel">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs uppercase tracking-[0.2em] text-gray-400">Reference Audio</div>
                  <span className="text-[10px] text-gray-500">{runwayAudioPlan.sent.length}/{runwayAudioClips.length} sent</span>
                </div>
                <AudioReferenceList
                  clips={runwayAudioClips}
                  onChange={setRunwayAudioClips}
                  plan={runwayAudioPlan}
                  limitText={audioReferenceLimitText(runwayApiModel)}
                  libraryAudio={libraryAudio}
                  testIdPrefix="video-gen.reference-audio"
                />
              </div>
            )}

            {(settingsGroup === 'ltx-2.3-fast' || settingsGroup === 'ltx-2.3-pro') && (
              <div className="app-panel p-4 space-y-3">
                <div className="text-xs uppercase tracking-[0.2em] text-gray-400">LTX 2.3 Controls</div>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                  <div>
                    <label className="text-[10px] text-gray-400">Resolution</label>
                    <select value={ltxResolution} onChange={(event) => setLtxResolution(event.target.value as '1080p' | '2k' | '4k')} className="app-select mt-1">
                      <option value="1080p">1080p</option>
                      <option value="2k">2K</option>
                      <option value="4k">4K</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] text-gray-400">FPS</label>
                    <select value={ltxFps} onChange={(event) => setLtxFps(Number(event.target.value) as 24 | 25 | 48 | 50)} className="app-select mt-1">
                      <option value={24}>24</option>
                      <option value={25}>25</option>
                      <option value={48}>48</option>
                      <option value={50}>50</option>
                    </select>
                  </div>
                  {settingsGroup === 'ltx-2.3-pro' && (
                    <div>
                      <label className="text-[10px] text-gray-400">Camera Motion</label>
                      <select value={ltxCameraMotion} onChange={(event) => setLtxCameraMotion(event.target.value as LtxCameraMotion)} className="app-select mt-1">
                        {LTX_CAMERA_MOTIONS.map((motion) => <option key={motion} value={motion}>{ltxCameraLabel(motion)}</option>)}
                      </select>
                    </div>
                  )}
                  {settingsGroup === 'ltx-2.3-pro' && (
                    <label className="text-xs text-gray-300 flex items-center gap-2 mt-5">
                      <input type="checkbox" checked={ltxGenerateAudio} onChange={(event) => setLtxGenerateAudio(event.target.checked)} />
                      Generate audio
                    </label>
                  )}
                </div>
                <p className="text-[11px] text-gray-500">
                  {settingsGroup === 'ltx-2.3-pro'
                    ? 'LTX 2.3 Pro can switch between text, image, and audio-driven generation based on the inputs you provide.'
                    : 'LTX 2.3 Fast supports start and end frame guidance with higher frame-rate control.'}
                </p>
              </div>
            )}

            {modelSpec?.audio === 'required' && modelSpec.host === 'replicate' && (
              <div className="app-panel p-4 text-[11px] text-gray-500">
                Add an audio track, optionally add a start frame, and the model will drive motion from the sound. The video lasts as long as the audio, and is paid by the second.
              </div>
            )}

            {isOmniFlash && (
              <div className="app-panel p-4 space-y-3" data-testid="video-gemini-omni-options">
                <div className="text-xs uppercase tracking-[0.2em] text-gray-400">Gemini Omni Flash Controls</div>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                  <div>
                    <label className="text-[10px] text-gray-400" htmlFor="omni-resolution">Resolution</label>
                    <select id="omni-resolution" value={omniResolution} onChange={(event) => setOmniResolution(geminiOmniResolutionOrDefault(event.target.value))} className="app-select mt-1">
                      {GEMINI_OMNI_RESOLUTIONS.map((value) => <option key={value} value={value}>{value === '4k' ? '4K' : value}{value === '1080p' || value === '4k' ? ' (upscaled)' : ''}</option>)}
                    </select>
                  </div>
                </div>
                <p className="text-[11px] text-gray-400">Runs on your Gemini API key. Native audio; 3–15 s, or up to 10 s between a start and an end frame. An end frame needs a start frame. No audio input: it makes its own voices.</p>
              </div>
            )}

            {settingsGroup === 'p-video' && (
              <div className="app-panel p-4 space-y-3">
                <div className="text-xs uppercase tracking-[0.2em] text-gray-400">P-Video Controls</div>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                  <div>
                    <label className="text-[10px] text-gray-400">Resolution</label>
                    <select value={pVideoResolution} onChange={(event) => setPVideoResolution(event.target.value as '720p' | '1080p')} className="app-select mt-1">
                      <option value="720p">720p</option>
                      <option value="1080p">1080p</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] text-gray-400">FPS</label>
                    <select value={pVideoFps} onChange={(event) => setPVideoFps(Number(event.target.value) as 24 | 48)} className="app-select mt-1">
                      <option value={24}>24</option>
                      <option value={48}>48</option>
                    </select>
                  </div>
                  <label className="text-xs text-gray-300 flex items-center gap-2 mt-5">
                    <input type="checkbox" checked={pVideoDraftMode} onChange={(event) => setPVideoDraftMode(event.target.checked)} />
                    Draft mode
                  </label>
                  <label className="text-xs text-gray-300 flex items-center gap-2 mt-5">
                    <input type="checkbox" checked={pVideoPromptUpsampling} onChange={(event) => setPVideoPromptUpsampling(event.target.checked)} />
                    Prompt upsampling
                  </label>
                </div>
                <p className="text-[11px] text-gray-500">P-Video can run text-only, image-conditioned, or audio-conditioned generations.</p>
              </div>
            )}

            {settingsGroup === 'seedance' && !isSeedanceI2V(modelId) && (
              <div className="app-panel p-4 space-y-3">
                <div className="text-xs uppercase tracking-[0.2em] text-gray-400">Seedance 2.5 Text-to-Video</div>
                <label className="text-xs text-gray-300 flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={seedanceGenerateAudio}
                    onChange={(event) => setSeedanceGenerateAudio(event.target.checked)}
                  />
                  Generate synced audio
                </label>
                <label className="text-xs text-gray-300 flex items-center justify-between gap-2">
                  <span>Resolution</span>
                  <select
                    className="app-select app-select--compact"
                    value={seedanceResolution}
                    onChange={(event) => setSeedanceResolution(event.target.value as SeedanceResolution)}
                  >
                    <option value="480p">480p</option>
                    <option value="720p">720p</option>
                    <option value="1080p">1080p</option>
                    <option value="4k">4K</option>
                  </select>
                </label>
                <p className="text-[11px] text-gray-500">
                  Native 4-30s single-shot generation from text only. Pick an aspect ratio above; audio is generated in sync.
                </p>
              </div>
            )}

            {isSeedanceI2V(modelId) && (
              <div className="app-panel p-4 space-y-3">
                <div className="text-xs uppercase tracking-[0.2em] text-gray-400">{isSeedance25(modelId) ? 'Seedance 2.5 Controls' : 'Seedance 2.0 Controls'}</div>
                <label className="text-xs text-gray-300 flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={seedanceGenerateAudio}
                    onChange={(event) => setSeedanceGenerateAudio(event.target.checked)}
                  />
                  Generate synced audio
                </label>
                {isSeedance25(modelId) && (
                  <label className="text-xs text-gray-300 flex items-center justify-between gap-2">
                    <span>Resolution</span>
                    <select
                      className="app-select app-select--compact"
                      value={seedanceResolution}
                      onChange={(event) => setSeedanceResolution(event.target.value as SeedanceResolution)}
                    >
                      <option value="480p">480p</option>
                      <option value="720p">720p</option>
                      <option value="1080p">1080p</option>
                      <option value="4k">4K</option>
                    </select>
                  </label>
                )}
                <p className="text-[11px] text-gray-500">
                  {isSeedance25(modelId)
                    ? 'FAL Seedance 2.5 image-to-video: start frame, optional end frame, 4-30s single shot with synced audio, up to 4K.'
                    : 'Uses FAL Seedance 2.0 image-to-video with start frame, optional end frame, 4-15s duration, and fixed 720p output.'}
                </p>
              </div>
            )}

            {isSeedanceOmni(modelId) && (
              <div className="app-panel p-4 space-y-3">
                <div className="text-xs uppercase tracking-[0.2em] text-gray-400">{isSeedance25(modelId) ? 'Seedance 2.5 Omni' : 'Seedance 2.0 Omni'}</div>
                <label className="text-xs text-gray-300 flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={seedanceOmniGenerateAudio}
                    onChange={(event) => setSeedanceOmniGenerateAudio(event.target.checked)}
                  />
                  Generate synced audio
                </label>
                {isSeedance25(modelId) && (
                  <label className="text-xs text-gray-300 flex items-center justify-between gap-2">
                    <span>Resolution</span>
                    <select
                      className="app-select app-select--compact"
                      value={seedanceResolution}
                      onChange={(event) => setSeedanceResolution(event.target.value as SeedanceResolution)}
                    >
                      <option value="480p">480p</option>
                      <option value="720p">720p</option>
                      <option value="1080p">1080p</option>
                      <option value="4k">4K</option>
                    </select>
                  </label>
                )}
                <p className="text-[11px] text-gray-500">
                  {isSeedance25(modelId)
                    ? 'Native reference-to-video flow. Seedance 2.5 accepts up to 30 image refs, reference videos, and audio cues for 4-30s shots.'
                    : 'Native reference-to-video flow. Uses up to 9 image refs plus an optional reference video and optional audio cue.'}
                </p>
              </div>
            )}

            {settingsGroup === 'pixverse' && (
              <div className="app-panel p-4 space-y-3">
                <div className="text-xs uppercase tracking-[0.2em] text-gray-400">PixVerse C1 Reference</div>
                <label className="text-xs text-gray-300 flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={pixverseGenerateAudio}
                    onChange={(event) => setPixverseGenerateAudio(event.target.checked)}
                  />
                  Generate model audio
                </label>
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="text-xs uppercase tracking-[0.12em] text-gray-500">Start Frame</label>
                <div className="mt-2 app-panel p-4 border border-dashed border-gray-600 space-y-3">
                  {referencePreviewUrl ? (
                    <>
                      <img
                        src={referencePreviewUrl}
                        alt="Start frame"
                        className="w-full rounded-lg object-cover cursor-zoom-in"
                        onDoubleClick={() => setAssetPreview({ url: referencePreviewUrl, kind: 'image', title: 'Start frame' })}
                      />
                      <button
                        type="button"
                        className="app-button app-secondary text-xs"
                        onClick={() => {
                          setReferenceFile(null);
                          setReferenceUrl(null);
                        }}
                      >
                        Clear start frame
                      </button>
                    </>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="app-button app-secondary text-xs cursor-pointer inline-flex items-center gap-2">
                          <UploadIcon className="w-4 h-4" />
                          Upload start frame
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(event) => {
                              const file = event.target.files?.[0] || null;
                              event.currentTarget.value = '';
                              const problem = file && imageUploadProblem(file);
                              if (problem) { setStatus(`Not added: ${problem}.`); return; }
                              setReferenceFile(file);
                              setReferenceUrl(null);
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          className={`app-button text-xs ${framePickerFor === 'start' ? 'app-primary' : 'app-secondary'}`}
                          onClick={() => setFramePickerFor(framePickerFor === 'start' ? null : 'start')}
                          data-testid="video-gen.start-frame.library"
                        >
                          From library
                        </button>
                      </div>
                      {framePickerFor === 'start' && (
                        <LibraryImagePicker
                          images={libraryImages}
                          testId="video-gen.start-frame.library-picker"
                          title="Pick the start frame"
                          onClose={() => setFramePickerFor(null)}
                          onPick={(image) => {
                            setReferenceUrl(image.url);
                            setReferenceFile(null);
                            setFramePickerFor(null);
                          }}
                        />
                      )}
                    </div>
                  )}
                </div>
                {modelOption?.supportsImage === false ? (
                  <p className="text-xs text-gray-500 mt-2">Frame guides are not used by this model.</p>
                ) : (
                  <p className="text-xs text-gray-500 mt-2">
                    {modelOption?.requiresImage
                      ? 'This model requires a start frame.'
                      : 'Optional: add a start frame for composition.'}
                  </p>
                )}
              </div>
              <div>
                <label className="text-xs uppercase tracking-[0.12em] text-gray-500">End Frame</label>
                <div className="mt-2 app-panel p-4 border border-dashed border-gray-600 space-y-3">
                  {endFramePreviewUrl ? (
                    <>
                      <img
                        src={endFramePreviewUrl}
                        alt="End frame"
                        className="w-full rounded-lg object-cover cursor-zoom-in"
                        onDoubleClick={() => setAssetPreview({ url: endFramePreviewUrl, kind: 'image', title: 'End frame' })}
                      />
                      <button
                        type="button"
                        className="app-button app-secondary text-xs"
                        onClick={() => {
                          setEndFrameFile(null);
                          setEndFrameUrl(null);
                        }}
                      >
                        Clear end frame
                      </button>
                    </>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="app-button app-secondary text-xs cursor-pointer inline-flex items-center gap-2">
                          <UploadIcon className="w-4 h-4" />
                          Upload end frame
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(event) => {
                              const file = event.target.files?.[0] || null;
                              event.currentTarget.value = '';
                              const problem = file && imageUploadProblem(file);
                              if (problem) { setStatus(`Not added: ${problem}.`); return; }
                              setEndFrameFile(file);
                              setEndFrameUrl(null);
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          className={`app-button text-xs ${framePickerFor === 'end' ? 'app-primary' : 'app-secondary'}`}
                          onClick={() => setFramePickerFor(framePickerFor === 'end' ? null : 'end')}
                          data-testid="video-gen.end-frame.library"
                        >
                          From library
                        </button>
                      </div>
                      {framePickerFor === 'end' && (
                        <LibraryImagePicker
                          images={libraryImages}
                          testId="video-gen.end-frame.library-picker"
                          title="Pick the end frame"
                          onClose={() => setFramePickerFor(null)}
                          onPick={(image) => {
                            setEndFrameUrl(image.url);
                            setEndFrameFile(null);
                            setFramePickerFor(null);
                          }}
                        />
                      )}
                    </div>
                  )}
                </div>
                <p className="text-xs text-gray-500 mt-2">Used when supported by the model.</p>
              </div>
            </div>

            {supportsMotionReference && (
              <div>
                <label className="text-xs uppercase tracking-[0.12em] text-gray-500">
                  {isSeedanceOmni(modelId) ? 'Reference Video' : 'Motion Reference Video'}
                </label>
                <div className="mt-2 app-panel p-4 border border-dashed border-gray-600 space-y-3">
                  {motionReferencePreviewUrl ? (
                    <>
                      <video
                        src={motionReferencePreviewUrl}
                        controls
                        className="w-full rounded-lg object-cover cursor-zoom-in"
                        onDoubleClick={() => setAssetPreview({ url: motionReferencePreviewUrl, kind: 'video', title: 'Motion reference' })}
                      />
                      <button
                        type="button"
                        className="app-button app-secondary text-xs"
                        onClick={() => {
                          setMotionReferenceFile(null);
                          setMotionReferenceUrl(null);
                        }}
                      >
                        {isSeedanceOmni(modelId) ? 'Clear reference video' : 'Clear motion reference'}
                      </button>
                    </>
                  ) : (
                    <label className="app-button app-secondary text-xs cursor-pointer inline-flex items-center gap-2">
                      <UploadIcon className="w-4 h-4" />
                      {isSeedanceOmni(modelId) ? 'Upload reference video' : 'Upload motion reference'}
                      <input
                        type="file"
                        accept="video/*"
                        className="hidden"
                        onChange={(event) => {
                          const file = event.target.files?.[0] || null;
                          setMotionReferenceFile(file);
                          setMotionReferenceUrl(null);
                          event.currentTarget.value = '';
                        }}
                      />
                    </label>
                  )}
                </div>
                {settingsGroup === 'kling-o3' && !klingUseReferenceVideoForO3 && (
                  <p className="text-xs text-gray-500 mt-2">Optional for Kling O3. Enable “Use motion reference video” above to require it.</p>
                )}
                {isSeedanceOmni(modelId) && (
                  <p className="text-xs text-gray-500 mt-2">Optional: Seedance Omni can use one extra video reference alongside the storyboard images.</p>
                )}
              </div>
            )}

            {supportsAudioInput && (
              <div>
                <label className="text-xs uppercase tracking-[0.12em] text-gray-500">Audio Track</label>
                <div className="mt-2 app-panel p-4 border border-dashed border-gray-600 space-y-3">
                  {audioPreviewUrl ? (
                    <>
                      <audio controls src={audioPreviewUrl} className="w-full" />
                      <button
                        type="button"
                        className="app-button app-secondary text-xs"
                        onClick={() => setAudioFile(null)}
                      >
                        Clear audio
                      </button>
                    </>
                  ) : (
                    <label className="app-button app-secondary text-xs cursor-pointer inline-flex items-center gap-2">
                      <UploadIcon className="w-4 h-4" />
                      Upload audio
                      <input
                        type="file"
                        accept="audio/*"
                        className="hidden"
                        onChange={(event) => {
                          const file = event.target.files?.[0] || null;
                          setAudioFile(file);
                          event.currentTarget.value = '';
                        }}
                      />
                    </label>
                  )}
                </div>
                <p className="text-xs text-gray-500 mt-2">
                  {needsAudio
                    ? `${modelOption?.label || 'This model'} requires an audio track.`
                    : 'Optional: add audio to drive timing, sync, or motion when the model supports it.'}
                </p>
              </div>
            )}

              </div>
            </details>

          </section>

          <aside className="space-y-4">
            <section className="app-panel p-5" data-testid="video-gen.action-panel">
              <div className="flex flex-col gap-3">
                <ul className="readiness-line" data-testid="video-gen.readiness">
                  {readinessLine.map((note) => (
                    <li key={note.label} className={`readiness-line__item readiness-line__item--${note.state}`}>
                      <span className="readiness-line__dot" aria-hidden="true" />
                      <span className="sr-only">{note.state === 'needed' ? 'Needed: ' : 'Ready: '}</span>
                      {note.text}
                    </li>
                  ))}
                </ul>
                {/* Beside Generate, not in the collapsible options: it must be seen before paying (#70). */}
                {omniAudioWarning && (
                  <div role="alert" className="rounded border border-amber-400/60 p-2 text-xs text-amber-300 space-y-2" data-testid="video-gemini-omni-audio-warning">
                    <div>{omniAudioWarning}</div>
                    {hasAudioTrack && <button type="button" className="app-button app-secondary text-xs" onClick={() => setAudioFile(null)}>Remove the audio track</button>}
                  </div>
                )}
                {/* References can be left from another model, and their list may be collapsed (#71). */}
                {isOmniFlash && runwayPickedImages.referenceCount > 0 && (
                  <div className="rounded border border-gray-600 p-2 text-[11px] text-gray-300 space-y-2" data-testid="video-gemini-omni-references-note">
                    <div>Reference images that will be sent: {storyboardReferenceAssets.filter((item) => item.url && item.url !== (referenceFile ? null : referenceUrl)).map((item) => item.name).join(', ')}.{hasStartFrame ? ` ${GEMINI_OMNI_MIX_NOTE}` : ''}</div>
                    <button type="button" className="app-button app-secondary text-xs" onClick={() => setStoryboardReferenceAssets([])}>Remove the references</button>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    onClick={handleGenerate}
                    disabled={!canStartGeneration}
                    className="app-button app-primary disabled:opacity-50 disabled:cursor-not-allowed"
                    title={generationBlockers.length > 0 ? readinessLine.filter((note) => note.state === 'needed').map((note) => note.text).join('\n') : undefined}
                  >
                    <SparklesIcon className="w-4 h-4" />
                    {isGenerating ? 'Generating...' : 'Create Video'}
                  </button>
                  <div className="text-sm text-gray-200" title={generationCostEstimate ? rateTitle(generationCostEstimate.rate) : undefined} data-automation-id="video-gen.cost">
                    {generationCostEstimate
                      ? <><span className="font-medium">{`${modelId !== 'auto' && listPrice?.usd === null && takeSeconds !== null ? 'from ' : ''}~${formatUsd(generationCostEstimate.providerUsd)}`}</span> <span className="text-xs text-gray-400">{takeSeconds === null ? 'per second' : 'est.'}</span></>
                      : <span className="text-xs text-gray-400">{modelSpec?.host === 'local' ? 'Free: runs on your computer' : 'No price in the app; the provider bills it'}</span>}
                  </div>
                  <span className="ml-auto text-[11px] text-gray-500">{takeSeconds === null ? '' : `${Number(takeSeconds.toFixed(1))}s · `}{aspectRatio}</span>
                </div>
                {generationCostNote && <p className="text-[11px] app-muted">{generationCostNote}</p>}
                <PriceCompare options={takePrices} page="video" isPro={uiMode === 'pro'} onUse={takeOtherModel}
                  about={[hasStartFrame ? 'start frame' : '', hasEndFrame ? 'end frame' : '', runwayPickedImages.referenceCount ? `${runwayPickedImages.referenceCount} reference${runwayPickedImages.referenceCount === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')} />
                {runway.pendingTasks.length > 0 && (
                  <RunwayPendingTasksNotice
                    tasks={runway.pendingTasks}
                    collectingTaskIds={runway.collectingTaskIds}
                    onCollect={(taskId) => { void runway.collectTask(taskId); }}
                    onForget={runway.forgetTask}
                    placement="inline"
                    destination="the project's media"
                  />
                )}
                {status && (
                  <div className="rounded-xl border border-white/8 bg-black/10 px-4 py-3 text-sm text-gray-300">
                    {status}
                  </div>
                )}
              </div>
            </section>
            <section className="app-panel p-5 space-y-3">
              <div className="text-xs uppercase tracking-[0.2em] text-gray-400">Latest results</div>
              {latestResults.length === 0 ? (
                <div className="text-sm text-gray-500">Generate a video to see previews here.</div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {latestResults.map((item) => (
                    <div key={item.id} className="app-card p-2 space-y-2">
                      <div className="aspect-video bg-black/60 rounded-lg overflow-hidden">
                        <video
                          src={item.url}
                          controls
                          className="w-full h-full object-cover cursor-zoom-in"
                          onDoubleClick={() => setAssetPreview({ url: item.url, kind: 'video', title: item.name })}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs text-gray-400 truncate">{item.name}</p>
                          {item.generatedBy && (
                            <p className="text-[10px] text-indigo-300">{item.generatedBy}</p>
                          )}
                        </div>
                        <a
                          {...fileDownload(item.url)}
                          className="app-button app-secondary text-xs"
                        >
                          <DownloadIcon className="w-4 h-4" />
                          Download
                        </a>
                      </div>
                      <RunwayDraftEnhanceButton runway={runway} item={item} disabled={isGenerating} />
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="app-panel p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs uppercase tracking-[0.2em] text-gray-400">Library assets</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className={`app-button text-xs ${libraryFrameTarget === 'start' ? 'app-primary' : 'app-secondary'}`}
                    onClick={() => setLibraryFrameTarget('start')}
                  >
                    Use as Start
                  </button>
                  <button
                    type="button"
                    className={`app-button text-xs ${libraryFrameTarget === 'end' ? 'app-primary' : 'app-secondary'}`}
                    onClick={() => setLibraryFrameTarget('end')}
                  >
                    Use as End
                  </button>
                </div>
              </div>
              <input
                value={librarySearch}
                onChange={(event) => setLibrarySearch(event.target.value)}
                placeholder="Search library assets..."
                className="app-input"
              />
              {libraryLoading && <p className="text-xs text-gray-500">Loading library assets...</p>}
              {libraryError && <p className="text-xs text-amber-300">{libraryError}</p>}
              <div className="grid gap-3 max-h-[360px] overflow-auto pr-1">
                {filteredLibraryAssets.map((asset) => (
                  <div key={asset.id} className="app-card p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs text-gray-200 truncate">{asset.name}</p>
                        <p className="text-[10px] text-gray-500 truncate">{asset.projectName}</p>
                      </div>
                      {asset.generatedBy && (
                        <span className="text-[10px] text-indigo-300">{asset.generatedBy}</span>
                      )}
                    </div>
                    {asset.url && (asset.kind === 'image' || asset.kind === 'reference') ? (
                      <div className="aspect-video bg-black/60 rounded-lg overflow-hidden">
                        <img
                          src={asset.url}
                          alt={asset.name}
                          className="w-full h-full object-cover cursor-zoom-in"
                          onDoubleClick={() => setAssetPreview({ url: asset.url || '', kind: 'image', title: asset.name })}
                        />
                      </div>
                    ) : asset.url && asset.kind === 'video' ? (
                      <div className="aspect-video bg-black/60 rounded-lg overflow-hidden">
                        <video
                          src={asset.url}
                          className="w-full h-full object-cover cursor-zoom-in"
                          onDoubleClick={() => setAssetPreview({ url: asset.url || '', kind: 'video', title: asset.name })}
                        />
                      </div>
                    ) : (
                      <div className="aspect-video bg-gray-900/50 rounded-lg flex items-center justify-center text-[10px] text-gray-500">
                        {asset.kind} asset
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      {asset.url && (asset.kind === 'image' || asset.kind === 'reference') ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            className="app-button app-secondary text-xs"
                            onClick={() => {
                              if (!askToUse(asset.url!)) return;
                              if (libraryFrameTarget === 'start') {
                                setReferenceUrl(asset.url || null);
                                setReferenceFile(null);
                              } else {
                                setEndFrameUrl(asset.url || null);
                                setEndFrameFile(null);
                              }
                            }}
                          >
                            Use as {libraryFrameTarget === 'start' ? 'Start Frame' : 'End Frame'}
                          </button>
                          {supportsStoryboardRefs && (
                            <button
                              className="app-button app-secondary text-xs"
                              onClick={() => {
                                if (!asset.url || (!storyboardReferenceAssets.some((entry) => entry.url === asset.url) && !askToUse(asset.url))) return;
                                setStoryboardReferenceAssets((prev) => {
                                  const alreadySelected = prev.some((entry) => entry.url === asset.url);
                                  if (alreadySelected) {
                                    return prev.filter((entry) => entry.url !== asset.url);
                                  }
                                  if (prev.length >= storyboardReferenceCap) return prev;
                                  return [...prev, {
                                    id: `${asset.id}-storyboard-${Date.now()}`,
                                    name: asset.name,
                                    url: asset.url,
                                  }];
                                });
                              }}
                              disabled={!storyboardReferenceAssets.some((entry) => entry.url === asset.url) && storyboardReferenceAssets.length >= storyboardReferenceCap}
                            >
                              {storyboardReferenceAssets.some((entry) => entry.url === asset.url)
                                ? 'Remove Storyboard'
                                : settingsGroup === 'pixverse'
                                  ? 'Add as Ref'
                                  : 'Add to Storyboard'}
                            </button>
                          )}
                          {supportsVeoElements && (
                            <button
                              className="app-button app-secondary text-xs"
                              onClick={() => {
                                if (!asset.url || !askToUse(asset.url)) return;
                                setElementReferenceAssets((prev) => {
                                  if (prev.some((entry) => entry.url === asset.url)) return prev;
                                  if (prev.length >= 3) return prev;
                                  return [...prev, {
                                    id: `${asset.id}-${Date.now()}`,
                                    name: asset.name,
                                    url: asset.url,
                                  }];
                                });
                              }}
                              disabled={elementReferenceAssets.length >= 3}
                            >
                              Add as Element Ref
                            </button>
                          )}
                        </div>
                      ) : asset.url && asset.kind === 'video' ? (
                        <button
                          className="app-button app-secondary text-xs"
                          onClick={() => {
                            if (!askToUse(asset.url!)) return;
                            setMotionReferenceUrl(asset.url || null);
                            setMotionReferenceFile(null);
                          }}
                        >
                          {isSeedanceOmni(modelId) ? 'Use as Ref Video' : 'Use as Motion Ref'}
                        </button>
                      ) : (
                        <span className="text-[10px] text-gray-500">Not compatible</span>
                      )}
                      {fileDownload(asset.url) && (
                        <a {...fileDownload(asset.url)} className="app-button app-tertiary text-xs">
                          <DownloadIcon className="w-4 h-4" />
                          Download
                        </a>
                      )}
                    </div>
                  </div>
                ))}
                {filteredLibraryAssets.length === 0 && !libraryLoading && (
                  <div className="text-xs text-gray-500 text-center">No library assets found.</div>
                )}
              </div>
            </section>
          </aside>
        </div>
        {assetPreview && (
          <div
            className="fixed inset-0 z-[90] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setAssetPreview(null)}
          >
            <div
              className="relative w-full max-w-6xl max-h-[90vh] rounded-xl border border-gray-700 bg-black/90 overflow-hidden"
              onClick={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                className="absolute top-3 right-3 z-10 app-button app-secondary text-xs"
                onClick={() => setAssetPreview(null)}
              >
                Close
              </button>
              <div className="w-full h-full flex items-center justify-center">
                {assetPreview.kind === 'video' ? (
                  <video src={assetPreview.url} controls autoPlay className="max-h-[88vh] w-auto max-w-full" />
                ) : (
                  <img src={assetPreview.url} alt={assetPreview.title || 'Preview'} className="max-h-[88vh] w-auto max-w-full object-contain" />
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default VideoGenerationWorkspace;
