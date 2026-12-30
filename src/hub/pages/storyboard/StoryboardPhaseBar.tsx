import { StoryboardShotSettings } from './StoryboardShotSettings.tsx';
import { BURST_FRAME_SETTINGS } from '../../../services/burstFrame';
import { ClapperboardIcon, FilmIcon, MagicWandIcon, PdfIcon } from '../../../components/icons';
import { estimateRunwayImageCost, isRunwayImageModel, RUNWAY_IMAGE_SPECS, runwayImageSizeFor, runwayImageSizes } from '../../../services/runwayImageRequest';
import { imagePriceTitle } from '../../../utils/imagePrices';
import { ModelPicker } from '../../../components/ModelPicker';
import { groupImageModelsByHost } from '../../../utils/imageModelHosts';
import { liveImageModelEnv } from '../../../services/modelAvailability';
import { hub, setActivePhase, setBurstSceneNumber, setBurstShotNumber, setImageSize, setReferenceAspectRatio, setReferenceImageModel, setSceneOverviewMode, setStoryboardTab } from '../../state.ts';
import { projectStore } from '../../../project/session.ts';
import { getEffectiveSceneNumber, getFocusedStoryboardShot, getStoryboardVisibleShots } from '../../scenes.ts';
import { toggleSceneWallFeature } from '../../../app/sceneWall.ts';
import { handleGenerateAllShotImages, handleGenerateStoryboard } from '../../storyboard.ts';
import { getScriptPanelScene, getScriptPanelShots, getSyncByScene, getUnitsByScene, openSync } from '../../scriptSync.ts';
import { handleDirectScene } from '../../director.ts';
import { handleExportStoryboardPdf } from '../../storyboardExport.ts';
import { projectImagePrice } from '../../referenceModels.ts';
import { HelpTip } from '../../../components/HelpTip.tsx';
import { renderSceneStrip } from '../../components/SceneStrip.tsx';
import { REFERENCE_MODEL_OPTIONS } from '../../models.ts';
import { AspectRatioPicker } from '../../components/AspectRatioPicker.tsx';
import { getBurstScenes, getDirectorSceneScope } from '../../sceneScope.ts';
import { getAllowedPhaseIds, getCanUseSceneBoard } from '../../phase.ts';
import { getSceneWallEnabled } from '../../../app/access.ts';
import { getDirectorPersonaMeta, getShowPersonas } from '../../personas.ts';
import { observer } from '../../../state/observer.ts';
import { UsesSetting } from '../../components/UsesSetting.tsx';

/** The title, the views and the settings of the storyboard. */
export const StoryboardPhaseBar = observer(function StoryboardPhaseBar() {
    const { storyboardTab, sceneOverviewMode, directingScene, referenceAspectRatio, referenceImageModel, imageSize } = hub.get();
    const { shotPrompts } = projectStore.get();
    const burstScenes = getBurstScenes();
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
    return (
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
                    {getShowPersonas() && (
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
                    )}
                </div>
                <div className="phase-bar__actions" hidden={storyboardTab === 'scenes'}>
                    {(shotPrompts.length === 0 || (effectiveSceneNumber !== null && storyboardVisibleShots.length === 0)) && (
                        <span className="help-pair"><button onClick={handleGenerateStoryboard} className="app-button app-primary">
                            {effectiveSceneNumber !== null ? `Shot list for scene ${effectiveSceneNumber}` : 'Generate from Script'}
                        </button>
                            <UsesSetting use="shots" />
                        </span>
                    )}
                    {storyboardVisibleShots.length > 0 && (
                        <span className="help-pair"><button type="button" onClick={handleGenerateStoryboard} className="app-button app-tertiary" data-testid="redo-shot-list"
                            title="Writes a new shot list from the script in place of these shots (asks first; their frames and takes go to Library › Archived)">
                            {effectiveSceneNumber !== null ? `Redo scene ${effectiveSceneNumber}…` : 'Redo shot list…'}
                        </button>
                            <UsesSetting use="shots" />
                        </span>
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
                            data-automation-id="storyboard.burst-scene"
                        >
                            <FilmIcon className="w-5 h-5" /> {effectiveSceneNumber !== null ? `Fill scene ${effectiveSceneNumber} from one image` : 'Fill scene from one image'}
                        </button>
                    )}
                    {allowedPhaseIds.includes('director') && (() => {
                        const sceneScoped = effectiveSceneNumber !== null && directorSceneScope.isScoped && directorSceneScope.selectedSceneNumbers.includes(effectiveSceneNumber);
                        const running = directingScene !== null;
                        return (
                            <span className="help-pair"><button
                                onClick={handleDirectScene}
                                disabled={running}
                                className="app-button app-secondary"
                                title={sceneScoped
                                    ? `The Director reads only scene ${effectiveSceneNumber}, and puts new shots in place of the ones it has`
                                    : effectiveSceneNumber !== null
                                        ? `Scene ${effectiveSceneNumber} has no matching heading in the script, so AI Shot Director opens for the whole script`
                                        : 'Let the Director propose a shot list with camera, lighting and pacing notes'}
                            >
                                <ClapperboardIcon className="w-4 h-4" /> {running ? `Directing scene ${directingScene}…` : sceneScoped ? `Direct scene ${effectiveSceneNumber}` : 'AI Shot Director'}
                            </button>
                                <HelpTip about="AI Shot Director">
                                    <p>Your text AI reads the script and proposes shots with camera, light and pace. No image or video is paid.</p>
                                    <p>With one scene chosen, its shots are replaced by the new ones; it asks first if they have frames or takes. Otherwise it opens the Director, and you decide there.</p>
                                </HelpTip>
                                {sceneScoped && <UsesSetting use="director" />}
                            </span>
                        );
                    })()}
                    {shotPrompts.length > 0 && (
                        <span className="help-pair"><button
                            type="button"
                            onClick={() => setBurstShotNumber(focusedStoryboardShot?.shot ?? storyboardVisibleShots[0]?.shot ?? shotPrompts[0].shot)}
                            className="app-button app-secondary"
                            data-automation-id="storyboard.burst-frame"
                        >
                            <ClapperboardIcon className="w-4 h-4" /> Burst Frame{focusedStoryboardShot?.burstFrame ? ' ✓' : ''}
                        </button>
                            <HelpTip about="Burst Frame and Fill scene from one image">
                                <p><strong>Burst Frame</strong> prepares one shot: a silent clip of {BURST_FRAME_SETTINGS.shotCount} camera angles in about {BURST_FRAME_SETTINGS.durationSeconds} seconds. Only text until you film the shot.</p>
                                <p><strong>Fill scene from one image</strong> makes that video now, and you pay for it. Then you pick which stills fill the shots.</p>
                            </HelpTip>
                        </span>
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
            <StoryboardShotSettings />
        </div>
    );
});
