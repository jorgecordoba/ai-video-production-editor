import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ScriptPassage, ShotPrompt } from '../../types';
import type { SceneUnit } from '../../utils/scriptPassages';
import { planSync, readSceneAnalysis, type SyncChoice, type SyncItem, type SyncPlan } from '../../utils/scriptSync';

const line = (passage: ScriptPassage) => (passage.speaker ? `${passage.speaker}: “${passage.text}”` : passage.text);

const TITLE: Record<SyncItem['kind'], string> = {
    changed: 'The script changed',
    gone: 'No longer in the script',
    uncovered: 'In the script, without a shot',
    unlinked: 'Shot without script',
    ai: 'Suggested by AI',
};

const choiceLabel = (choice: SyncChoice, item: SyncItem, shotLabel: string) => {
    switch (choice) {
        case 'keep': return item.kind === 'changed' ? 'Keep both' : item.kind === 'uncovered' ? 'Ignore' : item.kind === 'unlinked' ? 'Keep unlinked' : item.kind === 'ai' ? 'No change' : 'Keep as it is';
        case 'update-shot': return 'Update shot';
        case 'update-script': return 'Update script';
        case 'link': return item.kind === 'uncovered' ? `Link to shot ${shotLabel}` : 'Link to these lines';
        case 'add-shot': return 'Add shot';
        case 'add-to-script': return item.kind === 'gone' ? 'Put back in script' : 'Add to script';
        case 'insert': return item.kind === 'gone' ? 'Remove from shot' : 'It is an insert';
        case 'archive': return 'Archive shot';
    }
};

type Props = {
    sceneNumber: number;
    slugline: string;
    sceneText: string;
    units: SceneUnit[];
    /** The shots of the scene, in screen order. */
    shots: ShotPrompt[];
    items: SyncItem[];
    /** How many differences were left as they are before. */
    keptCount: number;
    showKept: boolean;
    onShowKept: (show: boolean) => void;
    labelOf: (shot: ShotPrompt) => string;
    /** Applies the plan, made from this text; `kept` are the keys left as they are. Returns why it was not done, or ''. */
    onApply: (plan: SyncPlan, kept: string[], sceneText: string) => string;
    onClose: () => void;
    /** Asks the text AI about this scene; only when the user presses the button (#48). Missing = not available. */
    onAnalyze?: () => Promise<unknown>;
};

/** Where the shots of a scene and its script differ, with a choice for each (#47). Nothing changes until it is applied. */
export const SyncDialog: React.FC<Props> = ({ sceneNumber, slugline, sceneText, units, shots, items: compared, keptCount, showKept, onShowKept, labelOf, onApply, onClose, onAnalyze }) => {
    const [choices, setChoices] = useState<Map<string, SyncChoice>>(new Map());
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);
    const [analysis, setAnalysis] = useState<{ items: SyncItem[]; of: string } | null>(null);
    const [analyzing, setAnalyzing] = useState(false);
    const [failed, setFailed] = useState('');
    // An answer about other texts says nothing about these.
    const now = JSON.stringify([sceneText, shots.map((shot) => [shot.shot, shot.description, shot.prompt, shot.scriptPassages])]);
    const latest = useRef(now);
    // What was chosen was about the texts on screen: when they change, it is chosen again.
    const [stale, setStale] = useState(false);
    if (latest.current !== now && choices.size) { setChoices(new Map()); setStale(true); }
    latest.current = now;
    const open = useRef(true);
    useEffect(() => { open.current = true; return () => { open.current = false; }; }, []);
    const suggestions = analysis?.of === now ? analysis.items : null;
    const items = useMemo(() => [...compared, ...(suggestions || [])], [compared, suggestions]);
    const analyze = async () => {
        if (!onAnalyze || analyzing) return;
        setAnalyzing(true); setFailed('');
        try {
            const answer = await onAnalyze();
            if (!open.current) return;
            if (latest.current !== now) setFailed('The scene changed while it was analyzed. Analyze it again.');
            else setAnalysis({ items: readSceneAnalysis(answer, units, shots), of: now });
        } catch (error) {
            if (open.current) setFailed(error instanceof Error ? error.message : 'The analysis failed.');
        } finally { if (open.current) setAnalyzing(false); }
    };
    const plan = useMemo(() => planSync(sceneText, units, shots, items, choices), [sceneText, units, shots, items, choices]);
    const changes = items.filter((item) => (choices.get(item.key) || 'keep') !== 'keep' && !plan.skipped.has(item.key)).length;
    const [problem, setProblem] = useState('');
    const byShot = new Map(shots.map((shot) => [shot.shot, shot]));

    return (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
            <div role="dialog" aria-modal="true" aria-labelledby="sync-title" data-testid="sync-dialog" className="sync-dialog">
                <h2 id="sync-title" className="text-base font-bold">Sync scene {sceneNumber} with the script</h2>
                <p className="mt-1 text-xs text-gray-400">{slugline}. Compared by text on this computer: no AI, and no images or videos are made. Frames and takes stay with their shot.</p>
                {stale && <p className="mt-2 text-xs text-amber-300" role="status" data-testid="sync-stale">The scene changed while this was open. Choose again.</p>}
                {items.length === 0 ? (
                    <p className="my-8 text-center text-sm text-gray-300" data-testid="sync-empty">{keptCount && !showKept ? 'Nothing new since you last reviewed it.' : 'The shots and the script agree.'}</p>
                ) : (
                    <ul className="sync-dialog__list">
                        {items.map((item) => {
                            const shot = item.shot === undefined ? undefined : byShot.get(item.shot);
                            const label = shot ? labelOf(shot) : '';
                            const choice = choices.get(item.key) || 'keep';
                            return (
                                <li key={item.key} data-testid="sync-item" data-kind={item.kind} className="p-3">
                                    <div className="flex items-start gap-3">
                                        {item.kind !== 'uncovered' && shot && (
                                            <span className="w-20 shrink-0">
                                                {shot.imageUrl ? <img src={shot.imageUrl} alt="" className="aspect-video w-full rounded object-cover" /> : <span className="block aspect-video w-full rounded bg-gray-800" />}
                                                <span className="mt-0.5 block text-center font-mono text-[10px] text-gray-400">{label}{shot.videoUrl ? ' · video' : ''}</span>
                                            </span>
                                        )}
                                        <div className="min-w-0 flex-1 space-y-1">
                                            <div className="text-[11px] font-semibold text-amber-300">{TITLE[item.kind]}</div>
                                            {item.kind === 'changed' && <p className="text-gray-400"><span className="sync-dialog__side">Shot</span>{line(item.before!)}</p>}
                                            {item.kind === 'changed' && <p><span className="sync-dialog__side">Script</span>{line(item.after[0])}</p>}
                                            {item.kind === 'gone' && <p>{line(item.before!)}</p>}
                                            {item.kind === 'uncovered' && <p>{item.after.map(line).join(' ')}</p>}
                                            {item.kind === 'unlinked' && <p>{shot?.description || shot?.prompt || '—'}</p>}
                                            {item.kind === 'ai' && <p>{item.reason}</p>}
                                            {item.kind === 'ai' && item.after.length > 0 && <p className="text-gray-400"><span className="sync-dialog__side">Script</span>{item.after.map(line).join(' ')}</p>}
                                            {item.kind === 'ai' && item.proposal?.description && <p><span className="sync-dialog__side">{shot ? 'New text' : 'New shot'}</span>{item.proposal.description}</p>}
                                            {item.kind === 'ai' && item.proposal?.description && item.proposal.prompt && shot?.prompt && <p className="text-gray-400"><span className="sync-dialog__side">Prompt now</span>{shot.prompt}</p>}
                                            {item.kind === 'ai' && item.proposal?.description && item.proposal.prompt && <p><span className="sync-dialog__side">New prompt</span>{item.proposal.prompt}</p>}
                                            {item.kind === 'ai' && item.proposal?.scriptText && <p><span className="sync-dialog__side">Or script</span>{item.proposal.scriptText}</p>}
                                            {item.kind === 'unlinked' && item.after.length > 0 && <p className="text-gray-400"><span className="sync-dialog__side">Looks like</span>{item.after.map(line).join(' ')}</p>}
                                        </div>
                                    </div>
                                    <div className="mt-2 flex flex-wrap gap-1" role="radiogroup" aria-label={`${TITLE[item.kind]}${label ? `, shot ${label}` : ''}`}>
                                        {item.choices.map((option) => (
                                            <button key={option} type="button" role="radio" aria-checked={choice === option} data-choice={option} className="sync-dialog__choice"
                                                onClick={() => setChoices((prev) => new Map(prev).set(item.key, option))}>{choiceLabel(option, item, label)}</button>
                                        ))}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                )}
                {onAnalyze && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-gray-400" data-testid="sync-ai">
                        <button type="button" onClick={() => void analyze()} disabled={analyzing} data-testid="sync-analyze" title="Sends this scene's script and its shots' texts to your text AI. One text call; no images or videos."
                            className="rounded-md border border-gray-600 px-2.5 py-1 font-semibold text-gray-200 hover:bg-gray-700 disabled:opacity-50">{analyzing ? 'Analyzing…' : suggestions ? 'Analyze again' : 'Analyze with AI'}</button>
                        <span className="min-w-0 flex-1" role="status">{failed ? <span className="text-red-300">{failed}</span> : suggestions ? (suggestions.length ? `${suggestions.length} suggestion${suggestions.length === 1 ? '' : 's'} added to the list.` : 'The AI found nothing to change.') : 'Compares the meaning, not only the text. One text call; it only suggests.'}</span>
                    </div>
                )}
                {plan.edits.length > 0 && (
                    <div className="sync-dialog__edits" data-testid="sync-script-edits">
                        <div className="font-semibold text-gray-200">The script will change like this (Ctrl+Z takes back the shots; the script comes back with Script › Revisions):</div>
                        {plan.edits.map((edit, index) => (
                            <div key={index} className="mt-1 font-mono text-[11px]">
                                {edit.before && <div className="whitespace-pre-wrap text-red-300">− {edit.before}</div>}
                                <div className="whitespace-pre-wrap text-emerald-300">+ {edit.after}</div>
                            </div>
                        ))}
                    </div>
                )}
                {plan.skipped.size > 0 && <p className="mt-2 text-xs text-amber-300" role="status" data-testid="sync-skipped">{plan.skipped.size === 1 ? 'One choice' : `${plan.skipped.size} choices`} cannot be applied: the line already gets another text, or the new text would start another scene.</p>}
                {problem && <p className="mt-2 text-xs text-red-300" role="alert" data-testid="sync-problem">{problem}</p>}
                <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                    {keptCount > 0 && <button type="button" className="mr-auto rounded-md px-2 py-1.5 text-xs font-semibold text-indigo-300 hover:text-indigo-200" data-testid="sync-show-kept" onClick={() => onShowKept(!showKept)}>{showKept ? 'Hide' : 'Show'} {keptCount} left as {keptCount === 1 ? 'it is' : 'they are'}</button>}
                    <button type="button" onClick={onClose} className="rounded-md bg-gray-700 px-3 py-1.5 text-xs font-semibold text-gray-100 hover:bg-gray-600">{items.length ? 'Cancel' : 'Close'}</button>
                    {items.length > 0 && (
                        <button type="button" data-testid="sync-apply" title={changes < items.length ? 'What you leave as it is is not shown again until it changes' : undefined}
                            className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                            onClick={() => { const failed = onApply(plan, items.filter((item) => (choices.get(item.key) || 'keep') === 'keep' && item.kind !== 'ai').flatMap((item) => item.keys), sceneText); if (failed) setProblem(failed); else onClose(); }}>
                            {changes === 0 ? 'Leave all as they are' : `Apply ${changes} change${changes === 1 ? '' : 's'}`}
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
};
