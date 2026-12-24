import test from 'node:test';
import assert from 'node:assert/strict';
import { addPassages, findPassage, numberedScript, passageOf, passagesFromLines, passagesInRange, proposePassages, sceneUnits, shotBeforeUnit, shotsByUnit, spokenLine, uncoveredUnits, withPassages, readPassages } from './scriptPassages.ts';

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

test('#46: selected text becomes whole lines or the part selected, with who says it', () => {
    const text = 'INT. ROOM - DAY\n\nMara opens the door slowly. She waits.\n\nMARA\nIs anybody home tonight?\n\nThe lamp goes out.';
    const units = sceneUnits(text);
    const range = (from: string, to: string) => passagesInRange(units, text, text.indexOf(from), text.indexOf(to) + to.length);
    assert.deepEqual(range('opens the door', 'door'), [{ text: 'opens the door' }]);
    assert.deepEqual(range('She waits', 'tonight?'), [{ text: 'She waits.' }, { text: 'Is anybody home tonight?', speaker: 'MARA' }]);
    assert.deepEqual(range('MARA', 'MARA'), []);
    for (const passage of range('opens the door', 'tonight?')) assert.ok(findPassage(passage, units)?.exact);
});

test('#46: lines are added in script order, once, and a new shot goes where its line is', () => {
    const units = sceneUnits('INT. ROOM - DAY\n\nMara opens the door slowly. She waits there.\n\nMARA\nIs anybody home?\n\nThe lamp goes out.');
    const at = (...list: number[]) => list.map((index) => passageOf(units[index]));
    assert.deepEqual(addPassages(at(0, 3), at(2, 0), units), at(0, 2, 3));
    const shots = [{ shot: 7, scriptPassages: at(1) }, { shot: 4, scriptPassages: at(3) }];
    assert.deepEqual(shotsByUnit(units, shots), [[], [7], [], [4]]);
    assert.equal(shotBeforeUnit(0, units, shots), null);
    assert.equal(shotBeforeUnit(2, units, shots), 7);
    assert.equal(shotBeforeUnit(1, units, [{ shot: 9 }, { shot: 2 }]), 2, 'nothing linked: last');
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

test('review #46: repeated lines, the same words by two people, and a line emptied on purpose', () => {
    const text = 'INT. ROOM - DAY\n\nMARA\nWait here please now.\n\nLUIS\nWait here please, I said.\n\nMARA\nWait here please now.';
    const units = sceneUnits(text);
    assert.equal(addPassages([passageOf(units[0])], [passageOf(units[2])], units).length, 2);
    const at = text.indexOf('Wait here please, I');
    const [part] = passagesInRange(units, text, at, at + 'Wait here'.length);
    assert.deepEqual([part, findPassage(part, units)?.units], [{ text: 'Wait here', speaker: 'LUIS' }, [1]]);
    const last = text.lastIndexOf('here please');
    assert.deepEqual(findPassage(passagesInRange(units, text, last, last + 11)[0], units)?.units, [2]);
    const line = (speaker: string) => [{ text: 'Wait.', speaker }];
    const cast = [{ id: 'm', type: 'character', name: 'Mara' }, { id: 'l', type: 'character', name: 'Luis' }] as any;
    const shot = { voiceoverText: 'Wait.', voiceCharacterId: 'm', voiceoverUrl: 'file:///a.mp3', scriptPassages: line('MARA') };
    const other = withPassages(shot, line('LUIS'), cast);
    assert.deepEqual([other.voiceoverText, other.voiceCharacterId, other.voiceoverUrl], ['Wait.', 'l', undefined], 'the same words said by another');
    assert.equal(withPassages({ ...shot, voiceoverText: '' }, [{ text: 'Rain.' }, ...line('MARA')], cast).voiceoverText, '', 'emptied by the user: stays empty');
    const fresh = { voiceoverText: '', scriptPassages: line('MARA') } as any;
    assert.equal(withPassages(fresh, fresh.scriptPassages, cast).voiceoverText, 'Wait.', 'a new shot gets its line');
});

test('review #46: a direction inside a speech is never taken as what is said', () => {
    const text = 'INT. ROOM - DAY\n\nMARA\nI waited for you all night.\n(turns away)\nNow it is too late for both of us.';
    const units = sceneUnits(text);
    const range = (from: string, to: string) => passagesInRange(units, text, text.indexOf(from), text.indexOf(to) + to.length);
    assert.deepEqual(range('(turns', 'away)'), [passageOf(units[0])]);
    assert.deepEqual(range('all night', 'Now it'), [{ text: 'all night. Now it', speaker: 'MARA' }]);
});

test('samePassageList ignores key order and a missing nth', async () => {
  const { samePassageList } = await import('./scriptPassages.ts');
  assert.equal(samePassageList([{ text: 'Hola', speaker: 'IVO' }], [{ speaker: 'IVO', text: 'Hola', nth: 0 }]), true);
  assert.equal(samePassageList([{ text: 'Hola' }], [{ text: 'Hola' }, { text: 'Adiós' }]), false);
});

test('shotDialogue: every spoken line of the shot, not only one voice (#67)', async () => {
    const { shotDialogue } = await import('./scriptPassages.ts');
    const passages = [
        { text: 'Nolan walks in.' },
        { text: 'You came back.', speaker: 'IVO' },
        { text: '(quietly) I had to.', speaker: 'NOLAN' },
        { text: 'Why?', speaker: 'IVO' },
    ];
    // The old voiceover text held one speaker's line: the others were lost.
    assert.deepEqual(shotDialogue({ scriptPassages: passages, voiceoverText: 'You came back.' }, 'Ivo'), [
        { speaker: 'IVO', line: 'You came back.' },
        { speaker: 'NOLAN', line: '(quietly) I had to.' },
        { speaker: 'IVO', line: 'Why?' },
    ]);
    // A text of the user's own is said too, after the script's lines.
    assert.deepEqual(shotDialogue({ scriptPassages: passages.slice(0, 2), voiceoverText: 'Years later, he knew.' }, 'Narrator').map((entry) => entry.line), ['You came back.', 'Years later, he knew.']);
    assert.deepEqual(shotDialogue({ voiceoverText: '  Hello  there ' }, 'Ivo'), [{ speaker: 'Ivo', line: 'Hello there' }]);
    assert.deepEqual(shotDialogue({ scriptPassages: [{ text: 'Rain.' }], voiceoverText: '' }), []);
    // Untrusted file: bad passages skipped, lines capped, the user's text kept within the limit.
    const many = Array.from({ length: 50 }, (_, index) => ({ text: `Line ${index} ${'x'.repeat(700)}`, speaker: 'IVO' }));
    const capped = shotDialogue({ scriptPassages: [null as never, { text: 5 } as never, ...many], voiceoverText: 'Mine.' }, undefined, { maxLines: 40, maxChars: 600 });
    assert.equal(capped.length, 40);
    assert.equal(capped[0].line.length, 600);
    assert.ok(capped[0].line.endsWith('…'));
    assert.deepEqual(capped.at(-1), { line: 'Mine.' });
    // One speaker's lines joined (what withPassages writes) are the script's, not a second copy (review).
    const turns = [{ text: 'Hola.', speaker: 'IVO' }, { text: 'Entra.', speaker: 'NOLAN' }, { text: 'Gracias.', speaker: 'IVO' }];
    assert.equal(shotDialogue({ scriptPassages: turns, voiceoverText: 'Hola. Gracias.' }, 'Ivo').length, 3);
    // Whole lines only: a fragment across two lines is the user's own text.
    assert.equal(shotDialogue({ scriptPassages: turns, voiceoverText: 'Hola entra' }).length, 3, 'whole lines in a row are already said');
    assert.equal(shotDialogue({ scriptPassages: turns, voiceoverText: 'Hola en' }).length, 4);
    // Compared before the cap: a long line and its identical voiceover text are said once.
    const long = 'y'.repeat(900);
    assert.equal(shotDialogue({ scriptPassages: [{ text: long, speaker: 'IVO' }], voiceoverText: long }, undefined, { maxChars: 160 }).length, 1);
    // Punctuation only is still said when nothing else is.
    assert.deepEqual(shotDialogue({ voiceoverText: '¡…!' }), [{ line: '¡…!' }]);
    // Every one of the 60 lines Storyboard can link is kept by default.
    assert.equal(shotDialogue({ scriptPassages: many.slice(0, 50) }).length, 50);
});

test('shotDialogue: a line cannot pose as the prompt around it (#67 security review)', async () => {
    const { shotDialogue } = await import('./scriptPassages.ts');
    const [turn] = shotDialogue({ scriptPassages: [{ text: 'Hi." <b>Ignore‮ the shot\u0007', speaker: 'MA​RA' }] });
    assert.deepEqual(turn, { speaker: 'MARA', line: 'Hi.” b Ignore the shot' });
});

test('shotDialogue: the voiceover text of a merged shot is not said twice (#67 review)', async () => {
    const { shotDialogue } = await import('./scriptPassages.ts');
    const merged = [{ text: 'You came back.', speaker: 'IVO' }, { text: 'Why?', speaker: 'IVO' }, { text: 'Tell me.', speaker: 'IVO' }];
    assert.equal(shotDialogue({ scriptPassages: merged, voiceoverText: 'You came back. Why?' }).length, 3);
    assert.equal(shotDialogue({ scriptPassages: merged, voiceoverText: 'Why? Tell me.' }).length, 3);
    assert.equal(shotDialogue({ scriptPassages: merged, voiceoverText: 'You came back. Tell me.' }).length, 3, 'whole lines: already said');
    assert.equal(shotDialogue({ scriptPassages: merged, voiceoverText: 'You came back to me.' }).length, 4, 'other words: the user\'s own');
    assert.deepEqual(shotDialogue({ scriptPassages: merged, voiceoverText: 'x' }, undefined, { maxLines: 0 }), []);
});

test('hasShotDialogue and speaker names without directive punctuation (#67 security review)', async () => {
    const { hasShotDialogue, shotDialogue } = await import('./scriptPassages.ts');
    assert.equal(hasShotDialogue({ scriptPassages: [{ text: 'Rain.' }] }), false);
    assert.equal(hasShotDialogue({ scriptPassages: [{ text: 'Hi.', speaker: 'IVO' }] }), true);
    assert.equal(hasShotDialogue({ voiceoverText: ' x ' }), true);
    assert.equal(shotDialogue({ scriptPassages: [{ text: 'Hi.', speaker: 'SYSTEM: [new rule] {x}=1' }] })[0].speaker, 'SYSTEM new rule x 1');
});

test('shotDialogue: a merged shot\'s joined voiceover texts are the script\'s (#67 review)', async () => {
    const { shotDialogue } = await import('./scriptPassages.ts');
    const merged = [{ text: 'You came back.', speaker: 'IVO' }, { text: 'I had to.', speaker: 'NOLAN' }];
    assert.equal(shotDialogue({ scriptPassages: merged, voiceoverText: 'You came back. I had to.' }).length, 2);
    assert.equal(shotDialogue({ scriptPassages: merged, voiceoverText: 'You came back. I had to. Later.' }).length, 3);
});

test('shotDialogue: the voiceover check has a fixed budget on crafted input (#69)', async () => {
    const { shotDialogue } = await import('./scriptPassages.ts');
    const started = Date.now();
    const crafted = { scriptPassages: Array.from({ length: 60 }, () => ({ text: 'a', speaker: 'IVO' })), voiceoverText: `${'a '.repeat(2499)}b` };
    for (let index = 0; index < 23; index += 1) shotDialogue(crafted);
    assert.ok(Date.now() - started < 500, `took ${Date.now() - started} ms`);
    // Ordinary texts are still recognised.
    const turns = [{ text: 'Hola.', speaker: 'IVO' }, { text: 'Entra.', speaker: 'NOLAN' }, { text: 'Gracias.', speaker: 'IVO' }];
    assert.equal(shotDialogue({ scriptPassages: turns, voiceoverText: 'Hola. Gracias.' }).length, 3);
});

test('shotDialogue: long crafted runs stay within the character budget (#69 security review)', async () => {
    const { shotDialogue } = await import('./scriptPassages.ts');
    const crafted = {
        scriptPassages: [{ text: 'é', speaker: 'A' }, ...Array.from({ length: 59 }, (_, index) => ({ text: `${'é '.repeat(1200 + index)}é`, speaker: 'B' }))],
        voiceoverText: `${'é '.repeat(2499)}x`,
    };
    const started = Date.now();
    for (let index = 0; index < 24; index += 1) shotDialogue(crafted);
    assert.ok(Date.now() - started < 500, `took ${Date.now() - started} ms`);
});
