import React, { useEffect, useMemo, useState } from 'react';
import type { ShotPrompt } from '../../types';
import type { SceneUnit } from '../../utils/scriptPassages';
import { groupByScene, summarizeScene } from '../../utils/sceneOverview';

type Scene = { sceneNumber: number; slugline: string };

type Props = {
    scenes: Scene[];
    unitsByScene: Map<number, SceneUnit[]>;
    /** In screen order. */
    shots: ShotPrompt[];
    /** Differences with the script, by scene. */
    outOfSync: ReadonlyMap<number, unknown[]>;
    /** null opens every shot. */
    onOpen: (sceneNumber: number | null) => void;
    onSync?: (sceneNumber: number) => void;
    onDelete?: (sceneNumber: number) => void;
};

const Bar: React.FC<{ label: string; done: number; total: number }> = ({ label, done, total }) => (
    <span className="scene-card__bar">
        <span>{label} {done}/{total}</span>
        <span className="scene-card__track" aria-hidden="true"><span style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} /></span>
    </span>
);

/** The scenes of the script at a glance: what happens, who is in it and how far it is (#49). */
export const SceneOverview: React.FC<Props> = ({ scenes, unitsByScene, shots, outOfSync, onOpen, onSync, onDelete }) => {
    const groups = useMemo(() => new Map(groupByScene(shots).map((group) => [group.sceneNumber, group.shots])), [shots]);
    const rows = useMemo(() => scenes.map((scene) => ({ ...scene, ...summarizeScene(unitsByScene.get(scene.sceneNumber) || [], groups.get(scene.sceneNumber) || []) })), [scenes, unitsByScene, groups]);
    const loose = groups.get(null)?.length || 0;
    if (!rows.length && !loose) return <p className="py-16 text-center text-sm text-gray-500">No scenes yet. Write or import a script with scene headings (INT. / EXT.).</p>;
    return (
        <ul className="scene-list" data-testid="scene-list">
            {rows.map((scene) => (
                <li key={scene.sceneNumber} className="scene-card" data-testid="scene-card" data-scene={scene.sceneNumber}>
                    <button type="button" className="scene-card__open" onClick={() => onOpen(scene.sceneNumber)} title={`Open the shots of scene ${scene.sceneNumber}`}>
                        <span className="scene-card__head"><b>{scene.sceneNumber}</b><strong>{scene.slugline}</strong></span>
                        {scene.summary && <span className="scene-card__summary">{scene.summary}</span>}
                        {scene.cast.length > 0 && <span className="scene-card__cast">{scene.cast.slice(0, 8).map((name) => <span key={name}>{name}</span>)}{scene.cast.length > 8 && <span>+{scene.cast.length - 8}</span>}</span>}
                        {scene.thumbs.length > 0 && (
                            <span className="scene-card__thumbs">
                                {scene.thumbs.map((thumb) => <img key={thumb.shot} src={thumb.url} alt="" loading="lazy" draggable={false} />)}
                                {scene.frames > scene.thumbs.length && <small>+{scene.frames - scene.thumbs.length}</small>}
                            </span>
                        )}
                    </button>
                    <div className="scene-card__side">
                        {scene.shots === 0 ? <span className="scene-card__none">No shots yet</span> : (
                            <>
                                <Bar label="Images" done={scene.frames} total={scene.shots} />
                                <Bar label="Videos" done={scene.videos} total={scene.shots} />
                                {scene.covered && <Bar label="Script lines" done={scene.covered.done} total={scene.covered.total} />}
                            </>
                        )}
                        <span className="scene-card__actions">
                            {outOfSync.has(scene.sceneNumber) && !onSync && <span className="pk-chip pk-chip--warn">Out of sync</span>}
                            {outOfSync.has(scene.sceneNumber) && onSync && <button type="button" className="pk-chip pk-chip--warn" onClick={() => onSync(scene.sceneNumber)} data-testid="scene-card-sync" title="Compare this scene with its script">Out of sync</button>}
                            {onDelete && <button type="button" className="text-xs text-gray-400 hover:text-red-300" onClick={() => onDelete(scene.sceneNumber)} data-testid="scene-card-delete" aria-label={`Delete scene ${scene.sceneNumber}`}>Delete…</button>}
                        </span>
                    </div>
                </li>
            ))}
            {loose > 0 && (
                <li className="scene-card" data-testid="scene-card-none">
                    <button type="button" className="scene-card__open" onClick={() => onOpen(null)}><span className="scene-card__head"><strong>Without a scene</strong></span><span className="scene-card__summary">{loose} shot{loose === 1 ? '' : 's'} of no scene of the script; see them at the end of “All”.</span></button>
                </li>
            )}
        </ul>
    );
};

/** Deleting a scene asks whether its text leaves the script too (#49). */
export const DeleteSceneDialog: React.FC<{
    scene: Scene;
    shotCount: number;
    /** The text of the scene; missing when it is not in the script. */
    text?: string;
    /** Paid results the deletion would lose. */
    warning?: string | null;
    /** Nothing but this scene has a heading. */
    lastScene?: boolean;
    /** With the text the scene had when the question opened. */
    onConfirm: (withScript: boolean, shownText?: string) => void;
    onCancel: () => void;
}> = ({ scene, shotCount, text, warning, lastScene, onConfirm, onCancel }) => {
    const [withScript, setWithScript] = useState(shotCount === 0);
    const [shownText] = useState(text);
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onCancel(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onCancel]);
    const shots = `${shotCount} shot${shotCount === 1 ? '' : 's'}`;
    const script = Boolean(text) && withScript;
    return (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-4">
            <div role="dialog" aria-modal="true" aria-labelledby="delete-scene-title" data-testid="delete-scene-dialog" className="sync-dialog gap-3 text-sm" style={{ maxWidth: '32rem' }}>
                <h3 id="delete-scene-title" className="text-base font-bold">Delete scene {scene.sceneNumber}</h3>
                <p className="text-xs text-gray-400">{scene.slugline}</p>
                {shotCount > 0 && (
                    <label className="flex items-start gap-2"><input type="radio" name="delete-scene" checked={!script} onChange={() => setWithScript(false)} data-testid="delete-scene-shots" />
                        <span>Remove only its {shots}<small className="block text-gray-400">The scene stays in the script, without shots.</small></span></label>
                )}
                {text && (
                    <label className="flex items-start gap-2"><input type="radio" name="delete-scene" checked={script} onChange={() => setWithScript(true)} data-testid="delete-scene-script" />
                        <span>{shotCount > 0 ? `Remove its ${shots} and its text from the script` : 'Remove its text from the script'}<small className="block text-gray-400">The next scenes get new numbers. Undo brings the shots back; the text comes back with Script › Revisions.</small></span></label>
                )}
                {script && <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-md border border-gray-700 bg-gray-950 p-2 text-xs text-gray-300">{text}</pre>}
                {shotCount > 0 && <p className="text-xs text-gray-400">Their images and videos go to Library › Archived.</p>}
                {warning && <p role="alert" className="text-xs text-amber-300" data-testid="delete-scene-warning">{warning}</p>}
                {script && lastScene && <p className="text-xs text-gray-400">It is the last scene. Any text left in the script, such as a title, then counts as scene 1.</p>}
                <div className="flex justify-end gap-2">
                    <button type="button" autoFocus className="app-button app-secondary text-xs" onClick={onCancel}>Cancel</button>
                    <button type="button" className="rounded-md bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-600 disabled:opacity-50" disabled={shotCount === 0 && !script} onClick={() => onConfirm(script, shownText)} data-testid="delete-scene-confirm">{script ? 'Delete scene' : `Remove ${shots}`}</button>
                </div>
            </div>
        </div>
    );
};
