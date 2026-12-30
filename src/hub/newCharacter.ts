import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import type { ReferenceItem } from '../types.ts';
import { composeCharacterBaseReferencePrompt } from './prompts/references.ts';
import { getIsMultiAngleModel } from './referenceModels.ts';
import { generateConceptReferenceImage } from './referenceRender.ts';
import { applyReferenceVersion } from './versions.ts';

export type NewCharacter = Pick<ReferenceItem, 'name' | 'description' | 'prompt' | 'isCreature' | 'baseAge'> & { photo?: string };

/** Adds a character to the cast. Nothing is generated. */
export const addCharacter = ({ photo, name, ...texts }: NewCharacter) => {
    const id = `char-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const character: ReferenceItem = { id, type: 'character', imageUrl: null, isGenerating: false, tags: [], characterPerspective: 'full_body', name: name.trim() || 'New character', ...texts };
    getSessionWriters().setReferences((all) => [...all, photo ? { ...character, ...applyReferenceVersion(character, photo, [], null) } : character]);
    return id;
};

/** The text a character's image is made from, as Generate sends it. */
export const composeCharacterImage = (character: ReferenceItem) => composeCharacterBaseReferencePrompt(character, { includeCamera: getIsMultiAngleModel() });

/** The main image of a character: asks first, with the price. */
export const generateCharacterImage = (id: string, name: string) => generateConceptReferenceImage(id, composeCharacterImage, { subjectLabel: `Character base reference · ${name || 'Untitled'}` });
