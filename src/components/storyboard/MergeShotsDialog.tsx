import React, { useEffect, useState } from 'react';

export type MergeDialogShot = { shot: number; label: string; description: string; frames: number; takes: number; sceneNumber: number | null };
export type MergeDialogScene = { sceneNumber: number | null; label: string };

type Props = {
    /** Selected shots in screen order; the first one survives. */
    shots: MergeDialogShot[];
    /** Scenes the selection comes from, in screen order (first = default). */
    scenes: MergeDialogScene[];
    onConfirm: (sceneNumber: number | null) => void;
    onCancel: () => void;
};

const sceneKey = (sceneNumber: number | null) => (sceneNumber === null ? 'none' : String(sceneNumber));

/** Confirms a merge of several shots and lets the user pick the scene the merged shot stays in. */
export const MergeShotsDialog: React.FC<Props> = ({ shots, scenes, onConfirm, onCancel }) => {
    const [scene, setScene] = useState(sceneKey(scenes[0]?.sceneNumber ?? null));
    const crossScene = scenes.length > 1;
    const [first, ...rest] = shots;
    const frames = shots.reduce((sum, shot) => sum + shot.frames, 0);
    const takes = shots.reduce((sum, shot) => sum + shot.takes, 0);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onCancel();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onCancel]);

    if (!first) return null;
    const chosen = scenes.find((entry) => sceneKey(entry.sceneNumber) === scene) ?? scenes[0];

    return (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="merge-shots-title"
                className="w-full max-w-lg rounded-xl border border-gray-700 p-5 text-gray-100 shadow-2xl"
                // Inside .project-hub the gray-900 utility turns translucent; keep the dialog opaque.
                style={{ background: '#111827' }}
                data-testid="merge-shots-dialog"
            >
                <h2 id="merge-shots-title" className="text-base font-bold">Merge {shots.length} shots into shot {first.label}?</h2>
                <p className="mt-1 text-xs text-gray-400">
                    Shot {first.label} is kept; {rest.map((shot) => shot.label).join(', ')} {rest.length === 1 ? 'is' : 'are'} folded into it and removed.
                    Descriptions and prompts are joined in order, and all {frames} frame{frames === 1 ? '' : 's'} and {takes} take{takes === 1 ? '' : 's'} become versions of the merged shot.
                    Other shots are not renumbered. Undo (Ctrl+Z) reverts the merge.
                </p>

                <ol className="mt-3 max-h-40 space-y-1 overflow-y-auto rounded-lg border border-gray-700 p-2 text-xs">
                    {shots.map((shot, index) => (
                        <li key={shot.shot} className="flex gap-2">
                            <span className={`shrink-0 font-mono font-semibold ${index === 0 ? 'text-indigo-300' : 'text-gray-400'}`}>{shot.label}</span>
                            <span className="truncate text-gray-300">{shot.description || '—'}</span>
                            <span className="ml-auto shrink-0 text-gray-500">{shot.frames}f · {shot.takes}v</span>
                        </li>
                    ))}
                </ol>

                {crossScene && (
                    <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-100" role="alert">
                        <p className="font-semibold">These shots come from {scenes.length} different scenes.</p>
                        <label className="mt-2 flex flex-col gap-1">
                            <span className="text-amber-200/80">The merged shot stays in</span>
                            <select
                                value={scene}
                                onChange={(event) => setScene(event.target.value)}
                                className="rounded border border-gray-600 bg-gray-800 px-2 py-1 text-xs text-white"
                                data-testid="merge-shots-scene"
                            >
                                {scenes.map((entry) => (
                                    <option key={sceneKey(entry.sceneNumber)} value={sceneKey(entry.sceneNumber)}>{entry.label}</option>
                                ))}
                            </select>
                        </label>
                        <p className="mt-2 text-amber-200/70">
                            {chosen && chosen.sceneNumber === first.sceneNumber
                                ? `It keeps its place in ${chosen.label}.`
                                : `It moves to the end of ${chosen?.label}.`}
                        </p>
                    </div>
                )}

                <div className="mt-4 flex justify-end gap-2">
                    <button type="button" onClick={onCancel} className="rounded-md bg-gray-700 px-3 py-1.5 text-xs font-semibold text-gray-100 hover:bg-gray-600">Cancel</button>
                    <button
                        type="button"
                        autoFocus
                        onClick={() => onConfirm(chosen?.sceneNumber ?? null)}
                        className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                        data-testid="merge-shots-confirm"
                    >
                        Merge {shots.length} shots
                    </button>
                </div>
            </div>
        </div>
    );
};

export default MergeShotsDialog;
