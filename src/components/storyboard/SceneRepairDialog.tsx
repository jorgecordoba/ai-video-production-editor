import React, { useEffect, useState } from 'react';
import type { ScriptSceneBlock } from '../../utils/directorScenes';
import type { SceneRepairItem } from '../../utils/sceneIdentity';

type Props = {
    items: Array<SceneRepairItem & { label: string; description: string }>;
    scenes: ScriptSceneBlock[];
    repeatedLabelScenes: number[];
    /** Shot number → scene (null = no scene), only for the shots the user changes. */
    onApply: (choices: Map<number, number | null>) => void;
    onCancel: () => void;
};

const KEEP = 'keep';

/** Old shots that look like they belong to another scene: the user picks, nothing moves before Apply (#44). */
export const SceneRepairDialog: React.FC<Props> = ({ items, scenes, repeatedLabelScenes, onApply, onCancel }) => {
    const [choices, setChoices] = useState<Record<number, string>>(() => Object.fromEntries(items.map((item) => [item.shot, item.confident ? String(item.proposed) : KEEP])));
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onCancel(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onCancel]);
    const moves = items.filter((item) => (choices[item.shot] ?? KEEP) !== KEEP);
    const apply = () => onApply(new Map(moves.map((item) => [item.shot, Number(choices[item.shot])])));
    const action = moves.length
        ? `Move ${moves.length} shot${moves.length === 1 ? '' : 's'}`
        : repeatedLabelScenes.length ? 'Fix the numbers' : 'Keep all as they are';

    return (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
            <div role="dialog" aria-modal="true" aria-labelledby="scene-repair-title" data-testid="scene-repair-dialog"
                className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl border border-gray-700 p-5 text-gray-100 shadow-2xl" style={{ background: '#111827' }}>
                <h2 id="scene-repair-title" className="text-base font-bold">Review the scene of {items.length ? `${items.length} shot${items.length === 1 ? '' : 's'}` : 'your shots'}</h2>
                <p className="mt-1 text-xs text-gray-400">
                    Their text fits another scene better, or their scene left the script. Choose where each one goes; frames and videos stay with their shot. Undo (Ctrl+Z) reverts it.
                    {repeatedLabelScenes.length > 0 && ` Shots of scene ${repeatedLabelScenes.join(', ')} that show the same number are numbered again in order.`}
                </p>
                {items.length > 0 && (
                    <ul className="mt-3 min-h-0 flex-1 divide-y divide-gray-700 overflow-y-auto rounded-lg border border-gray-700 text-xs">
                        {items.map((item) => (
                            <li key={item.shot} className="flex flex-wrap items-center gap-3 p-2" data-testid={`scene-repair-item-${item.shot}`}>
                                <span className="w-12 shrink-0 font-mono font-semibold text-gray-300">{item.label}</span>
                                <span className="min-w-0 flex-1">
                                    <span className="line-clamp-2 text-gray-200">{item.description || '—'}</span>
                                    <span className="text-gray-400">
                                        Now: {item.current === null ? 'no scene' : `scene ${item.current}`} · {item.words.length ? 'fits' : 'was in'} scene {item.proposed}{item.words.length ? ` (${item.words.join(', ')})` : ''}{item.confident ? '' : ' · not sure'}
                                    </span>
                                </span>
                                <select value={choices[item.shot] ?? KEEP} onChange={(event) => setChoices((prev) => ({ ...prev, [item.shot]: event.target.value }))}
                                    aria-label={`Scene of shot ${item.label}`} className="w-60 shrink-0 rounded border border-gray-600 bg-gray-800 px-2 py-1 text-xs text-white">
                                    <option value={KEEP}>{item.current === null ? 'Leave without scene' : `Keep in scene ${item.current}`}</option>
                                    {scenes.filter((scene) => scene.sceneNumber !== item.current).map((scene) => (
                                        <option key={scene.sceneNumber} value={scene.sceneNumber}>{scene.sceneNumber} · {scene.slugline}</option>
                                    ))}
                                </select>
                            </li>
                        ))}
                    </ul>
                )}
                <div className="mt-4 flex justify-end gap-2">
                    {items.some((item) => (choices[item.shot] ?? KEEP) !== String(item.proposed)) && (
                        <button type="button" onClick={() => setChoices(Object.fromEntries(items.map((item) => [item.shot, String(item.proposed)])))} data-testid="scene-repair-all"
                            className="mr-auto rounded-md px-3 py-1.5 text-xs font-semibold text-indigo-300 hover:text-indigo-200">Use all suggestions</button>
                    )}
                    <button type="button" onClick={onCancel} className="rounded-md bg-gray-700 px-3 py-1.5 text-xs font-semibold text-gray-100 hover:bg-gray-600">Cancel</button>
                    <button type="button" onClick={apply} data-testid="scene-repair-apply" className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500">{action}</button>
                </div>
            </div>
        </div>
    );
};
