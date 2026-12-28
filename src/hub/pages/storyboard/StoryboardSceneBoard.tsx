import SceneWallWorkspace from '../../../workspaces/SceneWallWorkspace';
import { hub, setSceneOverviewMode } from '../../state.ts';
import { projectStore } from '../../../project/session.ts';
import { getSceneProgress } from '../../scenes.ts';
import { toggleSceneWallFeature } from '../../../app/sceneWall.ts';
import { handleDeepSyncSceneWallFromScript, handleOpenSceneInStoryboard } from '../../scriptBreakdown.ts';
import { handleGenerateSceneWallOutfits } from '../../outfitAngles.ts';
import { app, setSceneWallState } from '../../../app/appState.ts';
import { getCanUseSceneBoard } from '../../phase.ts';
import { getSceneWallEnabled } from '../../../app/access.ts';
import { getSceneWallCharactersWithBaseImage } from '../../progress.ts';
import { observer } from '../../../state/observer.ts';

/** The scenes as a board. */
export const StoryboardSceneBoard = observer(function StoryboardSceneBoard() {
    const { storyboardTab, sceneOverviewMode } = hub.get();
    const { sceneWallState } = app.get();
    const { storyBible, shotPrompts, references } = projectStore.get();
    const canUseSceneBoard = getCanUseSceneBoard();
    const sceneWallEnabled = getSceneWallEnabled();
    const sceneWallCharactersWithBaseImage = getSceneWallCharactersWithBaseImage();
    const sceneProgress = getSceneProgress();
    return (
        storyboardTab === 'scenes' && sceneOverviewMode === 'board' && canUseSceneBoard && (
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
        )
    );
});
