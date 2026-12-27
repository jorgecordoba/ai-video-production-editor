import { unknownFieldsOf } from './unknownFields.ts';
import type { ScriptSceneRecord, ShotPrompt } from '../types';
import { isSceneHeading, type ScriptSceneBlock } from './directorScenes.ts';
import { relabelScenes } from './shotEditing.ts';

/**
 * Scenes keep an identity (#44). The script only has headings, so a scene's number is its position
 * and changes when a scene is added, removed or moved. `StoryBible.scriptScenes` remembers every scene
 * with an id; shots point at the id, and their number, label and slugline follow the script.
 */

type SceneShot = Pick<ShotPrompt, 'shot' | 'sceneNumber' | 'sceneShotNumber' | 'shotLabel' | 'sceneSlugline' | 'sceneId' | 'multiFrameShotNumbers'>;

/** What another version wrote in a scene's record follows the scene (#95). */
const otherFields = (record?: ScriptSceneRecord) => unknownFieldsOf(record, ['id', 'number', 'slugline', 'text', 'mergedInto', 'lastNumber']);

const flat = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** A slugline for comparing: case, punctuation and scene numbers in front do not count. */
export const sluglineKey = (slugline?: string) => flat((slugline || '').replace(/^\s*\d{1,4}[A-Z]?(?:[.)-])?\s+/i, ''));
/** The scene text without its heading (a script without headings is all text). */
const bodyOf = (text: string) => {
    const lines = text.split('\n');
    return flat((isSceneHeading(lines[0]) ? lines.slice(1) : lines).join('\n'));
};
/** One heading being typed into the other: most of it is the same at the start and the end. */
const sameWhileTyping = (a: string, b: string) => {
    const [one, two] = [sluglineKey(a), sluglineKey(b)];
    const longest = Math.max(one.length, two.length);
    const shortest = Math.min(one.length, two.length);
    let start = 0;
    while (start < shortest && one[start] === two[start]) start += 1;
    let end = 0;
    while (end < shortest - start && one[one.length - 1 - end] === two[two.length - 1 - end]) end += 1;
    return start + end >= longest / 2;
};
const wordsOf = (body: string) => new Set(body.split(' ').filter((word) => word.length > 2));
const overlap = (a: Set<string>, b: Set<string>) => {
    if (!a.size || !b.size) return 0;
    let shared = 0;
    for (const word of a) if (b.has(word)) shared += 1;
    return (2 * shared) / (a.size + b.size);
};
/** Removed scenes kept without shots, so a scene cut and pasted later gets its shots back. */
const MAX_REMOVED = 60;
const MAX_PAIRS = 250_000;
const MAX_RECORDS = 5000;

const sameRecords = (a: ScriptSceneRecord[], b: ScriptSceneRecord[]) => a.length === b.length && a.every((record, index) => {
    const other = b[index];
    return record.id === other.id && record.number === other.number && record.slugline === other.slugline && record.text === other.text && record.mergedInto === other.mergedInto && record.lastNumber === other.lastNumber;
});

/**
 * The scene records for the script as it is now. A scene is recognised by its text, then by how
 * similar it is (edited text or heading), then by its place between scenes already recognised. One
 * that is gone keeps its record without a number; `mergedInto` when its text now sits in another
 * scene (its heading was deleted). An empty script changes nothing.
 */
export const reconcileScenes = (
    records: ScriptSceneRecord[],
    blocks: ScriptSceneBlock[],
    makeId: () => string,
    usedIds: ReadonlySet<string> = new Set(),
): ScriptSceneRecord[] => {
    if (!blocks.length) return records;
    const matched = new Map<number, ScriptSceneRecord>();
    const free = new Set(records);
    const take = (index: number, record: ScriptSceneRecord) => { matched.set(index, record); free.delete(record); };
    // Scenes in the script before the ones removed from it.
    const ordered = [...records].sort((a, b) => Number(a.number === null) - Number(b.number === null));

    const byText = new Map<string, ScriptSceneRecord[]>();
    for (const record of ordered) {
        const key = flat(record.text);
        const same = byText.get(key);
        if (same) same.push(record); else byText.set(key, [record]);
    }
    // Of two scenes with the same text, the one in the same place first.
    blocks.forEach((block, index) => {
        const same = byText.get(flat(block.text));
        const at = same?.findIndex((record) => record.number === block.sceneNumber) ?? -1;
        if (same && at >= 0) take(index, same.splice(at, 1)[0]);
    });
    blocks.forEach((block, index) => {
        const same = matched.has(index) ? undefined : byText.get(flat(block.text))?.shift();
        if (same) take(index, same);
    });

    const open = blocks.map((block, index) => ({ block, index })).filter(({ index }) => !matched.has(index));
    // Comparing every scene with every other one freezes the window on a script of absurd size.
    if (open.length && free.size && open.length * free.size <= MAX_PAIRS) {
        const left = [...free].map((record) => ({ record, key: sluglineKey(record.slugline), words: wordsOf(bodyOf(record.text)) }));
        const pairs = open.flatMap(({ block, index }) => {
            const key = sluglineKey(block.slugline);
            const words = wordsOf(bodyOf(block.text));
            return left.map((entry) => {
                const text = overlap(entry.words, words);
                const sameHeading = entry.key === key;
                const near = entry.record.number === block.sceneNumber ? 0.05 : 0;
                return { index, record: entry.record, accept: text >= 0.5 || (sameHeading && text >= 0.2), score: text + (sameHeading ? 0.4 : 0) + near + (entry.record.number === null ? 0 : 0.1) };
            });
        }).filter((pair) => pair.accept).sort((a, b) => b.score - a.score);
        for (const pair of pairs) if (!matched.has(pair.index) && free.has(pair.record)) take(pair.index, pair.record);

        // What is left: one scene rewritten in place, between the same neighbours.
        const live = records.filter((record) => record.number !== null).sort((a, b) => a.number! - b.number!);
        for (const { block, index } of open) {
            if (matched.has(index) || (index + 1 < blocks.length && !matched.has(index + 1)) || (index > 0 && !matched.has(index - 1))) continue;
            const before = index > 0 ? live.indexOf(matched.get(index - 1)!) : -1;
            const after = index + 1 < blocks.length ? live.indexOf(matched.get(index + 1)!) : live.length;
            if (after - before !== 2 || (index > 0 && before < 0)) continue;
            const candidate = live[before + 1];
            if (!candidate || !free.has(candidate)) continue;
            const typing = bodyOf(candidate.text).length < 40 && bodyOf(block.text).length < 40;
            if (sluglineKey(candidate.slugline) === sluglineKey(block.slugline) || (typing && sameWhileTyping(candidate.slugline, block.slugline))) take(index, candidate);
        }
    }

    const next: ScriptSceneRecord[] = blocks.map((block, index) => ({ ...otherFields(matched.get(index)), id: matched.get(index)?.id || makeId(), number: block.sceneNumber, slugline: block.slugline, text: block.text }));
    const bodies = next.map((record) => ({ id: record.id, body: ` ${bodyOf(record.text)} ` }));
    const before = new Map(records.map((record) => [record.id, ` ${bodyOf(record.text)} `]));
    let spare = 0;
    for (const record of [...free].sort((a, b) => Number(b.number !== null) - Number(a.number !== null))) {
        const body = bodyOf(record.text);
        const used = usedIds.has(record.id);
        if (!used && (!body || spare >= MAX_REMOVED)) continue;
        if (!used) spare += 1;
        // Merged only into a scene that did not have this text before: two scenes can share a paragraph.
        const words = wordsOf(body);
        const stillIn = (text: string) => { const other = wordsOf(text); return words.size > 0 && [...words].filter((word) => other.has(word)).length >= words.size * 0.6; };
        // Once merged, editing the text there does not undo it.
        const holder = body.length >= 20 ? bodies.find((entry) => entry.id === record.mergedInto && stillIn(entry.body)) || bodies.find((entry) => entry.body.includes(` ${body} `)
            && (entry.id === record.mergedInto || !before.get(entry.id)?.includes(` ${body} `))) : undefined;
        next.push({ ...otherFields(record), id: record.id, number: null, slugline: record.slugline, text: record.text, lastNumber: record.number ?? record.lastNumber, ...(holder ? { mergedInto: holder.id } : {}) });
    }
    return sameRecords(records, next) ? records : next;
};

/** The scene a shot of this record belongs to now, or null when it is not in the script. */
const placeOf = (records: ScriptSceneRecord[], id: string): ScriptSceneRecord | null | undefined => {
    const record = records.find((entry) => entry.id === id);
    if (!record) return undefined;
    if (record.number !== null) return record;
    return (record.mergedInto && records.find((entry) => entry.id === record.mergedInto && entry.number !== null)) || null;
};

const sceneNumberOf = (shot: SceneShot) => (Number.isFinite(shot.sceneNumber) ? Number(shot.sceneNumber) : null);

/**
 * Shots follow their scene: number, slugline and label come from the record their id points at. A shot
 * whose scene left the script keeps its id and has no scene number (it gets it back with the scene).
 * A shot without an id takes the one of its number when its slugline agrees, or when `trusted` says so;
 * the rest wait for the user (see planSceneRepair). Returns the same list when nothing changes.
 */
export const followScenes = <T extends SceneShot>(shots: T[], records: ScriptSceneRecord[], trusted: (shot: T) => boolean = () => false): T[] => {
    if (!records.length) return shots;
    const headings = new Map<string, number>();
    for (const record of records) if (record.number !== null) headings.set(sluglineKey(record.slugline), (headings.get(sluglineKey(record.slugline)) || 0) + 1);
    // A heading used twice does not tell which of the scenes it is.
    const sameHeading = (shot: T, record: ScriptSceneRecord) => {
        const key = sluglineKey(record.slugline);
        return Boolean(shot.sceneSlugline) && sluglineKey(shot.sceneSlugline) === key && headings.get(key) === 1;
    };
    const touched = new Set<number>();
    let changed = false;
    const next = shots.map((shot) => {
        const current = sceneNumberOf(shot);
        const place = shot.sceneId ? placeOf(records, shot.sceneId) : undefined;
        if (place === undefined) {
            const record = current === null ? undefined : records.find((entry) => entry.number === current);
            if (!record || !(sameHeading(shot, record) || trusted(shot))) return shot;
            changed = true;
            return { ...shot, sceneId: record.id, sceneSlugline: record.slugline };
        }
        if (place === null) {
            if (current === null && !shot.shotLabel) return shot;
            changed = true;
            if (current !== null) touched.add(current);
            return { ...shot, sceneNumber: undefined, shotLabel: undefined };
        }
        if (current === place.number && shot.sceneSlugline === place.slugline) return shot;
        changed = true;
        if (current !== place.number) {
            touched.add(place.number!);
            if (current !== null) touched.add(current);
        }
        // Its heading was deleted: its shots go after the ones of the scene that took the text.
        const joins = current !== place.number && place.id !== shot.sceneId;
        return { ...shot, sceneNumber: place.number!, sceneSlugline: place.slugline, ...(joins ? { sceneShotNumber: (shot.sceneShotNumber ?? 0) + 100_000 } : {}) };
    });
    if (!changed) return shots;
    return touched.size ? relabelScenes(next, touched) : next;
};

/**
 * A change to the shot list gives new shots, and shots moved to another scene, the id of that scene.
 * Everything that edits shots works with scene numbers, so this runs on every write.
 */
export const assignSceneIds = <T extends SceneShot>(before: T[], after: T[], records: ScriptSceneRecord[]): T[] => {
    if (after === before || !records.length) return after;
    const previous = new Map(before.map((shot) => [shot.shot, shot]));
    let changed = false;
    const next = after.map((shot) => {
        const old = previous.get(shot.shot);
        const current = sceneNumberOf(shot);
        if (old && sceneNumberOf(old) === current) return shot;
        const record = current === null ? undefined : records.find((entry) => entry.number === current);
        // A new shot that names another heading was written for a script these records do not have yet
        // (an agent changes both at once): the sync links it, one render later.
        if (!old && record && shot.sceneSlugline && sluglineKey(shot.sceneSlugline) !== sluglineKey(record.slugline)) return shot;
        if (shot.sceneId === record?.id && (!record || shot.sceneSlugline === record.slugline)) return shot;
        changed = true;
        return { ...shot, sceneId: record?.id, sceneSlugline: record?.slugline ?? (current === null ? undefined : shot.sceneSlugline) };
    });
    return changed ? next : after;
};

/** Marks generated shots with their scene when the run starts, so they can be placed after the script changed. */
export const stampScenes = <T extends { sceneNumber?: number; sceneId?: string }>(shots: T[], records: ScriptSceneRecord[]): T[] => shots.map((shot) => {
    const record = records.find((entry) => entry.number !== null && entry.number === shot.sceneNumber);
    return record ? { ...shot, sceneId: record.id } : shot;
});

/**
 * Generated shots where their scene is now: the script may have changed while they were made, and a
 * scene number could name another scene by then. Shots of a scene that is gone are left out and counted.
 */
export const placeInCurrentScenes = <T extends SceneShot>(shots: T[], records: ScriptSceneRecord[]): { shots: T[]; dropped: number } => {
    if (!records.length) return { shots, dropped: 0 };
    // An id with no record left is gone too: its number may name another scene now.
    const gone = new Set(shots.filter((shot) => shot.sceneId && !placeOf(records, shot.sceneId)));
    const kept = gone.size ? shots.filter((shot) => !gone.has(shot)) : shots;
    return { shots: followScenes(kept, records), dropped: gone.size };
};

/** What a shot shares with collaborators: each has their own script, so scene ids and headings taken from it stay local. */
export const withoutSceneLink = <T extends { sceneId?: string; sceneSlugline?: string }>(shot: T): T => {
    if (!shot.sceneId) return shot;
    const { sceneId: _sceneId, sceneSlugline: _sceneSlugline, ...shared } = shot;
    return shared as T;
};

/** Shots from a collaborator keep the local link to their scene while they stay in that scene. */
export const keepSceneLinks = <T extends SceneShot>(local: T[], incoming: T[]): T[] => {
    const own = new Map(local.map((shot) => [shot.shot, shot]));
    return incoming.map((received) => {
        // Their ids mean nothing here (ours do not travel).
        const shot = received.sceneId ? { ...received, sceneId: undefined } : received;
        const mine = own.get(shot.shot);
        return mine?.sceneId && sceneNumberOf(mine) === sceneNumberOf(shot) ? { ...shot, sceneId: mine.sceneId, sceneSlugline: mine.sceneSlugline } : shot;
    });
};

/** A shot whose scene looks wrong, with the scene its text fits best. */
export type SceneRepairItem = { shot: number; current: number | null; proposed: number; confident: boolean; words: string[] };

const STOP = new Set('the and with for from into his her their they them that this then over under while shot scene camera close wide medium angle light lighting day night int ext cinematic lens frame background foreground'.split(' '));
const contentWords = (text: string) => new Set(flat(text).split(' ').filter((word) => word.length > 2 && !STOP.has(word)));

/**
 * Shots made before scenes had an identity got their scene from their place in the list. For those
 * without a scene, or never confirmed, this proposes the scene whose text they fit best: rare words
 * count more, and shots are expected to follow the script's order. With `records`, also the shots
 * whose scene left the script (a rewrite or a translation), by its old place when no text fits,
 * most shots lost their scene and the one there has no shots. Only a proposal.
 */
export const planSceneRepair = (
    shots: Array<SceneShot & Pick<ShotPrompt, 'description' | 'prompt' | 'characters' | 'environment'>>,
    scenes: ScriptSceneBlock[],
    records: ScriptSceneRecord[] = [],
): SceneRepairItem[] => {
    const lost = (shot: SceneShot) => Boolean(shot.sceneId) && placeOf(records, shot.sceneId!) === null;
    const unknown = (shot: SceneShot) => !shot.sceneId || (records.length > 0 && placeOf(records, shot.sceneId) === undefined);
    const open = shots.filter((shot) => unknown(shot) || lost(shot)).sort((a, b) => a.shot - b.shot);
    if (!open.length || scenes.length < 2 || open.length * scenes.length > MAX_PAIRS * 4) return [];
    const used = new Set(shots.map(sceneNumberOf));
    // Most of the script was rewritten or translated; after deleting one scene its old place means nothing.
    const rewritten = shots.filter(lost).length * 2 >= shots.length;
    const sceneWords = scenes.map((scene) => contentWords(scene.text));
    const spread = new Map<string, number>();
    for (const words of sceneWords) for (const word of words) spread.set(word, (spread.get(word) || 0) + 1);
    const weight = (word: string) => Math.log(1 + scenes.length / (spread.get(word) || scenes.length));
    const scored = open.map((shot) => {
        const words = contentWords([shot.description, shot.sceneSlugline, shot.environment, ...(shot.characters || [])].filter(Boolean).join(' '));
        if (!shot.description) for (const word of contentWords(shot.prompt || '')) words.add(word);
        const known = [...words].filter((word) => spread.has(word));
        // Words the script does not have count a little, so one common word is not a full match.
        const total = known.reduce((sum, word) => sum + weight(word), 0) + (words.size - known.length) * 0.3;
        return sceneWords.map((scene) => (total ? known.filter((word) => scene.has(word)).reduce((sum, word) => sum + weight(word), 0) / total : 0));
    });
    // The best assignment that keeps the script's order.
    const paths: Array<Array<{ score: number; from: number }>> = [];
    scored.forEach((row, index) => {
        let best = { score: 0, from: 0 };
        paths.push(row.map((score, scene) => {
            const previous = index ? paths[index - 1][scene].score : 0;
            if (!index) return { score, from: scene };
            if (scene === 0 || previous > best.score) best = { score: previous, from: scene };
            return { score: score + best.score, from: best.from };
        }));
    });
    const inOrder: number[] = [];
    let scene = paths.at(-1)!.reduce((best, entry, index, row) => (entry.score > row[best].score ? index : best), 0);
    for (let index = open.length - 1; index >= 0; index -= 1) { inOrder[index] = scene; scene = paths[index][scene].from; }

    return open.flatMap((shot, index) => {
        const row = scored[index];
        const top = row.reduce((best, score, at) => (score > row[best] ? at : best), 0);
        const pick = row[top] - row[inOrder[index]] > 0.2 ? top : inOrder[index];
        const current = sceneNumberOf(shot);
        const at = scenes.findIndex((entry) => entry.sceneNumber === current);
        const gone = lost(shot);
        const oldPlace = gone && rewritten ? records.find((record) => record.id === shot.sceneId)?.lastNumber : undefined;
        // Names that survive a translation are not enough to say which scene it is.
        if (!(row[pick] >= 0.5) && oldPlace && !used.has(oldPlace) && scenes.some((entry) => entry.sceneNumber === oldPlace)) {
            return [{ shot: shot.shot, current, proposed: oldPlace, confident: false, words: [] }];
        }
        // Its scene was deleted: a few common words do not make it part of another one.
        if (gone && row[pick] < 0.5) return [];
        // The scene it has fits about as well: leave it.
        if (!row[pick] || scenes[pick].sceneNumber === current || (at >= 0 && row[pick] - row[at] < 0.15)) return [];
        const runnerUp = Math.max(0, ...row.filter((_score, other) => other !== pick));
        const own = contentWords([shot.description, shot.environment, ...(shot.characters || [])].filter(Boolean).join(' '));
        const words = [...sceneWords[pick]].filter((word) => own.has(word)).sort((a, b) => weight(b) - weight(a)).slice(0, 4);
        return [{ shot: shot.shot, current, proposed: scenes[pick].sceneNumber, confident: row[pick] >= 0.35 && row[pick] - runnerUp >= 0.1, words }];
    });
};

/** Puts the shots in the scenes the user accepted (null = no scene) and confirms every other unlinked shot where it is. */
export const applySceneRepair = <T extends SceneShot>(shots: T[], choices: ReadonlyMap<number, number | null>, records: ScriptSceneRecord[]): T[] => {
    // Old lists were made in script order: before the first shot of that scene made after it, else last.
    const placeAmong = (shot: T, scene: number) => {
        const later = shots.filter((other) => sceneNumberOf(other) === scene && other.shot > shot.shot && !choices.has(other.shot)).map((other) => other.sceneShotNumber ?? other.shot);
        return later.length ? Math.min(...later) - 0.5 : Number.MAX_SAFE_INTEGER;
    };
    const touched = new Set<number>();
    const next = shots.map((shot) => {
        const target = choices.get(shot.shot);
        const current = sceneNumberOf(shot);
        if (target === undefined || target === current) return shot;
        touched.add(target ?? current!);
        if (current !== null) touched.add(current);
        return { ...shot, sceneNumber: target ?? undefined, sceneShotNumber: target === null ? shot.sceneShotNumber : placeAmong(shot, target), shotLabel: undefined, sceneId: undefined };
    });
    const relabelled = relabelScenes(next, [...touched, ...scenesWithRepeatedLabels(next)]);
    return followScenes(relabelled, records, () => true);
};

/** Scenes in which two shots show the same label, or a label names another scene. */
export const scenesWithRepeatedLabels = (shots: SceneShot[]): number[] => {
    const owners = new Map<string, number>();
    const scenes = new Set<number>();
    for (const shot of shots) {
        const scene = sceneNumberOf(shot);
        const label = shot.shotLabel?.trim();
        if (!label) continue;
        const previous = owners.get(label);
        if (previous !== undefined) { scenes.add(previous); if (scene !== null) scenes.add(scene); }
        if (scene !== null) owners.set(label, scene);
        const auto = /^(\d+)\.\d+$/.exec(label);
        if (auto && scene !== null && Number(auto[1]) !== scene) scenes.add(scene);
    }
    return [...scenes];
};

/** Scene records read from a project file; unusable entries are left out. */
export const readSceneRecords = (value: unknown): ScriptSceneRecord[] | undefined => {
    if (!Array.isArray(value)) return undefined;
    const ids = new Set<string>();
    const numbers = new Set<number>();
    return value.slice(0, MAX_RECORDS).flatMap((raw): ScriptSceneRecord[] => {
        if (!raw || typeof raw !== 'object') return [];
        const { id, number, slugline, text, mergedInto, lastNumber, ...rest } = raw as Record<string, unknown>;
        if (typeof id !== 'string' || !id || ids.has(id) || typeof slugline !== 'string' || typeof text !== 'string') return [];
        ids.add(id);
        const usable = typeof number === 'number' && Number.isInteger(number) && number > 0 && !numbers.has(number);
        if (usable) numbers.add(number);
        return [{ ...rest, id: id.slice(0, 128), number: usable ? number : null, slugline: slugline.replace(/[\p{Cc}\p{Bidi_Control}]+/gu, ' ').slice(0, 200), text: text.slice(0, 200_000), ...(typeof mergedInto === 'string' ? { mergedInto } : {}), ...(Number.isInteger(lastNumber) ? { lastNumber: lastNumber as number } : {}) }];
    });
};

/** Whether the records describe this script already (the sync runs one render after the script changes). */
export const recordsMatchScript = (records: ScriptSceneRecord[], blocks: ScriptSceneBlock[]) => {
    const live = records.filter((record) => record.number !== null);
    return !blocks.length || (live.length === blocks.length && blocks.every((block) => live.some((record) => record.number === block.sceneNumber && record.text === block.text)));
};

/** What the project's scenes and shots become for its script now; the same objects when nothing changes. */
export const syncScenesWithScript = <T extends SceneShot & Pick<ShotPrompt, 'description' | 'prompt' | 'characters' | 'environment'>>(
    current: ScriptSceneRecord[],
    blocks: ScriptSceneBlock[],
    shots: T[],
    makeId: () => string,
): { records: ScriptSceneRecord[]; follow: (list: T[]) => T[] } => {
    const records = reconcileScenes(current, blocks, makeId, new Set(shots.flatMap((shot) => (shot.sceneId ? [shot.sceneId] : []))));
    const unlinked = shots.some((shot) => Number.isFinite(shot.sceneNumber) && (!shot.sceneId || !records.some((record) => record.id === shot.sceneId)));
    // An old shot whose text fits its scene is linked; one that fits another scene waits for the user.
    const doubtful = new Set(unlinked ? planSceneRepair(shots, blocks, records).map((item) => item.shot) : []);
    return { records, follow: (list) => followScenes(list, records, (shot) => Number.isFinite(shot.sceneNumber) && !doubtful.has(shot.shot)) };
};
