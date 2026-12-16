import type { ScriptPassage, ShotPrompt } from '../types';
import { isSceneHeading, locateScenes } from './directorScenes.ts';
import { addPassages, findPassage, flatText, passageOf, proposePassages, samePassage, sceneUnits, shotsByUnit, textHash, type SceneUnit } from './scriptPassages.ts';

/**
 * "Sync with script" (#47): where the shots of a scene and its script differ, found by comparing text (no AI).
 * Nothing changes by itself: each difference has choices, the first one always leaves everything as it is.
 */
export type SyncChoice = 'keep' | 'update-shot' | 'update-script' | 'link' | 'add-shot' | 'add-to-script' | 'insert' | 'archive';

export type SyncItem = {
    /** The same difference has the same key, so one the user left as it is can be remembered. */
    key: string;
    /** 'ai': found by the analysis the user asked for (#48); never stored. */
    kind: 'changed' | 'gone' | 'uncovered' | 'unlinked' | 'ai';
    /** The shot it is about; for an uncovered line, the shot before it. */
    shot?: number;
    /** What the shot has. */
    before?: ScriptPassage;
    /** What the script has now, or the lines proposed. */
    after: ScriptPassage[];
    units: number[];
    choices: SyncChoice[];
    /** Why, and the text it proposes (only 'ai'). */
    reason?: string;
    proposal?: { description?: string; prompt?: string; scriptText?: string };
    /** Other keys kept with this one (each uncovered line has its own). */
    keys: string[];
};

type SyncShot = Pick<ShotPrompt, 'shot' | 'description' | 'prompt' | 'characters' | 'voiceoverText' | 'scriptPassages'>;

/** The words, who says them and which time: two people can say the same. */
const idOf = (passage: ScriptPassage) => `${passage.speaker || ''}:${passage.nth || 0}:${flatText(passage.text)}`;
const keyOf = (kind: string, ...parts: Array<string | number>) => `${kind}:${textHash(parts.join('|'))}`;
const MAX_GROUP = 3;

/** A passage of several sentences that is not in the scene as it was is compared sentence by sentence. */
const sentencesOf = (passages: ScriptPassage[], units: SceneUnit[]): ScriptPassage[] => passages.flatMap((passage) => {
    if (passage.speaker || findPassage(passage, units)?.exact) return [passage];
    const parts = sceneUnits(passage.text).map(passageOf);
    return parts.length > 1 ? parts : [passage];
});

/** The differences of one scene. `shots` in screen order. */
export const compareScene = (sceneId: string, units: SceneUnit[], shots: SyncShot[]): SyncItem[] => {
    const items: SyncItem[] = [];
    const proposals = new Map(proposePassages(shots, units).map((entry) => [entry.shot, entry.passages]));
    for (const shot of shots) {
        if (!shot.scriptPassages) {
            const lines = proposals.get(shot.shot) || [];
            const key = keyOf('unlinked', sceneId, shot.shot);
            items.push({ key, keys: [key], kind: 'unlinked', shot: shot.shot, after: lines, units: [], choices: ['keep', ...(lines.length ? ['link' as const] : []), 'insert', 'add-to-script', 'archive'] });
            continue;
        }
        const found = sentencesOf(shot.scriptPassages, units).map((passage) => ({ passage, match: findPassage(passage, units) }));
        const allGone = found.length > 0 && found.every((entry) => !entry.match);
        for (const { passage, match } of found) {
            if (match?.exact) continue;
            if (match) {
                const unit = units[match.units[0]];
                const key = keyOf('changed', sceneId, shot.shot, idOf(passage), idOf(unit));
                // Part of a line cannot replace the whole line.
                // Said by someone else now: only the words would change, not who says them.
                const whole = (!passage.speaker || passage.speaker === unit.speaker) && flatText(passage.text) !== flatText(unit.text) && flatText(passage.text).length >= flatText(unit.text).length * 0.6 && !/^\p{Ll}/u.test(passage.text);
                items.push({ key, keys: [key], kind: 'changed', shot: shot.shot, before: passage, after: [passageOf(unit)], units: match.units, choices: ['keep', 'update-shot', ...(whole ? ['update-script' as const] : [])] });
            } else {
                const key = keyOf('gone', sceneId, shot.shot, idOf(passage));
                items.push({ key, keys: [key], kind: 'gone', shot: shot.shot, before: passage, after: [], units: [], choices: ['keep', 'insert', 'add-to-script', ...(allGone ? ['archive' as const] : [])] });
            }
        }
    }
    // Until a shot is linked every line would be uncovered.
    if (!shots.some((shot) => shot.scriptPassages)) return items;
    const owners = shotsByUnit(units, shots.map((shot) => (shot.scriptPassages ? { ...shot, scriptPassages: sentencesOf(shot.scriptPassages, units) } : shot)));
    const order = new Map(shots.map((shot, index) => [shot.shot, index]));
    let group: number[] = [];
    const flush = () => {
        if (!group.length) return;
        const before = owners.slice(0, group[0]).flat().sort((a, b) => order.get(a)! - order.get(b)!).at(-1);
        const keys = group.map((index) => keyOf('uncovered', sceneId, idOf(units[index])));
        items.push({ key: keys.join(), keys, kind: 'uncovered', shot: before, after: group.map((index) => passageOf(units[index])), units: group, choices: ['keep', 'add-shot', ...(before !== undefined ? ['link' as const] : [])] });
        group = [];
    };
    units.forEach((_unit, index) => {
        if (owners[index].length) { flush(); return; }
        // A new paragraph of action is another moment; what is said stays with the action before it.
        if (group.length && units[index].kind === 'action' && units[index].start - units[index - 1].end > 1) flush();
        group.push(index);
        if (group.length === MAX_GROUP) flush();
    });
    flush();
    return items;
};

/** The differences not left as they are before; an uncovered group keeps only its lines still open. */
export const openSyncItems = (items: SyncItem[], kept: ReadonlySet<string>): SyncItem[] => items.flatMap((item) => {
    const open = item.keys.flatMap((key, index) => (kept.has(key) ? [] : [index]));
    if (!open.length) return [];
    if (open.length === item.keys.length) return [item];
    const keys = open.map((index) => item.keys[index]);
    return [{ ...item, key: keys.join(), keys, after: open.map((index) => item.after[index]), units: open.map((index) => item.units[index]) }];
});

/** What counts as out of sync on the board: not the shots of a scene where nothing was ever linked. */
export const outOfSync = (items: SyncItem[], shots: SyncShot[]) => (shots.some((shot) => shot.scriptPassages) ? items : []);

export type ScriptEdit = { before: string; after: string };
export type SyncPlan = {
    /** The scene's text after the changes; null when it does not change. */
    sceneText: string | null;
    edits: ScriptEdit[];
    /** New passages per shot. */
    links: Map<number, ScriptPassage[]>;
    /** New texts per shot: a description that was exactly the old line, or a rewrite the AI proposed. */
    texts: Map<number, { description?: string; prompt?: string }>;
    newShots: Array<{ passages: ScriptPassage[]; description?: string; prompt?: string }>;
    archive: number[];
    /** Choices that cannot be done (two texts for one line, a text that would start another scene). */
    skipped: Set<string>;
};

const written = (passage: ScriptPassage) => (passage.speaker ? `${passage.speaker}\n${passage.text}` : passage.text);

/** What the choices do, before doing it: the same plan is shown and applied. */
export const planSync = (sceneText: string, units: SceneUnit[], shots: SyncShot[], items: SyncItem[], choices: ReadonlyMap<string, SyncChoice>): SyncPlan => {
    const plan: SyncPlan = { sceneText: null, edits: [], links: new Map(), texts: new Map(), newShots: [], archive: [], skipped: new Set() };
    const pieces: Array<{ start: number; end: number; text: string }> = [];
    const byShot = new Map(shots.map((shot) => [shot.shot, shot]));
    const passagesOf = (shot: number) => plan.links.get(shot) ?? sentencesOf(byShot.get(shot)?.scriptPassages ?? [], units);
    const startsScene = (text: string) => text.split('\n').some((row) => isSceneHeading(row.trim()));
    /** After the paragraph of the last line covered up to this shot; the top of the scene when there is none. */
    const placeAfter = (shot: number) => {
        let last = -1;
        for (const entry of shots) {
            for (const passage of entry.scriptPassages || []) last = Math.max(last, ...(findPassage(passage, units)?.units || []));
            if (entry.shot === shot) break;
        }
        if (last < 0) {
            const first = sceneText.split('\n', 1)[0];
            return isSceneHeading(first.trim()) ? first.length : 0;
        }
        const blank = sceneText.slice(units[last].end).search(/\n[ \t]*\n/);
        return blank < 0 ? sceneText.length : units[last].end + blank;
    };
    for (const item of items) {
        const choice = choices.get(item.key) || 'keep';
        if (choice === 'keep' || !item.choices.includes(choice)) continue;
        if (choice === 'archive') { plan.archive.push(item.shot!); continue; }
        if (choice === 'add-shot') { plan.newShots.push({ passages: item.after, ...(item.proposal?.description ? { description: item.proposal.description, prompt: item.proposal.prompt } : {}) }); continue; }
        const shot = item.shot!;
        if (choice === 'link') { plan.links.set(shot, addPassages(passagesOf(shot), item.after, units)); continue; }
        if (choice === 'insert') { plan.links.set(shot, item.before ? passagesOf(shot).filter((passage) => !samePassage(passage, item.before!)) : []); continue; }
        if (choice === 'update-shot' && item.kind === 'ai') {
            plan.texts.set(shot, { ...plan.texts.get(shot), ...(item.proposal?.description ? { description: item.proposal.description } : {}), ...(item.proposal?.prompt ? { prompt: item.proposal.prompt } : {}) });
            continue;
        }
        if (choice === 'update-shot') {
            plan.links.set(shot, passagesOf(shot).map((passage) => (samePassage(passage, item.before!) ? item.after[0] : passage)));
            // A text that was just the old line follows; one the user wrote stays.
            const was = (text?: string) => flatText(text || '') === flatText(item.before!.text);
            const entry = byShot.get(shot);
            if (was(entry?.description) || was(entry?.prompt)) plan.texts.set(shot, { ...plan.texts.get(shot), ...(was(entry?.description) ? { description: item.after[0].text } : {}), ...(was(entry?.prompt) ? { prompt: item.after[0].text } : {}) });
            continue;
        }
        if (choice === 'update-script') {
            const unit = units[item.units[0]];
            const text = item.proposal?.scriptText ?? item.before!.text;
            // Two proposals for the same line: the first one chosen stays.
            if (pieces.some((piece) => piece.start === unit.start && piece.end === unit.end) || startsScene(text)) { plan.skipped.add(item.key); continue; }
            pieces.push({ start: unit.start, end: unit.end, text });
            plan.edits.push({ before: sceneText.slice(unit.start, unit.end), after: text });
            // The shot this was written for follows the new line; others see it as a change.
            if (item.kind === 'ai') plan.links.set(shot, passagesOf(shot).map((passage) => {
                const found = findPassage(passage, units)?.units;
                return found?.length === 1 && found[0] === item.units[0] ? { ...passage, text } : passage;
            }));
            continue;
        }
        // add-to-script
        const added = item.before ? [item.before] : sceneUnits((byShot.get(shot)?.description || byShot.get(shot)?.prompt || '').replace(/\s+/g, ' ').trim()).map(passageOf);
        const text = item.before ? written(item.before) : added.map((passage) => passage.text).join(' ');
        if (!added.length || startsScene(text)) { plan.skipped.add(item.key); continue; }
        const at = placeAfter(shot);
        pieces.push({ start: at, end: at, text: `${at ? '\n\n' : ''}${text}${!at ? '\n\n' : /^\n[^\n]/.test(sceneText.slice(at)) ? '\n' : ''}` });
        plan.edits.push({ before: '', after: text });
        if (!item.before) plan.links.set(shot, added);
    }
    if (pieces.length) {
        let text = sceneText;
        // From the end, so earlier places stay valid; several at one place keep their order.
        pieces.map((piece, index) => ({ ...piece, index })).sort((a, b) => b.start - a.start || b.index - a.index)
            .forEach((piece) => { text = text.slice(0, piece.start) + piece.text + text.slice(piece.end); });
        if (text !== sceneText) plan.sceneText = text;
    }
    for (const shot of plan.archive) { plan.links.delete(shot); plan.texts.delete(shot); }
    return plan;
};

/** The whole script with one scene's text replaced; the rest is not touched. Null when the scene is not where it was. */
export const replaceSceneText = (script: string, sceneNumber: number, expected: string, next: string): string | null => {
    const text = script.replace(/\r\n?/g, '\n');
    const block = locateScenes(text).find((entry) => entry.sceneNumber === sceneNumber);
    return block?.text === expected ? text.slice(0, block.start) + next + text.slice(block.start + block.text.length) : null;
};

const cleaned = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/[\p{Cc}\p{Bidi_Control}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const MAX_FINDINGS = 40;

/**
 * The analysis' answer as differences with choices (#48). Only shots and lines of this scene count; the
 * rest of the answer is dropped, and every text is a proposal the user accepts or not.
 */
export const readSceneAnalysis = (raw: unknown, units: SceneUnit[], shots: SyncShot[]): SyncItem[] => {
    const list = raw && typeof raw === 'object' && Array.isArray((raw as { findings?: unknown }).findings) ? (raw as { findings: unknown[] }).findings : [];
    const known = new Map(shots.map((shot) => [shot.shot, shot]));
    const seen = new Set<string>();
    return list.slice(0, MAX_FINDINGS).flatMap((entry): SyncItem[] => {
        if (!entry || typeof entry !== 'object') return [];
        const finding = entry as Record<string, unknown>;
        const shot = typeof finding.shot === 'number' ? known.get(finding.shot) : undefined;
        if (!shot && finding.shot != null) return [];
        const lines = [...new Set(Array.isArray(finding.scriptLines) ? finding.scriptLines.slice(0, 60) : [])].filter((line): line is number => Number.isInteger(line) && (line as number) >= 1 && (line as number) <= units.length).map((line) => line - 1).sort((a, b) => a - b);
        const reason = cleaned(finding.problem, 300);
        const description = cleaned(finding.newDescription, 1500);
        const prompt = cleaned(finding.newPrompt, 3000);
        const scriptText = cleaned(finding.newScriptText, 1500);
        const choices: SyncChoice[] = ['keep'];
        if (shot) {
            const covered = lines.length ? shotsByUnit(units, [shot]) : [];
            if (lines.some((line) => !covered[line].length)) choices.push('link');
            if (description && flatText(description) !== flatText(shot.description || '')) choices.push('update-shot');
            if (scriptText && !isSceneHeading(scriptText) && lines.length === 1 && flatText(scriptText) !== flatText(units[lines[0]].text)) choices.push('update-script');
        } else if (lines.length) choices.push('add-shot');
        if (choices.length === 1 || !reason) return [];
        const key = `ai:${textHash([shot?.shot ?? '-', lines.join(), reason, description, scriptText].join('|'))}`;
        if (seen.has(key)) return [];
        seen.add(key);
        return [{
            key, keys: [key], kind: 'ai', shot: shot?.shot, after: lines.map((line) => passageOf(units[line])), units: lines, choices, reason,
            proposal: { ...(description ? { description } : {}), ...(prompt ? { prompt } : {}), ...(choices.includes('update-script') ? { scriptText } : {}) },
        }];
    });
};
