import { StoryboardShotGrid } from './StoryboardShotGrid.tsx';
import { StoryboardShotInspector } from './StoryboardShotInspector.tsx';
import SceneScriptPanel from '../../../components/storyboard/SceneScriptPanel';
import { hub, setScriptPanelCollapsed } from '../../state.ts';
import { formatShotLabel, getFocusedStoryboardShot } from '../../scenes.ts';
import { getScriptPanelScene, getScriptPanelShots, getScriptPanelUnits, handleCreateShotFromScript, handleEditSceneInScript, handleLinkPassages, openShotSheet } from '../../scriptSync.ts';
import { getScriptSceneBlocks } from '../../sceneScope.ts';
import { observer } from '../../../state/observer.ts';

/** The shots of a scene beside its script. */
export const StoryboardShotsTab = observer(function StoryboardShotsTab() {
    const { storyboardTab, shotSheetOpen, scriptPanelCollapsed } = hub.get();
    const scriptSceneBlocks = getScriptSceneBlocks();
    const scriptPanelScene = getScriptPanelScene();
    const scriptPanelShots = getScriptPanelShots();
    const focusedStoryboardShot = getFocusedStoryboardShot();
    const scriptPanelUnits = getScriptPanelUnits();
    return (
        storyboardTab === 'shots' && (
            <div className={`shot-page shot-page--board ${shotSheetOpen && focusedStoryboardShot ? 'shot-page--sheet' : ''} ${scriptPanelScene === null || !scriptSceneBlocks.length ? 'shot-page--no-script' : scriptPanelCollapsed ? 'shot-page--script-hidden' : ''}`}>
                <SceneScriptPanel sceneNumber={scriptPanelScene} blocks={scriptSceneBlocks} units={scriptPanelUnits} shots={scriptPanelShots} labelOf={formatShotLabel}
                    activeShot={shotSheetOpen ? focusedStoryboardShot?.shot ?? null : null} collapsed={scriptPanelCollapsed} onCollapse={setScriptPanelCollapsed}
                    onPickShot={openShotSheet} onEditScript={handleEditSceneInScript}
                    onCreateShot={handleCreateShotFromScript} onLinkShot={handleLinkPassages} />
                <StoryboardShotGrid />
                <StoryboardShotInspector />
            </div>
        )
    );
});
