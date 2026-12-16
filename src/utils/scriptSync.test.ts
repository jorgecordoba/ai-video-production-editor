import test from 'node:test';
import assert from 'node:assert/strict';
import { passageOf, sceneUnits } from './scriptPassages.ts';
import { compareScene, openSyncItems, outOfSync, planSync, readSceneAnalysis, replaceSceneText, type SyncChoice } from './scriptSync.ts';

const OLD = 'EXT. PIER - NIGHT\n\nMara walks along the pier in the rain. She stops at the railing.\n\nMARA\nHe said he would be here at nine.\n\nA lamp flickers behind her.';
const shot = (n: number, lines: Array<[string, string?]> | undefined, description = `Shot ${n}`) => ({ shot: n, description, prompt: '', characters: [], ...(lines ? { scriptPassages: lines.map(([text, speaker]) => ({ text, ...(speaker ? { speaker } : {}) })) } : {}) });
const shots = () => [
    shot(1, [['Mara walks along the pier in the rain.']], 'Mara walks along the pier in the rain.'),
    shot(2, [['She stops at the railing.'], ['He said he would be here at nine.', 'MARA']]),
    shot(3, [['A lamp flickers behind her.']]),
];
const compare = (text: string, list: ReturnType<typeof shot>[]) => { const units = sceneUnits(text); return { units, items: compareScene('s1', units, list) }; };
const kinds = (items: ReturnType<typeof compareScene>) => items.map((item) => `${item.kind}:${item.shot ?? '-'}`).join(' ');
const run = (text: string, list: ReturnType<typeof shot>[], choose: Record<string, SyncChoice>) => {
    const { units, items } = compare(text, list);
    return planSync(text, units, list, items, new Map(items.flatMap((item) => (choose[item.kind] ? [[item.key, choose[item.kind]] as const] : []))));
};

test('nothing to do when shots and script agree, and keeping changes nothing', () => {
    assert.deepEqual(compare(OLD, shots()).items, []);
    const plan = run(OLD.replace('in the rain', 'in the heavy rain'), shots(), {});
    assert.deepEqual([plan.sceneText, plan.links.size, plan.newShots.length, plan.archive.length], [null, 0, 0, 0]);
});

test('a changed line: the shot takes it, or the script goes back to the text of the shot', () => {
    const text = OLD.replace('in the rain', 'in the heavy rain');
    const { items } = compare(text, shots());
    assert.equal(kinds(items), 'changed:1');
    assert.equal(items[0].choices[0], 'keep');
    const shotSide = run(text, shots(), { changed: 'update-shot' });
    assert.deepEqual(shotSide.links.get(1), [{ text: 'Mara walks along the pier in the heavy rain.' }]);
    assert.equal(shotSide.texts.get(1)?.description, 'Mara walks along the pier in the heavy rain.', 'a description copied from the line follows');
    assert.equal(shotSide.sceneText, null);
    const scriptSide = run(text, shots(), { changed: 'update-script' });
    assert.equal(scriptSide.sceneText, OLD);
    assert.equal(scriptSide.links.size, 0);
});

test('a removed line goes back to its place with its speaker, or leaves the shot', () => {
    const text = OLD.replace('MARA\nHe said he would be here at nine.\n\n', '');
    assert.equal(kinds(compare(text, shots()).items), 'gone:2');
    assert.equal(run(text, shots(), { gone: 'add-to-script' }).sceneText, OLD);
    assert.deepEqual(run(text, shots(), { gone: 'insert' }).links.get(2), [{ text: 'She stops at the railing.' }]);
    const lost = compare(OLD.replace('\n\nA lamp flickers behind her.', ''), shots()).items;
    assert.ok(lost[0].choices.includes('archive'), 'nothing of the shot is in the script');
    assert.ok(!compare(text, shots()).items[0].choices.includes('archive'));
});

test('new lines of the script get a shot or join the one before; left ones are not shown again', () => {
    const text = OLD.replace('A lamp', 'A dog barks in the dark. It runs away.\n\nA lamp');
    const { items } = compare(text, shots());
    assert.equal(kinds(items), 'uncovered:2');
    assert.deepEqual(run(text, shots(), { uncovered: 'add-shot' }).newShots, [{ passages: [{ text: 'A dog barks in the dark.' }, { text: 'It runs away.' }] }]);
    assert.equal(run(text, shots(), { uncovered: 'link' }).links.get(2)?.length, 4);
    assert.deepEqual(openSyncItems(items, new Set(items[0].keys)), []);
    assert.deepEqual(openSyncItems(items, new Set([items[0].keys[0]]))[0].after, [{ text: 'It runs away.' }]);
});

test('a shot without script: linked, an insert, added to the script or archived', () => {
    const list = [...shots().slice(0, 2), shot(4, undefined, 'A black cat crosses the wet boards.'), shot(3, [['A lamp flickers behind her.']])];
    const { items } = compare(OLD, list);
    assert.equal(kinds(items), 'unlinked:4');
    const plan = run(OLD, list, { unlinked: 'add-to-script' });
    assert.equal(plan.sceneText, OLD.replace('\n\nA lamp', '\n\nA black cat crosses the wet boards.\n\nA lamp'));
    assert.deepEqual(compareScene('s1', sceneUnits(plan.sceneText!), list.map((entry) => ({ ...entry, scriptPassages: plan.links.get(entry.shot) ?? entry.scriptPassages }))), []);
    assert.deepEqual(run(OLD, list, { unlinked: 'insert' }).links.get(4), []);
    assert.deepEqual(run(OLD, list, { unlinked: 'archive' }).archive, [4]);
    const never = [shot(1, undefined), shot(2, undefined)];
    assert.deepEqual(outOfSync(compare(OLD, never).items, never), [], 'a scene never linked is not out of sync');
});

test('several script edits at once, and only this scene of the script changes', () => {
    const text = OLD.replace('in the rain', 'in the heavy rain').replace('\n\nA lamp flickers behind her.', '');
    const plan = run(text, shots(), { changed: 'update-script', gone: 'add-to-script' });
    assert.equal(plan.sceneText, OLD);
    assert.equal(plan.edits.length, 2);
    const script = `Title page\n\n${text}\n\nINT. ROOM - DAY\n\nNobody is here.\n`;
    assert.equal(replaceSceneText(script, 1, text, OLD), script.replace(text, OLD));
    assert.equal(replaceSceneText(script, 2, text, OLD), null, 'the scene changed meanwhile');
    const selected = [shot(1, [['walks along the pier in the rain']])];
    assert.ok(!compare(text, selected).items[0].choices.includes('update-script'), 'part of a line does not replace it');
});

test('#48: the analysis only proposes, and only for shots and lines of this scene', () => {
    const units = sceneUnits(OLD); const list = [...shots(), shot(9, undefined, 'Her hand shakes')];
    const items = readSceneAnalysis({ findings: [
        { shot: 1, scriptLines: [1], problem: 'The shot is dry', newDescription: 'Mara walks in heavy rain.', newPrompt: 'Wide shot, rain', newScriptText: 'Mara walks along the pier, dry.' },
        { shot: 9, scriptLines: [2], problem: 'It shows this line' },
        { shot: null, scriptLines: [4], problem: 'Needs its own shot', newDescription: 'The lamp.', newPrompt: 'Close-up, lamp' },
        { shot: 77, problem: 'x', newDescription: 'y' }, { shot: 1, problem: 'nothing proposed' }, { shot: 2, scriptLines: [99, '1', true], problem: 'bad lines' }, null, 'x',
        { shot: 3, scriptLines: [4], problem: 'same text', newScriptText: 'A lamp flickers behind her.' },
    ] }, units, list);
    assert.deepEqual(items.map((item) => [item.shot, item.choices.join()]), [[1, 'keep,update-shot,update-script'], [9, 'keep,link'], [undefined, 'keep,add-shot']]);
    const choose = (choice: SyncChoice) => planSync(OLD, units, list, items, new Map(items.map((item) => [item.key, choice])));
    assert.deepEqual(choose('keep').texts.size, 0);
    assert.deepEqual(choose('update-shot').texts.get(1), { description: 'Mara walks in heavy rain.', prompt: 'Wide shot, rain' });
    assert.equal(choose('update-script').sceneText, OLD.replace('in the rain.', ', dry.').replace('pier ,', 'pier,'));
    assert.deepEqual(choose('link').links.get(9), [{ text: 'She stops at the railing.' }]);
    assert.deepEqual(choose('add-shot').newShots, [{ passages: [{ text: 'A lamp flickers behind her.' }], description: 'The lamp.', prompt: 'Close-up, lamp' }]);
    for (const bad of [null, 'x', {}, { findings: 'x' }]) assert.deepEqual(readSceneAnalysis(bad, units, list), []);
});

test('review #47: the same words by two people are two differences', () => {
    const units = sceneUnits('INT. ROOM - DAY\n\nRain falls on the roof.\n\nMARA\nWait here.\n\nA door slams shut behind them.\n\nLUIS\nWait here.');
    const shots = [{ shot: 1, description: 'd', prompt: 'p', characters: [], scriptPassages: [passageOf(units[0])] }, { shot: 2, description: 'd', prompt: 'p', characters: [], scriptPassages: [passageOf(units[2])] }];
    const keys = compareScene('s', units, shots).filter((item) => item.kind === 'uncovered').flatMap((item) => item.keys);
    assert.equal(keys.length, 2);
    assert.equal(new Set(keys).size, 2);
});

test('review #47: a line said by someone else now is a difference, and only the shot can follow', () => {
    const units = sceneUnits('INT. ROOM - DAY\n\nLUIS\nWait here for me.');
    const [item] = compareScene('s', units, [{ shot: 1, description: 'd', prompt: 'p', characters: [], scriptPassages: [{ text: 'Wait here for me.', speaker: 'MARA' }] }]);
    assert.equal(item.kind, 'changed');
    assert.deepEqual(item.choices, ['keep', 'update-shot']);
    assert.equal(item.after[0].speaker, 'LUIS');
});

test('review #47: a note that quotes the scene is not the scene', () => {
    const scene = 'INT. ROOM - DAY\n\nMara waits.';
    const script = `Note: the text "${scene.replace('\n\n', ' ')}" is old.\n\n  ${scene}\r\n\r\nEXT. SEA - DAY\n\nWaves.`;
    const quoted = `A note that says ${scene}`.replace('INT.', 'see INT.');
    for (const text of [script, `${quoted.split('\n')[0]}\n\n${scene}\n\nEXT. SEA - DAY\n\nWaves.`]) {
        const next = replaceSceneText(text, 1, scene, 'INT. ROOM - DAY\n\nLuis waits.')!;
        assert.ok(next.includes('Luis waits.'));
        assert.equal(next.slice(0, next.indexOf('\n')), text.slice(0, text.indexOf('\n')), 'the note stays');
        assert.ok(next.endsWith('EXT. SEA - DAY\n\nWaves.'));
    }
});

test('review #47: a passage of several sentences changes sentence by sentence', () => {
    const text = 'EXT. PIER - DAY\n\nMara walks along the very old pier. She stops at the railing.';
    const units = sceneUnits(text);
    const shots = [{ shot: 1, description: 'Mara walks along the old pier.', prompt: 'Mara walks along the old pier.', characters: [], scriptPassages: [{ text: 'Mara walks along the old pier. She stops at the railing.' }] }];
    const items = compareScene('s', units, shots);
    assert.deepEqual(items.map((item) => [item.kind, item.before?.text]), [['changed', 'Mara walks along the old pier.']]);
    const script = planSync(text, units, shots, items, new Map([[items[0].key, 'update-script']]));
    assert.equal(script.sceneText, 'EXT. PIER - DAY\n\nMara walks along the old pier. She stops at the railing.');
    const shot = planSync(text, units, shots, items, new Map([[items[0].key, 'update-shot']]));
    assert.deepEqual(shot.links.get(1)?.map((passage) => passage.text), ['Mara walks along the very old pier.', 'She stops at the railing.']);
    assert.deepEqual(shot.texts.get(1), { description: 'Mara walks along the very old pier.', prompt: 'Mara walks along the very old pier.' });
});

test('review #48: a proposal never starts another scene, and one that cannot be done is not counted', () => {
    const text = 'INT. ROOM - DAY\n\nMara waits by the door.';
    const units = sceneUnits(text);
    const shots = [{ shot: 1, description: 'INT. KITCHEN - NIGHT', prompt: '', characters: [] }, { shot: 2, description: 'x', prompt: '', characters: [], scriptPassages: [passageOf(units[0])] }];
    assert.deepEqual(readSceneAnalysis({ findings: [{ shot: 2, scriptLines: [1], problem: 'x', newScriptText: 'INT. BANK - NIGHT' }] }, units, shots), []);
    const item = compareScene('s', units, shots).find((entry) => entry.kind === 'unlinked')!;
    const plan = planSync(text, units, shots, [item], new Map([[item.key, 'add-to-script']]));
    assert.equal(plan.sceneText, null);
    assert.deepEqual([...plan.skipped], [item.key]);
});

test('review #47: what goes back under a heading without a blank line stays apart', () => {
    const text = 'EXT. PIER - NIGHT\nA lamp flickers.';
    const units = sceneUnits(text);
    const shots = [{ shot: 1, description: 'x', prompt: '', characters: [], scriptPassages: [{ text: 'Hello there, stranger.', speaker: 'MARA' }] }];
    const item = compareScene('s', units, shots).find((entry) => entry.kind === 'gone')!;
    const plan = planSync(text, units, shots, [item], new Map([[item.key, 'add-to-script']]));
    assert.deepEqual(sceneUnits(plan.sceneText!).map((unit) => [unit.speaker, unit.text]), [['MARA', 'Hello there, stranger.'], [undefined, 'A lamp flickers.']]);
});

test('review #47: two proposals for a shot add up, and Windows line ends work without headings', () => {
    const text = 'Mara waits.\n\nLuis runs.';
    const units = sceneUnits(text);
    const shots = [{ shot: 1, description: 'x', prompt: 'y', characters: [], scriptPassages: [passageOf(units[0])] }];
    const items = readSceneAnalysis({ findings: [{ shot: 1, problem: 'a', newDescription: 'one', newPrompt: 'p' }, { shot: 1, problem: 'b', newDescription: 'two' }] }, units, shots);
    assert.deepEqual(planSync(text, units, shots, items, new Map(items.map((item) => [item.key, 'update-shot']))).texts.get(1), { description: 'two', prompt: 'p' });
    assert.equal(replaceSceneText(text.replaceAll('\n', '\r\n'), 1, text, 'New.'), 'New.');
});

test('review #48: a script line accepted from the analysis leaves its shot in sync', () => {
    const text = 'Mara waits. Luis runs.';
    const units = sceneUnits(text);
    const shots = [{ shot: 1, description: 'x', prompt: 'y', characters: [], scriptPassages: units.map(passageOf) }];
    const items = readSceneAnalysis({ findings: [{ shot: 1, scriptLines: [1], problem: 'a', newScriptText: 'Mara sleeps.' }] }, units, shots);
    const plan = planSync(text, units, shots, items, new Map([[items[0].key, 'update-script']]));
    assert.equal(plan.sceneText, 'Mara sleeps. Luis runs.');
    assert.deepEqual(compareScene('s', sceneUnits(plan.sceneText!), [{ ...shots[0], scriptPassages: plan.links.get(1)! }]), []);
});
