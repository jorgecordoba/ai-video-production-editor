import { ExtraShotPanel } from './ExtraShotPanel.tsx';
import { FilmIcon, GridIcon, TrashIcon } from '../../../components/icons';
import { screenOrder } from '../../../utils/shotOrder';
import { planShotMerge } from '../../../utils/shotEditing';
import MergeShotsDialog from '../../../components/storyboard/MergeShotsDialog';
import { groupByScene, shotMatches } from '../../../utils/sceneOverview';
import { hub, setMergeDialogOpen, setMergeSelection, setShotFilter, setShotSheetOpen } from '../../state.ts';
import { projectStore } from '../../../project/session.ts';
import { formatShotLabel, getEffectiveSceneNumber, getFocusedStoryboardShot, getProjectScenes, getShotFilterCounts, getStoryboardGridShots, getStoryboardSceneHasNoLinkedShots, getStoryboardVisibleShots, mergeAnchorRef, selectScene } from '../../scenes.ts';
import { getUnitsByScene } from '../../scriptSync.ts';
import { handleConfirmMerge, handleDeleteShots, isShotBusy } from '../../shotEdit.ts';
import { storyboardTileProps } from '../../shotTiles.ts';
import { SHOT_FILTERS } from '../../phases.ts';
import { isPortraitAspect } from '../../prompts/style.ts';
import { ShotTile } from '../../components/ShotTile.tsx';
import { observer } from '../../../state/observer.ts';

/** The shots of the scene as tiles, with what can be done to several at once. */
export const StoryboardShotGrid = observer(function StoryboardShotGrid() {
    const { shotPrompts } = projectStore.get();
    const { mergeSelection, mergeDialogOpen, shotFilter, referenceAspectRatio } = hub.get();
    const effectiveSceneNumber = getEffectiveSceneNumber();
    const storyboardVisibleShots = getStoryboardVisibleShots();
    const unitsByScene = getUnitsByScene();
    const focusedStoryboardShot = getFocusedStoryboardShot();
    const projectScenes = getProjectScenes();
    const shotFilterCounts = getShotFilterCounts();
    const storyboardGridShots = getStoryboardGridShots();
    const storyboardSceneHasNoLinkedShots = getStoryboardSceneHasNoLinkedShots();
    return (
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
            <ExtraShotPanel />
        </div>
    );
});
