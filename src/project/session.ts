import type { MediaItem, ReferenceItem, RunwayPendingTask, ShotPrompt, StoryBible, TimelineClip, TimelineTrack, Workspace } from '../types';
import { createDefaultWorldbuildingState } from '../data/worldbuildingTypes.ts';
import { createStore, settleDrafts, type Update } from '../state/store.ts';
import { selectAppHistoryDomain, type AppHistoryDomain } from '../utils/appHistoryDomain.ts';
import {
  applyToWholeHistory,
  beginHistoryBatch,
  createHistoryState,
  endHistoryBatch,
  pushHistoryState,
  redoHistoryState,
  replaceHistoryPresent,
  undoHistoryState,
  type HistoryCarry,
  type HistoryState,
} from '../utils/historyState.ts';
import type { SequenceMarker } from '../utils/markers.ts';
import { assignSceneIds } from '../utils/sceneIdentity.ts';
import { carryLiveShotState } from '../utils/shotActivityFlags.ts';
import { reissueRetiredShotNumbers } from '../utils/shotEditing.ts';
import { carryMarkers, type TimelineState } from '../utils/timelineHistory.ts';

export const INITIAL_TRACKS: TimelineTrack[] = [
  { id: 'video-1', type: 'video', isLocked: false, isMuted: false, isTargeted: true, isSolo: false },
  { id: 'audio-1', type: 'audio', isLocked: false, isMuted: false, isTargeted: true, isSolo: false },
];

export const INITIAL_BIBLE: StoryBible = {
  logline: '',
  characters: [],
  plotBeats: '',
  script: '',
  productionGuidelines: '',
  worldbuilding: createDefaultWorldbuildingState(),
  directorPersona: 'none',
  directorPersonaPrompt: '',
  directorPersonas: [],
  directorPersonaPresets: [],
};

/**
 * The open project (#112): its content, the undo of each part, and which project it is. The
 * workspaces read it with observer(); the agents' tools and work that outlives its page read it
 * with projectStore.now(), which is always the latest.
 */
export type ProjectSession = {
  storyBible: StoryBible;
  references: ReferenceItem[];
  shotPrompts: ShotPrompt[];
  mediaItems: MediaItem[];
  /** Clips, tracks and markers: one thing for undo, so that no clip is left without its track. */
  timeline: TimelineState;
  /** Tasks started in the Video workspace whose result is not collected yet. */
  videoRunwayPendingTasks: RunwayPendingTask[];
  /**
   * Another number whenever another project replaces the open one (load, close, new folder). Work
   * that finishes later compares it, so that it never writes into the project opened meanwhile.
   */
  projectSession: number;
  canUndoReferences: boolean;
  canRedoReferences: boolean;
  canUndoShotPrompts: boolean;
  canRedoShotPrompts: boolean;
  canUndoMediaItems: boolean;
  canRedoMediaItems: boolean;
  canUndoTimelineClips: boolean;
  canRedoTimelineClips: boolean;
};

export const createProjectSession = () => {
  const projectStore = createStore<ProjectSession>({
    storyBible: INITIAL_BIBLE,
    references: [],
    shotPrompts: [],
    mediaItems: [],
    timeline: { clips: [], tracks: INITIAL_TRACKS, markers: [], montage: 0 },
    videoRunwayPendingTasks: [],
    projectSession: 0,
    canUndoReferences: false,
    canRedoReferences: false,
    canUndoShotPrompts: false,
    canRedoShotPrompts: false,
    canUndoMediaItems: false,
    canRedoMediaItems: false,
    canUndoTimelineClips: false,
    canRedoTimelineClips: false,
  });

  /** The last part changed by the user: the first one Undo looks at. */
  let lastDomain: AppHistoryDomain | null = null;

  const withHistory = <T>(show: (value: T, canUndo: boolean, canRedo: boolean) => Partial<ProjectSession>, initial: T, carry?: HistoryCarry<T>) => {
    let history: HistoryState<T> = createHistoryState(initial);
    const change = (make: () => HistoryState<T>) => {
      settleDrafts(); // first: the change is made over a text that is being typed, not over what was there before it
      const next = make();
      if (next === history) return;
      history = next;
      projectStore.patch(show(next.present, next.past.length > 0, next.future.length > 0));
    };
    return {
      set: (update: Update<T>) => change(() => pushHistoryState(history, update)),
      undo: () => change(() => undoHistoryState(history, carry)),
      redo: () => change(() => redoHistoryState(history, carry)),
      reset: (value: T) => change(() => createHistoryState(value)),
      /** Change the present without an undo step. */
      setWithoutHistory: (update: Update<T>) => change(() => replaceHistoryPresent(history, update)),
      /** Change every state of the history: undo and redo keep the change. */
      setInWholeHistory: (update: (value: T) => T) => change(() => applyToWholeHistory(history, update)),
      /** One gesture (from pointer down to pointer up) is one undo step. */
      batch: (phase: 'begin' | 'end') => change(() => (phase === 'begin' ? beginHistoryBatch(history) : endHistoryBatch(history))),
    };
  };

  const referencesHistory = withHistory<ReferenceItem[]>(
    (references, canUndoReferences, canRedoReferences) => ({ references, canUndoReferences, canRedoReferences }), []);
  const mediaHistory = withHistory<MediaItem[]>(
    (mediaItems, canUndoMediaItems, canRedoMediaItems) => ({ mediaItems, canUndoMediaItems, canRedoMediaItems }), []);
  const timelineHistory = withHistory<TimelineState>(
    (timeline, canUndoTimelineClips, canRedoTimelineClips) => ({ timeline, canUndoTimelineClips, canRedoTimelineClips }), projectStore.now().timeline, carryMarkers);
  // Activity flags (filming, generating…) and pending tasks describe the present: undo keeps them (review 6, M4).
  const shotsHistory = withHistory<ShotPrompt[]>(
    (shotPrompts, canUndoShotPrompts, canRedoShotPrompts) => ({ shotPrompts, canUndoShotPrompts, canRedoShotPrompts }), [], carryLiveShotState);

  /**
   * Highest shot number this project has ever used (saved as projectHub.lastShotNumber). A new shot
   * never takes a number that a deleted or merged one used: files and references are named by it.
   */
  let highestShotNumber = 0;
  const countShots = (shots: ShotPrompt[]) => {
    highestShotNumber = Math.max(highestShotNumber, ...shots.map((shot) => shot.shot || 0));
    return shots;
  };

  const inDomain = <T>(domain: AppHistoryDomain, set: (update: Update<T>) => void) => (update: Update<T>) => {
    settleDrafts(); // a text being typed is an earlier change, maybe of another part
    lastDomain = domain;
    set(update);
  };
  /**
   * Every edit of the shots. Inserting a shot and the agents' project_upsert_shots already pick
   * unused numbers, so the ones they report are final; this catches the other paths. New and moved
   * shots get the id of their scene here (#44).
   */
  const setShotPromptsWithHistory = (update: Update<ShotPrompt[]>) => shotsHistory.set((prev) => countShots(assignSceneIds(
    prev,
    reissueRetiredShotNumbers(prev, typeof update === 'function' ? update(prev) : update, highestShotNumber),
    projectStore.now().storyBible.scriptScenes || [],
  )));

  const setTimeline = inDomain('timeline', timelineHistory.set);
  const histories = { timeline: timelineHistory, references: referencesHistory, shots: shotsHistory, media: mediaHistory };
  /** Undo or redo the part the user changed last, or the one that belongs to the workspace shown. */
  const step = (direction: 'undo' | 'redo', activeWorkspace: Workspace) => {
    const now = projectStore.now();
    const domain = selectAppHistoryDomain({
      activeWorkspace,
      lastDomain,
      availability: direction === 'undo'
        ? { timeline: now.canUndoTimelineClips, references: now.canUndoReferences, shots: now.canUndoShotPrompts, media: now.canUndoMediaItems }
        : { timeline: now.canRedoTimelineClips, references: now.canRedoReferences, shots: now.canRedoShotPrompts, media: now.canRedoMediaItems },
    });
    if (!domain) return;
    lastDomain = domain;
    histories[domain][direction]();
  };

  return {
    projectStore,
    setStoryBible: projectStore.setter('storyBible'),
    setVideoRunwayPendingTasks: projectStore.setter('videoRunwayPendingTasks'),
    /** Another project replaces the open one. */
    nextProjectSession: () => projectStore.setter('projectSession')((value) => value + 1),

    setReferences: inDomain('references', referencesHistory.set),
    /** Like setReferences, without telling Undo that the user was there last (agents, imports). */
    setReferencesWithHistory: referencesHistory.set,
    resetReferences: referencesHistory.reset,

    setShotPrompts: inDomain('shots', setShotPromptsWithHistory),
    setShotPromptsWithHistory,
    // Pending tasks change outside undo: undo must not erase a running task or bring back a
    // collected one (review #13).
    setShotPromptsWithoutHistory: (update: Update<ShotPrompt[]>) => shotsHistory.setWithoutHistory((prev) => countShots(typeof update === 'function' ? update(prev) : update)),
    // A result that arrived is put in every undo state: Undo must not remove a paid take and leave
    // nothing to collect (review 4, #6).
    setShotPromptsInWholeHistory: shotsHistory.setInWholeHistory,
    resetShotPrompts: (shots: ShotPrompt[]) => shotsHistory.reset(countShots(shots)),
    getHighestShotNumber: () => highestShotNumber,
    resetHighestShotNumber: (value: number) => { highestShotNumber = value; },

    setMediaItems: inDomain('media', mediaHistory.set),
    setMediaItemsInWholeHistory: mediaHistory.setInWholeHistory,
    resetMediaItems: mediaHistory.reset,

    setTimeline,
    setTimelineClips: (update: Update<TimelineClip[]>) => setTimeline((prev) => {
      const clips = typeof update === 'function' ? update(prev.clips) : update;
      return clips === prev.clips ? prev : { ...prev, clips };
    }),
    /** Tracks that are added or removed: a step to undo. */
    setTimelineTracks: (tracks: TimelineTrack[]) => setTimeline((prev) => ({ ...prev, tracks })),
    setSequenceMarkers: (markers: SequenceMarker[]) => timelineHistory.setWithoutHistory((prev) => ({ ...prev, markers })),
    /** The switches and the volume of tracks: undo does not change them. */
    changeTracks: (change: (track: TimelineTrack) => TimelineTrack) => timelineHistory.setInWholeHistory((value) => ({ ...value, tracks: value.tracks.map(change) })),
    resetTimeline: timelineHistory.reset,
    batchTimelineClips: timelineHistory.batch,

    undo: (activeWorkspace: Workspace) => step('undo', activeWorkspace),
    redo: (activeWorkspace: Workspace) => step('redo', activeWorkspace),
  };
};

/** The project open in this window. */
export const {
  projectStore,
  setStoryBible,
  setVideoRunwayPendingTasks,
  nextProjectSession,
  setReferences,
  setReferencesWithHistory,
  resetReferences,
  setShotPrompts,
  setShotPromptsWithHistory,
  setShotPromptsWithoutHistory,
  setShotPromptsInWholeHistory,
  resetShotPrompts,
  getHighestShotNumber,
  resetHighestShotNumber,
  setMediaItems,
  setMediaItemsInWholeHistory,
  resetMediaItems,
  setTimeline,
  setTimelineClips,
  setTimelineTracks,
  setSequenceMarkers,
  changeTracks,
  resetTimeline,
  batchTimelineClips,
  undo: undoProject,
  redo: redoProject,
} = createProjectSession();

/** Which project is open now, also for work that started in another one. */
export const getProjectSession = () => projectStore.now().projectSession;
export const getTimelineClips = () => projectStore.get().timeline.clips;
export const getTimelineTracks = () => projectStore.get().timeline.tracks;
export const getSequenceMarkers = () => projectStore.get().timeline.markers;

const projectChangeWork = new Set<(change: { sameFolder: boolean }) => void>();
/** `run` is called at the moment another project (or the same one, read again) replaces the open one: before its data is shown, also with no page. */
export const whenProjectChanges = (run: (change: { sameFolder: boolean }) => void) => { projectChangeWork.add(run); };
export const tellProjectChange = (change: { sameFolder: boolean }) => { for (const run of projectChangeWork) run(change); };
