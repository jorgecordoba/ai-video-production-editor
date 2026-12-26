import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { ReferenceItem } from '../types';
import { baseOutfitForMinor, isLikelyChildReference } from './characterAge.ts';

const character = (extra: Partial<ReferenceItem>) => ({ id: 'c', name: 'Alex', type: 'character', prompt: '', ...extra }) as ReferenceItem;

test('a character is under 18 by age, by words or by the age of the image', () => {
    assert.equal(isLikelyChildReference(character({ description: 'a 12-year-old with a red cap' })), true);
    assert.equal(isLikelyChildReference(character({ description: 'a teenager with a skateboard' })), true);
    assert.equal(isLikelyChildReference(character({ baseAge: 15 })), true);
    assert.equal(isLikelyChildReference(character({ baseAge: 15, description: 'a woman in a coat' })), true);
    assert.equal(isLikelyChildReference(character({ description: 'a 34-year-old woman' })), false);
    assert.equal(isLikelyChildReference(character({ baseAge: 40 })), false);
    assert.equal(isLikelyChildReference(character({})), false);
    // Relatives in the backstory do not decide when the description does.
    assert.equal(isLikelyChildReference(character({ description: 'a shy child', backstory: 'raised by her 40-year-old mother' })), true);
    assert.equal(isLikelyChildReference(character({ description: 'a teenage skater', personalityNotes: 'lives with an elderly woman' })), true);
    assert.equal(isLikelyChildReference(character({ description: 'a tired woman', backstory: 'has a 6-year-old son' })), false);
    for (const description of [
        'a little girl holding the hand of a woman', 'a teen girl, daughter of a 40-year-old mother', "a schoolgirl in a man's coat",
        'a twelve-year-old with a cap', '14 years of age', 'sixteen year old skater', '16-year\u2011old', 'un chico de quince años',
        'a high school student', 'a 9th grader', 'a baby', 'ein 12-jähriger Junge', 'a girl next to her 40-year-old mother', 'a boy with his father, 45 years old',
        'aged twelve', 'age: twelve', '12 y.o.', 'fünfzehn Jahre alt', 'a 17 -year- old', "a teenage boy wearing a man's coat",
    ]) assert.equal(isLikelyChildReference(character({ description })), true, description);
    for (const description of [
        'a 25-year-old girl', 'a twenty-five-year-old singer', 'una mujer de treinta y cinco años', 'a high school teacher, 40 years old',
        'a pilot in a baby blue jacket', 'a grizzled detective',
    ]) assert.equal(isLikelyChildReference(character({ description })), false, description);
    // Base age is the user's own answer.
    assert.equal(isLikelyChildReference(character({ baseAge: 30, description: 'the girl next door' })), false);
    assert.equal(isLikelyChildReference(character({ description: 'with her 40-year-old mother, age: 12' })), true);
    for (const text of ['Age: 15', 'aged 17', '17 años', 'edad: 9', 'una niña con gafas', 'she is a minor']) {
        assert.equal(isLikelyChildReference(character({ consistencyNotes: text })), true, text);
    }
    for (const text of ['kind eyes and a minor scar', 'a doctor with 10 años de experiencia', '45 años', 'eine junge Frau']) {
        assert.equal(isLikelyChildReference(character({ consistencyNotes: text })), false, text);
    }
});

test('a long run of spaces does not freeze the window', () => {
    const started = performance.now();
    for (const word of ['age', '12', 'edad', 'baby', 'high']) isLikelyChildReference(character({ description: `${word}${' '.repeat(50_000)}x` }));
    assert.ok(performance.now() - started < 500);
});

test('the studio base of a character under 18 never takes a swimwear or underwear outfit', () => {
    const outfit = (name: string, description = '') => ({ id: name, name, description, prompt: '' }) as NonNullable<ReferenceItem['outfits']>[number];
    assert.equal(baseOutfitForMinor([outfit('Pool day', 'blue swimsuit'), outfit('School', 'grey uniform')])?.name, 'School');
    assert.equal(baseOutfitForMinor([outfit('Swimming trunks')]), undefined);
    assert.equal(baseOutfitForMinor(undefined), undefined);
});

test('no body base is offered or made for characters under 18', () => {
    const source = readFileSync(new URL('../workspaces/ProjectHubWorkspace.tsx', import.meta.url), 'utf8');

    const start = source.indexOf('const handleGenerateCharacterSwimsuitBase = async');
    const handler = source.slice(start, source.indexOf('\n    };\n', start));
    const refusal = handler.indexOf('if (isLikelyChildReference(character)) {');
    assert.ok(refusal > 0, 'the handler refuses');
    assert.ok(refusal < handler.indexOf('reviewDirectImage('), 'before the review window');
    assert.doesNotMatch(handler, /child-safe|childReference/);

    for (const [name, call] of [['character', 'onGenerateSwimsuitBase(character.id)'], ['ref', 'handleGenerateCharacterSwimsuitBase(ref.id)']]) {
        const button = source.indexOf(`onClick={() => ${call}}`);
        assert.ok(button > 0, call);
        assert.ok(source.slice(button - 300, button).includes(`{${name}.imageUrl && !isLikelyChildReference(${name}) && (`), `${call} is hidden`);
    }

    // The neutral base asks for underwear or swimwear, so a minor never gets it, not even when it was chosen by hand.
    const mode = source.slice(source.indexOf('const resolveBaseReferenceMode'), source.indexOf('const composeCharacterBaseReferencePrompt'));
    assert.ok(mode.indexOf('isLikelyChildReference(reference)') < mode.indexOf('reference.baseReferenceMode &&'));
});
