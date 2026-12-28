import type { ShotPrompt } from '../../types';
import type { ReferenceImageModel } from '../models.ts';
import BurstFrameShotModal from '../../components/BurstFrameShotModal';
import { BURST_ASPECT_RATIOS, BURST_FRAME_SETTINGS, BURST_REFERENCE_VIDEO_MODELS } from '../../services/burstFrame';
import { GEMINI_OMNI_FLASH_MODEL } from '../../services/geminiOmniVideo';
import BurstScenePanel from '../../components/BurstScenePanel';
import {
    ApertureIcon,
    BoxIcon,
    BrainIcon,
    BrushIcon,
    CameraIcon,
    ChevronLeftIcon,
    ChevronRightIcon,
    ClapperboardIcon,
    DownloadIcon,
    EditIcon,
    FilmIcon,
    GridIcon,
    ListIcon,
    MagicWandIcon,
    PdfIcon,
    SparklesIcon,
    TrashIcon,
    UploadIcon,
} from '../../components/icons';
import { estimateRunwayImageCost, isRunwayImageModel, RUNWAY_IMAGE_SPECS, runwayImageSizeFor, runwayImageSizes } from '../../services/runwayImageRequest';
import { imagePriceTitle } from '../../utils/imagePrices';
import { ModelPicker } from '../../components/ModelPicker';
import { groupImageModelsByHost } from '../../utils/imageModelHosts';
import { liveImageModelEnv } from '../../services/modelAvailability';
import { isGeminiEmbedding2Configured } from '../../services/geminiEmbeddingService';
import { screenOrder } from '../../utils/shotOrder';
import { compareScene, openSyncItems } from '../../utils/scriptSync';
import { SyncDialog } from '../../components/storyboard/SyncDialog';
import { analyzeSceneSync } from '../../services/geminiService';
import { ScriptLinkDialog, ShotScriptBlock } from '../../components/storyboard/ScriptLinks';
import { SceneRepairDialog } from '../../components/storyboard/SceneRepairDialog';
import { DeleteSceneDialog, SceneOverview } from '../../components/storyboard/SceneOverview';
import { pendingTasksWarning, planShotMerge, scenePosition, shotDeletionItem } from '../../utils/shotEditing';
import SceneWallWorkspace from '../../workspaces/SceneWallWorkspace';
import SceneScriptPanel from '../../components/storyboard/SceneScriptPanel';
import MergeShotsDialog from '../../components/storyboard/MergeShotsDialog';
import { groupByScene, shotMatches } from '../../utils/sceneOverview';
import { fileToBase64 } from '../../utils/helpers';
import SketchCanvas from '../../components/SketchCanvas';
import ShotFrameActions from '../../components/storyboard/ShotFrameActions';
import { TakeSentDetails } from '../../components/filming/FilmingReviewPanel';
import { takeRecordFor } from '../../utils/filmingReview';
import PromptPreview from '../../components/PromptPreview';
import { describeVoice } from '../../utils/characterVoice';
import { LibraryImagePicker } from '../../components/LibraryImagePicker';
import { appendPickedImageToShotContext, removeShotContextReference } from '../../utils/shotContextComposer';
import {
    hub,
    setActiveAngleShotId,
    setActiveInpaintShotId,
    setActivePhase,
    setBurstSceneNumber,
    setBurstShotNumber,
    setCameraPresetId,
    setContextRefPicker,
    setDeletingScene,
    setExtraShotIdea,
    setExtraShotPosition,
    setFullResView,
    setImageSize,
    setLensPresetId,
    setMergeDialogOpen,
    setMergeSelection,
    setReferenceAspectRatio,
    setReferenceImageModel,
    setReferenceLoraScale,
    setReferenceLoraUrl,
    setSceneOverviewMode,
    setSceneRepairOpen,
    setScriptLinkLater,
    setScriptLinkOpen,
    setScriptPanelCollapsed,
    setShotFilter,
    setShotPersonaFilter,
    setShotSheetOpen,
    setSkipImageReview,
    setStoryboardFocusShot,
    setStoryboardTab,
    setSyncSceneKey,
    setSyncShowKept,
    setUseGeminiContextMemory,
    setUseStoryboardContinuityAutoRefine,
    setVideoModel,
} from '../state.ts';
import { saveShotBurstFrame } from '../burst.ts';
import { handleGenerateShotVideo } from '../filmShot.ts';
import { pushUiStatus, reportFilmError, setError } from '../status.ts';
import { getHighestShotNumber, projectStore, setMediaItems } from '../../project/session.ts';
import {
    formatShotLabel,
    getEffectiveSceneNumber,
    getFocusedStoryboardShot,
    getOrderedShots,
    getPreviousShotMap,
    getProjectScenes,
    getSceneProgress,
    getShotFilterCounts,
    getStoryboardGridShots,
    getStoryboardSceneHasNoLinkedShots,
    getStoryboardVisibleShots,
    handleDeleteScene,
    mergeAnchorRef,
    openSceneShots,
    selectScene,
} from '../scenes.ts';
import { toggleSceneWallFeature } from '../../app/sceneWall.ts';
import {
    applyCameraLensToAllShots,
    handleAddConceptReferenceToShot,
    handleGenerateAllShotImages,
    handleGenerateOpenPose,
    handleGenerateStoryboard,
    handleSyncContextWithConceptAI,
} from '../storyboard.ts';
import {
    getRemovedScenes,
    getRepeatedLabelScenes,
    getSceneRepairPlan,
    getScriptLinkRows,
    getScriptPanelScene,
    getScriptPanelShots,
    getScriptPanelUnits,
    getSyncByScene,
    getSyncKept,
    getSyncScene,
    getUnitsByScene,
    handleApplySceneRepair,
    handleApplySync,
    handleCreateShotFromScript,
    handleEditSceneInScript,
    handleLinkPassages,
    handleLinkShots,
    keepSync,
    openShotSheet,
    openSync,
    sceneKeyOf,
    shotBeside,
    withLinesAndCast,
} from '../scriptSync.ts';
import { handleDirectScene } from '../director.ts';
import { handleExportStoryboardPdf } from '../storyboardExport.ts';
import { getSelectedLensPreset, projectImagePrice } from '../referenceModels.ts';
import { renderSceneStrip } from '../components/SceneStrip.tsx';
import {
    handleConfirmMerge,
    handleDeleteShot,
    handleDeleteShots,
    handleMoveShotToScene,
    handleMoveShotWithinScene,
    isShotBusy,
    isShotBusyForReplace,
    rewriteShotFromScript,
} from '../shotEdit.ts';
import { handleDeepSyncSceneWallFromScript, handleOpenSceneInStoryboard } from '../scriptBreakdown.ts';
import { handleGenerateSceneWallOutfits } from '../outfitAngles.ts';
import { app, setSceneWallState } from '../../app/appState.ts';
import { storyboardTileProps } from '../shotTiles.ts';
import { getEffectiveExtraShotPosition, getExtraShotPositionGroups, handleGenerateExtraShot } from '../extraShot.ts';
import { addReferenceSuggestions } from '../references.ts';
import { getShotVoiceMatches, handleGenerateShotVoiceover, resolveShotVoiceCharacter, resolveShotVoiceoverVoice } from '../voiceover.ts';
import { getContinuitySuggestion } from '../continuity.ts';
import { applyShotVersion, buildShotVersionList, openShotCompare } from '../versions.ts';
import {
    getOutfitLabelsForShot,
    getWardrobeCandidatesForShot,
    resolveOutfitSelectionsForShot,
    resolveShotReferenceImages,
    updateShotWardrobeSelection,
} from '../wardrobe.ts';
import { previewStoryboardPrompt, renderPosePreset, resolveShotEffectiveAspectRatio } from '../prompts/shotPromptText.ts';
import { handleGenerateShotImage, handleRegenerateShotAngle } from '../shotImage.ts';
import { openLibraryPicker } from '../libraryPicker.ts';
import { openRelightForShot } from '../relight.ts';
import { handleSuggestGeminiContextForShot } from '../contextMemory.ts';
import { alignShotToConcept } from '../conceptMatch.ts';
import { FILMING_VIDEO_MODEL_OPTIONS, REFERENCE_MODEL_LABELS, REFERENCE_MODEL_OPTIONS, STORYBOARD_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS } from '../models.ts';
import { AspectRatioPicker } from '../components/AspectRatioPicker.tsx';
import { CAMERA_PRESETS, CONTEXT_TAG_OPTIONS, LENS_PRESETS, POSE_PRESETS, STORYBOARD_ANGLE_PRESETS } from '../prompts/presets.ts';
import { SHOT_FILTERS } from '../phases.ts';
import { aspectRatioToCss, isPortraitAspect } from '../prompts/style.ts';
import { ShotTile } from '../components/ShotTile.tsx';
import { CameraAngleControl } from '../components/CameraAngleControl.tsx';
import { formatCameraAngleHintFromAngles } from '../prompts/references.ts';
import { observer } from '../../state/observer.ts';
import { getFilmingModelFlags } from '../filmingSettings.ts';
import { getBurstScenes, getDirectorSceneScope, getScriptSceneBlocks } from '../sceneScope.ts';
import { getSessionWriters } from '../../project/lifecycle/sessionWriters.ts';
import { getAllowedPhaseIds, getCanUseSceneBoard } from '../phase.ts';
import { getSceneWallEnabled } from '../../app/access.ts';
import { getDirectorPersonaMeta, getDirectorPersonas } from '../personas.ts';
import { getSceneWallCharactersWithBaseImage } from '../progress.ts';
import { getFilmingLibraryImages } from '../filmingLibrary.ts';

export const StoryboardPhase = observer(function StoryboardPhase() {
    const {
        burstShotNumber,
        videoModel,
        burstSceneNumber,
        storyboardTab,
        sceneOverviewMode,
        directingScene,
        referenceAspectRatio,
        referenceImageModel,
        imageSize,
        cameraPresetId,
        lensPresetId,
        shotPersonaFilter,
        referenceLoraUrl,
        referenceLoraScale,
        useGeminiContextMemory,
        useStoryboardContinuityAutoRefine,
        skipImageReview,
        scriptLinkLater,
        syncSceneKey,
        syncShowKept,
        scriptLinkOpen,
        sceneRepairOpen,
        deletingScene,
        shotSheetOpen,
        scriptPanelCollapsed,
        mergeSelection,
        mergeDialogOpen,
        shotFilter,
        extraShotIdea,
        isGeneratingExtraShot,
        extraShotSuggestions,
        activeAngleShotId,
        directorPersona,
        geminiContextShotId,
        contextRefPicker,
    } = hub.get();
    const { shotPrompts, references, storyBible } = projectStore.get();
    const { apiKeyReady, sceneWallState } = app.get();
    const burstScenes = getBurstScenes();
    const scriptSceneBlocks = getScriptSceneBlocks();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const canUseSceneBoard = getCanUseSceneBoard();
    const sceneWallEnabled = getSceneWallEnabled();
    const directorPersonaMeta = getDirectorPersonaMeta();
    const effectiveSceneNumber = getEffectiveSceneNumber();
    const storyboardVisibleShots = getStoryboardVisibleShots();
    const scriptPanelScene = getScriptPanelScene();
    const scriptPanelShots = getScriptPanelShots();
    const unitsByScene = getUnitsByScene();
    const syncByScene = getSyncByScene();
    const allowedPhaseIds = getAllowedPhaseIds();
    const directorSceneScope = getDirectorSceneScope();
    const focusedStoryboardShot = getFocusedStoryboardShot();
    const directorPersonas = getDirectorPersonas();
    const selectedLensPreset = getSelectedLensPreset();
    const sceneRepairPlan = getSceneRepairPlan();
    const repeatedLabelScenes = getRepeatedLabelScenes();
    const scriptLinkRows = getScriptLinkRows();
    const removedScenes = getRemovedScenes();
    const syncScene = getSyncScene();
    const syncKept = getSyncKept();
    const projectScenes = getProjectScenes();
    const orderedShots = getOrderedShots();
    const sceneWallCharactersWithBaseImage = getSceneWallCharactersWithBaseImage();
    const sceneProgress = getSceneProgress();
    const scriptPanelUnits = getScriptPanelUnits();
    const shotFilterCounts = getShotFilterCounts();
    const storyboardGridShots = getStoryboardGridShots();
    const storyboardSceneHasNoLinkedShots = getStoryboardSceneHasNoLinkedShots();
    const effectiveExtraShotPosition = getEffectiveExtraShotPosition();
    const extraShotPositionGroups = getExtraShotPositionGroups();
    const previousShotMap = getPreviousShotMap();
    const filmingLibraryImages = getFilmingLibraryImages();
    const { isTextOnlyVideoModel } = getFilmingModelFlags();
    return (
        <div className="space-y-6">
            {burstShotNumber !== null && (
                <BurstFrameShotModal
                    shots={shotPrompts}
                    shotNumber={burstShotNumber}
                    references={references}
                    videoModelTakesReferences={BURST_REFERENCE_VIDEO_MODELS.includes(videoModel) || videoModel === GEMINI_OMNI_FLASH_MODEL}
                    onPickReferenceModel={() => setVideoModel('seedance-2.5-omni-fal')}
                    onSelectShot={(next) => { setBurstShotNumber(next); setStoryboardFocusShot(next); }}
                    aspectOptions={BURST_ASPECT_RATIOS}
                    videoModelLabel={FILMING_VIDEO_MODEL_OPTIONS.find((option) => option.id === videoModel)?.label}
                    videoModelTakesStartFrame={!isTextOnlyVideoModel}
                    analysisReady={apiKeyReady}
                    canFilm
                    onSave={saveShotBurstFrame}
                    onFilm={(shotNumber) => { void handleGenerateShotVideo(shotNumber, { confirmUncollected: true, review: true }).catch((filmError) => reportFilmError(shotNumber, filmError)); }}
                    onPickImageModel={() => setVideoModel('seedance-2.5-i2v-fal')}
                    onClose={() => setBurstShotNumber(null)}
                />
            )}
            {burstSceneNumber !== null && (
                <BurstScenePanel
                    sceneNumber={burstSceneNumber}
                    scenes={burstScenes}
                    onChangeScene={setBurstSceneNumber}
                    sceneText={scriptSceneBlocks.find((block) => block.sceneNumber === burstSceneNumber)?.text}
                    shotPrompts={shotPrompts}
                    setShotPrompts={setShotPrompts}
                    getHighestShotNumber={getHighestShotNumber}
                    references={references}
                    addMedia={(items) => setMediaItems((prev) => [...prev, ...items.filter((item) => !prev.some((entry) => entry.id === item.id))])}
                    analysisReady={apiKeyReady}
                    formatShotLabel={formatShotLabel}
                    onClose={() => setBurstSceneNumber(null)}
                />
            )}
            <div className="phase-bar phase-bar--stack">
                <div className="phase-bar__row">
<div className="phase-bar__title">
                    <div>
                        <h2 className="text-xl font-bold text-white">Storyboard</h2>
                        <p className="text-gray-400 text-xs">{storyboardTab === 'scenes' ? 'What happens in each scene and how far it is.' : 'The shots of a scene beside its script.'}</p>
                    </div>
                    <div className="toolbar-segmented" role="tablist" aria-label="Storyboard view">
                        {([['scenes', 'Scenes'], ['shots', 'Shots']] as const).map(([id, label]) => (
                            <button key={id} type="button" role="tab" aria-selected={storyboardTab === id} className={`toolbar-segmented__item ${storyboardTab === id ? 'toolbar-segmented__item--active' : ''}`} onClick={() => setStoryboardTab(id)} data-testid={`storyboard-tab-${id}`}>{label}</button>
                        ))}
                    </div>
                    {storyboardTab === 'scenes' && canUseSceneBoard && (
                        <div className="toolbar-segmented" role="group" aria-label="Scenes as">
                            {([['list', 'List'], ['board', 'Board']] as const).map(([id, label]) => (
                                <button key={id} type="button" aria-pressed={sceneOverviewMode === id} className={`toolbar-segmented__item ${sceneOverviewMode === id ? 'toolbar-segmented__item--active' : ''}`} onClick={() => { setSceneOverviewMode(id); if (id === 'board' && !sceneWallEnabled) toggleSceneWallFeature?.(true); }} data-testid={`scenes-as-${id}`}>{label}</button>
                            ))}
                        </div>
                    )}
                    <div className="flex items-center gap-2 text-[10px] text-gray-500">
                        <span className="uppercase tracking-wider">Director</span>
                        <span className="text-xs font-bold text-indigo-300 bg-gray-800/80 px-2 py-0.5 rounded">
                            {directorPersonaMeta.label}
                        </span>
                        <button
                            onClick={() => setActivePhase('director')}
                            className="text-[10px] text-indigo-300 hover:text-white"
                        >
                            Edit
                        </button>
                    </div>
                </div>
                                                        <div className="phase-bar__actions" hidden={storyboardTab === 'scenes'}>
                    {(shotPrompts.length === 0 || (effectiveSceneNumber !== null && storyboardVisibleShots.length === 0)) && (
                        <button onClick={handleGenerateStoryboard} className="app-button app-primary">
                            {effectiveSceneNumber !== null ? `Shot list for scene ${effectiveSceneNumber}` : 'Generate from Script'}
                        </button>
                    )}
                    {storyboardVisibleShots.length > 0 && (
                        <button type="button" onClick={handleGenerateStoryboard} className="app-button app-tertiary" data-testid="redo-shot-list"
                            title="Writes a new shot list from the script in place of these shots (asks first; their frames and takes go to Library › Archived)">
                            {effectiveSceneNumber !== null ? `Redo shot list of scene ${effectiveSceneNumber}…` : 'Redo shot list…'}
                        </button>
                    )}
                    {shotPrompts.length > 0 && storyboardVisibleShots.length > 0 && (
                        <button
                            onClick={() => handleGenerateAllShotImages(storyboardVisibleShots, { review: true })}
                            className="app-button app-primary"
                        >
                            <MagicWandIcon className="w-5 h-5" /> {effectiveSceneNumber !== null ? `Generate scene ${effectiveSceneNumber}` : 'Generate All Shots'}
                        </button>
                    )}
                    {scriptPanelScene !== null && scriptPanelShots.length > 0 && unitsByScene.has(scriptPanelScene) && (
                        <button type="button" onClick={() => openSync(scriptPanelScene)} className="app-button app-secondary" data-testid="sync-with-script"
                            title="Compares this scene's shots with its script and lets you choose what to do with each difference. No AI, no images, no videos.">
                            Sync with script{syncByScene.get(scriptPanelScene) && <span className="sync-count">{syncByScene.get(scriptPanelScene)!.length}</span>}
                        </button>
                    )}
                    {shotPrompts.length > 0 && burstScenes.length > 0 && (
                        <button
                            onClick={() => setBurstSceneNumber(effectiveSceneNumber !== null && burstScenes.some((scene) => scene.sceneNumber === effectiveSceneNumber) ? effectiveSceneNumber : burstScenes[0].sceneNumber)}
                            className="app-button app-secondary"
                            title="One frame of the scene becomes 20 continuity-locked stills (hard cuts); you pick which fill the scene's shots"
                            data-automation-id="storyboard.burst-frame"
                        >
                            <FilmIcon className="w-5 h-5" /> {effectiveSceneNumber !== null ? `Fill scene ${effectiveSceneNumber} with Burst Frame` : 'Fill scene with Burst Frame'}
                        </button>
                    )}
                    {allowedPhaseIds.includes('director') && (() => {
                        const sceneScoped = effectiveSceneNumber !== null && directorSceneScope.isScoped && directorSceneScope.selectedSceneNumbers.includes(effectiveSceneNumber);
                        const running = directingScene !== null;
                        return (
                            <button
                                onClick={handleDirectScene}
                                disabled={running}
                                className="app-button app-secondary"
                                title={sceneScoped
                                    ? `The Director reads only scene ${effectiveSceneNumber}, proposes its shots and merges them into the storyboard`
                                    : effectiveSceneNumber !== null
                                        ? `Scene ${effectiveSceneNumber} has no matching heading in the script, so the Director page opens for the whole script`
                                        : 'Let the Director propose a shot list with camera, lighting and pacing notes'}
                            >
                                <ClapperboardIcon className="w-4 h-4" /> {running ? `Directing scene ${directingScene}…` : sceneScoped ? `Direct scene ${effectiveSceneNumber}` : 'Director'}
                            </button>
                        );
                    })()}
                    {shotPrompts.length > 0 && (
                        <button
                            type="button"
                            onClick={() => setBurstShotNumber(focusedStoryboardShot?.shot ?? storyboardVisibleShots[0]?.shot ?? shotPrompts[0].shot)}
                            className="app-button app-secondary"
                            title={`Burst Frame: the selected shot's frame becomes ${BURST_FRAME_SETTINGS.shotCount} static setups with hard cuts in ${BURST_FRAME_SETTINGS.durationSeconds} s (no audio). Filming then uses this prompt.`}
                            data-automation-id="storyboard.burst-frame"
                        >
                            <ClapperboardIcon className="w-4 h-4" /> Burst Frame{focusedStoryboardShot?.burstFrame ? ' ✓' : ''}
                        </button>
                    )}
                    {shotPrompts.length > 0 && (
                        <button
                            onClick={handleExportStoryboardPdf}
                            disabled={storyboardVisibleShots.length === 0}
                            className="app-button app-secondary"
                        >
                            <PdfIcon className="w-5 h-5" /> Export PDF
                        </button>
                    )}
                    </div>
                </div>
                <div className="phase-bar__tools" hidden={storyboardTab === 'scenes'}>
                    <AspectRatioPicker value={referenceAspectRatio} onChange={setReferenceAspectRatio} />
                    <div className="flex items-center gap-2 bg-gray-800 p-1 rounded-lg border border-gray-700 mr-2">
                        {(referenceImageModel === 'gemini-pro' || referenceImageModel === 'nano' || referenceImageModel === 'nano-21' || referenceImageModel === 'nano-3' || referenceImageModel === 'nano-banana-2-fal' || referenceImageModel === 'nano-banana-21-fal' || referenceImageModel === 'wan-2.7-image-pro' || referenceImageModel === 'seedream' || referenceImageModel === 'qwen-image-21-fal' || referenceImageModel === 'machgen-flux2-dev' || referenceImageModel === 'machgen-hidream-o1' || isRunwayImageModel(referenceImageModel)) && (
                            <select
                                title={imagePriceTitle(projectImagePrice(referenceImageModel, referenceAspectRatio, 0))}
                                value={imageSize}
                                onChange={(e) => setImageSize(e.target.value as any)}
                                className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                            >
                                {referenceImageModel === 'seedream' ? (
                                    <>
                                        <option value="2K">2K</option>
                                        <option value="4K">4K</option>
                                    </>
                                ) : isRunwayImageModel(referenceImageModel) ? (
                                    // Only the sizes Runway prices for this model, with their list price (#34).
                                    runwayImageSizes(referenceImageModel).map((size) => (
                                        <option key={size} value={size}>{RUNWAY_IMAGE_SPECS[referenceImageModel].sizeLabel?.[size] || size} · from {estimateRunwayImageCost(referenceImageModel, size, referenceAspectRatio, 0).label}{RUNWAY_IMAGE_SPECS[referenceImageModel].credits(size, 1, '1:1').credits > RUNWAY_IMAGE_SPECS[referenceImageModel].credits(size, 0, '1:1').credits ? ' + references' : ''}</option>
                                    ))
                                ) : (
                                    <>
                                        <option value="1K">1K</option>
                                        <option value="2K">2K</option>
                                        <option value="4K">4K</option>
                                    </>
                                )}
                            </select>
                        )}
                        <div className="h-4 w-px bg-gray-600 flex-shrink-0"></div>
                        <span className="text-xs font-bold text-gray-400 px-2 flex-shrink-0">Model:</span>
                        <ModelPicker
                            options={REFERENCE_MODEL_OPTIONS}
                            value={referenceImageModel}
                            onChange={(id) => {
                                if (id === 'seedream' && imageSize === '1K') setImageSize('2K');
                                // A size the Runway model has no price for becomes the largest it has (#34).
                                if (isRunwayImageModel(id)) setImageSize(runwayImageSizeFor(id, imageSize));
                                setReferenceImageModel(id);
                            }}
                            group={(list, selected) => groupImageModelsByHost(list, selected, liveImageModelEnv())}
                            testId="storyboard-model-picker"
                            minWidthClass="min-w-[220px]"
                        />
                    </div>
                </div>
                {storyboardTab === 'shots' && renderSceneStrip('storyboard')}
                <details className="phase-settings" hidden={storyboardTab === 'scenes'}>
                    <summary>Camera, lens &amp; context<small>{CAMERA_PRESETS.find((preset) => preset.id === cameraPresetId)?.label || "Auto"} · {LENS_PRESETS.find((preset) => preset.id === lensPresetId)?.label || "Auto"}{shotPersonaFilter !== "all" ? " · persona filter" : ""}</small></summary>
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
                    {(['flux', 'flux-klein', 'flux-2-turbo', 'z-image', 'z-turbo'] as ReferenceImageModel[]).includes(referenceImageModel) && (
                        <div className="flex items-center gap-2 bg-gray-800 p-1 rounded-lg border border-gray-700">
                            <span className="text-xs font-bold text-gray-400 px-2">LoRA:</span>
                            <input
                                value={referenceLoraUrl}
                                onChange={(e) => setReferenceLoraUrl(e.target.value)}
                                placeholder="LoRA URL (optional)"
                                className="bg-gray-700 text-white text-xs py-1 px-2 rounded focus:outline-none min-w-[200px]"
                            />
                            <input
                                type="number"
                                min={0}
                                max={1}
                                step={0.05}
                                value={referenceLoraScale}
                                onChange={(e) => setReferenceLoraScale(Number(e.target.value))}
                                className="bg-gray-700 text-white text-xs py-1 px-2 rounded focus:outline-none w-20"
                            />
                        </div>
                    )}
                    <div className="flex items-center gap-3 bg-gray-800 p-1.5 rounded-lg border border-gray-700 flex-wrap">
                        <div className="flex items-center gap-1 pl-1">
                            <CameraIcon className="w-4 h-4 text-gray-400" />
                            <span className="text-xs font-bold text-gray-400">Camera</span>
                        </div>
                        <div className="flex gap-1.5 overflow-x-auto py-0.5">
                            {CAMERA_PRESETS.map(preset => (
                                <button
                                    key={preset.id}
                                    onClick={() => setCameraPresetId(preset.id)}
                                    className={`flex items-center gap-1.5 px-2 py-1 rounded-md border text-xs font-bold transition-all whitespace-nowrap flex-shrink-0 ${cameraPresetId === preset.id ? 'bg-indigo-900/40 border-indigo-500/50 text-indigo-200' : 'bg-gray-900/60 border-gray-700 text-gray-400 hover:border-gray-500 hover:text-gray-200'}`}
                                >
                                    {preset.image && (
                                        <img src={preset.image} className="w-5 h-5 rounded object-cover" alt="" />
                                    )}
                                    <span>{preset.label}</span>
                                </button>
                            ))}
                        </div>
                        <div className="h-5 w-px bg-gray-600 flex-shrink-0"></div>
                        <div className="flex items-center gap-1">
                            <ApertureIcon className="w-4 h-4 text-gray-400" />
                            <span className="text-xs font-bold text-gray-400">Lens</span>
                        </div>
                        <div className="flex gap-1.5 overflow-x-auto py-0.5">
                            {LENS_PRESETS.map(preset => (
                                <button
                                    key={preset.id}
                                    onClick={() => setLensPresetId(preset.id)}
                                    className={`flex items-center gap-1.5 px-2 py-1 rounded-md border text-xs font-bold transition-all whitespace-nowrap flex-shrink-0 ${lensPresetId === preset.id ? 'bg-indigo-900/40 border-indigo-500/50 text-indigo-200' : 'bg-gray-900/60 border-gray-700 text-gray-400 hover:border-gray-500 hover:text-gray-200'}`}
                                >
                                    {preset.image && (
                                        <img src={preset.image} className="w-5 h-5 rounded object-cover" alt="" />
                                    )}
                                    <span>{preset.label}</span>
                                </button>
                            ))}
                        </div>
                        {selectedLensPreset?.aspectRatioOverride && (
                            <span className="text-[10px] text-amber-300 font-semibold px-2" title="Lens overrides aspect ratio">
                                Auto AR {selectedLensPreset.aspectRatioOverride}
                            </span>
                        )}
                        {shotPrompts.length > 0 && (
                            <button
                                onClick={applyCameraLensToAllShots}
                                className="px-3 py-1 rounded text-xs font-bold bg-gray-700 text-white hover:bg-gray-600"
                            >
                                Apply to All
                            </button>
                        )}
                    </div>
                    <div className="flex items-center gap-3 bg-gray-800 p-1.5 rounded-lg border border-gray-700 flex-wrap">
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
                            Auto-rank multimodal refs for shots
                        </label>
                        <label className={`inline-flex items-center gap-2 rounded-md border px-3 py-1 text-xs font-semibold ${isGeminiEmbedding2Configured() && useGeminiContextMemory ? 'border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-100' : 'border-gray-700 bg-gray-900 text-gray-500'}`}>
                            <input
                                type="checkbox"
                                checked={useStoryboardContinuityAutoRefine}
                                onChange={(e) => setUseStoryboardContinuityAutoRefine(e.target.checked)}
                                disabled={!isGeminiEmbedding2Configured() || !useGeminiContextMemory}
                                className="h-3.5 w-3.5 rounded border-gray-600 bg-gray-900"
                            />
                            Self-refine storyboard continuity (up to {STORYBOARD_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS - 1} extra paid images)
                        </label>
                        <label className="inline-flex items-center gap-2 rounded-md border border-gray-700 bg-gray-900 px-3 py-1 text-xs font-semibold text-gray-200" title="Before each Generate: the model, the final text, the references (untick any) and the paid images it may cost. The same setting as in Concept.">
                            <input
                                type="checkbox"
                                checked={!skipImageReview}
                                onChange={(e) => setSkipImageReview(!e.target.checked)}
                                data-testid="storyboard.review-before-generate"
                                className="h-3.5 w-3.5 rounded border-gray-600 bg-gray-900"
                            />
                            Review before generating
                        </label>
                        <button
                            type="button"
                            onClick={() => void handleSyncContextWithConceptAI()}
                            disabled={references.length === 0 || shotPrompts.length === 0}
                            className="rounded-md border border-gray-700 bg-gray-900 px-3 py-1 text-xs font-semibold text-gray-200 hover:bg-gray-800 disabled:opacity-40"
                            title="Let AI re-read every shot and attach the matching characters, location and props from Concept"
                        >
                            Re-match references with AI
                        </button>
                        <span className="text-[10px] text-gray-400">
                            {isGeminiEmbedding2Configured()
                                ? 'Uses Gemini Embedding 2 to pull the most relevant project images and references into each shot. Optional self-refine retries drifted storyboard frames up to two extra passes.'
                                : 'Add a Gemini API key in Settings to enable image + text context matching.'}
                        </span>
                    </div>
                    </div>
                </details>
            </div>

            {(sceneRepairPlan.length > 0 || repeatedLabelScenes.length > 0) && (
                <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-100" role="status" data-testid="scene-repair-banner">
                    <span className="min-w-0 flex-1">
                        {sceneRepairPlan.length > 0 && `${sceneRepairPlan.length} shot${sceneRepairPlan.length === 1 ? '' : 's'} may be in the wrong scene or in none. `}
                        {repeatedLabelScenes.length > 0 && `Some shots show the same number (scene ${repeatedLabelScenes.join(', ')}). `}
                        Nothing changes until you accept.
                    </span>
                    <button type="button" className="app-button app-secondary text-xs" onClick={() => setSceneRepairOpen(true)} data-testid="scene-repair-open">Review scenes</button>
                </div>
            )}
            {sceneRepairPlan.length === 0 && !scriptLinkLater && scriptLinkRows.some((row) => row.passages.length > 0) && (
                <div className="flex flex-wrap items-center gap-3 rounded-lg border border-gray-700 bg-gray-800/60 p-3 text-xs text-gray-200" role="status" data-testid="script-link-banner">
                    <span className="min-w-0 flex-1">{scriptLinkRows.length} shot{scriptLinkRows.length === 1 ? ' is' : 's are'} not linked to the script yet. The app can propose the lines each one shows.</span>
                    <button type="button" className="text-xs text-gray-400 hover:text-gray-200" onClick={() => setScriptLinkLater(true)}>Not now</button>
                    <button type="button" className="app-button app-secondary text-xs" onClick={() => setScriptLinkOpen(true)} data-testid="script-link-open">Review links</button>
                </div>
            )}
            {removedScenes.map(({ record, shots }) => (
                <div key={record.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-100" role="status" data-testid="scene-removed-banner">
                    <span className="min-w-0 flex-1">“{record.slugline}” is no longer in the script. Its {shots.length} shot{shots.length === 1 ? ' is' : 's are'} kept without a scene and come{shots.length === 1 ? 's' : ''} back if the scene returns.</span>
                    <button type="button" className="text-xs font-semibold hover:underline" onClick={() => keepSync([`removed:${record.id}`])} data-testid="scene-removed-keep">Keep them</button>
                    <button type="button" className="app-button app-secondary text-xs" onClick={() => handleDeleteShots(shots, 'scene-removed')} data-testid="scene-removed-archive">Move to Library › Archived…</button>
                </div>
            ))}
            {syncScene !== null && (() => {
                const block = scriptSceneBlocks.find((entry) => entry.sceneNumber === syncScene);
                const units = unitsByScene.get(syncScene);
                if (!block || !units) return null;
                const shots = screenOrder(shotPrompts.filter((shot) => Number(shot.sceneNumber) === syncScene));
                const all = compareScene(sceneKeyOf(syncScene), units, shots);
                const open = openSyncItems(all, syncKept);
                const keptCount = all.flatMap((item) => item.keys).length - open.flatMap((item) => item.keys).length;
                return (
                    <SyncDialog key={syncSceneKey} sceneNumber={syncScene} slugline={block.slugline} sceneText={block.text} units={units} shots={shots} items={syncShowKept ? all : open}
                        keptCount={keptCount} showKept={syncShowKept} onShowKept={setSyncShowKept} labelOf={formatShotLabel}
                        onApply={(plan, kept, sceneText) => handleApplySync(syncScene, plan, kept, sceneText)} onClose={() => setSyncSceneKey(null)}
                        onAnalyze={apiKeyReady && shots.length > 0 ? () => analyzeSceneSync(block, shots) : undefined} />
                );
            })()}
            {scriptLinkOpen && <ScriptLinkDialog rows={scriptLinkRows} onApply={handleLinkShots} onCancel={() => setScriptLinkOpen(false)} />}
            {sceneRepairOpen && (
                <SceneRepairDialog
                    items={sceneRepairPlan.flatMap((item) => {
                        const shot = shotPrompts.find((entry) => entry.shot === item.shot);
                        return shot ? [{ ...item, label: formatShotLabel(shot), description: shot.description || shot.prompt }] : [];
                    })}
                    scenes={scriptSceneBlocks}
                    repeatedLabelScenes={repeatedLabelScenes}
                    onApply={handleApplySceneRepair}
                    onCancel={() => setSceneRepairOpen(false)}
                />
            )}

            {storyboardTab === 'scenes' && (sceneOverviewMode === 'list' || !canUseSceneBoard) && (
                <SceneOverview scenes={projectScenes} unitsByScene={unitsByScene} shots={orderedShots} outOfSync={syncByScene} onOpen={openSceneShots} onSync={openSync} onDelete={(sceneNumber) => setDeletingScene(sceneKeyOf(sceneNumber))} />
            )}
            {deletingScene !== null && (() => {
                const scene = projectScenes.find((entry) => sceneKeyOf(entry.sceneNumber) === deletingScene);
                const number = scene?.sceneNumber;
                return scene && <DeleteSceneDialog key={deletingScene} scene={scene} shotCount={scene.shotCount} text={scriptSceneBlocks.find((block) => block.sceneNumber === number)?.text}
                    warning={pendingTasksWarning(orderedShots.filter((shot) => Number(shot.sceneNumber) === number).map((shot) => shotDeletionItem(shot, formatShotLabel(shot))))} lastScene={scriptSceneBlocks.length === 1}
                    onConfirm={(withScript, shownText) => handleDeleteScene(scene.sceneNumber, withScript, shownText)} onCancel={() => setDeletingScene(null)} />;
            })()}
            {storyboardTab === 'scenes' && sceneOverviewMode === 'board' && canUseSceneBoard && (
            <div className="space-y-3" data-testid="scene-board">
                <div className="flex flex-wrap gap-2">
                    {!sceneWallEnabled ? (
                        <button
                            type="button"
                            onClick={() => toggleSceneWallFeature?.(true)}
                            className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-2 px-5 rounded-lg shadow-lg"
                        >
                            Activate Scene Wall Pro
                        </button>
                    ) : (
                        <>
                            <button
                                type="button"
                                onClick={() => handleDeepSyncSceneWallFromScript('Project Context')}
                                className="bg-gray-700 hover:bg-gray-600 text-white font-bold py-2 px-5 rounded-lg"
                            >
                                Sync from Context
                            </button>
                            <button
                            type="button"
                            onClick={handleGenerateSceneWallOutfits}
                            disabled={sceneWallCharactersWithBaseImage === 0}
                            className="bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-700 disabled:text-gray-400 text-white font-bold py-2 px-5 rounded-lg shadow-lg"
                            >
                            Generate Outfits
                            </button>
                            <button
                                type="button"
                                onClick={() => { toggleSceneWallFeature?.(false); setSceneOverviewMode('list'); }}
                                className="bg-gray-800 hover:bg-gray-700 text-gray-200 font-bold py-2 px-5 rounded-lg border border-gray-700"
                            >
                                Disable
                            </button>
                        </>
                    )}
                </div>
            {!sceneWallEnabled && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-amber-100 text-sm">
                    Scene Wall is optional in Pro mode. Activate it to unlock reel/scene cards, drag-and-drop ordering, and script-context sync.
                </div>
            )}

            {sceneWallEnabled && (
                setSceneWallState ? (
                    <div className="h-[74vh] min-h-[640px] rounded-xl border border-gray-800 overflow-hidden">
                        <SceneWallWorkspace
                            sceneWall={sceneWallState}
                            onChange={setSceneWallState}
                            storyBible={storyBible}
                            shotPrompts={shotPrompts}
                            references={references}
                            onOpenSceneInStoryboard={handleOpenSceneInStoryboard}
                            sceneProgress={sceneProgress}
                        />
                    </div>
                ) : (
                    <div className="rounded-xl border border-red-500/30 bg-red-900/20 p-4 text-red-100 text-sm">
                        Scene Wall state is not connected in ProjectHub.
                    </div>
                )
            )}
            </div>
            )}
            {storyboardTab === 'shots' && (
            <div className={`shot-page shot-page--board ${shotSheetOpen && focusedStoryboardShot ? 'shot-page--sheet' : ''} ${scriptPanelScene === null || !scriptSceneBlocks.length ? 'shot-page--no-script' : scriptPanelCollapsed ? 'shot-page--script-hidden' : ''}`}>
            <SceneScriptPanel sceneNumber={scriptPanelScene} blocks={scriptSceneBlocks} units={scriptPanelUnits} shots={scriptPanelShots} labelOf={formatShotLabel}
                activeShot={shotSheetOpen ? focusedStoryboardShot?.shot ?? null : null} collapsed={scriptPanelCollapsed} onCollapse={setScriptPanelCollapsed}
                onPickShot={openShotSheet} onEditScript={handleEditSceneInScript}
                onCreateShot={handleCreateShotFromScript} onLinkShot={handleLinkPassages} />
            <div className="shot-page__main">
            {shotPrompts.length > 0 && storyboardVisibleShots.length > 0 && (() => {
                const selected = screenOrder(shotPrompts.filter((entry) => mergeSelection.includes(entry.shot)));
                const busy = selected.some(isShotBusy);
                return (
                    <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-gray-400" data-testid="shot-selection-bar">
                        {selected.length === 0 ? (
                            <span>Tip: Ctrl/⌘ + click or Shift + click shots to select several and merge or delete them.</span>
                        ) : (
                            <>
                                <span className="font-semibold text-gray-200">{selected.length} shot{selected.length === 1 ? '' : 's'} selected</span>
                                <span className="font-mono text-gray-500">{selected.map((entry) => formatShotLabel(entry)).join(', ')}</span>
                                <button
                                    type="button"
                                    onClick={() => setMergeDialogOpen(true)}
                                    disabled={selected.length < 2 || busy}
                                    title={busy ? 'Wait until the selected shots finish rendering' : selected.length < 2 ? 'Select at least 2 shots' : undefined}
                                    className="rounded-md bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                                    data-testid="merge-shots-button"
                                >
                                    Merge {selected.length >= 2 ? selected.length : ''} shots…
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { handleDeleteShots(selected); }}
                                    disabled={busy}
                                    title={busy ? 'Wait until the selected shots finish rendering' : 'Delete the selected shots (asks first; one Ctrl+Z brings them all back)'}
                                    className="inline-flex items-center gap-1 rounded-md bg-red-700 px-2.5 py-1 font-semibold text-white hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-50"
                                    data-testid="delete-shots-button"
                                >
                                    <TrashIcon className="w-3.5 h-3.5" /> Delete {selected.length} shot{selected.length === 1 ? '' : 's'}…
                                </button>
                                <button type="button" onClick={() => setMergeSelection([])} className="rounded-md bg-gray-700 px-2.5 py-1 font-semibold text-gray-100 hover:bg-gray-600">Clear</button>
                            </>
                        )}
                    </div>
                );
            })()}
            {mergeDialogOpen && (() => {
                const selected = screenOrder(shotPrompts.filter((entry) => mergeSelection.includes(entry.shot)));
                const plan = planShotMerge(shotPrompts, mergeSelection);
                if (!plan) return null;
                const sceneLabel = (sceneNumber: number | null) => {
                    if (sceneNumber === null) return 'No scene';
                    const rawSlug = projectScenes.find((entry) => entry.sceneNumber === sceneNumber)?.slugline;
                    // Projects without a script call their scenes "Scene N": do not repeat it.
                    const slug = rawSlug && rawSlug.trim().toLowerCase() !== `scene ${sceneNumber}` ? rawSlug : undefined;
                    return `Scene ${sceneNumber}${slug ? ` · ${slug.length > 40 ? `${slug.slice(0, 40)}…` : slug}` : ''}`;
                };
                return (
                    <MergeShotsDialog
                        shots={selected.map((entry) => ({
                            shot: entry.shot,
                            label: formatShotLabel(entry),
                            description: entry.description || entry.prompt,
                            frames: entry.imageVersions?.length || (entry.imageUrl ? 1 : 0),
                            takes: entry.videoVersions?.length || (entry.videoUrl ? 1 : 0),
                            sceneNumber: Number.isFinite(entry.sceneNumber) ? Number(entry.sceneNumber) : null,
                        }))}
                        scenes={plan.scenes.map((sceneNumber) => ({ sceneNumber, label: sceneLabel(sceneNumber) }))}
                        onConfirm={handleConfirmMerge}
                        onCancel={() => setMergeDialogOpen(false)}
                    />
                );
            })()}

            {shotPrompts.length > 0 ? (
                storyboardVisibleShots.length > 0 ? (
                        <>
                        <div className="shot-filter" role="group" aria-label="Show shots">
                            {SHOT_FILTERS.map(([id, label]) => (
                                <button key={id} type="button" aria-pressed={shotFilter === id} className={`shot-filter__chip ${shotFilter === id ? 'shot-filter__chip--active' : ''}`} onClick={() => { setShotFilter(id); if (focusedStoryboardShot && !shotMatches(focusedStoryboardShot, id, unitsByScene.get(Number(focusedStoryboardShot.sceneNumber)))) setShotSheetOpen(false); setMergeSelection([]); mergeAnchorRef.current = null; }} data-testid={`shot-filter-${id}`}>{label}<small>{shotFilterCounts[id]}</small></button>
                            ))}
                        </div>
                        {storyboardGridShots.length === 0 && <p className="py-10 text-center text-sm text-gray-500">{shotFilter === 'no-script' ? 'Every shot here shows a line of the script.' : shotFilter === 'no-video' ? 'Every shot here has a video.' : 'Every shot here has an image.'}</p>}
                        {(effectiveSceneNumber === null && projectScenes.length > 1 ? groupByScene(storyboardGridShots) : storyboardGridShots.length ? [{ sceneNumber: effectiveSceneNumber, shots: storyboardGridShots }] : []).map((group) => (
                        <section key={group.sceneNumber ?? 'none'} data-testid="shot-group" data-scene={group.sceneNumber ?? 'none'}>
                        {effectiveSceneNumber === null && projectScenes.length > 1 && (
                            <h3 className="shot-group__title">
                                {group.sceneNumber === null ? <span>Without a scene</span> : <button type="button" onClick={() => selectScene(group.sceneNumber)} title={`Open scene ${group.sceneNumber}`}>Scene {group.sceneNumber} · {projectScenes.find((scene) => scene.sceneNumber === group.sceneNumber)?.slugline}</button>}
                                <small>{group.shots.length} shot{group.shots.length === 1 ? '' : 's'}</small>
                            </h3>
                        )}
                        <div className={`shot-page__grid ${isPortraitAspect(referenceAspectRatio) ? "shot-page__grid--portrait" : ""}`}>
                            {group.shots.map((shot) => (
                                <ShotTile key={shot.shot} {...storyboardTileProps(shot)} />
                            ))}
                        </div>
                        </section>
                        ))}
                        </>
                ) : (
                    <div className="flex flex-col items-center justify-center py-24 text-gray-600">
                        <GridIcon className="w-24 h-24 mb-4 opacity-20" />
                        <p className="text-lg">
                            {storyboardSceneHasNoLinkedShots
                                ? 'This scene has no shots yet.'
                                : 'No shots match this filter.'}
                        </p>
                        <p className="text-sm">
                            {storyboardSceneHasNoLinkedShots
                                ? 'Pick a line of the script to make a shot of it, or generate the shot list of this scene.'
                                : 'Switch persona or scene filter to widen the board.'}
                        </p>
                    </div>
                )
            ) : (
                <div className="flex flex-col items-center justify-center py-24 text-gray-600">
                    <FilmIcon className="w-24 h-24 mb-4 opacity-20" />
                    <p className="text-lg">No storyboard shots available.</p>
                    <p className="text-sm">Generate them from the script, or pick a scene and make them from its lines.</p>
                </div>
            )}
            {shotPrompts.length > 0 && (
                <div className="bg-gray-800/70 border border-gray-700 rounded-xl p-4">
                    <div className="flex flex-col gap-4">
                        <div className="flex flex-wrap gap-3 items-start">
                            <div className="flex items-center gap-2">
                                <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Insert</span>
                                <select
                                    value={effectiveExtraShotPosition}
                                    onChange={(e) => setExtraShotPosition(e.target.value)}
                                    data-testid="extra-shot-position"
                                    title="Where the new shot goes"
                                    className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                                >
                                    {extraShotPositionGroups.length === 1
                                        ? extraShotPositionGroups[0].options.map((option) => (
                                            <option key={option.value} value={option.value}>{option.label}</option>
                                        ))
                                        : extraShotPositionGroups.map((group) => (
                                            <optgroup key={group.label} label={group.label}>
                                                {group.options.map((option) => (
                                                    <option key={option.value} value={option.value}>{option.label}</option>
                                                ))}
                                            </optgroup>
                                        ))}
                                </select>
                            </div>
                            <textarea
                                value={extraShotIdea}
                                onChange={(e) => setExtraShotIdea(e.target.value)}
                                placeholder="Extra shot idea or type (e.g., 'insert close-up of the pendant under rain')"
                                className="min-w-0 flex-[1_1_16rem] min-h-[60px] bg-gray-900 border border-gray-700 rounded-lg p-2 text-sm text-gray-200"
                            />
                            <button
                                onClick={handleGenerateExtraShot}
                                disabled={isGeneratingExtraShot || !extraShotIdea.trim() || !effectiveExtraShotPosition}
                                title={!extraShotIdea.trim() ? 'Describe the extra shot first' : undefined}
                                data-testid="add-extra-shot"
                                className="bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-700 text-white font-bold py-2 px-4 rounded-lg text-sm"
                            >
                                {isGeneratingExtraShot ? 'Generating...' : 'Add Extra Shot'}
                            </button>
                        </div>
                        {extraShotSuggestions.length > 0 && (
                            <div className="flex flex-col gap-2">
                                <div className="flex flex-wrap items-center gap-3">
                                    <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Suggested references</span>
                                    <button
                                        onClick={() => addReferenceSuggestions(extraShotSuggestions)}
                                        className="text-xs font-semibold text-indigo-300 hover:text-indigo-200"
                                    >
                                        Add all
                                    </button>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    {extraShotSuggestions.map((ref) => (
                                        <button
                                            key={`${ref.type}-${ref.name}`}
                                            onClick={() => addReferenceSuggestions([ref])}
                                            className="text-xs font-semibold bg-gray-900 border border-gray-700 text-gray-200 px-3 py-1 rounded-full hover:border-indigo-500"
                                        >
                                            Add {ref.type}: {ref.name}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
            </div>
            {shotSheetOpen && storyboardVisibleShots.length > 0 && (
                        <aside className="shot-page__inspector">
                        <div className="shot-page__inspector-head">
                            <span>{focusedStoryboardShot ? `Shot ${formatShotLabel(focusedStoryboardShot)}` : 'Inspector'}</span>
                            <span className="pk-actions">
                                <button type="button" className="edit-icon-btn" aria-label="Previous shot" title="Previous shot" disabled={!shotBeside(-1)} onClick={() => { const shot = shotBeside(-1); if (shot) setStoryboardFocusShot(shot.shot); }}>‹</button>
                                <button type="button" className="edit-icon-btn" aria-label="Next shot" title="Next shot" disabled={!shotBeside(1)} onClick={() => { const shot = shotBeside(1); if (shot) setStoryboardFocusShot(shot.shot); }}>›</button>
                                {focusedStoryboardShot && (
                                    <button type="button" className="edit-icon-btn text-red-300 hover:text-red-200 disabled:opacity-40" aria-label={`Delete shot ${formatShotLabel(focusedStoryboardShot)}`}
                                        title={isShotBusyForReplace(focusedStoryboardShot) ? 'Wait until this shot finishes before deleting it' : `Delete shot ${formatShotLabel(focusedStoryboardShot)} (asks first; Ctrl+Z brings it back)`}
                                        data-testid="storyboard.delete-shot" disabled={isShotBusyForReplace(focusedStoryboardShot)} onClick={() => handleDeleteShot(focusedStoryboardShot)}>
                                        <TrashIcon className="w-3.5 h-3.5" />
                                    </button>
                                )}
                                <button type="button" className="edit-icon-btn" aria-label="Close the shot sheet" title="Close" data-testid="shot-sheet-close" onClick={() => setShotSheetOpen(false)}>✕</button>
                            </span>
                        </div>
                        {focusedStoryboardShot ? ((shot: ShotPrompt) => {
                            const cameraPreset = CAMERA_PRESETS.find(preset => preset.id === (shot.cameraPresetId || cameraPresetId));
                            const lensPreset = LENS_PRESETS.find(preset => preset.id === (shot.lensPresetId || lensPresetId));
                            const cameraLabel = cameraPreset?.label || 'Auto';
                            const lensLabel = lensPreset?.label || 'Auto';
                            const voiceMatches = getShotVoiceMatches(shot);
                            const voiceCharacter = resolveShotVoiceCharacter(shot);
                            const hasVoiceConflict = voiceMatches.length > 1 && !shot.voiceCharacterId;
                            const hasVoiceOverrideMismatch = !!shot.voiceCharacterId && voiceMatches.length > 0 && !voiceMatches.some(match => match.id === shot.voiceCharacterId);
                            const shotUploadId = `shot-upload-${shot.shot}`;
                            const poseSourceUploadId = `pose-source-upload-${shot.shot}`;
                            const poseMapUploadId = `pose-map-upload-${shot.shot}`;
                            const contextReferences = shot.contextReferences || [];
                            const geminiContextNote = (shot.analysisNotes || []).find((entry) => entry.startsWith('Gemini Context')) || null;
                            const continuityAutoRefineNote = shot.continuityRefinementSummary || (shot.analysisNotes || []).find((entry) => entry.startsWith('Continuity Auto-Refine')) || null;
                            const isAnglePanelOpen = activeAngleShotId === shot.shot;
                            const angleKeepEverything = shot.angleKeepEverything ?? true;
                            const downloadShotUrl = shot.imageUrl || shot.sketchUrl;
                            const previousShot = previousShotMap.get(shot.shot);
                            const continuitySuggestion = getContinuitySuggestion(shot, previousShot);
                            const versionList = buildShotVersionList(shot);
                            const hasCompare = versionList.length > 1;
                            const wardrobeCandidates = getWardrobeCandidatesForShot(shot);
                            const outfitLabels = getOutfitLabelsForShot(shot);
                            const quickCharacterRefs = references.filter(ref => ref.type === 'character');
                            const quickEnvironmentRefs = references.filter(ref => ref.type === 'environment');
                            const quickObjectRefs = references.filter(ref => ref.type === 'product' || ref.type === 'prop');

                            return (
                                <div key={shot.shot} className="bg-gray-800 rounded-xl overflow-hidden border border-gray-700 shadow-lg flex flex-col transition-all hover:border-indigo-500/30">
                                    <ShotScriptBlock shot={shot} units={unitsByScene.get(Number(shot.sceneNumber)) || []}
                                        onChange={(passages) => setShotPrompts((prev) => prev.map((entry) => (entry.shot === shot.shot
                                            ? withLinesAndCast(entry, passages)
                                            : entry)))}
                                        onLinesChanged={(passages) => { void rewriteShotFromScript(shot.shot, passages); }} />
                                    <div className={`relative bg-black group shot-frame ${isPortraitAspect(resolveShotEffectiveAspectRatio(shot)) ? 'shot-frame--portrait' : ''}`} style={{ aspectRatio: aspectRatioToCss(resolveShotEffectiveAspectRatio(shot)) }}>
                                        <input
                                            id={shotUploadId}
                                            type="file"
                                            accept="image/*"
                                            className="hidden"
                                            onChange={(e) => {
                                                const file = e.target.files?.[0];
                                                if (!file) return;
                                                const applyUpload = async () => {
                                                    const base64 = await fileToBase64(file);
                                                    const mime = file.type || 'image/png';
                                                    const dataUrl = `data:${mime};base64,${base64}`;
                                                    setShotPrompts(prev => prev.map(s => s.shot === shot.shot
                                                        ? { ...s, ...applyShotVersion(s, dataUrl, null) }
                                                        : s
                                                    ));
                                                };
                                                applyUpload();
                                                if (e.currentTarget) e.currentTarget.value = '';
                                            }}
                                        />
                                        {shot.isSketching ? (
                                            <div className="w-full h-full bg-gray-900 relative">
                                                <SketchCanvas
                                                    width={420}
                                                    height={236}
                                                    className="w-full h-full"
                                                    initialImage={shot.sketchUrl || shot.imageUrl}
                                                    onSave={(dataUrl) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, sketchUrl: dataUrl, isSketching: false } : s))}
                                                />
                                                <button
                                                    onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, isSketching: false } : s))}
                                                    className="absolute top-2 right-2 text-xs bg-gray-700 text-white px-2 py-1 rounded"
                                                >
                                                    Done
                                                </button>
                                            </div>
                                        ) : (
                                            <>
                                                {shot.imageUrl ? (
                                                    <img
                                                        src={shot.imageUrl}
                                                        className="w-full h-full object-contain"
                                                        onDoubleClick={() => setFullResView({ url: shot.imageUrl!, title: `Shot ${formatShotLabel(shot)}` })}
                                                    />
                                                ) : shot.sketchUrl ? (
                                                    <img
                                                        src={shot.sketchUrl}
                                                        className="w-full h-full object-contain bg-gray-900 opacity-80"
                                                        onDoubleClick={() => setFullResView({ url: shot.sketchUrl!, title: `Shot ${formatShotLabel(shot)} Sketch` })}
                                                    />
                                                ) : (
                                                    <div className="w-full h-full flex flex-col items-center justify-center text-gray-600 bg-gray-900">
                                                        <GridIcon className="w-12 h-12 opacity-20 mb-2" />
                                                        <p className="text-xs font-medium uppercase tracking-widest opacity-50">Shot {formatShotLabel(shot)}</p>
                                                    </div>
                                                )}

                                                {shot.isGenerating && (
                                                    <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center">
                                                        <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-indigo-400 mb-2"></div>
                                                        <span className="text-xs font-bold text-indigo-400">Creating...</span>
                                                    </div>
                                                )}

                                                <div className="absolute top-3 left-3 flex flex-col items-start gap-2">
                                                    <div className="bg-black/60 backdrop-blur-md text-white text-xs font-black px-2.5 py-1 rounded-md border border-white/10">
                                                        SHOT {formatShotLabel(shot)}
                                                    </div>
                                                    <div className="bg-black/60 backdrop-blur-md text-[10px] text-gray-200 px-2.5 py-1 rounded-md border border-white/10">
                                                        Director: {(directorPersonas.find((p) => p.id === (shot.directorPersonaOverride || directorPersona)) || directorPersonas[0]).label}
                                                    </div>
                                                    <button
                                                        onClick={() => setActiveAngleShotId(prev => prev === shot.shot ? null : shot.shot)}
                                                        disabled={shot.isGenerating}
                                                        className={`text-[10px] font-bold px-2.5 py-1 rounded-md border border-white/10 flex items-center gap-1 ${isAnglePanelOpen ? 'bg-indigo-600 text-white' : 'bg-black/60 text-gray-200 hover:text-white'} disabled:opacity-50 disabled:cursor-not-allowed`}
                                                        aria-expanded={isAnglePanelOpen}
                                                    >
                                                        <CameraIcon className="w-3 h-3" />
                                                        Angle
                                                    </button>
                                                    {hasCompare && (
                                                        <button
                                                            onClick={() => openShotCompare(shot)}
                                                            className="text-[10px] font-bold px-2.5 py-1 rounded-md border border-white/10 bg-black/60 text-gray-200 hover:text-white"
                                                        >
                                                            Compare
                                                        </button>
                                                    )}
                                                    {(shot.imageVersions?.length ?? 0) > 1 && (
                                                        <div className="flex items-center gap-1 bg-black/60 backdrop-blur-md rounded-md border border-white/10 p-0.5 pointer-events-auto">
                                                            <button
                                                                onClick={() => setShotPrompts(prev => prev.map(s => {
                                                                    if (s.shot !== shot.shot) return s;
                                                                    const versions = s.imageVersions || [];
                                                                    const idx = s.selectedVersionIndex ?? versions.length - 1;
                                                                    const newIdx = Math.max(0, idx - 1);
                                                                    return { ...s, selectedVersionIndex: newIdx, imageUrl: versions[newIdx] };
                                                                }))}
                                                                disabled={(shot.selectedVersionIndex ?? (shot.imageVersions!.length - 1)) === 0}
                                                                className="p-1 hover:text-white text-gray-400 disabled:opacity-30"
                                                            >
                                                                <ChevronLeftIcon className="w-3 h-3" />
                                                            </button>
                                                            <span className="text-[9px] font-bold text-gray-300 min-w-[20px] text-center">
                                                                v{(shot.selectedVersionIndex ?? (shot.imageVersions!.length - 1)) + 1}
                                                            </span>
                                                            <button
                                                                onClick={() => setShotPrompts(prev => prev.map(s => {
                                                                    if (s.shot !== shot.shot) return s;
                                                                    const versions = s.imageVersions || [];
                                                                    const idx = s.selectedVersionIndex ?? versions.length - 1;
                                                                    const newIdx = Math.min(versions.length - 1, idx + 1);
                                                                    return { ...s, selectedVersionIndex: newIdx, imageUrl: versions[newIdx] };
                                                                }))}
                                                                disabled={(shot.selectedVersionIndex ?? (shot.imageVersions!.length - 1)) === shot.imageVersions!.length - 1}
                                                                className="p-1 hover:text-white text-gray-400 disabled:opacity-30"
                                                            >
                                                                <ChevronRightIcon className="w-3 h-3" />
                                                            </button>
                                                        </div>
                                                    )}
                                                    {shot.generatedBy && (
                                                        <div className="bg-black/60 backdrop-blur-md text-[9px] text-gray-200 px-2 py-1 rounded-md border border-white/10">
                                                            {shot.generatedBy}
                                                        </div>
                                                    )}
                                                </div>
                                                {shot.sketchUrl && (
                                                    <div className="absolute top-3 right-3 bg-blue-900/80 backdrop-blur-md text-blue-200 text-[10px] font-bold px-2 py-1 rounded border border-blue-500/30 flex items-center gap-1">
                                                        <BrushIcon className="w-3 h-3" /> SKETCH REF
                                                    </div>
                                                )}
                                                {shot.openPoseReferenceUrl && (
                                                    <div className="absolute top-12 right-3 bg-emerald-900/80 backdrop-blur-md text-emerald-200 text-[10px] font-bold px-2 py-1 rounded border border-emerald-500/30">
                                                        POSE MAP
                                                    </div>
                                                )}
                                                {shot.endFrameUrl && (
                                                    <button
                                                        onClick={() => setFullResView({ url: shot.endFrameUrl!, title: `Shot ${formatShotLabel(shot)} End Frame` })}
                                                        className="absolute bottom-3 right-3 flex items-center gap-2 rounded-md border border-white/10 bg-black/60 px-2 py-1 text-[9px] text-white"
                                                    >
                                                        <img src={shot.endFrameUrl} className="h-8 w-12 rounded object-cover" alt={`Shot ${formatShotLabel(shot)} end frame`} />
                                                        <span className="uppercase tracking-[0.18em]">End Frame</span>
                                                    </button>
                                                )}

                                                {shot.aiFeedback && (
                                                    <div className="absolute bottom-0 left-0 right-0 bg-yellow-900/90 text-yellow-100 text-xs p-2 border-t border-yellow-500/50">
                                                        <span className="font-bold mr-1">💡 Suggestion:</span> {shot.aiFeedback}
                                                    </div>
                                                )}
                                                {isAnglePanelOpen && !shot.isGenerating && (
                                                    <div className="absolute inset-x-3 bottom-3 z-30 bg-gray-900/95 border border-gray-700 rounded-lg p-3 shadow-xl backdrop-blur">
                                                        <div className="flex items-center justify-between mb-2">
                                                            <span className="text-[10px] uppercase tracking-widest text-gray-400">Angle Edit (FAL)</span>
                                                            <div className="flex items-center gap-2">
                                                                <button
                                                                    onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, cameraYaw: 0, cameraPitch: 0 } : s))}
                                                                    className="text-[10px] text-gray-400 hover:text-gray-200"
                                                                >
                                                                    Reset
                                                                </button>
                                                                <button
                                                                    onClick={() => setActiveAngleShotId(null)}
                                                                    className="text-[10px] text-gray-400 hover:text-gray-200"
                                                                >
                                                                    Close
                                                                </button>
                                                            </div>
                                                        </div>
                                                        <div className="flex flex-wrap gap-2 mb-2">
                                                            {STORYBOARD_ANGLE_PRESETS.map(preset => (
                                                                <button
                                                                    key={preset.id}
                                                                    type="button"
                                                                    onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, cameraYaw: preset.yaw, cameraPitch: preset.pitch } : s))}
                                                                    className="px-2 py-1 rounded bg-gray-800 text-[10px] text-gray-200 hover:bg-gray-700"
                                                                >
                                                                    {preset.label}
                                                                </button>
                                                            ))}
                                                        </div>
                                                        <CameraAngleControl
                                                            yaw={shot.cameraYaw}
                                                            pitch={shot.cameraPitch}
                                                            onChange={(next) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, ...next } : s))}
                                                        />
                                                        <div className="text-[10px] text-gray-500">
                                                            {formatCameraAngleHintFromAngles(shot.cameraYaw ?? 0, shot.cameraPitch ?? 0)}
                                                        </div>
                                                        <label className="mt-2 flex items-center gap-2 text-[10px] text-gray-300">
                                                            <input
                                                                type="checkbox"
                                                                checked={angleKeepEverything}
                                                                onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, angleKeepEverything: e.target.checked } : s))}
                                                                className="h-3 w-3 rounded border-gray-600 bg-gray-800"
                                                            />
                                                            Angle only, keep everything
                                                        </label>
                                                        <button
                                                            onClick={() => handleRegenerateShotAngle(shot.shot)}
                                                            disabled={!shot.imageUrl || shot.isAngleGenerating}
                                                            className="mt-2 w-full bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-700 text-white font-bold py-2 rounded-lg text-xs"
                                                        >
                                                            {shot.isAngleGenerating ? 'Adjusting Angle...' : 'Regenerate with Angle (Replicate)'}
                                                        </button>
                                                        <div className="text-[10px] text-gray-500 mt-2">
                                                            Requires a Replicate API key and a base frame.
                                                        </div>
                                                    </div>
                                                )}
                                            </>
                                        )}
                                    </div>

                                    {!shot.isSketching && (
                                        <ShotFrameActions
                                            shotLabel={formatShotLabel(shot)}
                                            hasImage={Boolean(shot.imageUrl)}
                                            busy={shot.isGenerating}
                                            onGenerate={() => { void handleGenerateShotImage(shot.shot, { review: true }); }}
                                            onUpload={() => document.getElementById(shotUploadId)?.click()}
                                            onLibrary={() => openLibraryPicker({ kind: 'shot', shot: shot.shot })}
                                            icons={{
                                                generate: <MagicWandIcon className="w-3.5 h-3.5" />,
                                                upload: <UploadIcon className="w-3.5 h-3.5" />,
                                                library: <BoxIcon className="w-3.5 h-3.5" />,
                                            }}
                                            menuItems={[
                                                { id: 'sketch', label: shot.sketchUrl ? 'Edit sketch' : 'Sketch layout', icon: <BrushIcon className="w-3.5 h-3.5" />, onSelect: () => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, isSketching: true } : s)) },
                                                { id: 'full', label: 'Full view', disabled: !(shot.imageUrl || shot.sketchUrl), onSelect: () => setFullResView({ url: shot.imageUrl || shot.sketchUrl!, title: `Shot ${formatShotLabel(shot)}` }) },
                                                { id: 'download', label: 'Download', icon: <DownloadIcon className="w-3.5 h-3.5" />, href: downloadShotUrl || undefined, disabled: !downloadShotUrl },
                                                { id: 'inpaint', label: 'Inpaint shot', icon: <SparklesIcon className="w-3.5 h-3.5" />, disabled: !shot.imageUrl, hint: shot.imageUrl ? undefined : 'Needs a frame first', onSelect: () => setActiveInpaintShotId(shot.shot) },
                                                { id: 'relight', label: 'Relight', icon: <SparklesIcon className="w-3.5 h-3.5" />, disabled: !shot.imageUrl, hint: shot.imageUrl ? undefined : 'Needs a frame first', onSelect: () => openRelightForShot(shot.shot) },
                                                ...(() => {
                                                    const busyHint = isShotBusy(shot) ? 'Wait until this shot finishes rendering' : undefined;
                                                    const position = scenePosition(shotPrompts, shot.shot);
                                                    const currentScene = Number.isFinite(shot.sceneNumber) ? Number(shot.sceneNumber) : null;
                                                    const noScene = position ? undefined : 'Assign a scene first (Move to scene)';
                                                    return [
                                                        { id: 'earlier', label: 'Move earlier in scene', icon: <ChevronLeftIcon className="w-3.5 h-3.5" />, separatorBefore: true, disabled: isShotBusy(shot) || !position || position.index === 0, hint: busyHint || noScene, onSelect: () => handleMoveShotWithinScene(shot, -1) },
                                                        { id: 'later', label: 'Move later in scene', icon: <ChevronRightIcon className="w-3.5 h-3.5" />, disabled: isShotBusy(shot) || !position || position.index >= position.count - 1, hint: busyHint || noScene, onSelect: () => handleMoveShotWithinScene(shot, 1) },
                                                        {
                                                            id: 'move-scene',
                                                            label: 'Move to scene…',
                                                            icon: <ListIcon className="w-3.5 h-3.5" />,
                                                            disabled: isShotBusy(shot) || projectScenes.length === 0,
                                                            hint: busyHint,
                                                            submenu: {
                                                                title: 'Move to scene (goes last)',
                                                                items: projectScenes.map((scene) => ({
                                                                    id: `scene-${scene.sceneNumber}`,
                                                                    label: `${scene.sceneNumber}. ${scene.slugline ? (scene.slugline.length > 38 ? `${scene.slugline.slice(0, 38)}…` : scene.slugline) : `Scene ${scene.sceneNumber}`}${scene.sceneNumber === currentScene ? ' (current)' : ''}`,
                                                                    hint: scene.slugline || undefined,
                                                                    disabled: scene.sceneNumber === currentScene,
                                                                    onSelect: () => handleMoveShotToScene(shot, scene.sceneNumber),
                                                                })),
                                                            },
                                                        },
                                                        { id: 'delete', label: 'Delete shot', icon: <TrashIcon className="w-3.5 h-3.5" />, danger: true, separatorBefore: true, disabled: isShotBusy(shot), hint: busyHint, onSelect: () => handleDeleteShot(shot) },
                                                    ];
                                                })(),
                                            ]}
                                        />
                                    )}
                                    {/* What the shown image sent (#33). */}
                                    {!shot.isSketching && (
                                        <TakeSentDetails
                                            record={takeRecordFor(shot.imageRecords, shot.imageUrl)}
                                            currentPrompt={shot.prompt || ''}
                                            testId={`shot-image-sent-${shot.shot}`}
                                            onReuse={(text) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                ...s,
                                                prompt: text,
                                                continuityRefinedPrompt: undefined,
                                                continuityRefinementSummary: undefined,
                                                continuityRefinementPasses: undefined,
                                                continuityReview: undefined,
                                            } : s))}
                                        />
                                    )}

                                    <div className="p-4 flex-grow flex flex-col">
                                        <div className="flex justify-between items-start mb-2">
                                            <h4 className="font-bold text-white text-sm line-clamp-1">Action Description</h4>
                                            <button
                                                onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, isEditing: !s.isEditing } : s))}
                                                className={`p-1 rounded hover:bg-gray-700 ${shot.isEditing ? 'text-indigo-400' : 'text-gray-500'}`}
                                            >
                                                <EditIcon className="w-4 h-4" />
                                            </button>
                                        </div>
                                        <div className="mb-3">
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

                                        {shot.isEditing ? (
                                            <div className="space-y-2 animate-fadeIn">
                                                <textarea
                                                    value={shot.description}
                                                    onChange={e => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, description: e.target.value } : s))}
                                                    className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                                                    rows={2}
                                                />
                                                <textarea
                                                    value={shot.prompt}
                                                    onChange={e => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                        ...s,
                                                        prompt: e.target.value,
                                                        continuityRefinedPrompt: undefined,
                                                        continuityRefinementSummary: undefined,
                                                        continuityRefinementPasses: undefined,
                                                        continuityReview: undefined,
                                                    } : s))}
                                                    className="w-full bg-gray-900 text-indigo-200 text-xs p-2 rounded border border-gray-600 focus:border-indigo-500 font-mono"
                                                    rows={3}
                                                    placeholder="Image Prompt..."
                                                />
                                                <PromptPreview modelId={referenceImageModel} modelLabel={REFERENCE_MODEL_LABELS[referenceImageModel as keyof typeof REFERENCE_MODEL_LABELS] || referenceImageModel} prompt={previewStoryboardPrompt(shot)} kind="image" aspectRatio={referenceAspectRatio} hasReferences={Boolean(shot.imageUrl || (shot.contextReferences || []).length)} />
                                                <div className="grid grid-cols-2 gap-2">
                                                    <div>
                                                        <label className="text-[10px] uppercase tracking-wide text-gray-500 flex items-center gap-1">
                                                            <CameraIcon className="w-3 h-3 text-gray-500" />
                                                            Camera
                                                        </label>
                                                        <select
                                                            value={shot.cameraPresetId || cameraPresetId}
                                                            onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, cameraPresetId: e.target.value } : s))}
                                                            className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                                                        >
                                                            {CAMERA_PRESETS.map(preset => (
                                                                <option key={preset.id} value={preset.id}>{preset.label}</option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                    <div>
                                                        <label className="text-[10px] uppercase tracking-wide text-gray-500 flex items-center gap-1">
                                                            <ApertureIcon className="w-3 h-3 text-gray-500" />
                                                            Lens
                                                        </label>
                                                        <select
                                                            value={shot.lensPresetId || lensPresetId}
                                                            onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, lensPresetId: e.target.value } : s))}
                                                            className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                                                        >
                                                            {LENS_PRESETS.map(preset => (
                                                                <option key={preset.id} value={preset.id}>{preset.label}</option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                </div>
                                                <div className="pt-2 border-t border-gray-700/60 space-y-2">
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-[10px] uppercase tracking-wide text-gray-500">Angle Edit (FAL)</span>
                                                        <button
                                                            onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, cameraYaw: 0, cameraPitch: 0 } : s))}
                                                            className="text-[10px] text-gray-400 hover:text-gray-200"
                                                        >
                                                            Reset
                                                        </button>
                                                    </div>
                                                    <div className="flex flex-wrap gap-2">
                                                        {STORYBOARD_ANGLE_PRESETS.map(preset => (
                                                            <button
                                                                key={preset.id}
                                                                type="button"
                                                                onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, cameraYaw: preset.yaw, cameraPitch: preset.pitch } : s))}
                                                                className="px-2 py-1 rounded bg-gray-800 text-[10px] text-gray-200 hover:bg-gray-700"
                                                            >
                                                                {preset.label}
                                                            </button>
                                                        ))}
                                                    </div>
                                                    <CameraAngleControl
                                                        yaw={shot.cameraYaw}
                                                        pitch={shot.cameraPitch}
                                                        onChange={(next) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, ...next } : s))}
                                                    />
                                                    <div className="text-[10px] text-gray-500">
                                                        {formatCameraAngleHintFromAngles(shot.cameraYaw ?? 0, shot.cameraPitch ?? 0)}
                                                    </div>
                                                    <label className="flex items-center gap-2 text-[10px] text-gray-300">
                                                        <input
                                                            type="checkbox"
                                                            checked={angleKeepEverything}
                                                            onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, angleKeepEverything: e.target.checked } : s))}
                                                            className="h-3 w-3 rounded border-gray-600 bg-gray-800"
                                                        />
                                                        Angle only, keep everything
                                                    </label>
                                                    <button
                                                        onClick={() => handleRegenerateShotAngle(shot.shot)}
                                                        disabled={!shot.imageUrl || shot.isAngleGenerating}
                                                        className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-700 text-white font-bold py-2 rounded-lg text-xs"
                                                    >
                                                        {shot.isAngleGenerating ? 'Adjusting Angle...' : 'Regenerate with Angle (Replicate)'}
                                                    </button>
                                                    <div className="text-[10px] text-gray-500">
                                                        Requires a Replicate API key and a base frame.
                                                    </div>
                                                </div>
                                                <div className="pt-2 border-t border-gray-700/60">
                                                    <div className="flex items-center justify-between mb-2">
                                                        <span className="text-[10px] uppercase tracking-wide text-gray-500">Continuity Context</span>
                                                        <span className="text-[10px] text-gray-500">
                                                            {shot.usePreviousShotContext === true ? 'Forced On' : shot.usePreviousShotContext === false ? 'Forced Off' : 'Auto'}
                                                        </span>
                                                    </div>
                                                    <div className="flex gap-2">
                                                        <button
                                                            onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                                ...s,
                                                                usePreviousShotContext: undefined,
                                                                previousShotContextReason: undefined
                                                            } : s))}
                                                            className={`px-2 py-1 rounded text-[10px] font-bold ${shot.usePreviousShotContext === undefined ? 'bg-indigo-600 text-white' : 'bg-gray-700 text-gray-200 hover:bg-gray-600'}`}
                                                        >
                                                            Auto
                                                        </button>
                                                        <button
                                                            onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                                ...s,
                                                                usePreviousShotContext: true,
                                                                previousShotContextReason: 'Forced on by user'
                                                            } : s))}
                                                            className={`px-2 py-1 rounded text-[10px] font-bold ${shot.usePreviousShotContext === true ? 'bg-emerald-600 text-white' : 'bg-gray-700 text-gray-200 hover:bg-gray-600'}`}
                                                        >
                                                            Force On
                                                        </button>
                                                        <button
                                                            onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                                ...s,
                                                                usePreviousShotContext: false,
                                                                previousShotContextReason: 'Forced off by user'
                                                            } : s))}
                                                            className={`px-2 py-1 rounded text-[10px] font-bold ${shot.usePreviousShotContext === false ? 'bg-gray-600 text-white' : 'bg-gray-700 text-gray-200 hover:bg-gray-600'}`}
                                                        >
                                                            Force Off
                                                        </button>
                                                    </div>
                                                    {continuitySuggestion && (
                                                        <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-gray-400">
                                                            <span>
                                                                Smart Assist: {continuitySuggestion.shouldUse ? 'Suggest On' : 'Suggest Off'} — {continuitySuggestion.reason}
                                                            </span>
                                                            <button
                                                                type="button"
                                                                onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                                    ...s,
                                                                    usePreviousShotContext: continuitySuggestion.shouldUse,
                                                                    previousShotContextReason: continuitySuggestion.reason,
                                                                } : s))}
                                                                disabled={!continuitySuggestion.canApply || shot.usePreviousShotContext === continuitySuggestion.shouldUse}
                                                                className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold disabled:text-gray-600"
                                                            >
                                                                Apply
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>
                                                <div className="pt-2 border-t border-gray-700/60 space-y-2">
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-[10px] uppercase tracking-wide text-gray-500" data-testid="shot-voiceover-voice">Voiceover · {resolveShotVoiceoverVoice(shot) ? describeVoice(resolveShotVoiceoverVoice(shot)) : 'ElevenLabs default voice'}</span>
                                                        {shot.voiceoverUrl && (
                                                            <button
                                                                onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, voiceoverUrl: undefined } : s))}
                                                                className="text-[10px] text-red-300 hover:text-red-200 font-semibold"
                                                            >
                                                                Clear
                                                            </button>
                                                        )}
                                                    </div>
                                                    <textarea
                                                        value={shot.voiceoverText || ''}
                                                        onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, voiceoverText: e.target.value } : s))}
                                                        placeholder="Voiceover text for this shot..."
                                                        rows={3}
                                                        className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                                                    />
                                                    <div className="grid grid-cols-2 gap-2">
                                                        <div>
                                                            <label className="text-[10px] uppercase tracking-wide text-gray-500">Voice Character</label>
                                                            <select
                                                                value={shot.voiceCharacterId || 'auto'}
                                                                onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                                    ...s,
                                                                    voiceCharacterId: e.target.value === 'auto' ? undefined : e.target.value
                                                                } : s))}
                                                                className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                                                            >
                                                                <option value="auto">Auto (match shot)</option>
                                                                {references.filter(r => r.type === 'character').map(ref => (
                                                                    <option key={ref.id} value={ref.id}>{ref.name}</option>
                                                                ))}
                                                            </select>
                                                        </div>
                                                        <label className="flex items-center gap-2 text-[10px] uppercase tracking-wide text-gray-500">
                                                            <input
                                                                type="checkbox"
                                                                checked={shot.voiceChangerEnabled ?? true}
                                                                onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, voiceChangerEnabled: e.target.checked } : s))}
                                                            />
                                                            Voice Changer
                                                        </label>
                                                    </div>
                                                    {hasVoiceConflict && (
                                                        <p className="text-[10px] text-amber-300">Multiple cast matches: {voiceMatches.map(match => match.name).join(', ')}. Select a voice.</p>
                                                    )}
                                                    {hasVoiceOverrideMismatch && (
                                                        <p className="text-[10px] text-amber-300">Selected voice is not in this shot’s cast.</p>
                                                    )}
                                                    {!shot.voiceCharacterId && voiceMatches.length === 0 && (shot.voiceChangerEnabled ?? true) && (
                                                        <p className="text-[10px] text-gray-500">No cast match — using {storyBible.defaultVoice ? `the project voice (${describeVoice(storyBible.defaultVoice)})` : 'the ElevenLabs default voice'}.</p>
                                                    )}
                                                    <button
                                                        onClick={() => handleGenerateShotVoiceover(shot.shot)}
                                                        disabled={!shot.voiceoverText?.trim() || shot.voiceoverIsGenerating}
                                                        className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-700 text-white font-bold py-2 rounded-lg text-xs"
                                                    >
                                                        {shot.voiceoverIsGenerating ? 'Generating Voice...' : 'Generate Voiceover'}
                                                    </button>
                                                    {shot.voiceoverUrl && (
                                                        <audio controls src={shot.voiceoverUrl} className="w-full" />
                                                    )}
                                                </div>
                                                <div className="pt-2 border-t border-gray-700/60">
                                                    <div className="flex items-center justify-between mb-2">
                                                        <span className="text-[10px] uppercase tracking-wide text-gray-500">Context References</span>
                                                        <div className="flex items-center gap-3">
                                                            <button
                                                                type="button"
                                                                onClick={async () => {
                                                                    try {
                                                                        const result = await handleSuggestGeminiContextForShot(shot.shot);
                                                                        setError(null);
                                                                        if (result.addedCount > 0) {
                                                                            pushUiStatus(`Shot ${formatShotLabel(shot)}: added ${result.addedCount} Gemini context reference(s).`);
                                                                        } else {
                                                                            pushUiStatus(`Shot ${formatShotLabel(shot)}: Gemini Context refreshed existing anchors.`);
                                                                        }
                                                                    } catch (contextError) {
                                                                        const message = contextError instanceof Error ? contextError.message : 'Gemini Context failed.';
                                                                        setError(message);
                                                                    }
                                                                }}
                                                                disabled={geminiContextShotId === shot.shot || !isGeminiEmbedding2Configured()}
                                                                className="text-[10px] text-cyan-300 hover:text-cyan-200 font-semibold disabled:text-gray-600"
                                                            >
                                                                {geminiContextShotId === shot.shot ? 'Matching...' : 'Gemini Context'}
                                                            </button>
                                                            <button
                                                                onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                                    ...s,
                                                                    contextReferences: [
                                                                        ...(s.contextReferences || []),
                                                                        { id: `ctx-${Date.now()}`, name: '', purpose: '', tag: 'other', imageUrl: undefined }
                                                                    ]
                                                                } : s))}
                                                                className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                                                            >
                                                                + Add
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setContextRefPicker((current) => (current === shot.shot ? null : shot.shot))}
                                                                className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                                                                data-testid={`storyboard.shot-${shot.shot}.context-refs.library`}
                                                            >
                                                                + From library
                                                            </button>
                                                        </div>
                                                    </div>
                                                    {geminiContextNote && (
                                                        <div className="mb-2 rounded-md border border-cyan-500/20 bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-100">
                                                            {geminiContextNote}
                                                        </div>
                                                    )}
                                                    {continuityAutoRefineNote && (
                                                        <div className="mb-2 rounded-md border border-fuchsia-500/20 bg-fuchsia-500/10 px-2 py-1 text-[10px] text-fuchsia-100">
                                                            {continuityAutoRefineNote}
                                                        </div>
                                                    )}
                                                    <div className="mb-2 grid grid-cols-1 gap-2">
                                                        <select
                                                            value=""
                                                            onChange={(e) => {
                                                                const id = e.target.value;
                                                                if (id) handleAddConceptReferenceToShot(shot.shot, id);
                                                                e.currentTarget.value = '';
                                                            }}
                                                            className="w-full bg-gray-900 text-white text-[10px] p-1.5 rounded border border-gray-700 focus:border-indigo-500"
                                                        >
                                                            <option value="">+ Character</option>
                                                            {quickCharacterRefs.map(ref => (
                                                                <option key={ref.id} value={ref.id}>{ref.name}</option>
                                                            ))}
                                                        </select>
                                                        <select
                                                            value=""
                                                            onChange={(e) => {
                                                                const id = e.target.value;
                                                                if (id) {
                                                                    handleAddConceptReferenceToShot(shot.shot, id);
                                                                }
                                                                e.currentTarget.value = '';
                                                            }}
                                                            className="w-full bg-gray-900 text-white text-[10px] p-1.5 rounded border border-gray-700 focus:border-teal-500"
                                                        >
                                                            <option value="">+ Environment</option>
                                                            {quickEnvironmentRefs.map(ref => (
                                                                <option key={ref.id} value={ref.id}>
                                                                    {ref.name}
                                                                </option>
                                                            ))}
                                                        </select>
                                                        <select
                                                            value=""
                                                            onChange={(e) => {
                                                                const id = e.target.value;
                                                                if (id) handleAddConceptReferenceToShot(shot.shot, id);
                                                                e.currentTarget.value = '';
                                                            }}
                                                            className="w-full bg-gray-900 text-white text-[10px] p-1.5 rounded border border-gray-700 focus:border-amber-500"
                                                        >
                                                            <option value="">+ Prop / Product</option>
                                                            {quickObjectRefs.map(ref => (
                                                                <option key={ref.id} value={ref.id}>{ref.name}</option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                    {contextRefPicker === shot.shot && (
                                                        <div className="mb-2">
                                                            <LibraryImagePicker
                                                                images={filmingLibraryImages}
                                                                emptyText="No images in Concept, the storyboard or the media library yet."
                                                                testId={`storyboard.shot-${shot.shot}.context-refs.library-picker`}
                                                                title={`Add context references · Shot ${formatShotLabel(shot)}`}
                                                                multi
                                                                selectedUrls={contextReferences.map((ctx) => ctx.imageUrl).filter((url): url is string => Boolean(url))}
                                                                onClose={() => setContextRefPicker(null)}
                                                                onPick={(image) => {
                                                                    const id = `ctx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
                                                                    setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? appendPickedImageToShotContext(s, image, references, id) : s));
                                                                }}
                                                            />
                                                        </div>
                                                    )}
                                                    <div className="space-y-2">
                                                        {contextReferences.map((ref, index) => {
                                                            const refUploadId = `ctx-upload-${shot.shot}-${ref.id}`;
                                                            return (
                                                                <div key={ref.id} className="flex gap-2 bg-gray-900/60 border border-gray-700 rounded-lg p-2">
                                                                    <input
                                                                        id={refUploadId}
                                                                        type="file"
                                                                        accept="image/*"
                                                                        className="hidden"
                                                                        onChange={(e) => {
                                                                            const file = e.target.files?.[0];
                                                                            if (!file) return;
                                                                            // Raster images only (no SVG or untyped files) for a reference sent to models (#66).
                                                                            if (!/^image\/(png|jpe?g|webp|gif|avif)$/i.test(file.type)) {
                                                                                setError('Use a PNG, JPEG, WebP, GIF or AVIF image.');
                                                                                if (e.currentTarget) e.currentTarget.value = '';
                                                                                return;
                                                                            }
                                                                            const attachFile = async () => {
                                                                                const base64 = await fileToBase64(file);
                                                                                const dataUrl = `data:${file.type};base64,${base64}`;
                                                                                setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                                                    ...s,
                                                                                    contextReferences: (s.contextReferences || []).map(ctx => ctx.id === ref.id ? { ...ctx, imageUrl: dataUrl, userImage: true } : ctx)
                                                                                } : s));
                                                                            };
                                                                            attachFile();
                                                                            if (e.currentTarget) e.currentTarget.value = '';
                                                                        }}
                                                                    />
                                                                    <div className="w-16 h-16 bg-gray-800 rounded-md overflow-hidden flex items-center justify-center text-gray-500 text-[10px]">
                                                                        {ref.imageUrl ? (
                                                                            <img src={ref.imageUrl} className="w-full h-full object-cover" alt={ref.name || `Context ${index + 1}`} />
                                                                        ) : (
                                                                            <span>No Image</span>
                                                                        )}
                                                                    </div>
                                                                    <div className="flex-1 space-y-1">
                                                                        <input
                                                                            value={ref.name}
                                                                            onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                                                ...s,
                                                                                contextReferences: (s.contextReferences || []).map(ctx => ctx.id === ref.id ? { ...ctx, name: e.target.value } : ctx)
                                                                            } : s))}
                                                                            placeholder="Name (e.g., Wardrobe)"
                                                                            className="w-full bg-gray-800 text-white text-xs p-1.5 rounded border border-gray-600 focus:border-indigo-500"
                                                                        />
                                                                        <input
                                                                            value={ref.purpose}
                                                                            onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                                                ...s,
                                                                                contextReferences: (s.contextReferences || []).map(ctx => ctx.id === ref.id ? { ...ctx, purpose: e.target.value } : ctx)
                                                                            } : s))}
                                                                            placeholder="Purpose (e.g., match lighting)"
                                                                            className="w-full bg-gray-800 text-white text-xs p-1.5 rounded border border-gray-600 focus:border-indigo-500"
                                                                        />
                                                                        <select
                                                                            value={ref.tag || 'other'}
                                                                            onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                                                ...s,
                                                                                contextReferences: (s.contextReferences || []).map(ctx => ctx.id === ref.id ? { ...ctx, tag: e.target.value as any } : ctx)
                                                                            } : s))}
                                                                            className="w-full bg-gray-800 text-white text-xs p-1.5 rounded border border-gray-600 focus:border-indigo-500"
                                                                        >
                                                                            {CONTEXT_TAG_OPTIONS.map(option => (
                                                                                <option key={option.value} value={option.value}>{option.label}</option>
                                                                            ))}
                                                                        </select>
                                                                        <div className="flex flex-wrap gap-2">
                                                                            <button
                                                                                onClick={() => document.getElementById(refUploadId)?.click()}
                                                                                className="text-[10px] px-2 py-1 rounded bg-gray-700 text-white hover:bg-gray-600"
                                                                            >
                                                                                Upload
                                                                            </button>
                                                                            {ref.imageUrl && (
                                                                                <button
                                                                                    onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                                                        ...s,
                                                                                        contextReferences: (s.contextReferences || []).map(ctx => ctx.id === ref.id ? { ...ctx, imageUrl: undefined, userImage: undefined } : ctx)
                                                                                    } : s))}
                                                                                    className="text-[10px] px-2 py-1 rounded bg-gray-700 text-white hover:bg-gray-600"
                                                                                >
                                                                                    Clear
                                                                                </button>
                                                                            )}
                                                                            <button
                                                                                onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? removeShotContextReference(s, ref.id, references) : s))}
                                                                                className="text-[10px] px-2 py-1 rounded bg-red-900/60 text-red-200 hover:bg-red-700"
                                                                            >
                                                                                Remove
                                                                            </button>
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                                <div className="pt-2 border-t border-gray-700/60 space-y-2">
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-[10px] uppercase tracking-wide text-gray-500">OpenPose Composition</span>
                                                        {shot.openPoseReferenceUrl && (
                                                            <button
                                                                onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, openPoseReferenceUrl: undefined } : s))}
                                                                className="text-[10px] text-gray-400 hover:text-gray-200"
                                                            >
                                                                Clear Pose
                                                            </button>
                                                        )}
                                                    </div>
                                                    <p className="text-[10px] text-gray-500">Lock character position with a pose map. Upload a frame or pick a preset.</p>
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                        <div className="bg-gray-900/60 border border-gray-700 rounded-lg p-2 space-y-2">
                                                            <div className="flex items-center justify-between">
                                                                <span className="text-[10px] uppercase tracking-wide text-gray-500">Pose Source</span>
                                                                <div className="flex items-center gap-2">
                                                                    <input
                                                                        id={poseSourceUploadId}
                                                                        type="file"
                                                                        accept="image/*"
                                                                        className="hidden"
                                                                        onChange={(e) => {
                                                                            const file = e.target.files?.[0];
                                                                            if (!file) return;
                                                                            const url = URL.createObjectURL(file);
                                                                            setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                                                ...s,
                                                                                openPoseSourceUrl: url,
                                                                                openPoseReferenceUrl: undefined,
                                                                                openPoseIsGenerating: false
                                                                            } : s));
                                                                            if (e.currentTarget) e.currentTarget.value = '';
                                                                        }}
                                                                    />
                                                                    <button
                                                                        onClick={() => document.getElementById(poseSourceUploadId)?.click()}
                                                                        className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                                                                    >
                                                                        {shot.openPoseSourceUrl ? 'Replace' : 'Upload'}
                                                                    </button>
                                                                    {shot.openPoseSourceUrl && (
                                                                        <button
                                                                            onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                                                ...s,
                                                                                openPoseSourceUrl: undefined
                                                                            } : s))}
                                                                            className="text-[10px] text-gray-400 hover:text-gray-200"
                                                                        >
                                                                            Clear
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            </div>
                                                            {shot.openPoseSourceUrl ? (
                                                                <img src={shot.openPoseSourceUrl} className="w-full h-24 object-cover rounded border border-gray-700" alt={`Shot ${shot.shot} pose source`} />
                                                            ) : (
                                                                <div className="w-full h-24 rounded border border-dashed border-gray-700 flex items-center justify-center text-[10px] text-gray-500">
                                                                    Upload a pose source image
                                                                </div>
                                                            )}
                                                            <button
                                                                onClick={() => handleGenerateOpenPose(shot.shot)}
                                                                disabled={!shot.openPoseSourceUrl || shot.openPoseIsGenerating}
                                                                className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-700 text-white text-[10px] font-bold py-1.5 rounded"
                                                            >
                                                                {shot.openPoseIsGenerating ? 'Generating OpenPose...' : 'Generate OpenPose'}
                                                            </button>
                                                        </div>
                                                        <div className="bg-gray-900/60 border border-gray-700 rounded-lg p-2 space-y-2">
                                                            <div className="flex items-center justify-between">
                                                                <span className="text-[10px] uppercase tracking-wide text-gray-500">Pose Map (OpenPose)</span>
                                                                <div className="flex items-center gap-2">
                                                                    <input
                                                                        id={poseMapUploadId}
                                                                        type="file"
                                                                        accept="image/*"
                                                                        className="hidden"
                                                                        onChange={(e) => {
                                                                            const file = e.target.files?.[0];
                                                                            if (!file) return;
                                                                            const url = URL.createObjectURL(file);
                                                                            setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                                                ...s,
                                                                                openPoseReferenceUrl: url,
                                                                                openPoseIsGenerating: false
                                                                            } : s));
                                                                            if (e.currentTarget) e.currentTarget.value = '';
                                                                        }}
                                                                    />
                                                                    <button
                                                                        onClick={() => document.getElementById(poseMapUploadId)?.click()}
                                                                        className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                                                                    >
                                                                        {shot.openPoseReferenceUrl ? 'Replace' : 'Upload'}
                                                                    </button>
                                                                    {shot.openPoseReferenceUrl && (
                                                                        <button
                                                                            onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                                                ...s,
                                                                                openPoseReferenceUrl: undefined
                                                                            } : s))}
                                                                            className="text-[10px] text-gray-400 hover:text-gray-200"
                                                                        >
                                                                            Clear
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            </div>
                                                            {shot.openPoseReferenceUrl ? (
                                                                <img src={shot.openPoseReferenceUrl} className="w-full h-24 object-cover rounded border border-gray-700" alt={`Shot ${shot.shot} pose map`} />
                                                            ) : (
                                                                <div className="w-full h-24 rounded border border-dashed border-gray-700 flex items-center justify-center text-[10px] text-gray-500">
                                                                    Upload a pose map or pick a preset
                                                                </div>
                                                            )}
                                                            {shot.openPoseReferenceUrl && (
                                                                <button
                                                                    onClick={() => setFullResView({ url: shot.openPoseReferenceUrl!, title: `Shot ${shot.shot} Pose Map` })}
                                                                    className="text-[10px] text-gray-400 hover:text-gray-200"
                                                                >
                                                                    View Full
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div className="flex flex-wrap gap-2">
                                                        {POSE_PRESETS.map(preset => (
                                                            <button
                                                                key={preset.id}
                                                                onClick={() => {
                                                                    const url = renderPosePreset(preset);
                                                                    if (!url) return;
                                                                    setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                                        ...s,
                                                                        openPoseReferenceUrl: url,
                                                                        openPoseIsGenerating: false
                                                                    } : s));
                                                                }}
                                                                className="text-[10px] px-2 py-1 rounded bg-gray-700 text-white hover:bg-gray-600"
                                                            >
                                                                {preset.label}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="space-y-2">
                                                <p className="text-gray-300 text-sm leading-snug line-clamp-3">{shot.description}</p>
                                                <div className="mt-auto pt-3 border-t border-gray-700/50">
                                                    <p className="text-gray-500 text--[10px] uppercase tracking-wider font-bold mb-1">Prompt</p>
                                                    <p className="text-indigo-300/70 text-xs font-mono line-clamp-2">{shot.prompt}</p>
                                                </div>
                                                <div className="text-[10px] text-gray-500 uppercase tracking-wider font-bold">
                                                    Camera: <span className="text-gray-300 font-semibold">{cameraLabel}</span> · Lens: <span className="text-gray-300 font-semibold">{lensLabel}</span>
                                                </div>
                                                {shot.usePreviousShotContext && (
                                                    <div className="text-[10px] text-emerald-300 uppercase tracking-wider font-bold" title={shot.previousShotContextReason || ''}>
                                                        Continuity: Using previous shot
                                                    </div>
                                                )}
                                                {geminiContextNote && (
                                                    <div className="text-[10px] text-cyan-300 uppercase tracking-wider font-bold" title={geminiContextNote}>
                                                        Context: Gemini matched refs
                                                    </div>
                                                )}
                                                {shot.voiceoverUrl && (
                                                    <div className="text-[10px] text-amber-300 uppercase tracking-wider font-bold">
                                                        Voice: {voiceCharacter?.name || 'ElevenLabs'}
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {(() => {
                                            const alignedPreview = alignShotToConcept(shot, references);
                                            const previewRefs = resolveShotReferenceImages(shot, alignedPreview, resolveOutfitSelectionsForShot(shot, alignedPreview).selections);
                                            if (previewRefs.length === 0) return null;
                                            return (
                                                <div className="mt-3 flex items-center gap-1.5 flex-wrap" title="Concept references sent with this shot, most important first">
                                                    <span className="text-[10px] uppercase tracking-wider text-gray-500 mr-0.5">Refs</span>
                                                    {previewRefs.map((item, index) => (
                                                        <img
                                                            key={item.url}
                                                            src={item.url}
                                                            alt={item.label}
                                                            title={`${index + 1}. ${item.label}`}
                                                            className="w-8 h-8 rounded object-cover border border-gray-700"
                                                            loading="lazy"
                                                        />
                                                    ))}
                                                </div>
                                            );
                                        })()}
                                        <div className="mt-3 pt-2 flex flex-wrap gap-1">
                                            {shot.characters.map((char, i) => (
                                                <span key={i} className="text-[10px] px-1.5 py-0.5 bg-purple-500/10 text-purple-300 rounded border border-purple-500/20">{char}</span>
                                            ))}
                                            {shot.environment && (
                                                <span className="text-[10px] px-1.5 py-0.5 bg-teal-500/10 text-teal-300 rounded border border-teal-500/20">{shot.environment}</span>
                                            )}
                                            {shot.products && shot.products.map((prod, i) => (
                                                <span key={i} className="text-[10px] px-1.5 py-0.5 bg-pink-500/10 text-pink-300 rounded border border-pink-500/20">{prod}</span>
                                            ))}
                                        </div>
                                        {wardrobeCandidates.length > 0 && (
                                            <div className="mt-2 p-2 bg-gray-900/60 border border-gray-700 rounded space-y-2">
                                                <div className="text-[10px] text-amber-300 uppercase tracking-wider font-bold">
                                                    Wardrobe Override (Optional)
                                                </div>
                                                <div className="space-y-1.5">
                                                    {wardrobeCandidates.map(({ character, outfits, selectedOutfitId, autoOutfitId, autoReason }) => {
                                                        const effectiveAuto = autoOutfitId ? outfits.find((item) => item.id === autoOutfitId) : null;
                                                        return (
                                                            <div key={`${shot.shot}-wardrobe-${character.id}`} className="space-y-1">
                                                                <div className="flex items-center gap-2">
                                                                    <span className="text-[10px] text-gray-300 min-w-[72px]">{character.name}</span>
                                                                    <select
                                                                        value={selectedOutfitId || '__auto__'}
                                                                        onChange={(event) => {
                                                                            const value = event.target.value;
                                                                            updateShotWardrobeSelection(
                                                                                shot.shot,
                                                                                character.id,
                                                                                value === '__auto__' ? undefined : value
                                                                            );
                                                                        }}
                                                                        className="flex-1 bg-gray-800 text-white text-[10px] p-1.5 rounded border border-gray-600 focus:border-amber-500"
                                                                    >
                                                                        <option value="__auto__">
                                                                            {effectiveAuto ? `Auto (${effectiveAuto.name})` : 'Auto'}
                                                                        </option>
                                                                        {outfits.map((outfit) => (
                                                                            <option key={`${shot.shot}-${character.id}-${outfit.id}`} value={outfit.id}>
                                                                                {outfit.name}
                                                                            </option>
                                                                        ))}
                                                                    </select>
                                                                </div>
                                                                {!selectedOutfitId && autoReason && (
                                                                    <div className="pl-[80px] text-[9px] text-amber-200/90">
                                                                        {autoReason}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}
                                        {outfitLabels.length > 0 && (
                                            <div className="mt-2 text-[10px] text-amber-300 uppercase tracking-wider font-bold">
                                                Wardrobe: <span className="text-gray-200 font-semibold normal-case tracking-normal">{outfitLabels.join(' · ')}</span>
                                            </div>
                                        )}

                                        {/* Cinematography Score Badge */}
                                        {shot.cinematographyCritique && (
                                            <div className="mt-3 p-2 bg-gray-900 rounded border border-gray-700">
                                                <div className="flex items-center gap-2 mb-1">
                                                    <ApertureIcon className="w-3 h-3 text-indigo-400" />
                                                    <span className="text-[10px] font-bold text-gray-300 uppercase">Cinematography Score</span>
                                                </div>
                                                <div className="flex gap-1 h-1 bg-gray-700 rounded-full overflow-hidden">
                                                    <div className="bg-indigo-500 h-full" style={{ width: `${(shot.cinematographyCritique.lightingScore * 10)}%` }} title="Lighting"></div>
                                                    <div className="bg-teal-500 h-full" style={{ width: `${(shot.cinematographyCritique.compositionScore * 10)}%` }} title="Composition"></div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })(focusedStoryboardShot) : null}
                        </aside>
            )}
            </div>
            )}
        </div>
    );
});
