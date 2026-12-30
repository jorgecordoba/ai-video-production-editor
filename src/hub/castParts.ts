import { app } from '../app/appState.ts';
import type { ReferenceItem } from '../types';
import { isCreatureReference } from '../utils/characterSheet';
import { getReferenceAngleMeta } from './prompts/presets.ts';
import type { CharacterSheetTab } from './types.ts';

export type CastPart = { tab: CharacterSheetTab; label: string; count?: number };

/** Simple shows the basics, what is already used and what is open; Pro shows everything (#234). */
export const isPartShown = (used: unknown, isOpen = false) => app.get().uiMode === 'pro' || isOpen || Boolean(used);

/** What the 3-View Sheet tab has besides the sheet: pictures and notes brought by the user. */
const hasLookReferences = (character: ReferenceItem) => Boolean(character.characterSheetVersions?.length || Object.values(character.turnaroundUrls || {}).some(Boolean) || character.expressionSet?.length || character.materialSwatches?.length || character.scaleReferenceUrl || character.scaleReferenceNote);

/** The parts of the sheet of a character. */
export const sheetParts = (character: ReferenceItem, open: CharacterSheetTab): CastPart[] => {
    const parts: CastPart[] = [
        { tab: 'portrait', label: 'Portrait & Prompt' },
        { tab: 'angles', label: 'Angles', count: getReferenceAngleMeta(character).length },
        { tab: 'sheet', label: '3-View Sheet', count: character.characterSheetUrl ? 1 : 0 },
        { tab: 'outfits', label: 'Outfits', count: character.outfits?.length },
        { tab: 'ages', label: 'Ages', count: character.ageVariants?.length },
        { tab: 'profile', label: 'Profile' },
        ...(isCreatureReference(character) || character.creature ? [{ tab: 'creature' as const, label: 'Creature Workshop' }] : []),
    ];
    return parts.filter(({ tab, count }) => tab === 'portrait' || tab === 'profile' || tab === 'creature' || isPartShown(count || (tab === 'outfits' && character.swimsuitBaseUrl) || (tab === 'sheet' && hasLookReferences(character)), tab === open));
};
