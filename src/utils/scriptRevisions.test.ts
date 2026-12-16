import test from 'node:test';
import assert from 'node:assert/strict';
import { readScriptRevisions, revisionChanges } from './scriptRevisions.ts';

test('revisions of a damaged project file', () => {
    const list = readScriptRevisions([{ id: 'a', label: 'Original', createdAt: 'x', script: 'One' }, null, { id: 'a', script: 3 }, { id: 'a', label: {}, script: 'Two', summary: ['ok', 4] }]);
    assert.deepEqual(list.map((entry) => [entry.label, entry.script, entry.summary]), [['Original', 'One', undefined], ['Version 4', 'Two', ['ok']]]);
    assert.equal(new Set(list.map((entry) => entry.id)).size, 2);
    assert.deepEqual(readScriptRevisions(list), list, 'reading them again changes nothing');
    assert.deepEqual(readScriptRevisions('x'), []);
});

test('what restoring a revision changes', () => {
    assert.deepEqual(revisionChanges('A\n\nB\nC', 'A\r\nX\r\nC'), [{ kind: 'remove', text: 'B' }, { kind: 'add', text: 'X' }]);
    assert.deepEqual(revisionChanges('A\nC', 'A\nB\nC'), [{ kind: 'add', text: 'B' }]);
    assert.deepEqual(revisionChanges('A\n\nB', 'A\nB'), []);
    const long = Array.from({ length: 3000 }, (_, index) => `line ${index}`).join('\n');
    assert.equal(revisionChanges(long, long.replaceAll('line', 'row')).length, 6000);
});

test('review #49: labels and summaries of a project file carry no control or direction characters', () => {
    const [entry] = readScriptRevisions([{ id: 'a', label: 'Re\u202Evision\n1', script: 'x', summary: ['a\u0007b'] }]);
    assert.deepEqual([entry.label, entry.summary], ['Re vision 1', ['a b']]);
});
