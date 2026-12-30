import assert from 'node:assert/strict';
import test from 'node:test';
import type { ReferenceItem } from '../types';
import { baseOutfitForMinor, bodyBaseProblem, isKnownAdult, isLikelyChildReference, outfitProblem, swimwearProblem } from './characterAge.ts';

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

test('only a character known to be an adult may be shown in underwear or swimwear', () => {
    assert.deepEqual([{}, { description: 'a harbour master' }, { baseAge: 12 }, { description: 'Son of the 40-year-old captain' }, { baseAge: 30 }].map((extra) => isKnownAdult(character(extra))), [false, false, false, false, true]);
    assert.match(bodyBaseProblem(character({})), /18/);
    assert.equal(bodyBaseProblem(character({ baseAge: 18 })), '');
    // Design notes may come from AI: they never make an adult.
    assert.equal(isLikelyChildReference(character({ description: 'a girl in a red coat', designNotes: 'Reads as 30 years old' })), true);
    assert.equal(isLikelyChildReference(character({ backstory: 'She is 9 years old', designNotes: "wears a woman's scarf" })), true);
    assert.equal(isKnownAdult(character({ designNotes: 'a woman, 30 years old' })), false);
    assert.equal(isLikelyChildReference(character({ description: 'a sailor', designNotes: '12 years old' })), true);
});

test('an outfit of swimwear or underwear needs an age of 18 or more, its garments and the sent text included', () => {
    const beach = { id: 'o', name: 'Beach', prompt: 'wearing a red bikini' } as never;
    const pieces = { id: 'o', name: 'Look', prompt: 'summer', garmentPieces: [{ prompt: 'swimsuit' }] } as never;
    const coat = { id: 'o', name: 'Coat', prompt: 'a long coat' } as never;
    for (const extra of [{}, { baseAge: 9 }]) {
        assert.match(outfitProblem(character(extra), beach), /18 or more/);
        assert.match(outfitProblem(character(extra), pieces), /18 or more/);
        assert.match(outfitProblem(character(extra), coat, 'a coat over a bikini'), /18 or more/);
        assert.equal(outfitProblem(character(extra), coat), '');
    }
    assert.equal(outfitProblem(character({ baseAge: 30 }), beach), '');
});

test('swimwear and underwear are known however they are written, and harmless words are not taken for them', () => {
    const words = ['bikinis', 'boxer shorts', 'board shorts', 'bathing costume', 'bathing-suit', 'bathing  suit', 'swim trunks', 'undies', 'a thong', 'speedo', 'bare-chested', 'undressed', 'Badeanzüge', 'Unterhose', 'nackt', 'bañadores', 'ban\u0303ador', 'desnudo', 'sin camiseta', 'red trunks', 'boxers', 'white briefs', 'a naked torso', 'nude pose', 'a base layer', 'bi\u200Bkini'];
    assert.deepEqual(words.filter((word) => !swimwearProblem(character({}), `Leo in ${word}, on a beach`)), []);
    const fine = ['a coat among tree trunks', 'a boxer in a tracksuit', 'at the swimming pool, in a tracksuit', 'a brass buttoned coat', 'embrace', 'a lawyer carrying legal briefs', 'a naked blade', 'visible to the naked eye', 'nude lipstick', 'nude heels', 'boots laced with leather thongs', 'a thermal base layer and a parka', 'carrying steamer trunks', 'two boxers sparring'];
    assert.deepEqual(fine.filter((text) => swimwearProblem(character({ baseAge: 9 }), text)), []);
    assert.equal(swimwearProblem(character({ baseAge: 30 }), 'a red bikini'), '');
    assert.match(swimwearProblem(character({ baseAge: 30 }), 'a red bikini', true), /under 18/);
    assert.equal(swimwearProblem({ ...character({}), type: 'environment' }, 'a bikini shop'), '');
});
