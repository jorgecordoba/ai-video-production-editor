import { CHARACTER_PROFILE_FIELDS, generateCharacterProfile, refineDoDontRules } from '../services/geminiService';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { projectStore } from '../project/session.ts';
import type { ReferenceItem } from '../types.ts';
import { formatDoDont, joinDoDont, parseDoDont, rulesWithin } from '../utils/doDont.ts';
import { askWriter, getWriter, reasonOf } from './promptWriting.ts';
import { hub, setProfileWriting } from './state.ts';
import type { ProfileWriting } from './types.ts';

/** What AI can still write of a character. */
export const emptyProfileFields = (character: ReferenceItem) => CHARACTER_PROFILE_FIELDS.filter((field) => { const text: unknown = character[field]; return typeof text !== 'string' || !text.trim(); });

/** A reply that never ends is not kept in the project. */
const MAX_TEXT = 1000;

/** The rules that fit: a cut one could say the opposite. */
const wholeRules = (text: string) => { const { dos, donts } = parseDoDont(text); return joinDoDont({ dos: rulesWithin(dos, MAX_TEXT / 2), donts: rulesWithin(donts, MAX_TEXT / 2) }); };

const running = new Map<string, AbortController>();
const refining = new Set<AbortController>();
export const profileWritingOf = (all: Record<string, ProfileWriting>, id: string) => (Object.hasOwn(all, id) ? all[id] : undefined);
const say = (id: string, state: ProfileWriting | undefined) => setProfileWriting((all) => {
    const { [id]: _gone, ...others } = all;
    return state ? { ...others, [id]: state } : others;
});

/** Fills what is empty in the profile, from the script. What is written stays, also what is typed meanwhile. */
export const fillProfileWithAi = async (id: string) => {
    const character = projectStore.now().references.find((item) => item.id === id);
    if (!character || running.has(id) || emptyProfileFields(character).length === 0) return;
    const { setReferences, isCurrent } = getSessionWriters();
    const isSameProject = () => isCurrent?.() ?? true;
    const stop = new AbortController();
    running.set(id, stop);
    say(id, { state: 'writing', by: getWriter().by, startedAt: Date.now() });
    try {
        const profile: Partial<Record<string, unknown>> | null = await askWriter((signal) => generateCharacterProfile({
            name: character.name,
            description: character.description || character.prompt,
            script: projectStore.now().storyBible.script,
        }, signal), stop.signal);
        if (!isSameProject()) return;
        const now = projectStore.now().references.find((item) => item.id === id);
        if (!now) { say(id, undefined); return; }
        const texts: Record<string, string> = Object.fromEntries(emptyProfileFields(now).flatMap((field) => {
            const text = profile?.[field];
            const written = typeof text !== 'string' ? '' : field === 'doDontRules' ? wholeRules(text) : text.trim().slice(0, MAX_TEXT);
            return written ? [[field, written]] : [];
        }));
        const count = Object.keys(texts).length;
        if (count === 0) throw new Error('The reply had nothing for the empty fields.');
        setReferences((all) => all.map((item) => (item.id === id ? { ...item, ...texts } : item)));
        say(id, { state: 'written', count, texts });
    } catch (error) {
        if (!isSameProject()) return;
        say(id, stop.signal.aborted ? undefined : { state: 'failed', message: `The profile was not written. ${reasonOf(error)}` });
    } finally {
        if (running.get(id) === stop) running.delete(id);
    }
};

/** Better rules for Do and don't: a proposal, nothing is saved here (#243). */
export const refineDoDontWithAi = async (id: string, instruction: string, stop?: AbortSignal) => {
    const character = projectStore.now().references.find((item) => item.id === id);
    if (!character) throw new Error('The character is not in the project any more.');
    const own = new AbortController();
    refining.add(own);
    const text = await askWriter((signal) => refineDoDontRules({
        name: character.name,
        description: character.description || character.prompt,
        personality: character.personalityNotes,
        rules: formatDoDont(character.doDontRules),
        instruction,
    }, signal), stop ? AbortSignal.any([stop, own.signal]) : own.signal)
        .catch((error) => { throw new Error(`The rules were not refined. ${reasonOf(error)}`); })
        .finally(() => refining.delete(own));
    return formatDoDont(text);
};

export const cancelProfileWriting = (id: string) => running.get(id)?.abort(new Error('Cancelled.'));
/** Empties again what AI filled. A field changed since then stays. */
export const undoProfileWriting = (id: string) => {
    const done = profileWritingOf(hub.now().profileWriting, id);
    if (done?.state !== 'written') return;
    getSessionWriters().setReferences((all) => all.map((item) => (item.id === id
        ? { ...item, ...Object.fromEntries(CHARACTER_PROFILE_FIELDS.filter((field) => done.texts[field] !== undefined && item[field] === done.texts[field]).map((field) => [field, ''])) }
        : item)));
    say(id, undefined);
};
export const dismissProfileWriting = (id: string) => say(id, undefined);

/** Another project opens: nothing of this one goes on. */
export const stopProfileWriting = () => {
    for (const stop of running.values()) stop.abort(new Error('Another project was opened.'));
    running.clear();
    for (const stop of refining) stop.abort(new Error('Another project was opened.'));
    hub.patch({ profileWriting: {} });
};
