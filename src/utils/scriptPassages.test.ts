import test from 'node:test';
import assert from 'node:assert/strict';
import { findPassage, numberedScript, passagesFromLines, proposePassages, sceneUnits, spokenLine, uncoveredUnits, withPassages, readPassages } from './scriptPassages.ts';

const SCENE = `EXT. HARBOUR PIER - NIGHT

Mara walks along the pier in the rain. She stops at the railing
and looks at the black water.

MARA
(quietly)
He said he would be here at nine.

A lamp flickers behind her. Mr. Doyle waits.

THEODORE (O.S.)
You should not have come back.`;

const shot = (n: number, description: string, characters: string[] = [], extra: object = {}) => ({ shot: n, description, prompt: '', characters, environment: null, ...extra });

test('a scene is read as action sentences and spoken lines, with their place in the text', () => {
    const units = sceneUnits(SCENE);
    assert.deepEqual(units.map((unit) => `${unit.speaker || '-'}|${unit.text}`), [
        '-|Mara walks along the pier in the rain.',
        '-|She stops at the railing and looks at the black water.',
        'MARA|He said he would be here at nine.',
        '-|A lamp flickers behind her.',
        '-|Mr. Doyle waits.',
        'THEODORE|You should not have come back.',
    ]);
    for (const unit of units) assert.equal(SCENE.slice(unit.start, unit.end).replace(/\s+/g, ' '), unit.text);
    assert.deepEqual(sceneUnits(''), []);
});

test('the AI points at numbered lines; numbers of another scene or made up are ignored', () => {
    const { texts, units } = numberedScript([{ sceneNumber: 1, text: SCENE }, { sceneNumber: 2, text: 'INT. KITCHEN - DAWN\n\nMara warms her hands.' }]);
    assert.match(texts[0], /\[3\] He said he would/);
    assert.match(texts[1], /KITCHEN - DAWN\n\n\[7\] Mara warms/);
    assert.deepEqual(passagesFromLines([7, '3', 1, 99], units, 1).map((p) => p.text), ['Mara walks along the pier in the rain.', 'He said he would be here at nine.']);
    assert.deepEqual(passagesFromLines('x', units, 1), []);
});

test('a passage is found again: same text, part of it, several lines, or edited', () => {
    const units = sceneUnits(SCENE);
    assert.deepEqual(findPassage({ text: 'he said he would be here at nine', speaker: 'MARA' }, units), { units: [2], exact: true });
    assert.deepEqual(findPassage({ text: 'looks at the black water' }, units), { units: [1], exact: true });
    assert.deepEqual(findPassage({ text: 'black water. He said he' }, units), { units: [1, 2], exact: true });
    assert.deepEqual(findPassage({ text: 'Mara walks slowly along the pier in heavy rain.' }, units), { units: [0], exact: false });
    assert.equal(findPassage({ text: 'A helicopter lands on the roof.' }, units), null);
});

test('the spoken line of one speaker becomes the voice-over; the user\'s own line stays', () => {
    const units = sceneUnits(SCENE);
    const refs = [{ id: 'm', name: 'Mara Ellison', type: 'character' }, { id: 't', name: 'Theodore', type: 'character' }] as never;
    const made = withPassages(shot(1, 'd') as never, [units[0], units[2]], refs) as { voiceoverText?: string; voiceCharacterId?: string };
    assert.deepEqual([made.voiceoverText, made.voiceCharacterId], ['He said he would be here at nine.', 'm']);
    assert.equal((withPassages(shot(1, 'd', [], { voiceoverText: 'mine' }) as never, [units[2]], refs) as { voiceoverText?: string }).voiceoverText, 'mine');
    assert.equal((withPassages(made as never, [units[5]], refs) as { voiceoverText?: string }).voiceoverText, 'You should not have come back.', 'it follows the script');
    assert.equal((withPassages(made as never, [units[0]], refs) as { voiceoverText?: string }).voiceoverText, '');
    assert.equal(spokenLine([units[2], units[5]]), null, 'two speakers have no single voice');
});

test('old shots get proposed passages from their words; linked shots and inserts are left alone', () => {
    const units = sceneUnits(SCENE);
    const shots = [
        shot(1, 'Mara walks along the pier in the rain.', ['Mara Ellison']),
        shot(2, 'Mara stops at the railing and looks at the water.', ['Mara Ellison']),
        shot(3, 'Insert: the lamp flickers.', [], { scriptPassages: [] }),
        shot(4, 'A helicopter over the city.'),
    ];
    const plan = proposePassages(shots, units);
    assert.deepEqual(plan.map((p) => [p.shot, p.passages.length, p.confident]), [[1, 1, true], [2, 2, false], [4, 0, false]]);
    assert.equal(plan[1].passages[1].speaker, 'MARA', 'her line goes with the shot she is in');
    assert.deepEqual(uncoveredUnits(units, plan.map((p) => ({ scriptPassages: p.passages }))), [3, 4, 5]);
});

test('agents, merges and files keep the script of each shot (#45)', async () => {
    const { buildSceneShots } = await import('./directorAgent.ts');
    const { mergeShots } = await import('./shotEditing.ts');
    const { readShotTexts } = await import('./directorScenes.ts');
    const { summarizeShot, upsertShots } = await import('../services/projectAgentTools.ts');
    const scene = { sceneNumber: 1, slugline: 'EXT. HARBOUR PIER - NIGHT', text: SCENE };
    const made = buildSceneShots(scene, [{ prompt: 'a', scriptLines: [1, 3] }, { prompt: 'b', scriptLines: [] }, { prompt: 'c', scriptLines: [42] }, { prompt: 'd' }], []);
    assert.deepEqual(made.shots.map((s) => s.scriptPassages?.length), [2, 0, undefined, undefined]);
    assert.equal(made.shots[0].voiceoverText, 'He said he would be here at nine.');
    assert.match(made.warnings.join(' '), /Shot 3: some scriptLines are not lines of scene 1/);

    const merged = mergeShots(made.shots, [1, 2]);
    assert.deepEqual(merged.find((s) => s.shot === 1)?.scriptPassages, made.shots[0].scriptPassages);
    assert.equal('scriptPassages' in mergeShots([shot(1, 'a'), shot(2, 'b')] as never, [1, 2])[0], false, 'never linked stays never linked');

    const written = upsertShots(made.shots, [{ shot: 4, scriptText: ['THEODORE: You should not have come back.', 'A lamp flickers behind her.'] }]).shots.find((s) => s.shot === 4)!;
    assert.deepEqual(written.scriptPassages, [{ speaker: 'THEODORE', text: 'You should not have come back.' }, { text: 'A lamp flickers behind her.' }]);
    assert.deepEqual((summarizeShot(written, true) as { script?: string[] }).script, ['THEODORE: You should not have come back.', 'A lamp flickers behind her.']);

    const read = readShotTexts([shot(1, 'a', [], { scriptPassages: 'x' }), shot(2, 'b', [], { scriptPassages: [{ text: 'ok' }, null, { text: 4 }] })] as never);
    assert.deepEqual(read.map((s) => s.scriptPassages), [undefined, [{ text: 'ok' }]]);
});

test('review #45: the same line twice in a scene is two lines', () => {
    const units = sceneUnits('INT. ROOM - DAY\n\nMARA\nWait here.\n\nShe leaves the room.\n\nMARA\nWait here.');
    const second = { text: 'Wait here.', speaker: 'MARA', nth: 1 };
    assert.deepEqual(passagesFromLines([3], units.map((unit) => ({ ...unit, sceneNumber: 1 })), 1), [second]);
    assert.deepEqual(findPassage(second, units)?.units, [2]);
    assert.deepEqual(uncoveredUnits(units, [{ scriptPassages: [second] }]), [0, 1]);
    assert.deepEqual(findPassage(second, units.slice(0, 2))?.units, [0], 'the other one was deleted');
});

test('review #45: another line takes its own voice and leaves the old recording', () => {
    const cast = [{ id: 'm', type: 'character', name: 'Mara Ellison' }, { id: 't', type: 'character', name: 'Theodore' }] as any;
    const mara = [{ text: 'He said nine.', speaker: 'MARA' }]; const theo = [{ text: 'You came back.', speaker: 'THEODORE' }];
    const shot = { ...withPassages({} as any, mara, cast), voiceoverUrl: 'file:///a.mp3' };
    assert.equal(shot.voiceCharacterId, 'm');
    const next = withPassages(shot, theo, cast);
    assert.deepEqual([next.voiceoverText, next.voiceCharacterId, next.voiceoverUrl], ['You came back.', 't', undefined]);
    assert.equal(withPassages({ ...shot, voiceCharacterId: 'x' }, theo, cast).voiceCharacterId, 'x', 'a voice the user picked stays');
    assert.equal(withPassages(shot, [{ text: 'Rain.' }, ...mara], cast).voiceoverUrl, 'file:///a.mp3', 'same line, same recording');
    assert.equal(withPassages({ ...shot, voiceoverText: 'Mine' }, theo, cast).voiceoverUrl, 'file:///a.mp3');
});

test('review #45: passages from outside are checked, and splitting punctuation is fast', () => {
    assert.equal(readPassages('x'), undefined);
    assert.equal(readPassages([{ text: 5 }]), undefined);
    assert.deepEqual(readPassages([]), []);
    assert.deepEqual(readPassages([null, { text: 5 }, { text: 'a\u202Eb\u0000', extra: 1 }, { text: 'b', speaker: 3 }]), [{ text: 'a b' }]);
    assert.equal(readPassages(Array(500).fill({ text: 'x' }))?.length, 60);
    assert.deepEqual(passagesFromLines([true, [1], { valueOf: 1, toString: 1 }], [{ ...sceneUnits('Mara opens the door.')[0], sceneNumber: 1 }], 1), []);
    const start = performance.now();
    sceneUnits('a' + '."'.repeat(50000));
    assert.ok(performance.now() - start < 400);
});

test('review #45: a line another shot has is not proposed again', () => {
    const units = sceneUnits('INT. ROOM - DAY\n\nMara opens the old door.\n\nShe lights the lamp.');
    const shots = [{ shot: 1, description: 'x', prompt: '', characters: [], scriptPassages: [{ text: units[0].text }] }, { shot: 2, description: 'Mara opens the old door and lights the lamp', prompt: '', characters: [] }];
    assert.deepEqual(proposePassages(shots, units)[0].passages, [{ text: 'She lights the lamp.' }]);
});
