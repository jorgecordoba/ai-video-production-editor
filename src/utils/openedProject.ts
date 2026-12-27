/**
 * Opening a project (#80): everything the app shows is worked out here, before the open project is
 * touched, so a damaged project.json cannot leave half of itself in the project that was open.
 */
import type { AvatarProfile, CostRate, CostSettings, ProjectCollaboration, ProjectSyncConfig, ReviewData, ShotPrompt, StoryBible, TimelineTrack, UsageLedger } from '../types.ts';
import type { loadProjectFromFolder } from '../services/projectService.ts';
import { normalizeReviewData } from '../services/reviewLogic.ts';
import { normalizeSceneWallState } from '../data/sceneWallTypes.ts';
import { normalizeSpeedRamp } from '../playback/speedRamp.ts';
import { normalizeMarkers } from '../workspaces/edit-pro/markers.ts';
import { getClipEffectLayers } from './clipEffectLayers.ts';
import { ownCloudLink } from './cloudLink.ts';
import { normalizeDesignState } from './designCanvas.ts';
import { readShotTexts } from './directorScenes.ts';
import { mergeSavedCostRates } from './generationPricing.ts';
import { highestReferencedShotNumber } from './referencedShotNumbers.ts';
import { loadedTaskList } from './runwayTaskJournal.ts';
import { isRecord, listOf, recordOr } from './savedLists.ts';
import { uniqueShotNumbers } from './shotEditing.ts';

type LoadedProject = Awaited<ReturnType<typeof loadProjectFromFolder>>;

/** Loaded shots keep their numbers; only duplicates and missing numbers get new ones (review 4, L8). */
export const normalizeShotPromptList = (shots?: ShotPrompt[], highest = 0) => {
  if (!Array.isArray(shots)) return [];
  return uniqueShotNumbers(readShotTexts(shots), highest);
};

export const normalizeCostSettings = (value: CostSettings | null | undefined, defaults: CostSettings): CostSettings => {
  const rates = listOf<CostRate>(value?.rates);
  return {
    ...defaults,
    ...value,
    usdToEurRate: value?.usdToEurRate ?? defaults.usdToEurRate,
    visibility: { ...defaults.visibility, ...recordOr(value?.visibility, {} as CostSettings['visibility']) },
    // Saved rates win; rates added later (new models, Runway's charged credits) are appended (#32).
    rates: rates.length > 0 ? mergeSavedCostRates(rates, defaults.rates) : defaults.rates,
    extraLineItems: listOf(value?.extraLineItems),
    invoiceNotes: value?.invoiceNotes ?? '',
  };
};

/** Every page reads these without asking whether they are there. */
const openStoryBible = (saved: LoadedProject['storyBible'], initial: StoryBible): StoryBible => {
  if (!isRecord(saved)) return initial;
  const bible = { ...saved } as StoryBible;
  for (const key of ['logline', 'plotBeats', 'script', 'productionGuidelines'] as const) if (typeof bible[key] !== 'string') bible[key] = '';
  bible.characters = listOf(bible.characters);
  if (bible.title !== undefined && typeof bible.title !== 'string') bible.title = '';
  return bible;
};

const openTracks = (saved: TimelineTrack[] | undefined, initial: TimelineTrack[]) => {
  const usable = listOf(saved);
  const tracks = (usable.length ? usable : initial).map((track) => ({ ...track, isTargeted: track.isTargeted ?? false, isSolo: track.isSolo ?? false }));
  for (const type of ['video', 'audio']) {
    if (tracks.some((track) => track.type === type && track.isTargeted)) continue;
    const first = tracks.find((track) => track.type === type);
    if (first) first.isTargeted = true;
  }
  return tracks;
};

const openClips = (saved: LoadedProject['timelineClips']) => listOf(saved).map((clip) => {
  const speed = Math.max(0.05, clip.speed || 1);
  const sourceIn = clip.sourceIn ?? 0;
  const effects = getClipEffectLayers({ ...clip, effects: listOf(clip.effects) });
  return {
    ...clip,
    speed,
    sourceIn,
    sourceOut: clip.sourceOut ?? (sourceIn + Math.max(0.05, clip.duration || (clip.end - clip.start) * speed)),
    speedRamp: normalizeSpeedRamp(clip.speedRamp) ?? undefined,
    effect: effects[0]?.effect || null,
    effects,
  };
});

export type OpenedProjectDefaults = {
  storyBible: StoryBible;
  collaboration: ProjectCollaboration;
  sync: ProjectSyncConfig;
  tracks: TimelineTrack[];
  usageLedger: UsageLedger;
  costSettings: CostSettings;
};

/** Everything the app takes from a project it opens. It throws, or returns all of it. */
export const prepareOpenedProject = (project: LoadedProject, defaults: OpenedProjectDefaults) => {
  const storyBible = openStoryBible(project.storyBible, defaults.storyBible);
  const collaboration = recordOr(project.collaboration, defaults.collaboration);
  const review = normalizeReviewData(recordOr(project.reviewData, {} as ReviewData));
  const reviewData = Object.fromEntries(Object.entries(review).map(([key, list]) => [key, listOf(list as object[])])) as unknown as ReviewData;
  // Numbers still named by reviews, Scene Wall, Scene Map, Set Design, story bible assets or media provenance
  // count too: a project without lastShotNumber whose last shots were deleted would reissue
  // them, and the new shot would inherit the old one's notes and links (review 5, R5-6).
  const savedHighest = Math.max(
    project.projectHub?.lastShotNumber || 0,
    highestReferencedShotNumber(project.reviewData, project.sceneWall, project.sceneMap, project.setDesign, project.previs, project.mediaItems, storyBible.extraAssets, storyBible.sceneMap),
  );
  const shotPrompts = normalizeShotPromptList(project.projectHub?.shotPrompts, savedHighest);
  const timelineTracks = openTracks(project.timelineTracks, defaults.tracks);
  const extras = (project as { moduleExtras?: unknown }).moduleExtras;
  const named = [project.name, storyBible.title].find((name) => typeof name === 'string' && name);
  return {
    name: named || 'Untitled Project',
    savedAt: typeof project.savedAt === 'string' && project.savedAt ? project.savedAt : null,
    storyBible,
    collaboration: {
      ...defaults.collaboration,
      ...collaboration,
      collaborators: listOf(collaboration.collaborators),
      chatThreads: listOf(collaboration.chatThreads),
      meetingLinks: listOf(collaboration.meetingLinks),
      storageLinks: listOf(collaboration.storageLinks),
    },
    sync: ownCloudLink({ ...defaults.sync, ...recordOr(project.sync, {} as ProjectSyncConfig) }) as ProjectSyncConfig,
    references: listOf(project.references),
    avatars: listOf(project.avatars) as AvatarProfile[],
    shotPrompts,
    highestShotNumber: Math.max(savedHighest, 0, ...shotPrompts.map((shot) => shot.shot || 0)),
    reviewData,
    namingTemplates: listOf(project.namingTemplates),
    usageLedger: isRecord(project.usageLedger) ? { ...project.usageLedger, entries: listOf(project.usageLedger.entries) } : defaults.usageLedger,
    costSettings: normalizeCostSettings(recordOr(project.costSettings, null as unknown as CostSettings), defaults.costSettings),
    videoRunwayPendingTasks: loadedTaskList(project.videoRunwayPendingTasks),
    mediaItems: listOf(project.mediaItems),
    timelineClips: openClips(project.timelineClips),
    timelineTracks,
    sequenceMarkers: normalizeMarkers((project as { sequenceMarkers?: unknown }).sequenceMarkers),
    moduleExtras: isRecord(extras) ? { ...extras } : {},
    waveformCache: recordOr(project.waveformCache, {}),
    nodeGraph: recordOr(project.nodeGraph, null as never) || null,
    designCanvas: isRecord(project.designCanvas) ? normalizeDesignState(project.designCanvas) : null,
    setDesign: recordOr(project.setDesign, null) || null,
    sceneMap: recordOr(project.sceneMap, null) || null,
    previs: recordOr(project.previs, null) || null,
    sceneWall: isRecord(project.sceneWall) ? normalizeSceneWallState({ ...(project.sceneWall as object), scenes: listOf((project.sceneWall as { scenes?: object[] }).scenes), reels: listOf((project.sceneWall as { reels?: object[] }).reels) } as never) : null,
    worldGen: recordOr(project.worldGen, null) || null,
  };
};

/**
 * Which project ends up open when several are asked for at the same time (#80): the last one asked
 * for, not the last one to finish. Each takes its number when the user, or an agent, asks, before
 * the open project is saved, and holds it until it is opened, fails or is cancelled.
 */
export const createOpenRequests = () => {
  let asked = 0;
  let newest = 0;
  const waiting = new Set<number>();
  /** `overWaiting`: only one that already took the place of the open project counts, not one that waits. */
  const isNewest = (request: number, overWaiting = false) => request >= newest && (overWaiting || ![...waiting].some((other) => other > request));
  return {
    during: async <T,>(run: (request: number) => Promise<T>): Promise<T> => {
      asked += 1;
      const request = asked;
      waiting.add(request);
      try { return await run(request); } finally { waiting.delete(request); }
    },
    /** This one starts to change what is open; false when a later one did, or is about to. */
    take: (request: number, overWaiting = false) => {
      if (!isNewest(request, overWaiting)) return false;
      newest = request;
      return true;
    },
    isNewest,
  };
};
