import React, { useEffect, useRef, useState } from 'react';
import type { ScriptPassage, ShotPrompt } from '../../types';
import { addPassages, findPassage, passageOf, samePassageList, type SceneUnit } from '../../utils/scriptPassages';

const Passage: React.FC<{ passage: ScriptPassage }> = ({ passage }) => (
    <span className="text-gray-200">{passage.speaker && <span className="mr-1 font-semibold text-amber-300">{passage.speaker}</span>}{passage.speaker ? `“${passage.text}”` : passage.text}</span>
);

type BlockProps = {
    shot: ShotPrompt;
    /** The scene's script now; empty when the shot has no scene. */
    units: SceneUnit[];
    onChange: (passages: ScriptPassage[]) => void;
    /** Done after the lines changed: the shot's lines now, to rewrite the shot from them. */
    onLinesChanged?: (passages: ScriptPassage[]) => void;
    /** Beside Done, which sends the shot to be rewritten. */
    note?: React.ReactNode;
};

/** What the script says in this shot, and which lines of the scene it covers (#45). */
export const ShotScriptBlock: React.FC<BlockProps> = ({ shot, units, onChange, onLinesChanged, note }) => {
    const [editOpen, setEditing] = useState(false);
    // The lines when "Change lines" was opened; Done compares with them.
    const atOpen = useRef<{ shot: number; passages: ScriptPassage[] | undefined } | null>(null);
    const startEditing = () => { atOpen.current = { shot: shot.shot, passages: shot.scriptPassages }; setEditing(true); };
    const finishEditing = () => {
        const start = atOpen.current;
        atOpen.current = null;
        setEditing(false);
        if (start && start.shot === shot.shot && !samePassageList(start.passages || [], shot.scriptPassages || [])) onLinesChanged?.(shot.scriptPassages || []);
    };
    // The shot as last shown, for leaving the edit without Done (effects see it before the next shot's).
    const shown = useRef({ shot: shot.shot, passages: shot.scriptPassages, onLinesChanged });
    useEffect(() => { shown.current = { shot: shot.shot, passages: shot.scriptPassages, onLinesChanged }; });
    /** "No script": no lines to write the shot from, so no AI rewrite (the cast already followed). */
    const finishEditingAfterInsert = () => {
        atOpen.current = null;
        setEditing(false);
    };
    // Another shot shown, or the sheet closed, while editing: lines that changed still rewrite the shot,
    // and the next edit starts fresh.
    useEffect(() => () => {
        const start = atOpen.current;
        atOpen.current = null;
        const last = shown.current;
        if (start && start.shot === last.shot && !samePassageList(start.passages || [], last.passages || []) && (last.passages || []).length > 0) last.onLinesChanged?.(last.passages || []);
        setEditing(false);
    }, [shot.shot]);
    // Without lines to tick (its scene left the script) there is nothing to edit.
    const editing = editOpen && units.length > 0;
    const passages = shot.scriptPassages;
    const found = (passages || []).map((passage) => ({ passage, match: findPassage(passage, units) }));
    const covered = new Set(found.flatMap((entry) => entry.match?.units || []));
    /** Ticking a line changes only that line: passages not in the scene now, or of selected text, stay as they are. */
    const toggle = (index: number) => onChange(covered.has(index)
        ? found.flatMap(({ passage, match }) => (!match?.units.includes(index) ? [passage] : match.units.filter((unit) => unit !== index).map((unit) => passageOf(units[unit]))))
        : addPassages(passages || [], [passageOf(units[index])], units));

    return (
        <section className="border-b border-gray-700 p-3 text-xs" data-testid="shot-script" aria-label="Script of this shot">
            <div className="mb-1 flex items-center justify-between">
                <span className="text-[10px] uppercase tracking-wide text-gray-500">Script</span>
                {units.length > 0 && (
                    <span className="help-pair">{editing && note}<button type="button" onClick={() => (editing ? finishEditing() : startEditing())} aria-expanded={editing} data-testid="shot-script-edit"
                        className="text-[10px] font-semibold text-indigo-300 hover:text-indigo-200">{editing ? 'Done' : 'Change lines'}</button></span>
                )}
            </div>
            {!editing && (passages?.length
                ? <ul className="space-y-1">{found.map(({ passage, match }, index) => (
                    <li key={index}><Passage passage={passage} />{!match && <span className="ml-1 text-[10px] text-amber-300">not in this scene now</span>}{match && !match.exact && <span className="ml-1 text-[10px] text-amber-300">changed in the script</span>}</li>
                ))}</ul>
                : <p className="text-gray-400">{passages ? 'Insert: not in the script.' : 'Not linked to the script yet.'}</p>)}
            {editing && (
                <div className="max-h-56 overflow-y-auto rounded border border-gray-700" data-testid="shot-script-lines">
                    {units.map((unit, index) => (
                        <label key={index} className="flex cursor-pointer items-start gap-2 px-2 py-1 hover:bg-gray-700/50">
                            <input type="checkbox" className="mt-0.5" checked={covered.has(index)} onChange={() => toggle(index)} />
                            <Passage passage={unit} />
                        </label>
                    ))}
                    {(!passages || passages.length > 0) && <button type="button" onClick={() => { onChange([]); finishEditingAfterInsert(); }} className="w-full border-t border-gray-700 px-2 py-1.5 text-left text-gray-300 hover:bg-gray-700/50" data-testid="shot-script-insert">No script: this shot is an insert</button>}
                </div>
            )}
        </section>
    );
};

export type ScriptLinkRow = { shot: number; label: string; description: string; passages: ScriptPassage[]; confident: boolean };
type DialogProps = { rows: ScriptLinkRow[]; onApply: (links: Map<number, ScriptPassage[]>) => void; onCancel: () => void };

/** Proposed script lines for shots made before shots had them; only the ticked ones are linked (#45). */
export const ScriptLinkDialog: React.FC<DialogProps> = ({ rows, onApply, onCancel }) => {
    const linkable = rows.filter((row) => row.passages.length > 0);
    const [picked, setPicked] = useState<Set<number>>(() => new Set(linkable.filter((row) => row.confident).map((row) => row.shot)));
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onCancel(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onCancel]);
    const toggle = (shot: number) => setPicked((prev) => { const next = new Set(prev); if (!next.delete(shot)) next.add(shot); return next; });
    // The shots can change while this is open (an agent, undo): only the ones listed count.
    const chosen = linkable.filter((row) => picked.has(row.shot));
    const rest = rows.length - linkable.length;

    return (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
            <div role="dialog" aria-modal="true" aria-labelledby="script-link-title" data-testid="script-link-dialog"
                className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl border border-gray-700 p-5 text-gray-100 shadow-2xl" style={{ background: '#111827' }}>
                <h2 id="script-link-title" className="text-base font-bold">Link shots to the script</h2>
                <p className="mt-1 text-xs text-gray-400">
                    The script lines each shot seems to show, from its description. Nothing is sent to an AI. An empty voiceover text is filled with the line spoken; text you wrote stays.
                    {rest > 0 && ` ${rest} shot${rest === 1 ? ' has' : 's have'} no line that fits: link ${rest === 1 ? 'it' : 'them'} in the shot itself, under Script.`}
                </p>
                <ul className="mt-3 min-h-0 flex-1 divide-y divide-gray-700 overflow-y-auto rounded-lg border border-gray-700 text-xs">
                    {linkable.map((row) => (
                        <li key={row.shot} data-testid={`script-link-item-${row.shot}`}>
                            <label className="flex cursor-pointer items-start gap-3 p-2 hover:bg-gray-800">
                                <input type="checkbox" className="mt-0.5" checked={picked.has(row.shot)} onChange={() => toggle(row.shot)} />
                                <span className="w-12 shrink-0 font-mono font-semibold text-gray-300">{row.label}</span>
                                <span className="min-w-0 flex-1 text-gray-400"><span className="line-clamp-3">{row.description || '—'}</span>{!row.confident && <span className="text-amber-300">Not sure</span>}</span>
                                <span className="min-w-0 flex-1 space-y-1">{row.passages.map((passage, index) => <span key={index} className="block"><Passage passage={passage} /></span>)}</span>
                            </label>
                        </li>
                    ))}
                </ul>
                <div className="mt-4 flex items-center justify-end gap-2">
                    {chosen.length < linkable.length && <button type="button" onClick={() => setPicked(new Set(linkable.map((row) => row.shot)))} className="mr-auto rounded-md px-3 py-1.5 text-xs font-semibold text-indigo-300 hover:text-indigo-200">Select all</button>}
                    <button type="button" onClick={onCancel} className="rounded-md bg-gray-700 px-3 py-1.5 text-xs font-semibold text-gray-100 hover:bg-gray-600">Cancel</button>
                    <button type="button" disabled={chosen.length === 0} onClick={() => onApply(new Map(chosen.map((row) => [row.shot, row.passages])))} data-testid="script-link-apply"
                        className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40">Link {chosen.length} shot{chosen.length === 1 ? '' : 's'}</button>
                </div>
            </div>
        </div>
    );
};

/** The shot's script lines as Storyboard links them, read-only (#67): Filming shows them; they change in Storyboard. */
export const ShotScriptLines: React.FC<{ shot: ShotPrompt; testId?: string }> = ({ shot, testId = 'shot-script-readonly' }) => {
    // Well-formed lines only, as readPassages keeps them; a line is shown whole up to 1,000 characters.
    const cleaned = Array.isArray(shot.scriptPassages) ? shot.scriptPassages.slice(0, 60).flatMap((passage): ScriptPassage[] => {
        if (!passage || typeof passage.text !== 'string' || (passage.speaker != null && typeof passage.speaker !== 'string')) return [];
        // Shown as stored, without control or format characters (no bidi tricks on screen).
        const plain = (value: string) => value.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim();
        const text = plain(passage.text.slice(0, 1000));
        const speaker = typeof passage.speaker === 'string' ? plain(passage.speaker.slice(0, 200)).slice(0, 100) : '';
        return text ? [{ text: passage.text.length > 1000 ? `${text}…` : text, ...(speaker ? { speaker } : {}) }] : [];
    }) : undefined;
    // Lines that were all malformed are not an insert: the shot is shown as not linked.
    const passages = cleaned && cleaned.length === 0 && (shot.scriptPassages?.length || 0) > 0 ? undefined : cleaned;
    return (
        <section className="mb-3 rounded-md border border-gray-700/60 bg-gray-900/40 px-2 py-1.5 text-xs" data-testid={testId} aria-label="Script of this shot">
            <span className="text-[10px] uppercase tracking-wide text-gray-500" title="The script lines linked to this shot in Storyboard (change them there).">Script</span>
            {passages?.length
                ? <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto break-words">{passages.map((passage, index) => <li key={index}><Passage passage={passage} /></li>)}</ul>
                : <p className="mt-1 text-gray-400">{passages ? 'Insert: not in the script.' : 'Not linked to the script yet (link it in Storyboard).'}</p>}
        </section>
    );
};
