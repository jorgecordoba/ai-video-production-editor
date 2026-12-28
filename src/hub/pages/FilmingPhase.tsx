import type { ShotPrompt } from '../../types';
import type { FilmingVideoModel } from '../models.ts';
import {
    BrainIcon,
    CameraIcon,
    ChevronLeftIcon,
    ChevronRightIcon,
    FilmIcon,
    GridIcon,
    ListIcon,
    PlayIcon,
    SettingsIcon,
    TrashIcon,
} from '../../components/icons';
import { VideoModelPicker } from '../../components/filming/VideoModelPicker';
import { liveVideoHostEnv } from '../../services/modelAvailability';
import { isRunwayVideoModel, runwayResolutionOptions } from '../../services/runwayVideoModels';
import { filmingModelFlags, filmingSettingControls } from '../../utils/filmingShotSettings';
import { shownRunwayAspectRatio, shownRunwayResolution } from '../../services/runwayVideoOptions';
import { GEMINI_OMNI_FLASH_MODEL } from '../../services/geminiOmniVideo';
import { isGeminiEmbedding2Configured } from '../../services/geminiEmbeddingService';
import RowLimitedGrid from '../../components/filming/RowLimitedGrid';
import { ShotScriptLines } from '../../components/storyboard/ScriptLinks';
import { PromptRefiner, VideoPromptHints } from '../../components/filming/PromptRefiner';
import PromptPreview from '../../components/PromptPreview';
import { hasShotDialogue, spokenTexts } from '../../utils/scriptPassages';
import { TakeSentDetails } from '../../components/filming/FilmingReviewPanel';
import { takeRecordFor } from '../../utils/filmingReview';
import { frameGuideStyle } from '../../utils/frameGuides';
import { LibraryImagePicker } from '../../components/LibraryImagePicker';
import { RunwayPendingTasksNotice } from '../../components/filming/RunwayPendingTasksNotice';
import { shownTakeIndex, stepTake, takesOf } from '../../utils/shotTakes';
import { ShotAdvancedWindow } from '../../components/filming/ShotAdvancedWindow';
import { describeVoice } from '../../utils/characterVoice';
import {
    hub,
    setActivePhase,
    setAdvancedShotNumber,
    setFilmingFocusShot,
    setFilmingFramePicker,
    setFullResView,
    setGeminiOmniFilming,
    setKlingAspectRatio,
    setKlingBindConceptElements,
    setKlingCfgScale,
    setKlingGenerateAudio,
    setKlingMultiPromptText,
    setKlingNegativePrompt,
    setKlingShotType,
    setKlingUseReferenceVideoForO3,
    setKlingVoiceIdsText,
    setLtxAspectRatio,
    setLtxAudioResolution,
    setLtxCameraMotion,
    setLtxFps,
    setLtxGenerateAudio,
    setLtxResolution,
    setPVideoAspectRatio,
    setPVideoDraftMode,
    setPVideoFps,
    setPVideoPromptUpsampling,
    setPVideoResolution,
    setRunwayFilming,
    setShotPersonaFilter,
    setSkipFilmingReview,
    setUseFilmingContinuityAutoRefine,
    setUseGeminiContextMemory,
    setVeoBindConceptElements,
    setVeoElementsText,
    setVideoDurationSeconds,
    setVideoModel,
} from '../state.ts';
import { handleGenerateAllVideos, handleRefilmContinuityPriorityShots, shotFilmingBlocker } from '../filmBatch.ts';
import { getTimelineEarlierTakes, handleReplaceShotOnTimeline, handleSendTakesToTimeline } from '../../app/timelineActions.ts';
import { replaceShotOnTimeline, sendShotsToTimeline } from '../timeline.ts';
import {
    getFilmingModelFlags,
    getGlobalFilmingSettings,
    getVideoDurationConfig,
    resolveShotFilmingSettings,
    resolveVideoDurationSeconds,
} from '../filmingSettings.ts';
import { renderSceneStrip } from '../components/SceneStrip.tsx';
import { formatShotLabel, getEffectiveSceneNumber, getFilmingVisibleShots, getFocusedFilmingShot, selectScene } from '../scenes.ts';
import { getShotsOutOfSync, openSync } from '../scriptSync.ts';
import { formatContinuityStatusLabel, getContinuityPriorityRankMap, getContinuityReviewTone, handleRunGeminiContinuityReview } from '../continuity.ts';
import { appendToMotionPrompt, handleReviewShotVideos, selectShotTake } from '../takeReviews.ts';
import { filmingTileProps } from '../shotTiles.ts';
import { handleDeleteShot, isShotBusyForReplace } from '../shotEdit.ts';
import { canAutoResolveFilmingMotionReference, handleSuggestGeminiFilmingContextForShot } from '../contextMemory.ts';
import { applyShotCameraPreset, previewShotFilmingPrompt, resolveShotStartFrameUrl, shotDraftTake, shotFilmsFromEndFrameOnly } from '../filming.ts';
import {
    getKlingMultiFrameSourceMap,
    getKlingMultiFrameSourceShots,
    getShotFrameGuideSourceUrl,
    handleAutofillKlingMultiFramePanel,
    handleBuildKlingMultiFramePanel,
    handleOpenKlingMultiFramePanel,
    normalizeKlingMultiFrameShotNumbers,
    updateShotKlingMultiFrameSlot,
} from '../kling.ts';
import { acceptShotFramePrompt, acceptShotVideoPrompt, handleGenerateMotionPrompt, handleRefineShotPrompt } from '../promptProposals.ts';
import { alignShotToConcept } from '../conceptMatch.ts';
import { resolveFilmingDeliveryAspectRatio, resolveShotEffectiveAspectRatio } from '../prompts/shotPromptText.ts';
import { pushUiStatus, reportFilmError, setError } from '../status.ts';
import { filmBlockedAdvice, handleCollectRunwayTask, handleDiscardShotTake, handleForgetRunwayTask, handleUpscaleShotDraft } from '../runwayTasks.ts';
import { handleGenerateShotVideo } from '../filmShot.ts';
import { renderLibraryVideoButton } from '../libraryVideo.tsx';
import { resolveShotFilmingReferences } from '../wardrobe.ts';
import { castVoicesFor } from '../filmingAudio.ts';
import { resolveShotVoiceoverVoice } from '../voiceover.ts';
import { FILMING_VIDEO_MODEL_OPTIONS } from '../models.ts';
import { isPortraitAspect } from '../prompts/style.ts';
import { ShotTile } from '../components/ShotTile.tsx';
import { CAMERA_MOVEMENT_PRESETS } from '../prompts/presets.ts';
import { ShotTakeReviewPanel } from '../components/ShotTakeReviewPanel.tsx';
import { observer } from '../../state/observer.ts';
import { projectStore } from '../../project/session.ts';
import { getDirectorPersonaMeta, getDirectorPersonas } from '../personas.ts';
import { getSessionWriters } from '../../project/lifecycle/sessionWriters.ts';
import { getFilmingLibraryAudio, getFilmingLibraryImages } from '../filmingLibrary.ts';

export const FilmingPhase = observer(function FilmingPhase() {
    const {
        timelineNotice,
        videoModel,
        klingUseReferenceVideoForO3,
        videoDurationSeconds,
        shotPersonaFilter,
        klingAspectRatio,
        klingShotType,
        klingGenerateAudio,
        klingBindConceptElements,
        klingMultiPromptText,
        klingNegativePrompt,
        klingCfgScale,
        klingVoiceIdsText,
        ltxAspectRatio,
        ltxResolution,
        ltxFps,
        ltxCameraMotion,
        ltxGenerateAudio,
        ltxAudioResolution,
        runwayFilming,
        geminiOmniFilming,
        pVideoAspectRatio,
        pVideoResolution,
        pVideoFps,
        pVideoDraftMode,
        pVideoPromptUpsampling,
        veoBindConceptElements,
        veoElementsText,
        useGeminiContextMemory,
        useFilmingContinuityAutoRefine,
        skipFilmingReview,
        geminiContinuityReviewRunning,
        videoReviewRunningShots,
        referenceAspectRatio,
        activeKlingPanelShotId,
        buildingKlingPanelShotIds,
        filmingFramePicker,
        geminiFilmingContextShotId,
        collectingRunwayTaskIds,
        advancedShotNumber,
    } = hub.get();
    const { shotPrompts, references } = projectStore.get();
    const directorPersonaMeta = getDirectorPersonaMeta();
    const filmingVisibleShots = getFilmingVisibleShots();
    const effectiveSceneNumber = getEffectiveSceneNumber();
    const shotsOutOfSync = getShotsOutOfSync();
    const directorPersonas = getDirectorPersonas();
    const continuityPriorityRankMap = getContinuityPriorityRankMap();
    const focusedFilmingShot = getFocusedFilmingShot();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const filmingLibraryImages = getFilmingLibraryImages();
    const klingMultiFrameSourceShots = getKlingMultiFrameSourceShots();
    const klingMultiFrameSourceMap = getKlingMultiFrameSourceMap();
    const timelineEarlierTakes = getTimelineEarlierTakes();
    const globalFilmingSettings = getGlobalFilmingSettings();
    const filmingLibraryAudio = getFilmingLibraryAudio();
    const { isKlingFalVideoModel, isKlingFalV3Model } = getFilmingModelFlags();
    return (
        <div className="space-y-6">
            <div className="phase-bar phase-bar--stack">
                <div className="phase-bar__row">
                <div className="phase-bar__title">
                    <h2 className="text-2xl font-bold text-white">Principal Photography</h2>
                    <p className="text-gray-400 text-sm mt-1">Turn your storyboard visuals into high-quality video clips using Veo, Grok (text), Seedance, Wan, Kling, or LTX.</p>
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
                        <button
                            onClick={() => { void sendShotsToTimeline(filmingVisibleShots, true); }}
                            disabled={!filmingVisibleShots.some((s) => s.videoUrl && !s.isFilming)}
                            title="Put the shown take of every filmed shot on the Edit timeline, in screen order, after what is already there. Takes already in the Library are reused."
                            data-testid="filming-send-cut-to-timeline"
                            className="app-button app-secondary"
                        >
                            <ListIcon className="w-5 h-5" /> {effectiveSceneNumber !== null ? `Scene ${effectiveSceneNumber} to timeline` : 'Send cut to timeline'}
                        </button>
                    )}
                    {timelineNotice && <span data-testid="filming-timeline-notice" className="text-xs text-emerald-300 self-center">{timelineNotice}</span>}
                    </div>
                </div>
                <div className="phase-bar__tools">
                    <div className="flex items-center gap-2 bg-gray-800 p-1 rounded-lg border border-gray-700">
                        <span className="text-xs font-bold text-gray-400 px-2">Video Model:</span>
                        <VideoModelPicker options={FILMING_VIDEO_MODEL_OPTIONS} value={videoModel} onChange={setVideoModel} getEnv={liveVideoHostEnv} />
                        {videoModel === 'kling-v2.6-motion-control' && (
                            <span className="text-[10px] text-amber-300 font-semibold px-2">Motion ref required</span>
                        )}
                        {videoModel === 'kling-o3-pro-fal' && klingUseReferenceVideoForO3 && (
                            <span className="text-[10px] text-amber-300 font-semibold px-2">O3 ref video enabled</span>
                        )}
                        {videoModel === 'aurora-fal' && (
                            <span className="text-[10px] text-amber-300 font-semibold px-2">Voiceover required</span>
                        )}
                        {videoModel === 'ltx-audio-to-video' && (
                            <span className="text-[10px] text-amber-300 font-semibold px-2">Voiceover required</span>
                        )}
                    {(videoModel === 'p-video' || videoModel === 'wan-2.7-t2v-fal' || videoModel === 'wan-2.7-i2v-fal' || (videoModel === 'seedance-2.0-omni-fal' || videoModel === 'seedance-2.5-omni-fal')) && (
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
                                <option key={seconds} value={seconds}>{seconds}s</option>
                            ))}
                        </select>
                        {!getVideoDurationConfig(videoModel).supported && (
                            <span className="text-[10px] text-gray-500 px-1">fixed</span>
                        )}
                    </div>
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
                <details className="phase-settings">
                    <summary>Model options<small>{FILMING_VIDEO_MODEL_OPTIONS.find(o => o.id === videoModel)?.label}{shotPersonaFilter !== "all" ? " · persona filter" : ""}</small></summary>
                    <div className="phase-settings__body">
                    <div className="flex items-center gap-2 bg-gray-800 p-1 rounded-lg border border-gray-700">
                        <span className="text-xs font-bold text-gray-400 px-2">Persona:</span>
                        <select
                            value={shotPersonaFilter}
                            onChange={(e) => setShotPersonaFilter(e.target.value)}
                            className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                        >
                            <option value="all">All Personas</option>
                            {directorPersonas.map((persona) => (
                                <option key={persona.id} value={persona.id}>{persona.label}</option>
                            ))}
                        </select>
                    </div>
                    {isKlingFalVideoModel && (
                        <div className="flex flex-wrap items-center gap-2 bg-gray-800 p-2 rounded-lg border border-gray-700 mr-2">
                            <span className="text-[10px] uppercase tracking-wider text-gray-400">Kling</span>
                            <select
                                value={klingAspectRatio}
                                onChange={(e) => setKlingAspectRatio(e.target.value as '16:9' | '9:16' | '1:1')}
                                className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                            >
                                <option value="16:9">16:9</option>
                                <option value="9:16">9:16</option>
                                <option value="1:1">1:1</option>
                            </select>
                            <select
                                value={klingShotType}
                                onChange={(e) => setKlingShotType(e.target.value as 'static' | 'dynamic' | 'customize' | 'intelligent')}
                                className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                            >
                                <option value="dynamic">dynamic</option>
                                <option value="static">static</option>
                                <option value="customize">customize</option>
                                <option value="intelligent">intelligent</option>
                            </select>
                            <label className="text-[10px] text-gray-300 flex items-center gap-1 px-1">
                                <input
                                    type="checkbox"
                                    checked={klingGenerateAudio}
                                    onChange={(e) => setKlingGenerateAudio(e.target.checked)}
                                />
                                Audio
                            </label>
                            <label className="text-[10px] text-gray-300 flex items-center gap-1 px-1">
                                <input
                                    type="checkbox"
                                    checked={klingBindConceptElements}
                                    onChange={(e) => setKlingBindConceptElements(e.target.checked)}
                                />
                                Bind Elements
                            </label>
                            {videoModel === 'kling-o3-pro-fal' && (
                                <label className="text-[10px] text-gray-300 flex items-center gap-1 px-1">
                                    <input
                                        type="checkbox"
                                        checked={klingUseReferenceVideoForO3}
                                        onChange={(e) => setKlingUseReferenceVideoForO3(e.target.checked)}
                                    />
                                    Use Reference Video
                                </label>
                            )}
                            <textarea
                                value={klingMultiPromptText}
                                onChange={(e) => setKlingMultiPromptText(e.target.value)}
                                placeholder="Multi-shot: one line per segment (optional), e.g. 2|Close-up tracking left"
                                className="w-full bg-gray-900 text-gray-200 text-[10px] p-2 rounded border border-gray-700 focus:outline-none focus:border-indigo-500"
                                rows={2}
                            />
                            {isKlingFalV3Model && (
                                <>
                                    <input
                                        value={klingNegativePrompt}
                                        onChange={(e) => setKlingNegativePrompt(e.target.value)}
                                        placeholder="Negative prompt (V3)"
                                        className="bg-gray-900 text-gray-200 text-[10px] p-2 rounded border border-gray-700 focus:outline-none focus:border-indigo-500 min-w-[180px]"
                                    />
                                    <input
                                        type="number"
                                        min={0}
                                        max={1}
                                        step={0.05}
                                        value={klingCfgScale}
                                        onChange={(e) => setKlingCfgScale(Number(e.target.value))}
                                        className="bg-gray-900 text-gray-200 text-[10px] p-2 rounded border border-gray-700 focus:outline-none focus:border-indigo-500 w-24"
                                        title="CFG scale (V3)"
                                    />
                                    <input
                                        value={klingVoiceIdsText}
                                        onChange={(e) => setKlingVoiceIdsText(e.target.value)}
                                        placeholder="Voice IDs (comma-separated, V3 optional)"
                                        className="bg-gray-900 text-gray-200 text-[10px] p-2 rounded border border-gray-700 focus:outline-none focus:border-indigo-500 min-w-[220px]"
                                    />
                                </>
                            )}
                        </div>
                    )}
                    {(videoModel === 'ltx-2.3-fast' || videoModel === 'ltx-2.3-pro') && (
                        <div className="flex flex-wrap items-center gap-2 bg-gray-800 p-2 rounded-lg border border-gray-700 mr-2">
                            <span className="text-[10px] uppercase tracking-wider text-gray-400">LTX 2.3</span>
                            <select
                                value={ltxAspectRatio}
                                onChange={(e) => setLtxAspectRatio(e.target.value as '16:9' | '9:16')}
                                className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                            >
                                <option value="16:9">16:9</option>
                                <option value="9:16">9:16</option>
                            </select>
                            <select
                                value={ltxResolution}
                                onChange={(e) => setLtxResolution(e.target.value as '1080p' | '2k' | '4k')}
                                className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                            >
                                <option value="1080p">1080p</option>
                                <option value="2k">2K</option>
                                <option value="4k">4K</option>
                            </select>
                            <select
                                value={ltxFps}
                                onChange={(e) => setLtxFps(Number(e.target.value) as 24 | 25 | 48 | 50)}
                                className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                            >
                                <option value={24}>24fps</option>
                                <option value={25}>25fps</option>
                                <option value={48}>48fps</option>
                                <option value={50}>50fps</option>
                            </select>
                            {videoModel === 'ltx-2.3-pro' && (
                                <>
                                    <select
                                        value={ltxCameraMotion}
                                        onChange={(e) => setLtxCameraMotion(e.target.value as 'none' | 'low' | 'medium' | 'high')}
                                        className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                                    >
                                        <option value="none">No camera motion</option>
                                        <option value="low">Low motion</option>
                                        <option value="medium">Medium motion</option>
                                        <option value="high">High motion</option>
                                    </select>
                                    <label className="text-[10px] text-gray-300 flex items-center gap-1 px-1">
                                        <input
                                            type="checkbox"
                                            checked={ltxGenerateAudio}
                                            onChange={(e) => setLtxGenerateAudio(e.target.checked)}
                                        />
                                        Audio
                                    </label>
                                </>
                            )}
                        </div>
                    )}
                    {videoModel === 'ltx-audio-to-video' && (
                        <div className="flex flex-wrap items-center gap-2 bg-gray-800 p-2 rounded-lg border border-gray-700 mr-2">
                            <span className="text-[10px] uppercase tracking-wider text-gray-400">LTX Audio</span>
                            <select
                                value={ltxAudioResolution}
                                onChange={(e) => setLtxAudioResolution(e.target.value as '720p' | '1080p' | '1440p' | '2160p')}
                                className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                            >
                                <option value="720p">720p</option>
                                <option value="1080p">1080p</option>
                                <option value="1440p">1440p</option>
                                <option value="2160p">2160p</option>
                            </select>
                        </div>
                    )}
                    {isRunwayVideoModel(videoModel) && (
                        <div className="flex flex-wrap items-center gap-2 bg-gray-800 p-2 rounded-lg border border-gray-700 mr-2" data-testid="filming-runway-options">
                            <span className="text-[10px] uppercase tracking-wider text-gray-400">Runway</span>
                            {filmingSettingControls(videoModel, runwayResolutionOptions(videoModel)).map((control) => {
                                const key = control.key as keyof ReturnType<typeof hub.get>['runwayFilming'];
                                if (control.type === 'toggle') {
                                    return (
                                        <label key={key} className="text-[10px] text-gray-300 flex items-center gap-1 px-1" title={control.label}>
                                            <input type="checkbox" checked={Boolean(runwayFilming[key])} onChange={(e) => setRunwayFilming((prev) => ({ ...prev, [key]: e.target.checked }))} />
                                            {key === 'runwayDraft' ? 'Draft 480p' : control.label}
                                        </label>
                                    );
                                }
                                if (control.type !== 'select') return null;
                                return (
                                    <select
                                        key={key}
                                        title={control.label}
                                        value={key === 'runwayResolution' ? shownRunwayResolution(videoModel, String(runwayFilming.runwayResolution)) : key === 'runwayAspectRatio' ? shownRunwayAspectRatio(videoModel, String(runwayFilming.runwayAspectRatio)) : String(runwayFilming[key])}
                                        onChange={(e) => setRunwayFilming((prev) => ({ ...prev, [key]: e.target.value }))}
                                        className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                                    >
                                        {control.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                                    </select>
                                );
                            })}
                        </div>
                    )}
                    {videoModel === GEMINI_OMNI_FLASH_MODEL && (
                        <div className="flex flex-wrap items-center gap-2 bg-gray-800 p-2 rounded-lg border border-gray-700 mr-2" data-testid="filming-gemini-omni-options">
                            <span className="text-[10px] uppercase tracking-wider text-gray-400">Omni Flash</span>
                            {filmingSettingControls(videoModel).map((control) => {
                                if (control.type !== 'select') return null;
                                const key = control.key as keyof ReturnType<typeof hub.get>['geminiOmniFilming'];
                                return (
                                    <select
                                        key={key}
                                        title={control.label}
                                        aria-label={control.label}
                                        value={String(geminiOmniFilming[key])}
                                        onChange={(e) => setGeminiOmniFilming((prev) => ({ ...prev, [key]: e.target.value }))}
                                        className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                                    >
                                        {control.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                                    </select>
                                );
                            })}
                        </div>
                    )}
                    {videoModel === 'p-video' && (
                        <div className="flex flex-wrap items-center gap-2 bg-gray-800 p-2 rounded-lg border border-gray-700 mr-2">
                            <span className="text-[10px] uppercase tracking-wider text-gray-400">P-Video</span>
                            <select
                                value={pVideoAspectRatio}
                                onChange={(e) => setPVideoAspectRatio(e.target.value as '16:9' | '9:16' | '4:3' | '3:4' | '3:2' | '2:3' | '1:1')}
                                className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                            >
                                <option value="16:9">16:9</option>
                                <option value="9:16">9:16</option>
                                <option value="4:3">4:3</option>
                                <option value="3:4">3:4</option>
                                <option value="3:2">3:2</option>
                                <option value="2:3">2:3</option>
                                <option value="1:1">1:1</option>
                            </select>
                            <select
                                value={pVideoResolution}
                                onChange={(e) => setPVideoResolution(e.target.value as '720p' | '1080p')}
                                className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                            >
                                <option value="720p">720p</option>
                                <option value="1080p">1080p</option>
                            </select>
                            <select
                                value={pVideoFps}
                                onChange={(e) => setPVideoFps(Number(e.target.value) as 24 | 48)}
                                className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                            >
                                <option value={24}>24fps</option>
                                <option value={48}>48fps</option>
                            </select>
                            <label className="text-[10px] text-gray-300 flex items-center gap-1 px-1">
                                <input
                                    type="checkbox"
                                    checked={pVideoDraftMode}
                                    onChange={(e) => setPVideoDraftMode(e.target.checked)}
                                />
                                Draft
                            </label>
                            <label className="text-[10px] text-gray-300 flex items-center gap-1 px-1">
                                <input
                                    type="checkbox"
                                    checked={pVideoPromptUpsampling}
                                    onChange={(e) => setPVideoPromptUpsampling(e.target.checked)}
                                />
                                Upsample Prompt
                            </label>
                        </div>
                    )}
                    {videoModel.startsWith('veo-') && (
                        <div className="flex flex-wrap items-center gap-2 bg-gray-800 p-2 rounded-lg border border-gray-700 mr-2">
                            <span className="text-[10px] uppercase tracking-wider text-gray-400">Veo Elements</span>
                            <label className="text-[10px] text-gray-300 flex items-center gap-1 px-1">
                                <input
                                    type="checkbox"
                                    checked={veoBindConceptElements}
                                    onChange={(e) => setVeoBindConceptElements(e.target.checked)}
                                />
                                Bind Concept Refs (max 3)
                            </label>
                            <textarea
                                value={veoElementsText}
                                onChange={(e) => setVeoElementsText(e.target.value)}
                                placeholder="Elements: one per line or comma-separated (e.g. red umbrella, neon sign, wet asphalt)"
                                className="w-full bg-gray-900 text-gray-200 text-[10px] p-2 rounded border border-gray-700 focus:outline-none focus:border-indigo-500"
                                rows={2}
                            />
                        </div>
                    )}
                    </div>
                </details>
                <details className="phase-settings">
                    <summary>Continuity &amp; context memory<small>{useGeminiContextMemory && isGeminiEmbedding2Configured() ? "on" : "off"}</small></summary>
                    <div className="phase-settings__body">
                    <div className="flex items-center gap-3 bg-gray-800 p-1.5 rounded-lg border border-gray-700">
                        <div className="flex items-center gap-2 pl-1">
                            <BrainIcon className="w-4 h-4 text-cyan-300" />
                            <span className="text-xs font-bold text-gray-200">Gemini Context Memory</span>
                        </div>
                        <label className={`inline-flex items-center gap-2 rounded-md border px-3 py-1 text-xs font-semibold ${isGeminiEmbedding2Configured() ? 'border-cyan-500/30 bg-cyan-500/10 text-cyan-100' : 'border-gray-700 bg-gray-900 text-gray-500'}`}>
                            <input
                                type="checkbox"
                                checked={useGeminiContextMemory}
                                onChange={(e) => setUseGeminiContextMemory(e.target.checked)}
                                disabled={!isGeminiEmbedding2Configured()}
                                className="h-3.5 w-3.5 rounded border-gray-600 bg-gray-900"
                            />
                            Auto-rank filming refs
                        </label>
                        <label className={`inline-flex items-center gap-2 rounded-md border px-3 py-1 text-xs font-semibold ${isGeminiEmbedding2Configured() && useGeminiContextMemory ? 'border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-100' : 'border-gray-700 bg-gray-900 text-gray-500'}`}>
                            <input
                                type="checkbox"
                                checked={useFilmingContinuityAutoRefine}
                                onChange={(e) => setUseFilmingContinuityAutoRefine(e.target.checked)}
                                disabled={!isGeminiEmbedding2Configured() || !useGeminiContextMemory}
                                className="h-3.5 w-3.5 rounded border-gray-600 bg-gray-900"
                            />
                            Self-refine filmed continuity
                        </label>
                        <label className="inline-flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-100" title="Before a paid render, show the model, the final text, every image and the cost, and let you edit or cancel.">
                            <input
                                type="checkbox"
                                data-testid="filming-review-toggle"
                                checked={!skipFilmingReview}
                                onChange={(e) => setSkipFilmingReview(!e.target.checked)}
                                className="h-3.5 w-3.5 rounded border-gray-600 bg-gray-900"
                            />
                            Review before filming
                        </label>
                        <span className="text-[10px] text-gray-400">
                            {isGeminiEmbedding2Configured()
                                ? 'Ranks start frame, prior shots, motion refs, research and moodboard before render. Self-refine (off by default) films up to two extra paid takes when a take drifts, and keeps the best one.'
                                : 'Add a Gemini API key in Settings to enable multimodal filming context.'}
                        </span>
                    </div>
                        <div className="pk-actions">
                    <button
                        onClick={() => handleRunGeminiContinuityReview(filmingVisibleShots.map((shot) => shot.shot))}
                        disabled={geminiContinuityReviewRunning || filmingVisibleShots.every((shot) => !shot.videoUrl && !shot.imageUrl && !shot.startFrameUrl)}
                        className="app-button app-secondary"
                    >
                        <BrainIcon className="w-5 h-5" /> {geminiContinuityReviewRunning ? 'Reviewing...' : 'Run Continuity Review'}
                    </button>
                    <button
                        onClick={() => handleReviewShotVideos(filmingVisibleShots.filter((shot) => shot.videoUrl).map((shot) => shot.shot))}
                        disabled={videoReviewRunningShots.length > 0 || !filmingVisibleShots.some((shot) => shot.videoUrl)}
                        className="app-button app-secondary"
                        title="Gemini watches every filmed take with sound, scores it and picks the best take per shot."
                    >
                        <FilmIcon className="w-5 h-5" /> {videoReviewRunningShots.length > 0 ? 'Watching takes…' : 'Review all takes'}
                    </button>
                    <button
                        onClick={() => handleRefilmContinuityPriorityShots(
                            filmingVisibleShots.filter((shot) => continuityPriorityRankMap.has(shot.shot)),
                            { review: true },
                        )}
                        disabled={!filmingVisibleShots.some((shot) => continuityPriorityRankMap.has(shot.shot))}
                        className="app-button app-secondary"
                    >
                        <PlayIcon className="w-5 h-5" /> Re-Film Drift Queue
                    </button>
                        </div>
                    </div>
                </details>
            </div>

            <div className="shot-page shot-page--filming">
                {shotPrompts.length > 0 ? (
                    filmingVisibleShots.length > 0 ? (
                        <>
                        <section className="shot-page__shots" aria-label="Shots" data-testid="filming-shots">
                            <div className="shot-page__shots-head">Shots <span>{filmingVisibleShots.length}</span></div>
                            <RowLimitedGrid
                                rows={3}
                                activeKey={focusedFilmingShot?.shot ?? null}
                                testId="filming-shots-grid"
                                className={`shot-page__grid ${isPortraitAspect(referenceAspectRatio) ? "shot-page__grid--portrait" : ""}`}
                            >
                                {filmingVisibleShots.map((shot) => (
                                    <ShotTile key={shot.shot} {...filmingTileProps(shot)} />
                                ))}
                            </RowLimitedGrid>
                        </section>
                        <aside className="shot-page__inspector">
                        <div className="shot-page__inspector-head">
                            <span>{focusedFilmingShot ? `Shot ${formatShotLabel(focusedFilmingShot)}` : 'Inspector'}</span>
                            <span className="pk-actions">
                                <button type="button" className="edit-icon-btn" aria-label="Previous shot" title="Previous shot" disabled={!focusedFilmingShot || filmingVisibleShots.findIndex((entry) => entry.shot === focusedFilmingShot.shot) <= 0} onClick={() => { const index = filmingVisibleShots.findIndex((entry) => entry.shot === focusedFilmingShot?.shot); if (index > 0) setFilmingFocusShot(filmingVisibleShots[index - 1].shot); }}>‹</button>
                                <button type="button" className="edit-icon-btn" aria-label="Next shot" title="Next shot" disabled={!focusedFilmingShot || filmingVisibleShots.findIndex((entry) => entry.shot === focusedFilmingShot.shot) >= filmingVisibleShots.length - 1} onClick={() => { const index = filmingVisibleShots.findIndex((entry) => entry.shot === focusedFilmingShot?.shot); if (index >= 0 && index < filmingVisibleShots.length - 1) setFilmingFocusShot(filmingVisibleShots[index + 1].shot); }}>›</button>
                                {focusedFilmingShot && (
                                    <button type="button" className="edit-icon-btn text-red-300 hover:text-red-200 disabled:opacity-40" aria-label={`Delete shot ${formatShotLabel(focusedFilmingShot)}`}
                                        title={isShotBusyForReplace(focusedFilmingShot) ? 'Wait until this shot finishes before deleting it' : `Delete shot ${formatShotLabel(focusedFilmingShot)} (asks first; Ctrl+Z brings it back)`}
                                        data-testid="filming.delete-shot" disabled={isShotBusyForReplace(focusedFilmingShot)} onClick={() => handleDeleteShot(focusedFilmingShot)}>
                                        <TrashIcon className="w-3.5 h-3.5" />
                                    </button>
                                )}
                            </span>
                        </div>
                        {focusedFilmingShot ? ((shot: ShotPrompt) => {
                            const motionRefUploadId = `motion-ref-upload-${shot.shot}`;
                            const startFrameUploadId = `start-frame-upload-${shot.shot}`;
                            const endFrameUploadId = `end-frame-upload-${shot.shot}`;
                            const geminiFilmingContextNote = (shot.analysisNotes || []).find((entry) => entry.startsWith('Gemini Filming Context')) || null;
                            const filmingContinuityAutoRefineNote = shot.filmingContinuityRefinementSummary || (shot.analysisNotes || []).find((entry) => entry.startsWith('Filming Continuity Auto-Refine')) || null;
                            const continuityReview = shot.continuityReview;
                            const continuityTone = getContinuityReviewTone(continuityReview?.status);
                            const continuityPriorityRank = continuityPriorityRankMap.get(shot.shot) || null;
                            const storyboardReference = shot.imageUrl || shot.startFrameUrl;
                            const storyboardLabel = shot.imageUrl ? 'STORYBOARD' : shot.startFrameUrl ? 'START FRAME' : 'STORYBOARD';
                            const hasImplicitMotionRef = canAutoResolveFilmingMotionReference(shot);
                            // The shot's own model and settings (Advanced window), else the toolbar's.
                            const shotFilming = resolveShotFilmingSettings(shot);
                            const videoModel = shotFilming.videoModel as FilmingVideoModel;
                            const klingUseReferenceVideoForO3 = shotFilming.klingUseReferenceVideoForO3;
                            const { isTextOnlyVideoModel, requiresShotAudio, isSeedanceStoryboardPanelModel, filmsFromReferencesAlone } = filmingModelFlags(videoModel, shotFilming);
                            const filmsFromReferences = isRunwayVideoModel(videoModel) && filmsFromReferencesAlone;
                            const needsMotionRef = (
                                videoModel === 'kling-v2.6-motion-control'
                                || (videoModel === 'kling-o3-pro-fal' && klingUseReferenceVideoForO3)
                            ) && !shot.motionReferenceUrl && !hasImplicitMotionRef;
                            const supportsFrameGuides = !(isTextOnlyVideoModel || videoModel === 'ltx-audio-to-video');
                            const baseFrameReady = supportsFrameGuides && !filmsFromReferences && videoModel !== GEMINI_OMNI_FLASH_MODEL ? Boolean(storyboardReference) || shotFilmsFromEndFrameOnly(shot, shotFilming) : true;
                            const audioReady = !requiresShotAudio || Boolean(shot.voiceoverUrl);
                            const isReadyToFilm = baseFrameReady && !needsMotionRef && audioReady;
                            const supportsStoryboardMultiFramePanel = (videoModel === 'kling-o3-pro-fal' || videoModel === 'kling-v3-pro-i2v-fal' || isSeedanceStoryboardPanelModel) && supportsFrameGuides;
                            const multiFramePanelLabel = isSeedanceStoryboardPanelModel ? 'Seedance Multi-Shot Panel' : 'Kling Multi-Shot Panel';
                            const multiFramePanelDescription = isSeedanceStoryboardPanelModel
                                ? 'Create one 2x2 start frame from four shots to push Seedance into a storyboard-style multi-shot composition.'
                                : 'Create one 2x2 start frame from four shots for Kling O3 / v3 multi-shot input.';
                            const isKlingPanelBuilderOpen = activeKlingPanelShotId === shot.shot;
                            const normalizedMultiFrameShotNumbers = normalizeKlingMultiFrameShotNumbers(shot.multiFrameShotNumbers);
                            const isBuildingKlingPanel = buildingKlingPanelShotIds.includes(shot.shot);
                            return (
                                <div key={shot.shot} className="bg-gray-800 rounded-xl overflow-hidden border border-gray-700 shadow-lg flex flex-col md:flex-row h-auto md:min-h-[16rem] transition-all hover:border-indigo-500/30">
                                    {/* Storyboard Reference (Left) */}
                                    <div className="w-full md:w-1/3 bg-black relative flex-shrink-0 border-r border-gray-700">
                                        {storyboardReference ? (
                                            <img src={storyboardReference} className="w-full h-full object-cover opacity-80" alt={`Storyboard Shot ${formatShotLabel(shot)}`} />
                                        ) : (
                                            <div className="w-full h-full flex items-center justify-center text-gray-600 bg-gray-900">
                                                <GridIcon className="w-12 h-12 opacity-20" />
                                            </div>
                                        )}
                                        <div className="absolute top-2 left-2 bg-black/60 backdrop-blur-md text-white text-[10px] font-bold px-2 py-1 rounded">
                                            {storyboardLabel}
                                        </div>
                                    </div>

                                    {/* Action/Video Area (Middle/Right) */}
                                    <div className="flex-grow flex flex-col md:flex-row">
                                        {/* Shot Details */}
                                        <div className="p-4 flex-grow flex flex-col justify-between border-r border-gray-700 min-w-[200px]">
                                            <div>
                                                <h4 className="font-bold text-white mb-2 flex items-center gap-2">
                                                    Shot {formatShotLabel(shot)}
                                                    {shot.filmingOverride?.videoModel && (
                                                        <span className="text-[10px] font-semibold rounded bg-indigo-500/20 text-indigo-200 px-1.5 py-0.5" title="This shot uses its own model (Advanced)">
                                                            {FILMING_VIDEO_MODEL_OPTIONS.find((option) => option.id === videoModel)?.label || videoModel}
                                                        </span>
                                                    )}
                                                </h4>
                                                <div className="mb-2">
                                                    <label className="text-[10px] uppercase tracking-wider text-gray-500">Director Persona</label>
                                                    <select
                                                        value={shot.directorPersonaOverride || ''}
                                                        onChange={(e) => {
                                                            const value = e.target.value || undefined;
                                                            setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, directorPersonaOverride: value } : s));
                                                        }}
                                                        className="mt-1 w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                                    >
                                                        <option value="">Project Default ({directorPersonaMeta.label})</option>
                                                        {directorPersonas.map((persona) => (
                                                            <option key={persona.id} value={persona.id}>{persona.label}</option>
                                                        ))}
                                                    </select>
                                                </div>
                                                <p className="text-gray-400 text-xs line-clamp-3 mb-3">{shot.description}</p>
                                                <ShotScriptLines shot={shot} testId={`filming.shot-${shot.shot}.script`} />
                                                {geminiFilmingContextNote && (
                                                    <div className="mb-3 rounded-md border border-cyan-500/20 bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-100">
                                                        {geminiFilmingContextNote}
                                                    </div>
                                                )}
                                                {filmingContinuityAutoRefineNote && (
                                                    <div className="mb-3 rounded-md border border-fuchsia-500/20 bg-fuchsia-500/10 px-2 py-1 text-[10px] text-fuchsia-100">
                                                        {filmingContinuityAutoRefineNote}
                                                    </div>
                                                )}
                                                {continuityReview && (
                                                    <div className={`mb-3 rounded-md border px-2 py-2 text-[10px] ${continuityTone.pill}`}>
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span className="font-bold uppercase tracking-wide">Gemini Continuity Review</span>
                                                            <span className="font-bold">{formatContinuityStatusLabel(continuityReview.status)} {continuityReview.score}%</span>
                                                        </div>
                                                        <div className={`mt-1 ${continuityTone.text}`}>{continuityReview.summary}</div>
                                                        {continuityPriorityRank && continuityReview.status !== 'aligned' && (
                                                            <div className={`mt-1 font-semibold ${continuityTone.accent}`}>
                                                                Re-film priority #{continuityPriorityRank}
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                                <div className="bg-gray-900/60 border border-gray-700/60 rounded-lg p-3 space-y-3">
                                                    <div className="space-y-1">
                                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                                            <span className="text-[10px] uppercase tracking-wider text-gray-500" title="Used to generate the storyboard image. Filming does not send it; Generate reads it when writing the video prompt.">Frame prompt (storyboard image)</span>
                                                            <PromptRefiner testId={`filming.shot-${shot.shot}.frame-refine`} current={shot.prompt || ''}
                                                                onRefine={(instruction) => handleRefineShotPrompt(shot.shot, 'frame', instruction)}
                                                                onAccept={(text) => acceptShotFramePrompt(shot.shot, text)} />
                                                        </div>
                                                        <textarea
                                                            value={shot.prompt}
                                                            onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                                ...s,
                                                                prompt: e.target.value,
                                                                continuityRefinedPrompt: undefined,
                                                                continuityRefinementSummary: undefined,
                                                                continuityRefinementPasses: undefined,
                                                                continuityReview: undefined,
                                                            } : s))}
                                                            rows={2}
                                                            className="w-full bg-gray-900 text-indigo-200 text-xs font-mono p-2 rounded border border-indigo-500/20 focus:border-indigo-500"
                                                        />
                                                    </div>
                                                    <div className="space-y-2">
                                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                                            <span className="text-[10px] uppercase tracking-wider text-gray-500" title="What the video model reads. Filming adds the camera move, style and framing shown in the Advanced window's Final prompt; your text is not changed.">Video prompt</span>
                                                            <div className="flex flex-1 flex-wrap items-center justify-end gap-3">
                                                                <PromptRefiner testId={`filming.shot-${shot.shot}.video-refine`} current={shot.motionPrompt || ''}
                                                                    onRefine={(instruction) => handleRefineShotPrompt(shot.shot, 'video', instruction)}
                                                                    onAccept={(text) => acceptShotVideoPrompt(shot.shot, text)} />
                                                                <button
                                                                    onClick={() => handleGenerateMotionPrompt(shot.shot)}
                                                                    disabled={shot.motionPromptIsGenerating}
                                                                    title="Write a new video prompt with Gemini from the description, the frame prompt, the cast and the scene"
                                                                    className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold disabled:text-gray-500"
                                                                >
                                                                    {shot.motionPrompt ? 'Regenerate' : 'Generate'}
                                                                </button>
                                                            </div>
                                                        </div>
                                                        <textarea
                                                            value={shot.motionPrompt || ''}
                                                            onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                                ...s,
                                                                motionPrompt: e.target.value,
                                                                filmingContinuityRefinedPrompt: undefined,
                                                                filmingContinuityRefinementSummary: undefined,
                                                                filmingContinuityRefinementPasses: undefined,
                                                                continuityReview: undefined,
                                                            } : s))}
                                                            placeholder="Describe the motion and action, or press Generate…"
                                                            rows={3}
                                                            className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                                        />
                                                            <PromptPreview modelId={videoModel} modelLabel={FILMING_VIDEO_MODEL_OPTIONS.find((option) => option.id === videoModel)?.label} prompt={shot.filmingContinuityRefinedPrompt || shot.motionPrompt || ''} kind="video" aspectRatio={referenceAspectRatio} hasReferences={Boolean(shot.imageUrl || shot.startFrameUrl)} durationSeconds={resolveShotFilmingSettings(shot).durationSeconds} emptyHint="The video prompt is written automatically when you film this shot; Generate above writes it now." />
                                                        <VideoPromptHints prompt={shot.motionPrompt || ''} testId={`filming.shot-${shot.shot}.video-hints`}
                                                            context={{ hasDialogue: hasShotDialogue(shot), dialogueLines: shot.motionPrompt?.trim() ? spokenTexts(shot) : undefined, characters: alignShotToConcept(shot, references).characters.length, durationSeconds: Number(resolveShotFilmingSettings(shot).durationSeconds) || undefined }} />
                                                        <TakeSentDetails record={takeRecordFor(shot.takeRecords, shot.videoUrl)} currentPrompt={shot.motionPrompt || ''}
                                                            testId={`filming.shot-${shot.shot}.sent`}
                                                            onReuse={(text) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                                ...s,
                                                                motionPrompt: text,
                                                                filmingContinuityRefinedPrompt: undefined,
                                                                filmingContinuityRefinementSummary: undefined,
                                                                filmingContinuityRefinementPasses: undefined,
                                                                continuityReview: undefined,
                                                            } : s))} />
                                                        {shot.motionPromptIsGenerating && (
                                                            <div className="text-[10px] text-amber-300">Generating video prompt...</div>
                                                        )}
                                                    </div>
                                                    <div className="space-y-1">
                                                        <span className="text-[10px] uppercase tracking-wider text-gray-500">Camera Movement Preset</span>
                                                        <select
                                                            value={shot.cameraMovementPreset || 'none'}
                                                            onChange={(e) => applyShotCameraPreset(shot.shot, e.target.value)}
                                                            className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                                        >
                                                            {CAMERA_MOVEMENT_PRESETS.map(preset => (
                                                                <option key={preset.id} value={preset.id}>{preset.label}</option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                    <div className="space-y-2">
                                                        <div className="flex items-center justify-between">
                                                            <span className="text-[10px] uppercase tracking-wider text-gray-500">Frame Guides</span>
                                                            {!supportsFrameGuides && (
                                                                <span className="text-[10px] text-gray-500">Not used by this model</span>
                                                            )}
                                                        </div>
                                                        <div className="grid grid-cols-2 gap-2">
                                                            <div className="space-y-1">
                                                                <div className="flex items-center justify-between">
                                                                    <span className="text-[10px] text-gray-500">Start Frame</span>
                                                                    <div className="flex items-center gap-2">
                                                                        <input
                                                                            id={startFrameUploadId}
                                                                            type="file"
                                                                            accept="image/*"
                                                                            className="hidden"
                                                                            onChange={(e) => {
                                                                                const file = e.target.files?.[0];
                                                                                if (!file) return;
                                                                                const url = URL.createObjectURL(file);
                                                                                setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, startFrameUrl: url } : s));
                                                                                if (e.currentTarget) e.currentTarget.value = '';
                                                                            }}
                                                                        />
                                                                        <button
                                                                            onClick={() => document.getElementById(startFrameUploadId)?.click()}
                                                                            className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                                                                        >
                                                                            {shot.startFrameUrl ? 'Replace' : 'Upload'}
                                                                        </button>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => setFilmingFramePicker((current) => (current?.shot === shot.shot && current.slot === 'start' ? null : { shot: shot.shot, slot: 'start' }))}
                                                                            className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                                                                            data-testid={`filming.shot-${shot.shot}.start-frame.library`}
                                                                        >
                                                                            Library
                                                                        </button>
                                                                        {shot.startFrameUrl && (
                                                                            <button
                                                                                onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, startFrameUrl: undefined } : s))}
                                                                                className="text-[10px] text-gray-400 hover:text-gray-200"
                                                                            >
                                                                                Clear
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                                {shot.startFrameUrl ? (
                                                                    <img
                                                                        src={shot.startFrameUrl}
                                                                        className="min-h-16 rounded border border-gray-700 bg-black object-contain cursor-zoom-in"
                                                                        style={frameGuideStyle(resolveFilmingDeliveryAspectRatio(resolveShotFilmingSettings(shot)) || resolveShotEffectiveAspectRatio(shot))}
                                                                        title="Double-click to view full size"
                                                                        alt={`Shot ${formatShotLabel(shot)} start frame`}
                                                                        onDoubleClick={() => setFullResView({ url: shot.startFrameUrl!, title: `Shot ${formatShotLabel(shot)} Start Frame` })}
                                                                    />
                                                                ) : (
                                                                    <div className="h-16 w-full rounded border border-dashed border-gray-700 text-[10px] text-gray-500 flex items-center justify-center">
                                                                        Optional start frame
                                                                    </div>
                                                                )}
                                                            </div>
                                                            <div className="space-y-1">
                                                                <div className="flex items-center justify-between">
                                                                    <span className="text-[10px] text-gray-500">End Frame</span>
                                                                    <div className="flex items-center gap-2">
                                                                        <input
                                                                            id={endFrameUploadId}
                                                                            type="file"
                                                                            accept="image/*"
                                                                            className="hidden"
                                                                            onChange={(e) => {
                                                                                const file = e.target.files?.[0];
                                                                                if (!file) return;
                                                                                const url = URL.createObjectURL(file);
                                                                                setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, endFrameUrl: url } : s));
                                                                                if (e.currentTarget) e.currentTarget.value = '';
                                                                            }}
                                                                        />
                                                                        <button
                                                                            onClick={() => document.getElementById(endFrameUploadId)?.click()}
                                                                            className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                                                                        >
                                                                            {shot.endFrameUrl ? 'Replace' : 'Upload'}
                                                                        </button>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => setFilmingFramePicker((current) => (current?.shot === shot.shot && current.slot === 'end' ? null : { shot: shot.shot, slot: 'end' }))}
                                                                            className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                                                                            data-testid={`filming.shot-${shot.shot}.end-frame.library`}
                                                                        >
                                                                            Library
                                                                        </button>
                                                                        {shot.endFrameUrl && (
                                                                            <button
                                                                                onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, endFrameUrl: undefined } : s))}
                                                                                className="text-[10px] text-gray-400 hover:text-gray-200"
                                                                            >
                                                                                Clear
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                                {shot.endFrameUrl ? (
                                                                    <img
                                                                        src={shot.endFrameUrl}
                                                                        className="min-h-16 rounded border border-gray-700 bg-black object-contain cursor-zoom-in"
                                                                        style={frameGuideStyle(resolveFilmingDeliveryAspectRatio(resolveShotFilmingSettings(shot)) || resolveShotEffectiveAspectRatio(shot))}
                                                                        title="Double-click to view full size"
                                                                        alt={`Shot ${formatShotLabel(shot)} end frame`}
                                                                        onDoubleClick={() => setFullResView({ url: shot.endFrameUrl!, title: `Shot ${formatShotLabel(shot)} End Frame` })}
                                                                    />
                                                                ) : (
                                                                    <div className="h-16 w-full rounded border border-dashed border-gray-700 text-[10px] text-gray-500 flex items-center justify-center">
                                                                        Optional end frame
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                        {filmingFramePicker?.shot === shot.shot && (
                                                            <LibraryImagePicker
                                                                images={filmingLibraryImages}
                                                                emptyText="No images in Concept, the storyboard or the media library yet."
                                                                testId={`filming.shot-${shot.shot}.frame-library-picker`}
                                                                title={filmingFramePicker.slot === 'start' ? 'Pick the start frame' : 'Pick the end frame'}
                                                                onClose={() => setFilmingFramePicker(null)}
                                                                onPick={(image) => {
                                                                    const field = filmingFramePicker.slot === 'start' ? 'startFrameUrl' : 'endFrameUrl';
                                                                    setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, [field]: image.url } : s));
                                                                    setFilmingFramePicker(null);
                                                                }}
                                                            />
                                                        )}
                                                        <p className="text-[10px] text-gray-500">
                                                            Start frame is used as the base image. End frame is stored for review and applied when supported.
                                                        </p>
                                                        {supportsStoryboardMultiFramePanel && (
                                                            <div className="rounded-lg border border-indigo-500/20 bg-indigo-500/5 p-3 space-y-3">
                                                                <div className="flex items-center justify-between gap-3">
                                                                    <div>
                                                                        <div className="text-[10px] uppercase tracking-wider text-indigo-300 font-bold">{multiFramePanelLabel}</div>
                                                                        <p className="text-[10px] text-gray-400 mt-1">
                                                                            {multiFramePanelDescription}
                                                                        </p>
                                                                    </div>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleOpenKlingMultiFramePanel(shot.shot)}
                                                                        className="text-[10px] px-2.5 py-1 rounded bg-gray-800 text-white hover:bg-gray-700"
                                                                    >
                                                                        {isKlingPanelBuilderOpen ? 'Hide Builder' : 'Open Builder'}
                                                                    </button>
                                                                </div>
                                                                {isKlingPanelBuilderOpen && (
                                                                    klingMultiFrameSourceShots.length > 0 ? (
                                                                        <>
                                                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                                                {normalizedMultiFrameShotNumbers.map((sourceShotNumber, slotIndex) => {
                                                                                    const slotShot = typeof sourceShotNumber === 'number'
                                                                                        ? klingMultiFrameSourceMap.get(sourceShotNumber) || null
                                                                                        : null;
                                                                                    const slotUrl = getShotFrameGuideSourceUrl(slotShot);
                                                                                    const slotName = ['Top Left', 'Top Right', 'Bottom Left', 'Bottom Right'][slotIndex] || `Slot ${slotIndex + 1}`;
                                                                                    return (
                                                                                        <div key={`${shot.shot}-kling-panel-slot-${slotIndex}`} className="rounded-lg border border-gray-700 bg-gray-950/50 p-2 space-y-2">
                                                                                            <div className="flex items-center justify-between">
                                                                                                <span className="text-[10px] uppercase tracking-wider text-gray-500">{slotName}</span>
                                                                                                {slotShot && (
                                                                                                    <span className="text-[10px] text-gray-400">Shot {formatShotLabel(slotShot)}</span>
                                                                                                )}
                                                                                            </div>
                                                                                            {slotUrl ? (
                                                                                                <img
                                                                                                    src={slotUrl}
                                                                                                    className="h-20 w-full rounded border border-gray-700 object-cover"
                                                                                                    alt={`${slotName} source`}
                                                                                                />
                                                                                            ) : (
                                                                                                <div className="h-20 w-full rounded border border-dashed border-gray-700 flex items-center justify-center text-[10px] text-gray-500">
                                                                                                    Select a shot source
                                                                                                </div>
                                                                                            )}
                                                                                            <select
                                                                                                value={sourceShotNumber ?? ''}
                                                                                                onChange={(e) => {
                                                                                                    const nextValue = e.target.value ? Number(e.target.value) : null;
                                                                                                    updateShotKlingMultiFrameSlot(
                                                                                                        shot.shot,
                                                                                                        slotIndex,
                                                                                                        typeof nextValue === 'number' && Number.isFinite(nextValue) ? nextValue : null
                                                                                                    );
                                                                                                }}
                                                                                                className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                                                                            >
                                                                                                <option value="">Select shot...</option>
                                                                                                {klingMultiFrameSourceShots.map((candidate) => (
                                                                                                    <option key={`${shot.shot}-kling-panel-source-${candidate.shot}`} value={candidate.shot}>
                                                                                                        Shot {formatShotLabel(candidate)}{candidate.description ? ` · ${candidate.description.slice(0, 36)}` : ''}
                                                                                                    </option>
                                                                                                ))}
                                                                                            </select>
                                                                                        </div>
                                                                                    );
                                                                                })}
                                                                            </div>
                                                                            <div className="flex flex-wrap items-center gap-2">
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => handleAutofillKlingMultiFramePanel(shot.shot)}
                                                                                    className="text-[10px] px-2.5 py-1 rounded bg-gray-800 text-white hover:bg-gray-700"
                                                                                >
                                                                                    Current + Nearby
                                                                                </button>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => handleBuildKlingMultiFramePanel(shot.shot)}
                                                                                    disabled={isBuildingKlingPanel}
                                                                                    className="text-[10px] px-2.5 py-1 rounded bg-indigo-600 text-white hover:bg-indigo-500 disabled:bg-gray-700"
                                                                                >
                                                                                    {isBuildingKlingPanel ? 'Building Panel...' : 'Build 2x2 Panel'}
                                                                                </button>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => setShotPrompts((prev) => prev.map((entry) => (
                                                                                        entry.shot === shot.shot
                                                                                            ? { ...entry, multiFrameShotNumbers: normalizeKlingMultiFrameShotNumbers() }
                                                                                            : entry
                                                                                    )))}
                                                                                    className="text-[10px] px-2.5 py-1 rounded bg-gray-900 text-gray-300 hover:bg-gray-800"
                                                                                >
                                                                                    Clear Slots
                                                                                </button>
                                                                            </div>
                                                                            <p className="text-[10px] text-gray-500">
                                                                                Panel order is top-left, top-right, bottom-left, bottom-right. Building the panel overwrites the Start Frame above.
                                                                            </p>
                                                                        </>
                                                                    ) : (
                                                                        <div className="text-[10px] text-gray-500">
                                                                            Generate or upload storyboard frames first. The builder only lists shots that already have an image, start frame, or sketch.
                                                                        </div>
                                                                    )
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                    {(videoModel === 'kling-v2.6-motion-control' || videoModel === 'kling-o3-pro-fal' || (videoModel === 'seedance-2.0-omni-fal' || videoModel === 'seedance-2.5-omni-fal')) && (
                                                        <div className="space-y-2">
                                                            <div className="flex items-center justify-between">
                                                                <span className="text-[10px] uppercase tracking-wider text-gray-500">
                                                                    {(videoModel === 'seedance-2.0-omni-fal' || videoModel === 'seedance-2.5-omni-fal') ? 'Reference Video' : 'Motion Reference Video'}
                                                                </span>
                                                                <div className="flex items-center gap-2">
                                                                    <button
                                                                        type="button"
                                                                        onClick={async () => {
                                                                            try {
                                                                                const result = await handleSuggestGeminiFilmingContextForShot(shot.shot);
                                                                                setError(null);
                                                                                if (result.addedCount > 0) {
                                                                                    pushUiStatus(`Shot ${formatShotLabel(shot)}: added ${result.addedCount} Gemini filming image reference(s).`);
                                                                                } else {
                                                                                    pushUiStatus(`Shot ${formatShotLabel(shot)}: Gemini filming context refreshed.`);
                                                                                }
                                                                            } catch (contextError) {
                                                                                const message = contextError instanceof Error ? contextError.message : 'Gemini filming context failed.';
                                                                                setError(message);
                                                                            }
                                                                        }}
                                                                        disabled={geminiFilmingContextShotId === shot.shot || !isGeminiEmbedding2Configured()}
                                                                        className="text-[10px] text-cyan-300 hover:text-cyan-200 font-semibold disabled:text-gray-600"
                                                                    >
                                                                        {geminiFilmingContextShotId === shot.shot ? 'Matching...' : 'Gemini Context'}
                                                                    </button>
                                                                    <input
                                                                        id={motionRefUploadId}
                                                                        type="file"
                                                                        accept="video/*"
                                                                        className="hidden"
                                                                        onChange={(e) => {
                                                                            const file = e.target.files?.[0];
                                                                            if (!file) return;
                                                                            const url = URL.createObjectURL(file);
                                                                            setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, motionReferenceUrl: url } : s));
                                                                            if (e.currentTarget) e.currentTarget.value = '';
                                                                        }}
                                                                    />
                                                                    <button
                                                                        onClick={() => document.getElementById(motionRefUploadId)?.click()}
                                                                        className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                                                                    >
                                                                        {shot.motionReferenceUrl ? 'Replace' : 'Upload'}
                                                                    </button>
                                                                    {shot.motionReferenceUrl && (
                                                                        <button
                                                                            onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, motionReferenceUrl: undefined } : s))}
                                                                            className="text-[10px] text-gray-400 hover:text-gray-200"
                                                                        >
                                                                            Clear
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            </div>
                                                            {shot.motionReferenceUrl ? (
                                                                <video src={shot.motionReferenceUrl} controls className="w-full h-20 rounded border border-gray-700 object-cover" />
                                                            ) : (
                                                                <div className="w-full h-20 rounded border border-dashed border-gray-700 flex items-center justify-center text-[10px] text-gray-500">
                                                                    {videoModel === 'kling-v2.6-motion-control'
                                                                        ? 'Reference video required for motion control'
                                                                        : (videoModel === 'seedance-2.0-omni-fal' || videoModel === 'seedance-2.5-omni-fal')
                                                                            ? 'Optional extra video reference for Seedance Omni'
                                                                            : (klingUseReferenceVideoForO3 ? 'Reference video required for Kling O3 mode' : 'Optional reference video for Kling O3')}
                                                                </div>
                                                            )}
                                                            {!shot.motionReferenceUrl && hasImplicitMotionRef && (
                                                                <div className="rounded-md border border-cyan-500/20 bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-100">
                                                                    Gemini can auto-supply a ranked prior-shot video reference for this render.
                                                                </div>
                                                            )}
                                                            {videoModel === 'kling-v2.6-motion-control' && (
                                                                <>
                                                                    <div className="grid grid-cols-2 gap-2">
                                                                        <div>
                                                                            <span className="text-[10px] uppercase tracking-wider text-gray-500">Mode</span>
                                                                            <select
                                                                                value={shot.motionControlMode || 'std'}
                                                                                onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, motionControlMode: e.target.value as 'std' | 'pro' } : s))}
                                                                                className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                                                            >
                                                                                <option value="std">Standard</option>
                                                                                <option value="pro">Pro</option>
                                                                            </select>
                                                                        </div>
                                                                        <div>
                                                                            <span className="text-[10px] uppercase tracking-wider text-gray-500">Character Orientation</span>
                                                                            <select
                                                                                value={shot.motionControlOrientation || 'image'}
                                                                                onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, motionControlOrientation: e.target.value as 'image' | 'video' } : s))}
                                                                                className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                                                            >
                                                                                <option value="image">Match Image</option>
                                                                                <option value="video">Match Video</option>
                                                                            </select>
                                                                        </div>
                                                                    </div>
                                                                    <label className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-gray-500">
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={shot.motionControlKeepSound ?? false}
                                                                            onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, motionControlKeepSound: e.target.checked } : s))}
                                                                        />
                                                                        Keep reference audio
                                                                    </label>
                                                                </>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="mt-4">
                                                {shot.isFilming ? (
                                                    <div className="flex items-center gap-2 text-yellow-400 text-xs font-bold animate-pulse">
                                                        <div className="w-2 h-2 bg-yellow-400 rounded-full"></div>
                                                        Filming in progress...
                                                    </div>
                                                ) : shot.videoUrl ? (
                                                    <div className="flex items-center gap-2 text-green-400 text-xs font-bold">
                                                        <div className="w-2 h-2 bg-green-400 rounded-full"></div>
                                                        Filming Complete
                                                    </div>
                                                ) : !isReadyToFilm ? (
                                                    <div className="flex items-center gap-2 text-gray-500 text-xs font-bold">
                                                        <div className="w-2 h-2 bg-gray-500 rounded-full"></div>
                                                        Missing required inputs
                                                    </div>
                                                ) : (
                                                    <div className="flex items-center gap-2 text-gray-500 text-xs font-bold">
                                                        <div className="w-2 h-2 bg-gray-500 rounded-full"></div>
                                                        Ready to Film
                                                    </div>
                                                )}
                                            </div>
                                            {shot.videoUrl && !shot.isFilming && (
                                                <ShotTakeReviewPanel
                                                    shot={shot}
                                                    running={videoReviewRunningShots.includes(shot.shot)}
                                                    onReview={({ compareVersions, force }) => { void handleReviewShotVideos([shot.shot], { compareVersions, force }); }}
                                                    onUseTake={(url) => selectShotTake(shot.shot, url)}
                                                    onApplyFix={(fix) => appendToMotionPrompt(shot.shot, fix)}
                                                />
                                            )}
                                        </div>

                                        {/* Video Result / Action Button */}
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
                                                                    title="Runway re-renders this draft at 1080p (billed separately, within 7 days of the draft)"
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
                                    </div>
                                </div>
                            );
                        })(focusedFilmingShot) : null}
                        {(() => {
                            const advancedShot = advancedShotNumber === null ? null : shotPrompts.find((entry) => entry.shot === advancedShotNumber);
                            if (!advancedShot) return null;
                            const advancedSettings = resolveShotFilmingSettings(advancedShot);
                            const advancedFlags = filmingModelFlags(advancedSettings.videoModel, advancedSettings);
                            const autoReferences = resolveShotFilmingReferences({ ...advancedShot, filmingReferences: undefined });
                            const notes = [
                                'Filming may add continuity anchors and Gemini-matched references at film time.',
                                ...(advancedSettings.videoModel === 'auto' ? ['Auto picks the model at film time; the preview uses the Auto prompt shaping.'] : []),
                                ...(advancedFlags.isKlingFalVideoModel && advancedSettings.klingBindConceptElements ? ['Kling binds matching Concept images as elements (up to 4).'] : []),
                            ];
                            const startFrame = resolveShotStartFrameUrl(advancedShot);
                            const canFilmAdvanced = (advancedFlags.isTextOnlyVideoModel || advancedSettings.videoModel === 'ltx-audio-to-video' || advancedSettings.videoModel === GEMINI_OMNI_FLASH_MODEL || Boolean(startFrame) || shotFilmsFromEndFrameOnly(advancedShot, advancedSettings) || (isRunwayVideoModel(advancedSettings.videoModel) && advancedFlags.filmsFromReferencesAlone) || Boolean(advancedShot.burstFrame?.prompt?.trim()))
                                && (!advancedFlags.requiresShotAudio || Boolean(advancedShot.voiceoverUrl))
                                // The same blockers as the card and Film all (a motion-control model without its reference video, #27).
                                && !shotFilmingBlocker(advancedShot);
                            return (
                                <ShotAdvancedWindow
                                    key={advancedShot.shot}
                                    shot={advancedShot}
                                    shotLabel={formatShotLabel(advancedShot)}
                                    globalSettings={globalFilmingSettings}
                                    modelOptions={FILMING_VIDEO_MODEL_OPTIONS}
                                    getModelEnv={liveVideoHostEnv}
                                    durationConfig={(model) => getVideoDurationConfig(model as FilmingVideoModel)}
                                    runwayResolutions={(model) => (isRunwayVideoModel(model) ? runwayResolutionOptions(model) : [])}
                                    autoReferences={autoReferences}
                                    cameraPresets={CAMERA_MOVEMENT_PRESETS}
                                    libraryImages={filmingLibraryImages}
                                    libraryAudio={filmingLibraryAudio}
                                    castVoices={castVoicesFor(advancedShot)}
                                    preview={previewShotFilmingPrompt(advancedShot, advancedSettings)}
                                    previewNotes={notes}
                                    canFilm={canFilmAdvanced}
                                    filmBlockedReason={canFilmAdvanced ? undefined : (filmBlockedAdvice(advancedShot) || "Can't film this shot with its current settings.")}
                                    onDiscardTake={() => handleDiscardShotTake(advancedShot.shot)}
                                    onDeleteShot={isShotBusyForReplace(advancedShot) ? undefined : () => { handleDeleteShot(advancedShot); }}
                                    onChange={(patch) => setShotPrompts((prev) => prev.map((entry) => (entry.shot === advancedShot.shot ? { ...entry, ...patch } : entry)))}
                                    onCameraPreset={(presetId) => applyShotCameraPreset(advancedShot.shot, presetId)}
                                    onGenerateMotionPrompt={() => { void handleGenerateMotionPrompt(advancedShot.shot); }}
                                    onRefinePrompt={(kind, instruction) => handleRefineShotPrompt(advancedShot.shot, kind, instruction)}
                                    promptHintContext={{ hasDialogue: hasShotDialogue(advancedShot), dialogueLines: advancedShot.motionPrompt?.trim() ? spokenTexts(advancedShot) : undefined, characters: alignShotToConcept(advancedShot, references).characters.length, durationSeconds: Number(resolveShotFilmingSettings(advancedShot).durationSeconds) || undefined }}
                                    onFilm={() => { void handleGenerateShotVideo(advancedShot.shot, { confirmUncollected: true, review: true }).catch((filmError) => reportFilmError(advancedShot.shot, filmError)); }}
                                    voiceLabel={resolveShotVoiceoverVoice(advancedShot) ? describeVoice(resolveShotVoiceoverVoice(advancedShot)) : 'ElevenLabs default voice'}
                                    draft={(() => { const take = shotDraftTake(advancedShot); return take ? { state: take.state, onUpscale: () => { void handleUpscaleShotDraft(advancedShot.shot); } } : undefined; })()}
                                    onClose={() => setAdvancedShotNumber(null)}
                                />
                            );
                        })()}
                        </aside>
                        </>
                    ) : (
                        <div className="col-span-full flex flex-col items-center justify-center py-24 text-gray-600">
                            <FilmIcon className="w-24 h-24 mb-4 opacity-20" />
                            <p className="text-lg">No shots match this persona filter.</p>
                            <p className="text-sm">Switch to "All Personas" to see the full list.</p>
                        </div>
                    )
                ) : (
                    <div className="col-span-full flex flex-col items-center justify-center py-24 text-gray-600">
                        <FilmIcon className="w-24 h-24 mb-4 opacity-20" />
                        <p className="text-lg">No storyboard shots available.</p>
                        <p className="text-sm">Complete the storyboard phase first.</p>
                    </div>
                )}
            </div>
        </div>
    );
});
