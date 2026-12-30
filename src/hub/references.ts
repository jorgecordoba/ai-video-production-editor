import type { CharacterOutfit, ReferenceItem } from '../types';
import type { ReferenceSuggestion } from './types.ts';
import { derived } from '../state/store.ts';
import { hub, setExtraShotSuggestions } from './state.ts';
import { projectStore } from '../project/session.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';

export const getActiveCharacter = derived(() => {
    const { activeCharacterSheetId } = hub.get();
    const { references } = projectStore.get();
    return activeCharacterSheetId
        ? references.find(ref => ref.id === activeCharacterSheetId && ref.type === 'character')
        : undefined;
});

export const getReferenceKey = (ref: { type: string; name: string }) => `${ref.type}:${ref.name.toLowerCase()}`;

export const addReferenceSuggestions = (items: ReferenceSuggestion[]) => {
    const setReferences = getSessionWriters().setReferences;
    if (items.length === 0) return;
    const now = Date.now();
    setReferences(prev => {
        const existing = new Set(prev.map(ref => getReferenceKey(ref)));
        const additions = items
            .filter(item => !existing.has(getReferenceKey(item)))
            .map((item, index) => ({
                id: `${item.type}-${now}-${index}`,
                type: item.type,
                name: item.name,
                description: item.description,
                prompt: '',
                imageUrl: null,
                isGenerating: false,
                tags: []
            }));
        return additions.length > 0 ? [...prev, ...additions] : prev;
    });
    const addedKeys = new Set(items.map(item => getReferenceKey(item)));
    setExtraShotSuggestions(prev => prev.filter(item => !addedKeys.has(getReferenceKey(item))));
};

export const updateCharacterOutfit = (characterId: string, outfitId: string, updates: Partial<CharacterOutfit>) => {
    const setReferences = getSessionWriters().setReferences;
    setReferences(prev => prev.map(ref => {
        if (ref.id !== characterId) return ref;
        const outfits = (ref.outfits || []).map(outfit => (
            outfit.id === outfitId ? { ...outfit, ...updates } : outfit
        ));
        return { ...ref, outfits };
    }));
};

/** The same when what changes depends on what is there now. */
export const changeOutfit = (characterId: string, outfitId: string, change: (outfit: CharacterOutfit) => Partial<CharacterOutfit>) =>
    getSessionWriters().setReferences((all) => all.map((ref) => (ref.id === characterId ? { ...ref, outfits: (ref.outfits || []).map((outfit) => (outfit.id === outfitId ? { ...outfit, ...change(outfit) } : outfit)) } : ref)));

export const updateCharacterReference = (characterId: string, updates: Partial<ReferenceItem>) => {
    const setReferences = getSessionWriters().setReferences;
    setReferences(prev => prev.map(ref => (
        ref.id === characterId ? { ...ref, ...updates } : ref
    )));
};

export const updateReferenceItem = (referenceId: string, updates: Partial<ReferenceItem>) => {
    const setReferences = getSessionWriters().setReferences;
    setReferences(prev => prev.map(ref => (
        ref.id === referenceId ? { ...ref, ...updates } : ref
    )));
};

/** The reference with what is being typed in it: what a button sends, as its page may have been drawn before. */
export const currentReference = (ref: ReferenceItem): ReferenceItem => projectStore.now().references.find((item) => item.id === ref.id) ?? ref;

/** What to change in a reference; a function when it depends on what is there now, such as a list with a text being typed. */
export type ReferenceChange = Partial<ReferenceItem> | ((now: ReferenceItem) => Partial<ReferenceItem>);

export const patchReference = (id: string, updates: ReferenceChange) =>
    {
    const setReferences = getSessionWriters().setReferences;
    return setReferences((prev) => prev.map((ref) => (ref.id === id ? { ...ref, ...(typeof updates === 'function' ? updates(ref) : updates) } : ref)));
};
