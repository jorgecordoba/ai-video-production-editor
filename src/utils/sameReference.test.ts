import test from 'node:test';
import assert from 'node:assert/strict';
import { findLookalikes } from './sameReference.ts';

const place = (id: string, name: string, more: object = {}) => ({ id, name, type: 'environment', prompt: '', imageUrl: null, ...more });
const pairs = (map: Map<string, { id: string }>) => [...map].map(([id, { id: of }]) => [id, of]);

test('the same place is found however its heading is written (#237)', () => {
    const { repeats, otherTimes } = findLookalikes([
        place('a', 'Bodega de carga de la Estela Dorada'),
        place('b', 'La Estela Dorada — bodega de carga'),
        place('c', 'LA ESTELA DORADA - BODEGA DE CARGA - CONTINUO'),
        place('d', 'La Estela Dorada - Puente'),
        place('e', 'INT. ESTELA DORADA. BODEGA DE CARGA'),
    ]);
    assert.deepEqual(pairs(repeats), [['b', 'a'], ['c', 'a'], ['e', 'a']]);
    assert.equal(otherTimes.size, 0);
});

test('another time of the day is told apart, and is not a repeat', () => {
    const { repeats, otherTimes } = findLookalikes([place('a', 'Puerto'), place('b', 'PUERTO - AMANECER'), place('c', 'Port - Night'), place('d', 'Puerto, amanecer - continuo')]);
    assert.deepEqual(pairs(repeats), [['d', 'b']]);
    assert.deepEqual(pairs(otherTimes), [['b', 'a']]);
});

test('outside is not inside, and the one with an image is the one kept', () => {
    assert.equal(findLookalikes([place('a', 'INT. HOUSE'), place('b', 'EXT. HOUSE')]).repeats.size, 0);
    assert.deepEqual(pairs(findLookalikes([place('a', 'House'), place('b', 'The house', { imageUrl: 'x' })]).repeats), [['a', 'b']]);
});

test('only the same kind, and nothing without a name', () => {
    assert.equal(findLookalikes([place('a', 'Star'), place('b', 'Star', { type: 'prop' }), place('c', ''), place('d', 'INT.'), place('e', '—')]).repeats.size, 0);
    // Words of the time of day may be the name of somebody.
    assert.equal(findLookalikes([place('a', 'Dawn', { type: 'character' }), place('b', 'Night', { type: 'character' })]).otherTimes.size, 0);
    assert.equal(findLookalikes([place('a', 'Guard 1', { type: 'character' }), place('b', 'Guard 2', { type: 'character' })]).repeats.size, 0);
});
