import React, { useMemo, useRef, useState } from 'react';
import type { ScriptPassage, ShotPrompt } from '../../types';
import type { ScriptSceneBlock } from '../../utils/directorScenes';
import { passageOf, passagesInRange, shotsByUnit, type SceneUnit } from '../../utils/scriptPassages';
import { blockHasHeading } from './sceneScriptText';

type SceneScriptPanelProps = {
    /** The scene shown in the Storyboard; null = whole-script view (panel hidden). */
    sceneNumber: number | null;
    blocks: ScriptSceneBlock[];
    /** The lines of this scene, from the same text as its block. */
    units: SceneUnit[];
    /** The shots of this scene, in screen order. */
    shots: ShotPrompt[];
    labelOf: (shot: ShotPrompt) => string;
    /** The shot open in the sheet: its lines are highlighted. */
    activeShot: number | null;
    collapsed: boolean;
    onCollapse: (collapsed: boolean) => void;
    onPickShot: (shot: number) => void;
    onEditScript: () => void;
    /** Missing = this user cannot change shots. */
    onCreateShot?: (passages: ScriptPassage[]) => void;
    onLinkShot?: (shot: number, passages: ScriptPassage[]) => void;
};

/**
 * The scene's script beside its shots (#46). Read-only: the text is edited in Script. Plain text only, it never becomes markup.
 * A line opens its shot; a line without one, or selected text, can get a new shot or be linked to one.
 */
const SceneScriptPanel: React.FC<SceneScriptPanelProps> = ({ sceneNumber, blocks, units, shots, labelOf, activeShot, collapsed, onCollapse, onPickShot, onEditScript, onCreateShot, onLinkShot }) => {
    const textRef = useRef<HTMLPreElement>(null);
    const block = sceneNumber === null ? undefined : blocks.find((item) => item.sceneNumber === sceneNumber);
    const [picked, setPicked] = useState<{ passages: ScriptPassage[]; from: string } | null>(null);
    // Another scene, or its text changed: what was picked is no longer there (state adjusted during render).
    const key = `${sceneNumber}:${block?.text ?? ''}`;
    const [shownKey, setShownKey] = useState(key);
    if (shownKey !== key) { setShownKey(key); setPicked(null); }
    const [target, setTarget] = useState('');
    const owners = useMemo(() => (collapsed ? [] : shotsByUnit(units, shots)), [collapsed, units, shots]);

    if (sceneNumber === null || !blocks.length) return null;
    if (!block) return <p data-testid="scene-script-missing" className="px-1 text-xs text-gray-500">This scene number has no matching heading in the script.</p>;
    if (collapsed) {
        return (
            <button type="button" className="scene-script scene-script--collapsed" onClick={() => onCollapse(false)} aria-expanded={false} data-testid="scene-script-expand" title="Show the scene's script">
                <span>Script ›</span>
            </button>
        );
    }

    const text = block.text;
    const headingEnd = text.indexOf('\n', text.search(/\S/));
    const bodyStart = !blockHasHeading(block) ? 0 : headingEnd < 0 ? text.length : headingEnd;
    // Nothing is marked in a scene whose shots were never linked: every line would be.
    const marks = shots.some((shot) => shot.scriptPassages);
    const missing = marks ? owners.filter((entry) => entry.length === 0).length : 0;
    const canPick = Boolean(onCreateShot || onLinkShot);

    const pickUnit = (index: number) => {
        if (window.getSelection()?.isCollapsed === false) return;
        const list = owners[index];
        if (list.length) {
            setPicked(null);
            onPickShot(list[(list.indexOf(activeShot ?? -1) + 1) % list.length]);
        } else if (canPick) setPicked({ passages: [passageOf(units[index])], from: 'line' });
    };
    const pickSelection = () => {
        const selection = window.getSelection();
        const root = textRef.current;
        if (!canPick || !root || !selection || selection.isCollapsed || !selection.rangeCount) return;
        const range = selection.getRangeAt(0);
        if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return;
        const before = document.createRange();
        before.setStart(root, 0);
        before.setEnd(range.startContainer, range.startOffset);
        const from = offset + before.toString().length;
        const passages = passagesInRange(units, text, from, from + range.toString().length);
        if (passages.length) setPicked({ passages, from: 'selection' });
    };

    const offset = Math.max(0, bodyStart) + (text.slice(Math.max(0, bodyStart)).length - text.slice(Math.max(0, bodyStart)).trimStart().length);
    const parts: React.ReactNode[] = [];
    let at = offset;
    units.forEach((unit, index) => {
        if (unit.start > at) parts.push(text.slice(at, unit.start));
        const list = owners[index];
        const active = activeShot !== null && list.includes(activeShot);
        const names = shots.filter((shot) => list.includes(shot.shot)).map(labelOf).join(', ');
        parts.push(
            <span key={index} role="button" tabIndex={0} data-unit={index} data-state={active ? 'active' : list.length ? 'covered' : marks ? 'missing' : 'none'}
                className="scene-script__unit" title={list.length ? `Shot ${names}` : marks ? 'No shot covers this line' : undefined}
                onClick={() => pickUnit(index)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pickUnit(index); } }}>
                {text.slice(unit.start, unit.end)}
            </span>,
        );
        at = unit.end;
    });
    if (at < text.trimEnd().length) parts.push(text.slice(at).trimEnd());

    return (
        <section data-testid="scene-script-panel" className="scene-script" aria-label={`Script of scene ${block.sceneNumber}`}>
            <div className="scene-script__head">
                <div className="min-w-0">
                    <div className="text-[11px] text-gray-400">Scene {block.sceneNumber} of {blocks.length}{missing > 0 && <span className="text-amber-300" data-testid="scene-script-missing-lines"> · {missing} line{missing === 1 ? '' : 's'} without a shot</span>}</div>
                    <h3 className="mt-0.5 break-words font-mono text-xs font-bold uppercase tracking-wide text-white">{block.slugline}</h3>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                    <button type="button" onClick={onEditScript} className="scene-script__action" data-testid="scene-script-edit" title="The script is edited in the Script step">Edit in Script</button>
                    <button type="button" onClick={() => onCollapse(true)} className="scene-script__action" aria-expanded aria-label="Hide the script" title="Hide the script" data-testid="scene-script-collapse">‹</button>
                </div>
            </div>
            {parts.length
                ? <pre ref={textRef} className="scene-script__text" onMouseUp={pickSelection}>{parts}</pre>
                : <p className="p-3 text-xs text-gray-500">This scene has only its heading.</p>}
            {picked && (
                <div className="scene-script__pick" data-testid="scene-script-pick">
                    <p className="line-clamp-3 text-gray-300">{picked.passages.map((passage) => (passage.speaker ? `${passage.speaker}: ${passage.text}` : passage.text)).join(' ')}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                        {onCreateShot && <button type="button" className="rounded-md bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-500" data-testid="scene-script-new-shot" onClick={() => { onCreateShot(picked.passages); setPicked(null); }}>New shot</button>}
                        {onLinkShot && shots.length > 0 && (
                            <span className="flex min-w-0 flex-1 gap-1">
                                <select value={shots.some((shot) => String(shot.shot) === target) ? target : ''} aria-label="Link to a shot" data-testid="scene-script-link" className="min-w-0 flex-1 rounded border border-gray-600 bg-gray-900 px-1.5 py-1 text-gray-200"
                                    onChange={(event) => setTarget(event.target.value)}>
                                    <option value="" disabled>Link to shot…</option>
                                    {shots.map((shot) => <option key={shot.shot} value={shot.shot}>{labelOf(shot)} · {(shot.description || shot.prompt || '').slice(0, 50)}</option>)}
                                </select>
                                <button type="button" data-testid="scene-script-link-apply" disabled={!shots.some((shot) => String(shot.shot) === target)} className="rounded-md bg-gray-700 px-2.5 py-1 font-semibold text-gray-100 hover:bg-gray-600 disabled:opacity-40"
                                    onClick={() => { onLinkShot(Number(target), picked.passages); setPicked(null); setTarget(''); }}>Link</button>
                            </span>
                        )}
                        <button type="button" className="text-gray-400 hover:text-gray-200" onClick={() => setPicked(null)}>Cancel</button>
                    </div>
                </div>
            )}
        </section>
    );
};

export default SceneScriptPanel;
