import { FilmingContinuityOptions } from './FilmingContinuityOptions.tsx';
import { FilmingModelOptions } from './FilmingModelOptions.tsx';
import { HelpTip } from '../../../components/HelpTip.tsx';
import { CameraIcon, ListIcon } from '../../../components/icons';
import { VideoModelPicker } from '../../../components/filming/VideoModelPicker';
import { liveVideoHostEnv } from '../../../services/modelAvailability';
import { hub, setActivePhase, setVideoDurationSeconds, setVideoModel } from '../../state.ts';
import { handleGenerateAllVideos, shotFilmingBlocker } from '../../filmBatch.ts';
import { handleSendTakesToTimeline } from '../../../app/timelineActions.ts';
import { sendShotsToTimeline } from '../../timeline.ts';
import { getFilmingModelFlags, getVideoDurationConfig, resolveVideoDurationSeconds } from '../../filmingSettings.ts';
import { videoModelSpec } from '../../../services/videoModels';
import { takeFollows } from '../../../utils/takePrice.ts';
import { renderSceneStrip } from '../../components/SceneStrip.tsx';
import { getEffectiveSceneNumber, getFilmingVisibleShots, selectScene } from '../../scenes.ts';
import { getShotsOutOfSync, openSync } from '../../scriptSync.ts';
import { FILMING_VIDEO_MODEL_OPTIONS } from '../../models.ts';
import { projectStore } from '../../../project/session.ts';
import { getDirectorPersonaMeta, getShowPersonas } from '../../personas.ts';
import { PriceCompare } from '../../../components/PriceCompare';
import { getBarPrices, takeModelForAll } from '../../filmingPrices.ts';
import { app } from '../../../app/appState.ts';
import { observer } from '../../../state/observer.ts';

/** The title, the model and the settings of the takes. */
export const FilmingPhaseBar = observer(function FilmingPhaseBar() {
    const { timelineNotice, videoModel, klingUseReferenceVideoForO3, videoDurationSeconds } = hub.get();
    const { shotPrompts } = projectStore.get();
    const { followsVideo, requiresShotAudio, supportsAudioDrivenFilmingModel } = getFilmingModelFlags();
    const lastsAs = takeFollows(videoModelSpec(videoModel), false);
    const { uiMode } = app.get();
    const directorPersonaMeta = getDirectorPersonaMeta();
    const filmingVisibleShots = getFilmingVisibleShots();
    const prices = getBarPrices();
    const effectiveSceneNumber = getEffectiveSceneNumber();
    const shotsOutOfSync = getShotsOutOfSync();
    return (
        <div className="phase-bar phase-bar--stack">
            <div className="phase-bar__row">
                <div className="phase-bar__title">
                    <h2 className="text-2xl font-bold text-white">Principal Photography</h2>
                    <p className="text-gray-400 text-sm mt-1">Turn your storyboard visuals into high-quality video clips using Veo, Grok (text), Seedance, Wan, Kling, or LTX.</p>
                    {getShowPersonas() && (
                        <div className="mt-2 flex items-center gap-2 text-[10px] text-gray-500 uppercase tracking-wider">
                            <span>Director</span>
                            <span className="text-xs font-bold text-indigo-300 bg-gray-800/80 px-2 py-1 rounded normal-case tracking-normal">
                                {directorPersonaMeta.label}
                            </span>
                            <button
                                onClick={() => setActivePhase('director')}
                                className="text-[10px] text-indigo-300 hover:text-white normal-case tracking-normal"
                            >
                                Edit
                            </button>
                        </div>
                    )}
                </div>
                <div className="phase-bar__actions">
                    <button
                        onClick={() => handleGenerateAllVideos(filmingVisibleShots, { review: true })}
                        // Each shot with its own model and settings (the same check Film all applies).
                        disabled={!filmingVisibleShots.some((s) => !s.videoUrl && !shotFilmingBlocker(s))}
                        className="app-button app-primary"
                    >
                        <CameraIcon className="w-5 h-5" /> {effectiveSceneNumber !== null ? `Film scene ${effectiveSceneNumber}` : 'Film All Remaining'}
                    </button>
                    {handleSendTakesToTimeline && (
                        <span className="help-pair"><button
                            onClick={() => { void sendShotsToTimeline(filmingVisibleShots, true); }}
                            disabled={!filmingVisibleShots.some((s) => s.videoUrl && !s.isFilming)}
                            data-testid="filming-send-cut-to-timeline"
                            className="app-button app-secondary"
                        >
                            <ListIcon className="w-5 h-5" /> {effectiveSceneNumber !== null ? `Scene ${effectiveSceneNumber} to timeline` : 'Send cut to timeline'}
                        </button>
                            <HelpTip about="Send cut to timeline">
                                <p>Puts the take you see of each filmed shot on the Edit timeline, in screen order, after what is already there.</p>
                                <p>Nothing on the timeline is replaced, and no file is copied twice.</p>
                            </HelpTip>
                        </span>
                    )}
                    {timelineNotice && <span data-testid="filming-timeline-notice" className="text-xs text-emerald-300 self-center">{timelineNotice}</span>}
                </div>
            </div>
            <div className="phase-bar__tools">
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 max-w-full min-w-0 bg-gray-800 p-1 rounded-lg border border-gray-700">
                    <span className="help-pair px-2 text-xs font-bold text-gray-400">
                        <span className="whitespace-nowrap">Video Model</span>
                        <HelpTip about="Auto video model">
                            <p><strong>Auto</strong> picks a model for each shot, among those you have a key for, by its motion, dialogue, frames and references.</p>
                            <p>For one shot, Review shows the model and its price first, unless you turned Review off. When you film several at once the model is picked at each shot, so there is no price before.</p>
                        </HelpTip>
                    </span>
                    <VideoModelPicker options={FILMING_VIDEO_MODEL_OPTIONS} value={videoModel} onChange={setVideoModel} getEnv={liveVideoHostEnv} prices={prices} />
                    {followsVideo === 'required' && (
                        <span className="text-[10px] text-amber-300 font-semibold px-2">Motion ref required</span>
                    )}
                    {followsVideo === 'when chosen' && klingUseReferenceVideoForO3 && (
                        <span className="text-[10px] text-amber-300 font-semibold px-2">O3 ref video enabled</span>
                    )}
                    {requiresShotAudio && (
                        <span className="text-[10px] text-amber-300 font-semibold px-2">Voiceover required</span>
                    )}
                    {supportsAudioDrivenFilmingModel && !requiresShotAudio && (
                        <span className="text-[10px] text-cyan-300 font-semibold px-2">Audio optional</span>
                    )}
                </div>
                <div className="flex items-center gap-2 bg-gray-800 p-1 rounded-lg border border-gray-700 mr-2">
                    <span className="text-xs font-bold text-gray-400 px-2">Seconds:</span>
                    <select
                        value={resolveVideoDurationSeconds(videoModel, Number(videoDurationSeconds) || 5)}
                        onChange={(e) => setVideoDurationSeconds(Number(e.target.value) || 5)}
                        disabled={!getVideoDurationConfig(videoModel).supported}
                        className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none disabled:opacity-60"
                    >
                        {getVideoDurationConfig(videoModel).options.map((seconds) => (
                            <option key={seconds} value={seconds}>{lastsAs ? `As long as its ${lastsAs}` : `${seconds}s`}</option>
                        ))}
                    </select>
                    {!getVideoDurationConfig(videoModel).supported && !lastsAs && (
                        <span className="text-[10px] text-gray-500 px-1">fixed</span>
                    )}
                </div>
                <PriceCompare options={prices} page="filming" isPro={uiMode === 'pro'} about={prices.current ? 'for a shot with no references' : undefined} isButtonOnly onUse={takeModelForAll} />
            </div>
            {renderSceneStrip('filming')}
            {(() => {
                const scenes = [...new Set(shotPrompts.filter((shot) => shotsOutOfSync.has(shot.shot) && Number.isFinite(shot.sceneNumber)).map((shot) => Number(shot.sceneNumber)))].sort((a, b) => a - b);
                return scenes.length > 0 && (
                    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-100" role="status" data-testid="filming-script-updated">
                        <span className="min-w-0 flex-1">Scene{scenes.length === 1 ? '' : 's'} {scenes.join(', ')} updated in the script after {scenes.length === 1 ? 'its' : 'their'} shots were made. Your takes stay as they are.</span>
                        <button type="button" className="text-xs font-semibold hover:underline" data-testid="filming-review-sync" onClick={() => { selectScene(scenes[0]); setActivePhase('storyboard'); openSync(scenes[0]); }}>Review in Storyboard</button>
                    </div>
                );
            })()}
            <FilmingModelOptions />
            <FilmingContinuityOptions />
        </div>
    );
});
