import { CHARACTER_PROFILE_FIELDS, generateCharacterProfile } from '../services/geminiService';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { projectStore } from '../project/session.ts';
import type { ReferenceItem } from '../types.ts';
import { askWriter, getWriter, reasonOf } from './promptWriting.ts';
import { hub, setProfileWriting } from './state.ts';
import type { ProfileWriting } from './types.ts';

/** What AI can still write of a character. */
export const emptyProfileFields = (character: ReferenceItem) => CHARACTER_PROFILE_FIELDS.filter((field) => { const text: unknown = character[field]; return typeof text !== 'string' || !text.trim(); });

/** A reply that never ends is not kept in the project. */
const MAX_TEXT = 1000;

const running = new Map<string, AbortController>();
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
            return typeof text === 'string' && text.trim() ? [[field, text.trim().slice(0, MAX_TEXT)]] : [];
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
    hub.patch({ profileWriting: {} });
};
