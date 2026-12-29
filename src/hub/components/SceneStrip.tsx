import { rememberStart } from '../../state/store.ts';
import { getEffectiveSceneNumber, getProjectScenes, getSceneNavigationAvailable, getUnassignedShotCount, selectScene } from '../scenes.ts';
import { projectStore } from '../../project/session.ts';
import { getSyncByScene } from '../scriptSync.ts';

export const renderSceneStrip = (mode: 'storyboard' | 'filming') => {
    const { shotPrompts } = projectStore.get();
    const sceneNavigationAvailable = getSceneNavigationAvailable();
    const effectiveSceneNumber = getEffectiveSceneNumber();
    const projectScenes = getProjectScenes();
    const syncByScene = getSyncByScene();
    const unassignedShotCount = getUnassignedShotCount();
    const asStarted = rememberStart();
    if (!sceneNavigationAvailable) return null;
    const all = effectiveSceneNumber === null;
    return (
        <nav className="scene-strip" aria-label="Scenes">
            <button type="button" className={`scene-strip__chip ${all ? 'scene-strip__chip--active' : ''}`} onClick={() => asStarted(() => selectScene(null))}>
                <span>All</span>
                <small>{shotPrompts.length} shot{shotPrompts.length === 1 ? '' : 's'}</small>
            </button>
            {projectScenes.map((scene) => {
                const active = !all && scene.sceneNumber === effectiveSceneNumber;
                const progress = mode === 'storyboard' ? scene.frameCount : scene.videoCount;
                const done = scene.shotCount > 0 && progress >= scene.shotCount;
                return (
                    <button
                        key={scene.sceneNumber}
                        type="button"
                        className={`scene-strip__chip ${active ? 'scene-strip__chip--active' : ''} ${done ? 'scene-strip__chip--done' : ''}`}
                        title={syncByScene.has(scene.sceneNumber) ? `${scene.slugline} · out of sync with the script` : scene.slugline}
                        onClick={() => asStarted(() => selectScene(scene.sceneNumber))}
                    >
                        <span>Sc {scene.sceneNumber}{syncByScene.has(scene.sceneNumber) && <span className="sync-dot" data-testid={`scene-out-of-sync-${scene.sceneNumber}`} aria-label="Out of sync with the script" />}</span>
                        <small>{scene.shotCount === 0 ? 'no shots' : `${progress}/${scene.shotCount}`}</small>
                    </button>
                );
            })}
            {unassignedShotCount > 0 && <span className="scene-strip__note">{unassignedShotCount} without scene</span>}
            {(() => {
                if (all) return null;
                const index = projectScenes.findIndex((scene) => scene.sceneNumber === effectiveSceneNumber);
                const current = projectScenes[index];
                const next = projectScenes[index + 1];
                if (!current || !next) return null;
                const progress = mode === 'storyboard' ? current.frameCount : current.videoCount;
                if (current.shotCount === 0 || progress < current.shotCount) return null;
                return (
                    <button type="button" className="scene-strip__chip scene-strip__chip--next" onClick={() => asStarted(() => selectScene(next.sceneNumber))}>
                        <span>Next: Sc {next.sceneNumber} ›</span>
                        <small>scene {current.sceneNumber} is done</small>
                    </button>
                );
            })()}
        </nav>
    );
};
