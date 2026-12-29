import type { ShotPrompt } from '../../../types';
import { CameraIcon, ChevronLeftIcon, ChevronRightIcon, SettingsIcon } from '../../../components/icons';
import { RunwayPendingTasksNotice } from '../../../components/filming/RunwayPendingTasksNotice';
import { shownTakeIndex, stepTake, takesOf } from '../../../utils/shotTakes';
import { hub, setAdvancedShotNumber } from '../../state.ts';
import { getTimelineEarlierTakes, handleReplaceShotOnTimeline, handleSendTakesToTimeline } from '../../../app/timelineActions.ts';
import { replaceShotOnTimeline, sendShotsToTimeline } from '../../timeline.ts';
import { shotDraftTake } from '../../filming.ts';
import { reportFilmError } from '../../status.ts';
import { filmBlockedAdvice, handleCollectRunwayTask, handleDiscardShotTake, handleForgetRunwayTask, handleUpscaleShotDraft } from '../../runwayTasks.ts';
import { handleGenerateShotVideo } from '../../filmShot.ts';
import { renderLibraryVideoButton } from '../../libraryVideo.tsx';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { getShotFilming } from '../../shotFilming.ts';
import { observer } from '../../../state/observer.ts';

/** The take of a shot, or its frame while there is none. */
export const ShotTakePlayer = observer(function ShotTakePlayer({ shot }: {
    shot: ShotPrompt;
}) {
    const { collectingRunwayTaskIds } = hub.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const timelineEarlierTakes = getTimelineEarlierTakes();
    const { isReadyToFilm } = getShotFilming(shot);
    return (
        <div className="w-full md:w-1/2 bg-black relative flex items-center justify-center">
            {(shot.runwayPendingTasks?.length ?? 0) > 0 && (
                <RunwayPendingTasksNotice
                    tasks={shot.runwayPendingTasks!}
                    collectingTaskIds={collectingRunwayTaskIds}
                    onCollect={(taskId) => { void handleCollectRunwayTask(shot.shot, taskId); }}
                    onForget={handleForgetRunwayTask}
                />
            )}
            {shot.videoUrl ? (
                <div className="w-full h-full relative group">
                    <video src={shot.videoUrl} controls className="w-full h-full object-cover" />
                    <div className="absolute top-2 right-2 bg-red-600 text-white text-[10px] font-bold px-2 py-0.5 rounded animate-pulse pointer-events-none">REC</div>
                    {(() => {
                        const take = shotDraftTake(shot);
                        if (!take) return null;
                        return (
                            <div className="absolute top-9 right-2 flex flex-col items-end gap-1 z-10">
                                <span className="bg-amber-500/90 text-black text-[10px] font-bold px-2 py-0.5 rounded pointer-events-none">DRAFT 480p</span>
                                <button
                                    type="button"
                                    data-testid="filming-upscale-draft"
                                    onClick={() => { void handleUpscaleShotDraft(shot.shot); }}
                                    disabled={take.state !== 'ready'}
                                    title="Runway re-renders this draft at 1080p (billed separately, within 14 days of the draft)"
                                    className="bg-emerald-700/90 hover:bg-emerald-600 disabled:bg-gray-800/80 disabled:text-gray-400 text-white text-[10px] font-semibold px-2 py-1 rounded backdrop-blur"
                                >
                                    {take.state === 'upscaling' ? 'Upscaling…' : take.state === 'upscaled' ? 'Upscaled to 1080p' : take.state === 'expired' ? 'Draft expired' : 'Upscale to 1080p'}
                                </button>
                            </div>
                        );
                    })()}
                    {takesOf(shot).length > 1 && (
                        <div className="absolute top-2 left-2 flex items-center gap-1 bg-black/60 backdrop-blur-md rounded-md border border-white/10 p-0.5 z-10">
                            <button
                                onClick={() => setShotPrompts(prev => prev.map(s => (s.shot === shot.shot ? stepTake(s, -1) : s)))}
                                disabled={shownTakeIndex(shot) === 0}
                                className="p-1 hover:text-white text-gray-400 disabled:opacity-30"
                            >
                                <ChevronLeftIcon className="w-3 h-3" />
                            </button>
                            <span className="text-[9px] font-bold text-gray-300 min-w-[20px] text-center">
                                v{shownTakeIndex(shot) + 1}
                            </span>
                            <button
                                onClick={() => setShotPrompts(prev => prev.map(s => (s.shot === shot.shot ? stepTake(s, 1) : s)))}
                                disabled={shownTakeIndex(shot) === takesOf(shot).length - 1}
                                className="p-1 hover:text-white text-gray-400 disabled:opacity-30"
                            >
                                <ChevronRightIcon className="w-3 h-3" />
                            </button>
                        </div>
                    )}
                    <button
                        onClick={() => { void handleGenerateShotVideo(shot.shot, { confirmUncollected: true, review: true }).catch((filmError) => reportFilmError(shot.shot, filmError)); }}
                        disabled={!isReadyToFilm || shot.isFilming}
                        title={!isReadyToFilm ? (filmBlockedAdvice(shot) || "Can't film this shot with its current settings.") : undefined}
                        data-testid={`filming.shot-${shot.shot}.refilm`}
                        className="absolute bottom-2 right-2 bg-gray-800/80 hover:bg-indigo-600 disabled:bg-gray-800/80 text-white text-xs px-3 py-1 rounded backdrop-blur opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        Re-Film
                    </button>
                    {!shot.isFilming && handleSendTakesToTimeline && (
                        <button
                            type="button"
                            onClick={() => { void sendShotsToTimeline([shot], false); }}
                            title="Add the shown take to the end of the Edit timeline (you stay here)"
                            data-testid={`filming.shot-${shot.shot}.to-timeline`}
                            className="absolute top-2 right-36 bg-gray-800/80 hover:bg-indigo-700 text-white text-[10px] px-2 py-0.5 rounded backdrop-blur opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus:opacity-100 focus:pointer-events-auto transition-opacity z-10"
                        >
                            + Timeline
                        </button>
                    )}
                    {!shot.isFilming && handleReplaceShotOnTimeline && (() => {
                        // Shown while the timeline plays an earlier take of this shot (#30).
                        const onTimeline = timelineEarlierTakes?.get(shot.shot);
                        if (!onTimeline || onTimeline.clips <= onTimeline.locked) return null;
                        const count = onTimeline.clips - onTimeline.locked;
                        return (
                            <button
                                type="button"
                                onClick={() => { void replaceShotOnTimeline(shot); }}
                                title={`The Edit timeline plays an earlier take of this shot (${count} clip${count === 1 ? '' : 's'}). Replace ${count === 1 ? 'it' : 'them'} with the shown take: same place, effects and transitions; the trim is reset and later clips on the track move to fit.${onTimeline.locked ? ` ${onTimeline.locked} on a locked track stay as they are.` : ''} Undo reverts it.`}
                                data-testid={`filming.shot-${shot.shot}.replace-on-timeline`}
                                className="absolute top-9 right-2 bg-amber-700/90 hover:bg-amber-600 text-white text-[10px] px-2 py-0.5 rounded backdrop-blur z-10"
                            >
                                Replace on timeline{count > 1 ? ` (${count})` : ''}
                            </button>
                        );
                    })()}
                    {!shot.isFilming && (
                        <button
                            type="button"
                            onClick={() => handleDiscardShotTake(shot.shot)}
                            title="Discard the shown take (it moves to the Library; nothing is deleted)"
                            data-testid={`filming.shot-${shot.shot}.discard-take`}
                            className="absolute top-2 right-14 bg-gray-800/80 hover:bg-red-800 text-red-200 text-[10px] px-2 py-0.5 rounded backdrop-blur opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus:opacity-100 focus:pointer-events-auto transition-opacity z-10"
                        >
                            Discard take
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => setAdvancedShotNumber(shot.shot)}
                        title="Advanced: model, references, prompts and the final prompt for this shot"
                        data-testid="filming-advanced-button"
                        className="absolute bottom-2 right-24 bg-gray-800/80 hover:bg-indigo-600 text-white text-xs px-2 py-1 rounded backdrop-blur opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1"
                    >
                        <SettingsIcon className="w-3.5 h-3.5" /> Advanced
                    </button>
                    {renderLibraryVideoButton(shot, 'overlay')}
                </div>
            ) : (
                <div className="w-full h-full flex flex-col items-center justify-center bg-gray-900/50 p-6">
                    {shot.isFilming ? (
                        <div className="flex flex-col items-center">
                            <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-indigo-500 mb-2"></div>
                            <span className="text-xs text-indigo-400 font-mono">Generative Video Rendering...</span>
                        </div>
                    ) : (
                        <button
                            onClick={() => { void handleGenerateShotVideo(shot.shot, { confirmUncollected: true, review: true }).catch((filmError) => reportFilmError(shot.shot, filmError)); }}
                            disabled={!isReadyToFilm}
                            title={!isReadyToFilm ? (filmBlockedAdvice(shot) || "Can't film this shot with its current settings.") : undefined}
                            data-testid={`filming.shot-${shot.shot}.film`}
                            className="group flex flex-col items-center gap-2 text-gray-500 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            <div className="w-16 h-16 rounded-full border-2 border-gray-600 group-hover:border-indigo-500 flex items-center justify-center transition-all group-hover:scale-110 group-hover:shadow-lg group-hover:shadow-indigo-500/20">
                                <CameraIcon className="w-8 h-8" />
                            </div>
                            <span className="text-sm font-bold">Film Shot</span>
                        </button>
                    )}
                    {!shot.isFilming && (
                        <button
                            type="button"
                            onClick={() => setAdvancedShotNumber(shot.shot)}
                            title="Advanced: model, references, prompts and the final prompt for this shot"
                            data-testid="filming-advanced-button"
                            className="mt-4 flex flex-col items-center gap-1 text-gray-500 hover:text-white transition-colors"
                        >
                            <div className="w-10 h-10 rounded-full border border-gray-600 hover:border-indigo-500 flex items-center justify-center">
                                <SettingsIcon className="w-5 h-5" />
                            </div>
                            <span className="text-xs font-semibold">Advanced</span>
                        </button>
                    )}
                    {!shot.isFilming && renderLibraryVideoButton(shot, 'empty')}
                </div>
            )}
        </div>
    );
});
