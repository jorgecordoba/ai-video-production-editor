import type { ReferenceItem } from '../types';
import { isOfferableLibraryAudioUrl, isOfferableLibraryUrl } from '../utils/libraryImages';
import { derived } from '../state/store.ts';
import { projectStore } from '../project/session.ts';
import { app } from '../app/appState.ts';
import { formatShotLabel } from './scenes.ts';

/** Images offered by the Advanced window's Library pickers: Concept first, then the media library. */
// Audio in the project's media for reference audio (#58), same URL rules as the image picker.
export const getFilmingLibraryAudio = derived(() => {
    const { mediaItems } = projectStore.get();
    const { projectPath } = app.get();
    return (mediaItems || [])
        .filter((item) => item.type === 'audio' && item.url && isOfferableLibraryAudioUrl(item.url, 'current', projectPath))
        .map((item) => ({ id: item.id, name: item.name, url: item.url }));
});

export const getFilmingLibraryImages = derived(() => {
    const { projectPath } = app.get();
    const { references, shotPrompts, mediaItems } = projectStore.get();
    const list: Array<{ url: string; label: string; group: string }> = [];
    const add = (url: string | null | undefined, label: string, group: string) => {
        // Same URL rules as the Video workspace picker (no UNC, `..`, plain http, SVG or other data).
        if (url && isOfferableLibraryUrl(url, 'current', projectPath) && !list.some((item) => item.url === url)) list.push({ url, label, group });
    };
    const groupFor: Record<ReferenceItem['type'], string> = { character: 'Concept · Characters', environment: 'Concept · Locations', product: 'Concept · Props & products', prop: 'Concept · Props & products' };
    references.forEach((ref) => {
        const group = groupFor[ref.type] || 'Concept';
        if (ref.characterSheetUrl) add(ref.characterSheetUrl, `${ref.name} · reference sheet`, group);
        add(ref.imageUrl, ref.name, group);
        (Array.isArray(ref.ageVariants) ? ref.ageVariants : []).forEach((variant) => add(variant.imageUrl, `${ref.name} · ${typeof variant.age === 'number' ? `${variant.age} years old` : 'another age'}`, group));
        (ref.outfits || []).forEach((outfit) => add(outfit.imageUrl, `${ref.name} · ${outfit.name}`, group));
        (ref.multiAngleUrls || []).forEach((url, index) => add(url, `${ref.name} · view ${index + 1}`, group));
    });
    shotPrompts.forEach((entry) => add(entry.imageUrl, `Storyboard · shot ${formatShotLabel(entry)}`, 'Storyboard'));
    (mediaItems || []).filter((item) => item.type === 'image').forEach((item) => add(item.url, item.name, 'Media library'));
    return list;
});
