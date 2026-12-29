import type { MediaItem, RunwayPendingTask, ShotPrompt } from '../types';
import {
    addRunwayPendingTask,
    applyCollectedRunwayTask,
    deliverRunwayResult,
    removeRunwayPendingTask,
    runwayTasksInFlight,
    trackRunwayTask,
} from '../utils/runwayPendingTasks';
import { unsavedDeliveries } from '../utils/runwayTaskJournal';
import { collectRunwayTaskResult, enhanceRunwayDraftTask } from '../services/runwayVideoModels';
import { paidTaskEnder } from '../services/paidSubmit';
import { providerLabel, TaskStillRunningError } from '../services/providerTasks';
import { discardShotTake, shownTakeIndex, takesOf, withVideoVersion } from '../utils/shotTakes';
import { archiveShotMedia, shotMediaUrls } from '../utils/shotEditing';
import { filmingBlockerAdvice, filmingModelFlags } from '../utils/filmingShotSettings';
import { derived, rememberStart } from '../state/store.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { hub, setCollectingRunwayTaskIds } from './state.ts';
import { pushUiStatus, setError } from './status.ts';
import { formatShotLabel } from './scenes.ts';
import { projectStore, setMediaItems } from '../project/session.ts';
import { app } from '../app/appState.ts';
import { shotFilmingBlocker } from './filmBatch.ts';
import { resolveShotFilmingSettings } from './filmingSettings.ts';
import { shotDraftTake } from './filming.ts';

/**
 * Run a Runway task for a shot and keep it on the shot (runwayPendingTasks) from the moment
 * Runway accepts it until its result is in. If the app stops waiting while the task may still
 * be running, it stays there to be collected later instead of being paid for again.
 */
// Pending Runway tasks are not undo steps (review #13).
export const getUpdatePendingTasks = derived(() => {
    const updateShotsWithoutHistory = getSessionWriters().setShotPromptsWithoutHistory;
    const setShotPrompts = getSessionWriters().setShotPrompts;
    return updateShotsWithoutHistory ?? setShotPrompts;
});

// A delivered result goes into every undo state: Undo right after it must not remove a paid take
// while the task is gone too (review 4, #6). Redo and older states keep it as well.
export const getDeliverToShots = derived(() => {
    const updateShotsInWholeHistory = getSessionWriters().setShotPromptsInWholeHistory;
    const setShotPrompts = getSessionWriters().setShotPrompts;
    return updateShotsInWholeHistory ?? setShotPrompts;
});

// The project's list, not this mounted copy: a long run (Direct scene, storyboard generation) goes
// on after the workspace is left, and must see the frames added since. Once another project is
// open there are no shots here, never that project's (#43 review).
export const getLatestShotsRef = derived(() => {
    const getLiveShots = getSessionWriters().getLiveShots;
    return { get current() { return getLiveShots() ?? []; } };
});

/**
 * deliver: put the result on the shot that holds the task when it finishes (it may have been
 * merged into another shot meanwhile), removing the task in the same update.
 * keepPending: instead, leave the finished task on the shot and report its id; the caller
 * removes it in the update that puts the take on the shot (filming reviews and refines first).
 */
export const runTrackedRunwayTask = async <T,>(
    shotNumber: number,
    meta: Omit<RunwayPendingTask, 'taskId' | 'label' | 'startedAt'>,
    run: (onTaskStarted: (task: { taskId: string; label: string }) => void) => Promise<T>,
    deliver?: (shot: ShotPrompt, result: T) => ShotPrompt,
    keepPending?: (taskId: string) => void,
): Promise<T> => {
    const updatePendingTasks = getUpdatePendingTasks();
    const latestShotsRef = getLatestShotsRef();
    const deliverToShots = getDeliverToShots();
    const ended = paidTaskEnder();
    return trackRunwayTask(meta, run, {
        add: (task) => updatePendingTasks((prev) => addRunwayPendingTask(prev, shotNumber, task)),
        remove: (taskId) => { updatePendingTasks((prev) => removeRunwayPendingTask(prev, taskId)); ended(taskId); },
        finish: deliver
            ? (taskId, result) => {
                if (deliverRunwayResult(latestShotsRef.current, taskId, shotNumber, (shot) => shot).deliveredTo === null) {
                    const url = (result as { url?: string } | null)?.url;
                    throw new Error(`its shot no longer exists, so the result was not attached to any shot${url ? ` (the video is at ${url})` : ''}`);
                }
                const task = latestShotsRef.current.flatMap((shot) => shot.runwayPendingTasks || []).find((entry) => entry.taskId === taskId);
                const delivered = deliverRunwayResult(latestShotsRef.current, taskId, shotNumber, (shot) => shot).deliveredTo ?? shotNumber;
                deliverToShots((prev) => deliverRunwayResult(prev, taskId, shotNumber, (shot) => deliver(shot, result)).shots);
                const url = (result as { url?: string } | null)?.url;
                if (url) unsavedDeliveries.recordTake(delivered, [url], task);
                ended(taskId);
            }
            : keepPending,
    });
};

/** Ask Runway for a task the app stopped waiting for and add its result to the shot. */
export const handleCollectRunwayTask = async (shotNumber: number, taskId: string) => {
    const { shotPrompts } = projectStore.get();
    const { collectingRunwayTaskIds } = hub.get();
    const { projectPath } = app.get();
    const latestShotsRef = getLatestShotsRef();
    const deliverToShots = getDeliverToShots();
    const updatePendingTasks = getUpdatePendingTasks();
    const asStarted = rememberStart();
    const ended = paidTaskEnder();
    const shot = shotPrompts.find((entry) => entry.shot === shotNumber);
    const pending = shot?.runwayPendingTasks?.find((entry) => entry.taskId === taskId);
    // Still being waited for (filming, enhancement): it delivers by itself (review 4, #12).
    if (!shot || !pending || collectingRunwayTaskIds.includes(taskId) || runwayTasksInFlight.has(taskId)) return;
    setCollectingRunwayTaskIds((prev) => [...prev, taskId]);
    try {
        const item = await collectRunwayTaskResult(pending, projectPath, (msg) => console.log(`Collecting Runway task for Shot ${shotNumber}: ${msg}`));
        if (deliverRunwayResult(latestShotsRef.current, taskId, shotNumber, (entry) => entry).deliveredTo === null) {
            throw new Error(`its shot no longer exists, so the result was not attached to any shot (the video is at ${item.url})`);
        }
        const deliveredTo = deliverRunwayResult(latestShotsRef.current, taskId, shotNumber, (entry) => entry).deliveredTo ?? shotNumber;
        deliverToShots((prev) => deliverRunwayResult(prev, taskId, shotNumber, (entry) => applyCollectedRunwayTask(entry, pending, item)).shots);
        unsavedDeliveries.recordTake(deliveredTo, [item.url], pending);
        ended(taskId);
        pushUiStatus(`Shot ${asStarted(() => formatShotLabel(shot))}: ${providerLabel(pending.provider)} result collected as the newest take.`);
    } catch (collectError) {
        const message = collectError instanceof Error ? collectError.message : String(collectError);
        if (collectError instanceof TaskStillRunningError) {
            pushUiStatus(`Shot ${asStarted(() => formatShotLabel(shot))}: the ${providerLabel(pending.provider)} task is still not done. ${message}`);
        } else {
            updatePendingTasks((prev) => removeRunwayPendingTask(prev, taskId));
            ended(taskId);
            setError(`Could not collect the ${providerLabel(pending.provider)} task for Shot ${shotNumber}: ${message}`);
        }
    } finally {
        setCollectingRunwayTaskIds((prev) => prev.filter((id) => id !== taskId));
    }
};

export const handleForgetRunwayTask = (taskId: string) => {
    const updatePendingTasks = getUpdatePendingTasks();
    const name = providerLabel(getLatestShotsRef().current.flatMap((shot) => shot.runwayPendingTasks ?? []).find((task) => task.taskId === taskId)?.provider);
    if (!window.confirm(`Stop tracking this ${name} task? ${name} bills it once started; if it finished, its result will not be added to the shot.`)) return;
    updatePendingTasks((prev) => removeRunwayPendingTask(prev, taskId));
    paidTaskEnder()(taskId);
};

/** Runway re-renders a Seedance draft at 1080p; the result becomes the shot's newest take. */
/**
 * Discard the shown take (#27). It moves to the Library: nothing is deleted, a paid take that was
 * never saved is still written on the next save, it can be attached again ("Use video from
 * Library"), and the delivery journal does not put it back on the shot after a restart.
 */
export const handleDiscardShotTake = (shotNumber: number) => {
    const latestShotsRef = getLatestShotsRef();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const updateMediaInWholeHistory = getSessionWriters().setMediaItemsInWholeHistory;
    const shot = latestShotsRef.current.find((entry) => entry.shot === shotNumber);
    if (!shot?.videoUrl || shot.isFilming) return;
    const takes = takesOf(shot);
    const label = `take v${shownTakeIndex(shot) + 1}${takes.length > 1 ? ` of ${takes.length}` : ''}`;
    if (!window.confirm(`Discard ${label} of shot ${formatShotLabel(shot)}?\n\nIt leaves the shot and moves to Library › Archived, so you can attach it again later. Nothing is deleted.`)) return;
    const url = shot.videoUrl;
    setShotPrompts((prev) => prev.map((entry) => (entry.shot === shotNumber && entry.videoUrl === url ? discardShotTake(entry, url) : entry)));
    // The Library item remembers its shot: its clips on the timeline can be replaced later (#30).
    // Only this take, and not when another shot still uses it.
    const shotLabel = formatShotLabel(shot);
    const inUse = shotMediaUrls(latestShotsRef.current.filter((entry) => entry.shot !== shotNumber));
    const now = Date.now();
    const archive = (prev: MediaItem[]) => archiveShotMedia(prev, [shot], { reason: 'discarded', only: new Set([url]), inUse, now, label: () => shotLabel });
    if (updateMediaInWholeHistory) updateMediaInWholeHistory(archive); else setMediaItems(archive);
};

/** Why Film / Re-Film is disabled for a shot, and what to do (#27). */
export const filmBlockedAdvice = (shot: ShotPrompt) => {
    const reason = shotFilmingBlocker(shot);
    if (!reason) return undefined;
    const settings = resolveShotFilmingSettings(shot);
    return filmingBlockerAdvice(reason, { hasEndFrame: Boolean(shot.endFrameUrl), endFrameAlone: filmingModelFlags(settings.videoModel, settings).filmsFromEndFrameAlone });
};

export const handleUpscaleShotDraft = async (shotNumber: number) => {
    const { shotPrompts } = projectStore.get();
    const { projectPath } = app.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const asStarted = rememberStart();
    const shot = shotPrompts.find((entry) => entry.shot === shotNumber);
    const take = shot ? shotDraftTake(shot) : null;
    if (!shot || !take || take.state !== 'ready') return;
    const { draft } = take;
    setShotPrompts((prev) => prev.map((entry) => (entry.shot === shotNumber ? { ...entry, isUpscalingDraft: true } : entry)));
    try {
        await runTrackedRunwayTask(shotNumber, { kind: 'draft-enhance', duration: draft.duration, draftTaskId: draft.taskId }, (onTaskStarted) => (
            enhanceRunwayDraftTask(draft.taskId, draft.duration, projectPath, (msg) => console.log(`Upscaling Shot ${shotNumber}: ${msg}`), onTaskStarted)
        ), (entry, video) => ({
            ...withVideoVersion(entry, video.url),
            isUpscalingDraft: false,
            runwayDrafts: (entry.runwayDrafts || []).map((item) => (item.taskId === draft.taskId ? { ...item, upscaledUrl: video.url } : item)),
        }));
        pushUiStatus(`Shot ${asStarted(() => formatShotLabel(shot))}: draft upscaled to 1080p.`);
    } catch (upscaleError) {
        setShotPrompts((prev) => prev.map((entry) => (entry.shot === shotNumber ? { ...entry, isUpscalingDraft: false } : entry)));
        setError(`Failed to upscale Shot ${shotNumber}: ${upscaleError instanceof Error ? upscaleError.message : String(upscaleError)}`);
    }
};
