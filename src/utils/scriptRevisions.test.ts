import test from 'node:test';
import assert from 'node:assert/strict';
import { addScriptRevision, readScriptRevisions, revisionChanges } from './scriptRevisions.ts';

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

test('review #49: a version written while the script changed is only listed, and the text of now is kept', () => {
    const first = addScriptRevision(undefined, 'A', 'B', {}, 1);
    assert.deepEqual(first.revisions.map((entry) => [entry.label, entry.script]), [['Original', 'A'], ['Revision 1', 'B']]);
    const late = addScriptRevision(first.revisions, 'B typed', 'C', { proposal: true }, 2);
    assert.deepEqual(late.revisions.slice(2).map((entry) => [entry.label, entry.script]), [['Your edits before the next one', 'B typed'], ['Revision 2 (not applied)', 'C']]);
    assert.equal(addScriptRevision(late.revisions, 'B typed', 'D', {}, 3).revisions.length, 5, 'a text that is already there is not added again');
});

test('review #49: every revision gets its own id', () => {
    const list = readScriptRevisions(['a-1', 'a', 'a', 'b', 'a-5', 'a'].map((id) => ({ id, script: id })));
    assert.equal(new Set(list.map((entry) => entry.id)).size, 6);
});
