import { WaitingResults } from '../components/WaitingResults.tsx';
import { StoryboardPhaseBar } from './storyboard/StoryboardPhaseBar.tsx';
import { StoryboardSceneBoard } from './storyboard/StoryboardSceneBoard.tsx';
import { StoryboardShotsTab } from './storyboard/StoryboardShotsTab.tsx';
import BurstFrameShotModal from '../../components/BurstFrameShotModal';
import { BURST_ASPECT_RATIOS, BURST_REFERENCE_VIDEO_MODELS } from '../../services/burstFrame';
import { GEMINI_OMNI_FLASH_MODEL } from '../../services/geminiOmniVideo';
import BurstScenePanel from '../../components/BurstScenePanel';
import { screenOrder } from '../../utils/shotOrder';
import { compareScene, openSyncItems } from '../../utils/scriptSync';
import { SyncDialog } from '../../components/storyboard/SyncDialog';
import { analyzeSceneSync } from '../../services/geminiService';
import { ScriptLinkDialog } from '../../components/storyboard/ScriptLinks';
import { SceneRepairDialog } from '../../components/storyboard/SceneRepairDialog';
import { DeleteSceneDialog, SceneOverview } from '../../components/storyboard/SceneOverview';
import { pendingTasksWarning, shotDeletionItem } from '../../utils/shotEditing';
import {
    hub,
    setBurstSceneNumber,
    setBurstShotNumber,
    setDeletingScene,
    setSceneRepairOpen,
    setScriptLinkLater,
    setScriptLinkOpen,
    setStoryboardFocusShot,
    setSyncSceneKey,
    setSyncShowKept,
    setVideoModel,
} from '../state.ts';
import { saveShotBurstFrame } from '../burst.ts';
import { handleGenerateShotVideo } from '../filmShot.ts';
import { reportFilmError } from '../status.ts';
import { getHighestShotNumber, projectStore, setMediaItems } from '../../project/session.ts';
import {
    formatShotLabel,
    getOrderedShots,
    getProjectScenes,
    handleDeleteScene,
    openSceneShots,
} from '../scenes.ts';
import {
    getRemovedScenes,
    getRepeatedLabelScenes,
    getSceneRepairPlan,
    getScriptLinkRows,
    getSyncByScene,
    getSyncKept,
    getSyncScene,
    getUnitsByScene,
    handleApplySceneRepair,
    handleApplySync,
    handleLinkShots,
    keepSync,
    openSync,
    sceneKeyOf,
} from '../scriptSync.ts';
import {
    handleDeleteShots,
} from '../shotEdit.ts';
import { app } from '../../app/appState.ts';
import { FILMING_VIDEO_MODEL_OPTIONS } from '../models.ts';
import { observer } from '../../state/observer.ts';
import { getFilmingModelFlags } from '../filmingSettings.ts';
import { getBurstScenes, getScriptSceneBlocks } from '../sceneScope.ts';
import { getSessionWriters } from '../../project/lifecycle/sessionWriters.ts';
import { getCanUseSceneBoard } from '../phase.ts';

export const StoryboardPhase = observer(function StoryboardPhase() {
    const {
        burstShotNumber,
        videoModel,
        burstSceneNumber,
        storyboardTab,
        sceneOverviewMode,
        scriptLinkLater,
        syncSceneKey,
        syncShowKept,
        scriptLinkOpen,
        sceneRepairOpen,
        deletingScene,
    } = hub.get();
    const { shotPrompts, references } = projectStore.get();
    const { apiKeyReady, apiKeysRevision } = app.get();
    const burstScenes = getBurstScenes();
    const scriptSceneBlocks = getScriptSceneBlocks();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const canUseSceneBoard = getCanUseSceneBoard();
    const unitsByScene = getUnitsByScene();
    const syncByScene = getSyncByScene();
    const sceneRepairPlan = getSceneRepairPlan();
    const repeatedLabelScenes = getRepeatedLabelScenes();
    const scriptLinkRows = getScriptLinkRows();
    const removedScenes = getRemovedScenes();
    const syncScene = getSyncScene();
    const syncKept = getSyncKept();
    const projectScenes = getProjectScenes();
    const orderedShots = getOrderedShots();
    const { isTextOnlyVideoModel } = getFilmingModelFlags();
    return (
        <div className="space-y-6">
            <WaitingResults kind="image" />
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
                    keysRevision={apiKeysRevision}
                    formatShotLabel={formatShotLabel}
                    onClose={() => setBurstSceneNumber(null)}
                />
            )}
            <StoryboardPhaseBar />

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
            <StoryboardSceneBoard />
            <StoryboardShotsTab />
        </div>
    );
});
