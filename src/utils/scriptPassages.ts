import { unknownFieldsOf } from './unknownFields.ts';
import type { ReferenceItem, ScriptPassage, ShotPrompt } from '../types';
import { isSceneHeading } from './directorScenes.ts';
import { outdatedLineClipsUnticked } from './shotCast.ts';

/**
 * Which part of its scene each shot covers (#45). A scene is read as units: a sentence of action or a
 * spoken line. A shot keeps the text of its passages, not their position, so it survives edits around it.
 */
export type SceneUnit = ScriptPassage & {
    kind: 'action' | 'dialogue';
    /** Where it is in the scene's text. */
    start: number;
    end: number;
};

export const flatText = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const CUE = /^[\p{Lu}][\p{Lu}\p{N} .'’&/-]{0,38}(?:\s*\([^)]*\))*\s*(?:\^)?$/u;
const PARENTHETICAL = /^\(.*\)$/;
const SENTENCE = /[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)/gu;
const LONG_SPEECH = 240;

/** Sentences of a piece of text with their place; very short ones ("Mr.", "No.") stay with the next. */
const sentences = (text: string, offset: number) => {
    const out: Array<{ text: string; start: number; end: number }> = [];
    let from = -1;
    let letters = 0;
    for (const match of text.matchAll(SENTENCE)) {
        const end = match.index + match[0].length;
        if (from < 0) { from = match.index; letters = 0; }
        letters += flatText(match[0]).length;
        if (letters < 8 && end < text.length) continue;
        const raw = text.slice(from, end);
        const lead = raw.length - raw.trimStart().length;
        if (raw.trim()) out.push({ text: raw.trim().replace(/\s+/g, ' '), start: offset + from + lead, end: offset + from + raw.trimEnd().length });
        from = -1;
    }
    return out;
};

/** The action sentences and spoken lines of a scene, in order, without its heading. */
export const sceneUnits = (sceneText: string): SceneUnit[] => {
    const units: SceneUnit[] = [];
    let position = 0;
    const lines = sceneText.split('\n').map((raw) => { const start = position; position += raw.length + 1; return { raw, text: raw.trim(), start: start + raw.length - raw.trimStart().length }; });
    let index = 0;
    while (index < lines.length) {
        const line = lines[index];
        if (!line.text || (index === 0 && isSceneHeading(line.text))) { index += 1; continue; }
        let last = index;
        while (last + 1 < lines.length && lines[last + 1].text) last += 1;
        const speaks = last > index && CUE.test(line.text) && /\p{L}/u.test(line.text);
        if (speaks) {
            const speaker = line.text.replace(/\([^)]*\)|\^/g, '').trim();
            const spoken = lines.slice(index + 1, last + 1).filter((entry) => !PARENTHETICAL.test(entry.text));
            if (spoken.length) {
                const start = spoken[0].start;
                const end = spoken.at(-1)!.start + spoken.at(-1)!.text.length;
                const text = spoken.map((entry) => entry.text).join(' ');
                if (text.length > LONG_SPEECH && spoken.length === last - index) {
                    for (const part of sentences(sceneText.slice(start, end), start)) units.push({ kind: 'dialogue', speaker, ...part });
                } else units.push({ kind: 'dialogue', speaker, text, start, end });
            }
        } else {
            const start = line.start;
            for (const part of sentences(sceneText.slice(start, lines[last].start + lines[last].text.length), start)) units.push({ kind: 'action', ...part });
        }
        index = last + 1;
    }
    const seen = new Map<string, number>();
    for (const unit of units) {
        const key = `${unit.speaker || ''}|${flatText(unit.text)}`;
        const nth = seen.get(key) || 0;
        seen.set(key, nth + 1);
        if (nth) unit.nth = nth;
    }
    return units;
};

export const passageOf = (unit: ScriptPassage): ScriptPassage => ({ text: unit.text, ...(unit.speaker ? { speaker: unit.speaker } : {}), ...(unit.nth ? { nth: unit.nth } : {}) });
export const samePassage = (a: ScriptPassage, b: ScriptPassage) => a.text === b.text && a.speaker === b.speaker && (a.nth || 0) === (b.nth || 0);

/** The same lines in the same order (key order and missing fields do not matter). */
export const samePassageList = (a: ScriptPassage[], b: ScriptPassage[]) => a.length === b.length && a.every((passage, index) => samePassage(passage, b[index]));

const MAX_PASSAGES = 60;
const cleanPassage = (text: string, max: number) => text.replace(/[\p{Cc}\p{Bidi_Control}]+/gu, ' ').slice(0, max).trim();
/** Passages from outside (a project file, a collaborator, a saved treatment); undefined when nothing in it can be read. `keepUnknown`: from the project's own file, which another version may have written (#95). */
export const readPassages = (value: unknown, keepUnknown = false): ScriptPassage[] | undefined => {
    if (!Array.isArray(value)) return undefined;
    const passages = value.slice(0, MAX_PASSAGES).flatMap((entry) => {
        if (!entry || typeof entry !== 'object' || typeof entry.text !== 'string' || (entry.speaker != null && typeof entry.speaker !== 'string')) return [];
        const text = cleanPassage(entry.text, 4000);
        if (!text) return [];
        return [{ ...passageOf({ text, speaker: entry.speaker == null ? undefined : cleanPassage(entry.speaker, 80), nth: Number.isInteger(entry.nth) && entry.nth > 0 ? entry.nth : undefined }), ...(keepUnknown ? unknownFieldsOf(entry, ['text', 'speaker', 'nth']) : {}) }];
    });
    // Nothing readable in it is not the same as an insert.
    return value.length && !passages.length ? undefined : passages;
};

/** The units of several pieces of script sent in one AI call, and each piece with its units numbered ("[7] …") to point at. */
export const numberedScript = (pieces: Array<{ sceneNumber: number; text: string }>) => {
    const units: Array<SceneUnit & { sceneNumber: number }> = [];
    const texts = pieces.map((piece) => {
        let text = '';
        let from = 0;
        for (const unit of sceneUnits(piece.text)) {
            units.push({ ...unit, sceneNumber: piece.sceneNumber });
            text += `${piece.text.slice(from, unit.start)}[${units.length}] `;
            from = unit.start;
        }
        return text + piece.text.slice(from);
    });
    return { texts, units };
};

/** The passages the AI pointed at for a shot of this scene, in script order; numbers it made up or of another scene are ignored. */
export const passagesFromLines = (lines: unknown, units: Array<SceneUnit & { sceneNumber: number }>, sceneNumber: number): ScriptPassage[] => {
    const picked = new Set((Array.isArray(lines) ? lines : []).map((line) => (typeof line === 'number' || typeof line === 'string' ? Number(line) : 0)));
    return units.filter((unit, index) => picked.has(index + 1) && unit.sceneNumber === sceneNumber).map(passageOf);
};

export const SCRIPT_LINES_RULE = '"scriptLines": the [n] numbers of the script lines this shot shows or in which its line is spoken; an empty list for an insert that is not in the script. Every [n] belongs to at least one shot.';

/** What is said in the passages, when one person says it all (a voice-over has one voice). */
export const spokenLine = (passages: ScriptPassage[] = []): { speaker: string; text: string } | null => {
    const said = passages.filter((passage) => passage.speaker);
    const speakers = new Set(said.map((passage) => passage.speaker));
    return speakers.size === 1 ? { speaker: said[0].speaker!, text: said.map((passage) => passage.text).join(' ') } : null;
};

/** A speaker cue as a name: what comes before any "(" ("IVO (O.S.)" → "IVO"), without directive punctuation. */
const speakerName = (text: string) => text.slice(0, 200).split('(')[0].replace(/[;:)[\]{}=]/g, ' ');

/**
 * Everything said in a shot (#67), in script order: every spoken passage linked to it, whoever says it.
 * The voiceover text is the script's when it is one of those lines or one speaker's lines joined (what
 * withPassages writes); otherwise it is the user's own (a narrator, a line of their own) and is said too,
 * last. Compared before any cap. A project file is not trusted: only well-formed passages, lines capped.
 */
export const shotDialogue = (
    shot: Pick<ShotPrompt, 'scriptPassages' | 'voiceoverText'>,
    voiceSpeaker?: string,
    { maxLines = MAX_PASSAGES + 1, maxChars = 1500 }: { maxLines?: number; maxChars?: number } = {},
): Array<{ speaker?: string; line: string }> => {
    // One line of plain words: no format or control characters, no markup brackets, no straight quotes
    // (the prompt quotes each line), so a line cannot pose as the prompt around it (#67 security review).
    const oneLine = (text: string) => text.replace(/\p{Cf}/gu, '').replace(/[\p{Cc}<>]/gu, ' ').replace(/"/g, '”').replace(/\s+/g, ' ').trim();
    if (maxLines <= 0 || maxChars <= 0) return [];
    // A name is a name: no punctuation that could pose as a block label or directive.
    const nameOnly = (text: string) => oneLine(speakerName(text)).slice(0, 100);
    const cap = (text: string) => (text.length > maxChars ? `${text.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…` : text);
    const spoken = (Array.isArray(shot.scriptPassages) ? shot.scriptPassages.slice(0, MAX_PASSAGES) : [])
        .flatMap((passage) => {
            if (!passage || typeof passage.text !== 'string' || typeof passage.speaker !== 'string') return [];
            const speaker = nameOnly(passage.speaker);
            const line = oneLine(passage.text.slice(0, 5000));
            return speaker && line ? [{ speaker, line }] : [];
        });
    const lines = spoken.map((entry) => ({ speaker: entry.speaker, line: cap(entry.line) }));
    const own = typeof shot.voiceoverText === 'string' ? oneLine(shot.voiceoverText.slice(0, 5000)) : '';
    if (!own) return lines.slice(0, maxLines);
    // Already said when the text is made only of whole script lines: runs of one speaker's consecutive
    // lines (what withPassages writes), one after another (merged shots join their texts). Runs stop once
    // longer than the text; positions are visited once, so the work stays bounded.
    const target = flatText(own) || own;
    const bySpeaker = new Map<string, string[]>();
    for (const entry of spoken) {
        const said = bySpeaker.get(entry.speaker) || [];
        said.push(flatText(entry.line) || entry.line);
        bySpeaker.set(entry.speaker, said);
    }
    // A fixed budget of characters compared (#69): a crafted project cannot make this slow. Past it, the
    // text counts as the user's own and is said too (at worst a line is repeated, nothing is lost).
    let budget = 400000;
    const runs = new Set<string>();
    for (const said of bySpeaker.values()) {
        for (let start = 0; start < said.length && budget > 0; start += 1) {
            let run = '';
            for (let at = start; at < said.length && run.length < target.length && budget > 0; at += 1) {
                run = run ? `${run} ${said[at]}` : said[at];
                budget -= target.length;
                // Only runs found somewhere in the text are kept (word boundaries are checked below);
                // a longer run cannot be found where this one is not.
                if (run.length > target.length || !target.includes(run)) break;
                runs.add(run);
            }
        }
    }
    const reached = new Set<number>([0]);
    const queue = [0];
    let isScript = false;
    while (queue.length && !isScript && budget > 0) {
        const from = queue.shift()!;
        for (const run of runs) {
            const end = from + run.length;
            // Cheap checks first; a comparison costs the run's length.
            if (end > target.length || (end < target.length && (target[end] !== ' ' || reached.has(end + 1)))) continue;
            budget -= run.length;
            if (budget <= 0) break;
            if (!target.startsWith(run, from)) continue;
            if (end >= target.length) { isScript = true; break; }
            if (!reached.has(end + 1)) { reached.add(end + 1); queue.push(end + 1); }
        }
    }
    if (isScript) return lines.slice(0, maxLines);
    const speaker = typeof voiceSpeaker === 'string' ? nameOnly(voiceSpeaker) : '';
    return [...lines.slice(0, Math.max(0, maxLines - 1)), { ...(speaker ? { speaker } : {}), line: cap(own) }];
};

/** Does the shot say anything (cheap, for render-time hints): a spoken passage or a voiceover text (#67). */
export const hasShotDialogue = (shot: Pick<ShotPrompt, 'scriptPassages' | 'voiceoverText'>): boolean =>
    (typeof shot.voiceoverText === 'string' && shot.voiceoverText.trim() !== '')
    || (Array.isArray(shot.scriptPassages) && shot.scriptPassages.slice(0, MAX_PASSAGES).some((passage) => Boolean(passage)
        && typeof passage.speaker === 'string' && passage.speaker.trim() !== '' && typeof passage.text === 'string' && passage.text.trim() !== ''));

/**
 * The shot's script lines a generated video prompt must contain (#68), cheap enough for render-time hints:
 * the lines the request sends whole (as shotDialogue cleans them), within the 8,000-character dialogue
 * budget; a line the request cuts (over 800 characters) or leaves out cannot be asked for.
 */
export const spokenTexts = (shot: Pick<ShotPrompt, 'scriptPassages' | 'voiceoverText'>): string[] => {
    const lines: string[] = [];
    let used = 0;
    for (const passage of Array.isArray(shot.scriptPassages) ? shot.scriptPassages.slice(0, MAX_PASSAGES) : []) {
        if (!passage || typeof passage.text !== 'string' || typeof passage.speaker !== 'string') continue;
        const speaker = speakerName(passage.speaker).replace(/[\p{Cf}\p{Cc}<>"]/gu, ' ').trim();
        if (!speaker) continue;
        const line = passage.text.slice(0, 2000).replace(/\p{Cf}/gu, '').replace(/[\p{Cc}<>]/gu, ' ').replace(/"/g, '”').replace(/\s+/g, ' ').trim();
        if (!line) continue;
        // As the request prints it, with room for an off-screen mark.
        used += speaker.length + Math.min(line.length, 800) + 40;
        if (used > 8000) break;
        // A line the request cuts cannot be asked for, but keeps its place so line numbers stay right.
        lines.push(line.length <= 800 ? line : '');
    }
    // A voiceover-only shot: its text is the line to say (with script lines, shotDialogue decides).
    const own = typeof shot.voiceoverText === 'string' ? shot.voiceoverText.slice(0, 2000).replace(/\p{Cf}/gu, '').replace(/[\p{Cc}<>]/gu, ' ').replace(/\s+/g, ' ').trim() : '';
    return lines.length === 0 && used === 0 && own && own.length <= 800 ? [own] : lines;
    // (Empty entries are skipped by the hint; they only hold the numbering.)
};

/** Short fingerprint of a text. */
export const textHash = (text: string) => { let hash = 5381; let other = 52711; for (let index = 0; index < text.length; index += 1) { hash = ((hash * 33) ^ text.charCodeAt(index)) >>> 0; other = ((other * 31) ^ text.charCodeAt(index)) >>> 0; } return hash.toString(36) + other.toString(36); };

const wordsOf = (text: string) => new Set(flatText(text).split(' ').filter((word) => word.length > 2));
export const similarity = (a: Set<string>, b: Set<string>) => {
    if (!a.size || !b.size) return 0;
    let shared = 0;
    for (const word of a) if (b.has(word)) shared += 1;
    return (2 * shared) / (a.size + b.size);
};

/** The same scene is searched for every passage of every shot: its words are worked out once. */
const prepared = new WeakMap<SceneUnit[], { flats: string[]; words: Array<Set<string>>; starts: number[]; joined: string }>();
const prepare = (units: SceneUnit[]) => {
    let entry = prepared.get(units);
    if (!entry) {
        const flats = units.map((unit) => flatText(unit.text));
        const starts: number[] = [];
        let at = 1;
        for (const flat of flats) { starts.push(at); at += flat.length + 1; }
        entry = { flats, words: units.map((unit) => wordsOf(unit.text)), starts, joined: ` ${flats.join(' ')} ` };
        prepared.set(units, entry);
    }
    return entry;
};

/** Where a passage is in the scene now: the units it covers, and whether its text is still the same. */
export type PassageMatch = { units: number[]; exact: boolean };
export const findPassage = (passage: ScriptPassage, units: SceneUnit[]): PassageMatch | null => {
    const wanted = flatText(passage.text);
    if (!wanted) return null;
    const { flats, words: unitWords, starts, joined } = prepare(units);
    const same = flats.flatMap((flat, index) => (flat === wanted && (!passage.speaker || units[index].speaker === passage.speaker) ? [index] : []));
    if (same.length) return { units: [same[Math.min(passage.nth || 0, same.length - 1)]], exact: true };
    const anyone = flats.indexOf(wanted);
    // Said by someone else now: the words are there, but it is not the same.
    if (anyone >= 0) return { units: [anyone], exact: !passage.speaker };
    // Text the user selected: part of a unit, or several of them.
    const places: number[][] = [];
    for (let at = joined.indexOf(` ${wanted} `); at >= 0 && places.length < 50; at = joined.indexOf(` ${wanted} `, at + 1)) {
        const from = at + 1; const to = from + wanted.length;
        places.push(units.flatMap((_unit, index) => (flats[index] && starts[index] < to && starts[index] + flats[index].length > from ? [index] : [])));
    }
    if (places.length) {
        // The same words can be said by someone else, or twice.
        const said = places.filter((list) => !passage.speaker || list.some((index) => units[index].speaker === passage.speaker));
        const list = said.length ? said : places;
        return { units: list[Math.min(passage.nth || 0, list.length - 1)], exact: said.length > 0 };
    }
    const words = wordsOf(passage.text);
    let best = -1; let score = 0;
    units.forEach((unit, index) => {
        const value = similarity(words, unitWords[index]) + (passage.speaker && unit.speaker === passage.speaker ? 0.1 : 0);
        if (value > score) { score = value; best = index; }
    });
    return best >= 0 && score >= 0.5 ? { units: [best], exact: false } : null;
};

/** The cast member who says a line, when only one can be. */
const voiceOf = (line: { speaker: string } | null, references: ReferenceItem[]) => {
    if (!line) return undefined;
    const name = flatText(line.speaker);
    const cast = references.filter((ref) => ref.type === 'character');
    const voices = cast.filter((ref) => flatText(ref.name) === name);
    const partial = voices.length ? voices : cast.filter((ref) => flatText(ref.name).split(' ').includes(name));
    return partial.length === 1 ? partial[0].id : undefined;
};

/**
 * A shot with its passages. Its spoken line and voice follow them while the user has not written another
 * text or picked another voice. A recording of the old line is taken off the shot; its file stays in the library.
 */
export const withPassages = <T extends Pick<ShotPrompt, 'voiceoverText' | 'voiceCharacterId' | 'voiceoverUrl' | 'scriptPassages'> & Partial<Pick<ShotPrompt, 'filmingAudioReferences'>>>(input: T, passages: ScriptPassage[], references: ReferenceItem[] = []): T => {
    // A character's recorded line from the script that no longer matches is unticked and marked outdated (#59).
    const shot = input.filmingAudioReferences?.length
        ? { ...input, filmingAudioReferences: outdatedLineClipsUnticked(input.filmingAudioReferences, passages, references) }
        : input;
    const line = spokenLine(passages);
    const before = spokenLine(shot.scriptPassages);
    const current = shot.voiceoverText?.trim() || '';
    // Another text, or a line emptied on purpose, is the user's.
    const emptied = shot.voiceoverText === '' && Boolean(before) && passages !== shot.scriptPassages;
    if ((current && current !== before?.text) || (emptied && line)) return { ...shot, scriptPassages: passages };
    const text = line?.text || '';
    if (text === current && (!text || !before || before.speaker === line?.speaker)) return { ...shot, scriptPassages: passages, ...(text && !shot.voiceCharacterId ? { voiceCharacterId: voiceOf(line, references) } : {}) };
    const chosen = shot.voiceCharacterId && shot.voiceCharacterId !== voiceOf(before, references) ? shot.voiceCharacterId : undefined;
    return { ...shot, scriptPassages: passages, voiceoverText: text, voiceCharacterId: chosen ?? voiceOf(line, references), ...(shot.voiceoverUrl && before ? { voiceoverUrl: undefined } : {}) };
};

/** The passages of a stretch of the scene's text (a selection): whole lines, or the part of a line selected. */
export const passagesInRange = (units: SceneUnit[], sceneText: string, from: number, to: number): ScriptPassage[] => units.flatMap((unit) => {
    const start = Math.max(from, unit.start); const end = Math.min(to, unit.end);
    if (end <= start) return [];
    const part = flatText(sceneText.slice(start, end));
    if (!part) return [];
    if (part.length >= flatText(unit.text).length * 0.8) return [passageOf(unit)];
    // A direction between the spoken lines is not said.
    const selected = sceneText.slice(start, end).split('\n').filter((row) => unit.kind !== 'dialogue' || !PARENTHETICAL.test(row.trim())).join('\n');
    const partial: ScriptPassage = { text: cleanPassage(selected, 4000).replace(/\s+/g, ' '), ...(unit.speaker ? { speaker: unit.speaker } : {}) };
    for (let nth = 0; nth < 50; nth += 1) {
        const found = findPassage({ ...partial, ...(nth ? { nth } : {}) }, units)?.units;
        if (found?.some((index) => units[index] === unit)) return [{ ...partial, ...(nth ? { nth } : {}) }];
    }
    return [passageOf(unit)];
}).slice(0, MAX_PASSAGES);

/** Adds passages to the ones a shot has, in script order, each once. Ones not in the scene now stay at the end. */
export const addPassages = (current: ScriptPassage[], added: ScriptPassage[], units: SceneUnit[]): ScriptPassage[] => {
    const all = [...current, ...added].filter((passage, index, list) => list.findIndex((entry) => samePassage(entry, passage)) === index).slice(0, MAX_PASSAGES);
    return all.map((passage) => ({ passage, at: findPassage(passage, units)?.units[0] ?? Number.MAX_SAFE_INTEGER }))
        .sort((a, b) => a.at - b.at).map((entry) => entry.passage);
};

/** The shots (by number) on each unit of the scene. */
export const shotsByUnit = (units: SceneUnit[], shots: Array<Pick<ShotPrompt, 'shot' | 'scriptPassages'>>): number[][] => {
    const result: number[][] = units.map(() => []);
    for (const shot of shots) for (const passage of shot.scriptPassages || []) for (const unit of findPassage(passage, units)?.units || []) if (!result[unit].includes(shot.shot)) result[unit].push(shot.shot);
    return result;
};

/** Where a new shot for this unit goes: after the last shot of the script up to it; null = first in the scene. `shots` in screen order. */
export const shotBeforeUnit = (unit: number, units: SceneUnit[], shots: Array<Pick<ShotPrompt, 'shot' | 'scriptPassages'>>): number | null => {
    const owners = shotsByUnit(units, shots);
    if (owners.every((entry) => entry.length === 0)) return shots.at(-1)?.shot ?? null;
    const before = new Set(owners.slice(0, unit + 1).flat());
    return [...shots].reverse().find((shot) => before.has(shot.shot))?.shot ?? null;
};

/** The units of a scene no shot covers. */
export const uncoveredUnits = (units: SceneUnit[], shots: Array<Pick<ShotPrompt, 'scriptPassages'>>): number[] => {
    const covered = new Set(shots.flatMap((shot) => (shot.scriptPassages || []).flatMap((passage) => findPassage(passage, units)?.units || [])));
    return units.flatMap((_unit, index) => (covered.has(index) ? [] : [index]));
};

export type PassageProposal = { shot: number; passages: ScriptPassage[]; confident: boolean };

/**
 * Which passages the unlinked shots of one scene probably cover, from their words; only a proposal.
 * `shots` in screen order. A spoken line nobody mentions goes with the shot of the line before it when its speaker is in that shot.
 */
export const proposePassages = (shots: Array<Pick<ShotPrompt, 'shot' | 'description' | 'prompt' | 'characters' | 'voiceoverText' | 'scriptPassages'>>, units: SceneUnit[]): PassageProposal[] => {
    const open = shots.filter((shot) => !shot.scriptPassages);
    if (!open.length || !units.length) return [];
    const texts = open.map((shot) => wordsOf([shot.description, shot.voiceoverText, shot.description ? '' : shot.prompt].filter(Boolean).join(' ')));
    const unitWords = units.map((unit) => wordsOf(unit.text));
    const spread = new Map<string, number>();
    for (const words of unitWords) for (const word of words) spread.set(word, (spread.get(word) || 0) + 1);
    const weight = (word: string) => 1 / (spread.get(word) || 1);
    const score = (shot: number, unit: number) => {
        let shared = 0; let total = 0;
        for (const word of unitWords[unit]) { total += weight(word); if (texts[shot].has(word)) shared += weight(word); }
        return total ? shared / total : 0;
    };
    // Lines another shot already has are not offered again.
    const free = new Set(uncoveredUnits(units, shots));
    const owner = units.map((unit, index) => {
        if (!free.has(index)) return { shot: -1, sure: false };
        // Equal scores go to the shot at the same point of the scene.
        const place = units.length > 1 ? index / (units.length - 1) : 0;
        let best = -1; let value = 0;
        open.forEach((_shot, at) => {
            const near = 0.05 * (1 - Math.abs(place - (open.length > 1 ? at / (open.length - 1) : 0)));
            const points = score(at, index);
            if (points >= 0.35 && points + near > value) { best = at; value = points + near; }
        });
        return { shot: best, sure: value >= 0.6 };
    });
    const nameParts = (name: string) => flatText(name).split(' ').filter((part) => part.length > 2 && !/^(the|mrs|miss|old|young|man|woman)$/.test(part));
    const speaks = (shot: number, speaker: string) => (open[shot]?.characters || []).some((name) => flatText(name) === flatText(speaker) || nameParts(name).some((part) => nameParts(speaker).includes(part)));
    units.forEach((unit, index) => {
        if (unit.kind !== 'dialogue' || owner[index].shot >= 0 || !free.has(index)) return;
        for (const near of [index - 1, index + 1]) {
            const shot = owner[near]?.shot ?? -1;
            if (shot >= 0 && speaks(shot, unit.speaker || '')) { owner[index] = { shot, sure: false }; return; }
        }
    });
    return open.map((shot, at) => {
        const mine = owner.flatMap((entry, index) => (entry.shot === at ? [index] : []));
        return { shot: shot.shot, passages: mine.map((index) => passageOf(units[index])), confident: mine.length > 0 && mine.every((index) => owner[index].sure) };
    });
};
