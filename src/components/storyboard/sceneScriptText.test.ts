import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitScriptIntoScenes } from '../../utils/directorScenes.ts';
import { blockHasHeading, sceneBodyWithoutSlugline } from './sceneScriptText.ts';

const SCRIPT = [
    'MY FILM',
    '',
    'EXT.  Planeta Valour - continuo',
    '',
    'Dust drifts over the ridge.',
    '',
    '            MARA',
    '    (quietly)',
    '      We are late.',
    '',
    'INT. SHIP - NIGHT',
    'Alarms.',
].join('\n');

test('drops the repeated slugline and keeps indentation', () => {
    const [scene1, scene2] = splitScriptIntoScenes(SCRIPT);
    assert.equal(scene1.slugline, 'EXT. PLANETA VALOUR - CONTINUO');
    assert.equal(sceneBodyWithoutSlugline(scene1.slugline, scene1.text), 'Dust drifts over the ridge.\n\n            MARA\n    (quietly)\n      We are late.');
    assert.equal(sceneBodyWithoutSlugline(scene2.slugline, scene2.text), 'Alarms.');
});

test('keeps text that does not start with the slugline', () => {
    assert.equal(sceneBodyWithoutSlugline('INT. SHIP - NIGHT', '\n  Alarms.\nSmoke.  \n'), '  Alarms.\nSmoke.');
    assert.equal(sceneBodyWithoutSlugline('INT. SHIP - NIGHT', 'INT. SHIP - NIGHT'), '');
    assert.equal(sceneBodyWithoutSlugline('INT. SHIP - NIGHT', '   '), '');
});

test('tells real headings from the no-heading fallback', () => {
    assert.equal(splitScriptIntoScenes(SCRIPT).every(blockHasHeading), true);
    const [fallback] = splitScriptIntoScenes('Just a paragraph of story with no headings.');
    assert.equal(fallback.slugline, 'SCENE 1');
    assert.equal(blockHasHeading(fallback), false);
});
