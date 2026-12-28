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

export const patchReference = (id: string, updates: Partial<ReferenceItem> | ((ref: ReferenceItem) => Partial<ReferenceItem>)) =>
    {
    const setReferences = getSessionWriters().setReferences;
    return setReferences((prev) => prev.map((ref) => (ref.id === id ? { ...ref, ...(typeof updates === 'function' ? updates(ref) : updates) } : ref)));
};
