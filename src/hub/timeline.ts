import type { ShotPrompt } from '../types';
import type { ShotTakeForTimeline } from '../utils/takesToTimeline';
import { getVideoDuration } from '../utils/helpers';
import { screenOrder } from '../utils/shotOrder';
import { rememberStart } from '../state/store.ts';
import { resolveShotFilmingSettings } from './filmingSettings.ts';
import { formatShotLabel } from './scenes.ts';
import { setError } from './status.ts';
import { handleReplaceShotOnTimeline, handleSendTakesToTimeline } from '../app/timelineActions.ts';
import { filmingReviewScope } from './reviews.ts';
import { setTimelineNotice } from './state.ts';
import { openRoughCut } from './appLinks.ts';
import { projectStore } from '../project/session.ts';

/** A shot's shown take with its real length (the shot's duration setting when the video can't be read). */
export const takeForTimeline = async (shot: ShotPrompt): Promise<ShotTakeForTimeline> => {
    const asStarted = rememberStart();
    const url = shot.videoUrl!;
    let duration: number | undefined;
    try {
        duration = await Promise.race([
            getVideoDuration(url),
            new Promise<number>((_, reject) => window.setTimeout(() => reject(new Error('timeout')), 8000)),
        ]);
    } catch { /* fall back below */ }
    const read = Boolean(duration && Number.isFinite(duration) && duration > 0);
    if (!read) duration = Number(asStarted(() => resolveShotFilmingSettings(shot)).durationSeconds) || undefined;
    return { shot: shot.shot, label: asStarted(() => formatShotLabel(shot)), description: shot.description || '', url, duration, durationIsEstimate: !read };
};

/** Send the shown takes of `shots` (in screen order) to the Edit timeline (#29). */
// One send at a time: two sends of one take would each name a new Library item (review #29).
export const timelineSendRunning = { current: false };

export const sendShotsToTimeline = async (shots: ShotPrompt[], openEdit: boolean) => {
    const filmed = screenOrder(shots).filter((shot) => shot.videoUrl && !shot.isFilming);
    if (!filmed.length) return setError('No filmed take to send to the timeline.');
    if (!handleSendTakesToTimeline || timelineSendRunning.current) return;
    timelineSendRunning.current = true;
    // A project opened while the durations are read must not receive this project's takes.
    const scope = filmingReviewScope.current;
    try {
        const takes = await Promise.all(filmed.map(takeForTimeline));
        if (filmingReviewScope.current !== scope) return;
        setTimelineNotice(handleSendTakesToTimeline(takes, { openEdit }));
    } catch (sendError) {
        setError(sendError instanceof Error ? sendError.message : String(sendError));
    } finally {
        timelineSendRunning.current = false;
    }
};

/** Replace the shot's earlier takes on the timeline with its shown take (#30); only on the user's click. */
export const replaceShotOnTimeline = async (shot: ShotPrompt) => {
    if (!shot.videoUrl || shot.isFilming || !handleReplaceShotOnTimeline || timelineSendRunning.current) return;
    timelineSendRunning.current = true;
    const scope = filmingReviewScope.current;
    try {
        const take = await takeForTimeline(shot);
        if (filmingReviewScope.current !== scope) return;
        setTimelineNotice(handleReplaceShotOnTimeline(take));
    } catch (replaceError) {
        setError(replaceError instanceof Error ? replaceError.message : String(replaceError));
    } finally {
        timelineSendRunning.current = false;
    }
};

export const handleExportRoughCut = () => {
    const { shotPrompts } = projectStore.get();
    if (handleSendTakesToTimeline) { void sendShotsToTimeline(shotPrompts, true); return; }
    const videos = screenOrder(shotPrompts)
        .filter(s => s.videoUrl)
        .map(s => ({
            id: `video-shot-${s.shot}-${Date.now()}`,
            name: `Shot ${formatShotLabel(s)}: ${s.description.slice(0, 20)}...`,
            type: 'video' as const,
            url: s.videoUrl!,
            source: 'generated' as const,
            duration: 5 // Default Veo duration usually ~5-6s, we can get actual metadata later
        }));

    if (videos.length === 0) return setError("No filmed content to export.");
    openRoughCut(videos);
};
