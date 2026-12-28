import type { ReferenceItem, ShotPrompt } from '../types';
import { castNamesMatch, charactersNamedInText, referenceMatchesText, withoutOffCastCharacters } from '../utils/shotCast';

export const normalizeRefName = (value?: string) => value?.trim().toLowerCase() || '';

export const normalizeSearchText = (value?: string) =>
        value?.toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim() || '';

export const STOP_TOKENS = new Set([
    'the', 'and', 'with', 'from', 'shot', 'scene', 'camera', 'light', 'lighting', 'wide',
    'close', 'medium', 'angle', 'back', 'front', 'side', 'left', 'right', 'day', 'night',
    'sun', 'sunset', 'sunrise', 'interior', 'exterior', 'room', 'street', 'city', 'man',
    'woman', 'person', 'people', 'crowd', 'style', 'mood', 'tone', 'color', 'palette',
    'background', 'foreground', 'wide', 'closeup', 'close-up', 'over', 'under', 'low', 'high',
]);

export const tokenize = (value?: string) =>
        normalizeSearchText(value)
            .split(' ')
            .filter(token => token.length >= 4 && !STOP_TOKENS.has(token));

/** Same name by whole words ("Pier" = "Harbour Pier"; "Anna" is not "Annabel"). */
export const matchesRefName = (a?: string, b?: string) => castNamesMatch(a, b);

/** The reference with exactly this name, else the first whose name matches by whole words. */
export const findRefByName = (refs: ReferenceItem[], name: string, accept: (ref: ReferenceItem) => boolean) =>
        refs.find((r) => accept(r) && normalizeRefName(r.name) === normalizeRefName(name))
        || refs.find((r) => accept(r) && matchesRefName(r.name, name));

/** Characters match by name only; props, products and locations also by 3 tag or description words. */
export const matchesReferenceInText = (text: string, ref: ReferenceItem) => referenceMatchesText(text, ref);

export const alignShotToConcept = (shot: ShotPrompt, refs: ReferenceItem[]) => {
    const shotText = [
        shot.description,
        shot.prompt,
        shot.environment,
        ...(shot.characters || []),
        ...(shot.products || []),
    ].filter(Boolean).join(' ');
    const findTextMatches = (type: ReferenceItem['type'] | ReferenceItem['type'][]) => (type === 'character'
        // "Mara Ellison opens…" names Mara Ellison, not also Mara Chen.
        ? charactersNamedInText(shotText, refs.filter(ref => ref.type === 'character'))
        : refs.filter(ref => (Array.isArray(type) ? type.includes(ref.type) : ref.type === type) && matchesReferenceInText(shotText, ref)));
    const resolveMatches = (names: string[], type: ReferenceItem['type'] | ReferenceItem['type'][]) => {
        const matched: string[] = [];
        const seen = new Set<string>();
        for (const name of names) {
            const ref = findRefByName(refs, name, (r) => (Array.isArray(type) ? type.includes(r.type) : r.type === type));
            if (!ref?.name) continue;
            const key = normalizeRefName(ref.name);
            if (seen.has(key)) continue;
            seen.add(key);
            matched.push(ref.name.trim());
        }
        return matched;
    };
    const resolvedCharacters = resolveMatches(shot.characters || [], 'character');
    const resolvedProducts = resolveMatches(shot.products || [], ['product', 'prop']);
    const textCharacters = resolvedCharacters.length > 0 ? [] : findTextMatches('character').map(ref => ref.name.trim());
    const textProducts = resolvedProducts.length > 0 ? [] : findTextMatches(['product', 'prop']).map(ref => ref.name.trim());
    let resolvedEnvironment: string | null = null;
    if (shot.environment) {
        const env = refs.find(r => r.type === 'environment' && matchesRefName(r.name, shot.environment || ''));
        resolvedEnvironment = env?.name?.trim() || null;
    }
    if (!resolvedEnvironment) {
        resolvedEnvironment = findTextMatches('environment')[0]?.name?.trim() || null;
    }
    return {
        ...shot,
        characters: resolvedCharacters.length > 0 ? resolvedCharacters : textCharacters,
        products: resolvedProducts.length > 0 ? resolvedProducts : textProducts,
        environment: resolvedEnvironment,
    };
};

export const buildContextReferencesFromConcept = (shot: ShotPrompt, refs: ReferenceItem[]) => {
    const shotText = [
        shot.description,
        shot.prompt,
        shot.environment,
        ...(shot.characters || []),
        ...(shot.products || []),
    ].filter(Boolean).join(' ');
    const inConcept = (ctx: { name: string }) =>
        refs.some(ref => matchesRefName(ref.name, ctx.name));
    const characterNames = shot.characters || [];
    const characterMatches = [
        ...characterNames
            .map(name => findRefByName(refs, name, (ref) => ref.type === 'character'))
            .filter((ref): ref is ReferenceItem => Boolean(ref)),
        // Name in the shot's text only when no cast is listed (description words no longer add a character).
        ...(characterNames.length === 0 ? charactersNamedInText(shotText, refs.filter(ref => ref.type === 'character')) : []),
    ];
    const castNames = characterMatches.map(ref => ref.name);
    // Older entries for characters that are not in this shot (any more) are dropped too.
    const existing = withoutOffCastCharacters((shot.contextReferences || []).filter(inConcept), refs, castNames);
    const merged = [...existing];
    const seen = new Set(existing.map(ref => `${normalizeRefName(ref.name)}|${ref.tag || 'other'}`));
    const addReference = (
        reference: ReferenceItem,
        tag: 'lighting' | 'wardrobe' | 'props' | 'other',
        purpose: string
    ) => {
        const name = reference.name?.trim() || 'Reference';
        const key = `${normalizeRefName(name)}|${tag}`;
        if (seen.has(key)) return;
        seen.add(key);
        merged.push({
            id: `ctx-${shot.shot}-${reference.id}-${tag}`,
            name,
            purpose,
            tag,
            imageUrl: reference.imageUrl || undefined,
        });
    };

    characterMatches.forEach(ref => addReference(ref, 'wardrobe', 'Match character identity/wardrobe.'));

    const environmentMatches = [
        ...refs.filter(ref => ref.type === 'environment' && matchesRefName(ref.name, shot.environment || '')),
        // Only use text matching fallback if NO explicit environment is set
        ...(!shot.environment ? refs.filter(ref => ref.type === 'environment' && matchesReferenceInText(shotText, ref)) : []),
    ];
    environmentMatches.forEach(ref => addReference(ref, 'lighting', 'Match location, mood, and lighting.'));

    const productNames = shot.products || [];
    const productMatches = [
        ...refs.filter(ref => (ref.type === 'product' || ref.type === 'prop') && productNames.some(name => matchesRefName(ref.name, name))),
        // Only use text matching fallback if NO explicit products are defined
        ...(productNames.length === 0 ? refs.filter(ref => (ref.type === 'product' || ref.type === 'prop') && matchesReferenceInText(shotText, ref)) : []),
    ];
    productMatches.forEach(ref => addReference(ref, 'props', ref.type === 'prop' ? 'Match this prop exactly.' : 'Match product/branding details.'));

    return merged;
};
