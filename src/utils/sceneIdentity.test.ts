import test from 'node:test';
import assert from 'node:assert/strict';
import type { ScriptSceneRecord } from '../types.ts';
import { buildSceneWallFromProjectContext } from '../data/sceneWallTypes.ts';
import { numberShotList, placeBatchShots, splitScriptIntoScenes } from './directorScenes.ts';
import { applySceneRepair, assignSceneIds, followScenes, keepSceneLinks, placeInCurrentScenes, planSceneRepair, readSceneRecords, reconcileScenes, recordsMatchScript, scenesWithRepeatedLabels, stampScenes, syncScenesWithScript, withoutSceneLink } from './sceneIdentity.ts';

const PIER = 'EXT. PIER - NIGHT\n\nMara walks along the pier in the rain and stops at the railing.';
const TOWER = 'INT. LIGHTHOUSE - NIGHT\n\nTheodore climbs the spiral stairs with a lantern and opens the hatch.';
const KITCHEN = 'INT. KITCHEN - DAWN\n\nMara warms her hands on a cup. An old photograph lies on the table.';
const MARKET = 'EXT. MARKET - DAY\n\nFishermen shout prices while gulls circle above the stalls.';
const script = (...scenes: string[]) => scenes.join('\n\n');

let counter = 0;
const makeId = () => `s${++counter}`;
const run = (records: ScriptSceneRecord[], text: string, used?: Set<string>) => reconcileScenes(records, splitScriptIntoScenes(text), makeId, used);
const start = () => { counter = 0; return run([], script(PIER, TOWER, KITCHEN)); };
const order = (records: ScriptSceneRecord[]) => records.filter((r) => r.number !== null).map((r) => r.id).join(' ');
type S = { shot: number; sceneNumber?: number; sceneShotNumber?: number; shotLabel?: string; sceneSlugline?: string; sceneId?: string };
const shots = (): S[] => [
    { shot: 1, sceneNumber: 1, sceneShotNumber: 1, shotLabel: '1.1', sceneId: 's1', sceneSlugline: 'EXT. PIER - NIGHT' },
    { shot: 2, sceneNumber: 2, sceneShotNumber: 1, shotLabel: '2.1', sceneId: 's2', sceneSlugline: 'INT. LIGHTHOUSE - NIGHT' },
    { shot: 3, sceneNumber: 3, sceneShotNumber: 1, shotLabel: '3.1', sceneId: 's3', sceneSlugline: 'INT. KITCHEN - DAWN' },
];
const labels = (list: S[]) => list.map((s) => `${s.shot}:${s.shotLabel ?? '-'}`).join(' ');

test('inserting, moving and removing a scene keeps the identity of the others, and shots follow', () => {
    const records = start();
    assert.equal(order(records), 's1 s2 s3');
    const inserted = run(records, script(PIER, MARKET, TOWER, KITCHEN));
    assert.equal(order(inserted), 's1 s4 s2 s3');
    assert.equal(labels(followScenes(shots(), inserted)), '1:1.1 2:3.1 3:4.1', 'the later scenes keep their shots');
    assert.equal(order(run(records, script(KITCHEN, PIER, TOWER))), 's3 s1 s2');
    const removed = run(records, script(PIER, KITCHEN), new Set(['s2']));
    const followed = followScenes(shots(), removed);
    assert.equal(labels([...followed].sort((a, b) => a.shot - b.shot)), '1:1.1 2:- 3:2.1');
    assert.equal(followed.find((s) => s.shot === 2)?.sceneNumber, undefined, 'the shot stays, without a scene');
    const back = run(removed, script(PIER, TOWER, KITCHEN));
    assert.equal(labels([...followScenes(followed, back)].sort((a, b) => a.shot - b.shot)), '1:1.1 2:2.1 3:3.1', 'and returns with it');
});

test('an edited text or heading is still the same scene', () => {
    const records = start();
    assert.equal(order(run(records, script(PIER, TOWER.replace('with a lantern', 'slowly, holding a lantern'), KITCHEN))), 's1 s2 s3');
    assert.equal(order(run(records, script(PIER, TOWER.replace('NIGHT', 'DAY'), KITCHEN))), 's1 s2 s3');
    const renamed = followScenes(shots(), run(records, script(PIER, TOWER.replace('LIGHTHOUSE', 'TOWER'), KITCHEN)));
    assert.equal(renamed[1].sceneSlugline, 'INT. TOWER - NIGHT');
    assert.equal(order(run(records, script(PIER, 'INT. LIGHTHOUSE - NIGHT\n\nEverything here is new prose.', KITCHEN))), 's1 s2 s3', 'rewritten in place');
    assert.equal(order(run(records, script(PIER, MARKET, KITCHEN))), 's1 s4 s3', 'another scene in its place is not the same');
});

test('typing a new heading letter by letter makes one scene', () => {
    let records = start();
    for (const typed of ['INT. H', 'INT. HA', 'INT. HALL', 'INT. HALL - DAY', 'INT. HALL - DAY\n\nThe bell rings.']) records = run(records, script(PIER, typed, TOWER, KITCHEN));
    assert.equal(order(records), 's1 s4 s2 s3');
    assert.equal(records.length, 4);
});

test('a deleted heading: its shots go with the text, and come back with the heading', () => {
    const records = start();
    const joined = run(records, script(PIER, TOWER.split('\n').slice(2).join('\n'), KITCHEN), new Set(['s2']));
    assert.equal(joined.find((r) => r.id === 's2')?.mergedInto, 's1');
    const moved = followScenes(shots(), joined);
    assert.equal(labels(moved), '1:1.1 2:1.2 3:2.1');
    assert.equal(labels(followScenes(moved, run(joined, script(PIER, TOWER, KITCHEN)))), '1:1.1 2:2.1 3:3.1');
});

test('an empty script changes nothing; the same script returns the same records', () => {
    const records = start();
    assert.equal(run(records, ''), records);
    assert.equal(run(records, script(PIER, TOWER, KITCHEN)), records);
    const list = shots();
    assert.equal(followScenes(list, records), list);
});

test('two scenes with the same text keep their own identity', () => {
    counter = 0;
    const twice = run([], script(PIER, TOWER, PIER));
    assert.equal(order(twice), 's1 s2 s3');
    assert.equal(order(run(twice, script(PIER, TOWER, PIER, KITCHEN))), 's1 s2 s3 s4');
});

test('old shots are linked by number only when their slugline agrees', () => {
    const records = start();
    const old: S[] = [
        { shot: 1, sceneNumber: 2, sceneSlugline: 'Int. Lighthouse - Night' },
        { shot: 2, sceneNumber: 2, sceneSlugline: 'EXT. MARKET - DAY' },
        { shot: 3, sceneNumber: 3 },
        { shot: 4 },
    ];
    assert.deepEqual(followScenes(old, records).map((s) => s.sceneId), ['s2', undefined, undefined, undefined]);
    assert.equal(followScenes(old, records, (s) => s.shot === 3)[2].sceneId, 's3');
});

test('writes by scene number get the scene id: new, moved and unassigned shots', () => {
    const records = start();
    const before = shots();
    const after: S[] = [before[0], { ...before[1], sceneNumber: 3 }, { ...before[2], sceneNumber: undefined }, { shot: 4, sceneNumber: 1 }];
    const next = assignSceneIds(before, after, records);
    assert.deepEqual(next.map((s) => s.sceneId), ['s1', 's3', undefined, 's1']);
    assert.equal(next[1].sceneSlugline, 'INT. KITCHEN - DAWN');
    assert.equal(assignSceneIds(before, before, records), before);
});

test('an old undo state with old numbers follows the ids', () => {
    const inserted = run(start(), script(MARKET, PIER, TOWER, KITCHEN));
    assert.equal(labels(followScenes(shots(), inserted)), '1:2.1 2:3.1 3:4.1');
});

test('repair proposes the scene each old shot fits, and changes nothing by itself', () => {
    const scenes = splitScriptIntoScenes(script(PIER, TOWER, KITCHEN, MARKET));
    const base = { prompt: '', characters: [] as string[], environment: null };
    const old = [
        { ...base, shot: 1, description: 'Mara walks along the pier in the rain', sceneNumber: 1 },
        { ...base, shot: 2, description: 'Mara stops at the railing', sceneNumber: 2 },
        { ...base, shot: 3, description: 'Theodore climbs the stairs with a lantern' },
        { ...base, shot: 4, description: 'Gulls circle above the stalls', sceneNumber: 3 },
        { ...base, shot: 5, description: 'Abstract title card' },
        { ...base, shot: 6, description: 'A photograph on the table', sceneNumber: 1, sceneId: 's1' },
    ];
    const plan = planSceneRepair(old, scenes);
    assert.deepEqual(plan.map((item) => [item.shot, item.current, item.proposed, item.confident]), [[2, 2, 1, true], [3, null, 2, true], [4, 3, 4, true]]);
    assert.ok(plan[1].words.includes('lantern'));
});

test('accepting the repair moves the shots, labels are unique and everything is linked', () => {
    const records = run([], script(PIER, TOWER, KITCHEN));
    const ids = records.map((r) => r.id);
    const old: S[] = [
        { shot: 1, sceneNumber: 1, sceneShotNumber: 1, shotLabel: '1.1' },
        { shot: 2, sceneNumber: 2, sceneShotNumber: 1, shotLabel: '2.1' },
        { shot: 3, sceneNumber: 2, sceneShotNumber: 1, shotLabel: '2.1' },
        { shot: 5 },
    ];
    assert.deepEqual(scenesWithRepeatedLabels(old), [2]);
    const next = applySceneRepair(old, new Map([[2, 1], [5, 3]]), records);
    assert.equal(labels(next), '1:1.1 2:1.2 3:2.1 5:3.1');
    assert.deepEqual(next.map((s) => s.sceneId), [ids[0], ids[0], ids[1], ids[2]]);
    assert.deepEqual(scenesWithRepeatedLabels(next), []);
});

test('opening an old project links the shots that fit their scene and leaves the doubtful ones for the user', () => {
    const blocks = splitScriptIntoScenes(script(PIER, TOWER, KITCHEN));
    const base = { prompt: '', characters: [] as string[], environment: null };
    const old = [
        { ...base, shot: 1, sceneNumber: 1, description: 'Mara walks along the pier' },
        { ...base, shot: 2, sceneNumber: 3, description: 'Theodore climbs the spiral stairs with a lantern' },
    ];
    const { records, follow } = syncScenesWithScript([], blocks, old, makeId);
    const linked = follow(old);
    assert.deepEqual(linked.map((s) => [s.sceneNumber, Boolean((s as S).sceneId)]), [[1, true], [3, false]]);
    const again = syncScenesWithScript(records, blocks, linked, makeId);
    assert.equal(again.records, records);
    assert.equal(again.follow(linked), linked, 'settles: no endless updates');
});

test('scene records from a file are checked', () => {
    assert.equal(readSceneRecords('x'), undefined);
    assert.deepEqual(readSceneRecords([null, { id: 1 }, { id: 'a', number: 1, slugline: 'A', text: 'A' }, { id: 'a', number: 2, slugline: 'B', text: 'B' }, { id: 'c', number: 1, slugline: 'C', text: 'C', mergedInto: 5 }]), [
        { id: 'a', number: 1, slugline: 'A', text: 'A' }, { id: 'c', number: null, slugline: 'C', text: 'C' },
    ]);
});

test('the Scene Wall puts each shot on the card of its scene, and none on a guess', () => {
    const shot = (n: number, sceneNumber?: number) => ({ shot: n, sceneNumber, prompt: '', description: `d${n}`, characters: [], environment: null });
    const text = script(PIER, TOWER, KITCHEN);
    const wall = buildSceneWallFromProjectContext({ scriptText: text, shotPrompts: [shot(1, 3), shot(2), shot(3, 1), shot(4, 3), shot(5)] });
    assert.deepEqual(wall.scenes.map((scene) => scene.linkedShotNumbers), [[3], [], [1, 4]]);
    assert.equal(wall.scenes.length, 3, 'more shots than scenes do not make scenes up');
});

test('Scene Wall cards follow their scene; one removed from the script is parked and returns', () => {
    const records = start();
    const build = (recs: ScriptSceneRecord[], text: string, existing: ReturnType<typeof buildSceneWallFromProjectContext> | null) => buildSceneWallFromProjectContext({ scriptText: text, sceneRecords: recs, existing });
    const first = build(records, script(PIER, TOWER, KITCHEN), null);
    first.scenes[1].notes = 'storm light';
    const id = first.scenes[1].id;
    const inserted = run(records, script(PIER, MARKET, TOWER, KITCHEN));
    const second = build(inserted, script(PIER, MARKET, TOWER, KITCHEN), first);
    assert.equal(second.scenes.find((s) => s.id === id)?.sceneNumber, 3);
    assert.equal(second.scenes[1].notes, undefined);
    const removed = run(inserted, script(PIER, KITCHEN));
    const third = build(removed, script(PIER, KITCHEN), second);
    const parked = third.scenes.find((s) => s.id === id);
    assert.deepEqual([parked?.parked, parked?.notes, third.scenes.filter((s) => !s.parked).length], [true, 'storm light', 2]);
    const back = build(run(removed, script(PIER, TOWER, KITCHEN)), script(PIER, TOWER, KITCHEN), third);
    assert.deepEqual([back.scenes.find((s) => s.id === id)?.parked, back.scenes.find((s) => s.id === id)?.sceneNumber], [false, 2]);
});

test('generated shots get a scene of their batch, then positions and labels', () => {
    const batch = splitScriptIntoScenes(script(PIER, TOWER, KITCHEN)).slice(1);
    const placed = placeBatchShots([{ shot: 1, sceneNumber: 2 }, { shot: 2, sceneNumber: 99 }, { shot: 1, sceneNumber: 3 }, null as never], batch);
    assert.deepEqual(placed.map((s) => s.sceneNumber), [2, 2, 3]);
    assert.deepEqual(numberShotList([...placed, { shot: 9, sceneNumber: 2, sceneSlugline: '' }]).map((s) => [s.shot, (s as S).shotLabel]), [[1, '2.1'], [2, '2.2'], [3, '2.3'], [4, '3.1']]);
});

test('shots generated while the script changed go where their scene is now; those of a deleted scene are left out', () => {
    const records = start();
    const made = stampScenes([1, 2, 3].map((n) => ({ shot: n, sceneNumber: n, sceneShotNumber: 1, shotLabel: `${n}.1` })), records);
    const now = run(records, script(MARKET, PIER, KITCHEN));
    const { shots, dropped } = placeInCurrentScenes(made, now);
    assert.equal(dropped, 1);
    assert.deepEqual(shots.map((s) => [s.shot, s.sceneNumber, s.shotLabel]), [[1, 2, '2.1'], [3, 3, '3.1']]);
});

test('linking shots to this script sends nothing to collaborators, and their edits keep the local link', () => {
    const records = start();
    const received = [{ shot: 1, sceneNumber: 2, sceneShotNumber: 1, shotLabel: '2.1' }, { shot: 2, sceneNumber: 1, sceneShotNumber: 1, shotLabel: '1.1' }];
    const linked = followScenes(received, records, () => true);
    assert.ok(linked.every((s) => (s as S).sceneId));
    const key = (list: Array<{ shot: number }>) => JSON.stringify([...list].sort((a, b) => a.shot - b.shot));
    assert.equal(key(linked.map(withoutSceneLink)), key(received), 'the same document: no answer is sent back');
    const again = keepSceneLinks(linked, [{ ...received[0] }, { ...received[1], sceneNumber: 3 }]);
    assert.equal((again[0] as S).sceneId, records[1].id);
    assert.equal((again[1] as S).sceneId, undefined, 'moved by the collaborator');
});

test('a repaired shot goes to its place in the scene, not to the end', () => {
    const records = start();
    const old = [{ shot: 3, sceneNumber: 1, sceneShotNumber: 2, shotLabel: '1.2' }, { shot: 4, sceneNumber: 2, sceneShotNumber: 2, shotLabel: '2.2' }, { shot: 5, sceneNumber: 1, sceneShotNumber: 3, shotLabel: '1.3' }];
    const fixed = applySceneRepair(old, new Map([[3, 2], [5, 2]]), records);
    assert.equal(labels(fixed), '3:2.1 4:2.2 5:2.3');
});

test('review #44: an unknown scene id, repeated headings and shared paragraphs do not move shots', () => {
    const records = start();
    const made = [{ shot: 1, sceneNumber: 2, sceneId: 'forgotten' }, { shot: 2, sceneNumber: 1, sceneId: records[0].id }];
    assert.deepEqual([placeInCurrentScenes(made, records).dropped, placeInCurrentScenes(made, records).shots.map((s) => s.shot)], [1, [2]], 'not given to the scene that has its number now');

    const twice = splitScriptIntoScenes('INT. KITCHEN - DAY\n\nMara peels oranges by the window.\n\nINT. KITCHEN - DAY\n\nTheodore repairs the broken radio with a knife.');
    const old = [{ shot: 1, sceneNumber: 1, sceneSlugline: 'INT. KITCHEN - DAY', description: 'Theodore repairs the broken radio', prompt: '', characters: [], environment: null }];
    const linked = syncScenesWithScript([], twice, old, makeId).follow(old);
    assert.equal((linked[0] as S).sceneId, undefined, 'the heading does not say which one');
    assert.equal(planSceneRepair(linked, twice)[0].proposed, 2);

    const shared = 'Rain beats on the windows and nobody speaks.';
    const pair = run([], `INT. ATTIC - DAY\n\n${shared}\n\nEXT. GARDEN - DAY\n\n${shared} A dog barks.`);
    const without = run(pair, `EXT. GARDEN - DAY\n\n${shared} A dog barks.`);
    const attic = without.find((r) => r.id === pair[0].id);
    assert.deepEqual([attic?.number ?? null, attic?.mergedInto], [null, undefined], 'deleted, not merged');
});

test('review #44: shot cards of a parked scene keep their notes', () => {
    const records = start();
    const shotPrompts = [{ shot: 1, sceneNumber: 2, prompt: 'p', description: 'd', characters: [], environment: null }];
    const wall = buildSceneWallFromProjectContext({ scriptText: script(PIER, TOWER, KITCHEN), sceneRecords: records, shotPrompts });
    wall.scenes[1].shotCards![0].notes = 'my note';
    const next = buildSceneWallFromProjectContext({ scriptText: script(PIER, KITCHEN), sceneRecords: run(records, script(PIER, KITCHEN)), shotPrompts: [{ ...shotPrompts[0], sceneNumber: undefined }], existing: wall });
    assert.equal(next.scenes.find((s) => s.id === wall.scenes[1].id)?.shotCards?.[0]?.notes, 'my note');
});

test('review #44: after a translation the shots can go back by the place of their scene', () => {
    const records = start();
    const linked = followScenes([{ shot: 1, sceneNumber: 1, sceneShotNumber: 1, description: 'Mara walks along the pier', prompt: '', characters: [], environment: null }, { shot: 2, sceneNumber: 2, sceneShotNumber: 1, description: 'Theodore climbs the stairs', prompt: '', characters: [], environment: null }], records, () => true);
    const text = 'INT. MUELLE - NOCHE\n\nElla camina bajo la lluvia.\n\nINT. FARO - NOCHE\n\nUn anciano sube despacio.\n\nINT. COCINA - ALBA\n\nNadie habla.';
    const now = run(records, text, new Set(linked.map((s) => (s as S).sceneId!)));
    const lost = followScenes(linked, now);
    assert.ok(lost.every((s) => s.sceneNumber === undefined));
    const plan = planSceneRepair(lost, splitScriptIntoScenes(text), now);
    assert.deepEqual(plan.map((item) => [item.shot, item.proposed, item.confident]), [[1, 1, false], [2, 2, false]]);
    const fixed = applySceneRepair(lost, new Map(plan.map((item) => [item.shot, item.proposed])), now);
    assert.deepEqual(fixed.map((s) => [s.shotLabel, (s as S).sceneId]), [['1.1', now[0].id], ['2.1', now[1].id]]);
});

test('QA #44: a translation that keeps the names still offers the old places', () => {
    const records = start();
    const linked = followScenes([
        { shot: 1, sceneNumber: 1, sceneShotNumber: 1, description: 'Mara walks along the pier', prompt: '', characters: ['MARA'], environment: null },
        { shot: 2, sceneNumber: 2, sceneShotNumber: 1, description: 'Theodore climbs the stairs', prompt: '', characters: ['THEODORE'], environment: null },
        { shot: 3, sceneNumber: 3, sceneShotNumber: 1, description: 'Mara holds a cup', prompt: '', characters: ['MARA'], environment: null },
    ], records, () => true);
    const text = 'EXT. MUELLE - NOCHE\n\nMARA camina bajo la lluvia.\n\nINT. FARO - NOCHE\n\nTHEODORE sube despacio.\n\nINT. COCINA - ALBA\n\nMARA sostiene una taza.';
    const now = run(records, text, new Set(linked.map((s) => (s as S).sceneId!)));
    const plan = planSceneRepair(followScenes(linked, now), splitScriptIntoScenes(text), now);
    assert.deepEqual(plan.map((item) => [item.shot, item.proposed]), [[1, 1], [2, 2], [3, 3]]);
});

test('QA #44: deleting only a heading puts its shots after the others; a deleted scene is not offered to another', () => {
    const records = start();
    const base = { prompt: '', characters: ['Theodore'], environment: null };
    const list = [
        { ...base, shot: 1, sceneNumber: 1, sceneShotNumber: 1, shotLabel: '1.1', description: 'a', sceneId: records[0].id },
        { ...base, shot: 2, sceneNumber: 1, sceneShotNumber: 2, shotLabel: '1.2', description: 'b', sceneId: records[0].id },
        { ...base, shot: 3, sceneNumber: 2, sceneShotNumber: 1, shotLabel: '2.1', description: 'Theodore climbs the spiral stairs with a lantern', sceneId: records[1].id },
    ];
    const used = new Set(list.map((s) => s.sceneId));
    const joined = followScenes(list, run(records, script(PIER, TOWER.split('\n').slice(1).join('\n').trim(), KITCHEN), used));
    assert.equal(labels(joined), '1:1.1 2:1.2 3:1.3');
    const without = run(records, script(PIER, KITCHEN), used);
    assert.deepEqual(planSceneRepair(followScenes(list, without), splitScriptIntoScenes(script(PIER, KITCHEN)), without), []);
});

test('review #44: equal scenes, a script without headings, edits after a merge and unknown ids', () => {
    const twin = 'INT. HALL - DAY\n\nThe clock ticks on the empty wall.';
    const pair = run([], script(twin, PIER, twin));
    const edited = run(pair, script(`${twin} A door opens.`, PIER, twin));
    assert.deepEqual(edited.filter((r) => r.number !== null).map((r) => r.id), pair.map((r) => r.id), 'the edited one does not take the id of its twin');

    const plain = run([], 'Mara walks along the pier in the rain and stops at the railing.');
    assert.equal(run(plain, PIER)[0].id, plain[0].id, 'adding the first heading keeps the scene');

    const records = start();
    const used = new Set(records.map((r) => r.id));
    const towerText = TOWER.split('\n').slice(2).join('\n');
    const merged = run(records, script(PIER, towerText, KITCHEN), used);
    const later = run(merged, script(PIER, towerText.replace('spiral', 'narrow'), KITCHEN), used);
    assert.equal(later.find((r) => r.id === records[1].id)?.mergedInto, records[0].id);

    const other = run(records, script(PIER, 'EXT. FOREST - DAY\n\nBirds sing.', KITCHEN), used);
    assert.notEqual(other[1].id, records[1].id);

    const stray = [{ shot: 1, sceneNumber: 1, sceneId: 'from-elsewhere', description: 'Theodore climbs the spiral stairs with a lantern', prompt: '', characters: [], environment: null }];
    const synced = syncScenesWithScript(records, splitScriptIntoScenes(script(PIER, TOWER, KITCHEN)), stray, makeId);
    assert.equal(synced.follow(stray), stray, 'not linked by its number');
    assert.equal(planSceneRepair(stray, splitScriptIntoScenes(script(PIER, TOWER, KITCHEN)), records)[0].proposed, 2);

    assert.equal(recordsMatchScript(records, splitScriptIntoScenes(script(PIER, TOWER, KITCHEN))), true);
    assert.equal(recordsMatchScript(records, splitScriptIntoScenes(script(PIER, MARKET, TOWER, KITCHEN))), false);
});

test('review #44: shots an agent writes together with a new scene do not join the scene that had its number', () => {
    const records = start();
    const made = [{ shot: 9, sceneNumber: 1, sceneSlugline: 'EXT. MARKET - DAY', description: 'Fishermen shout prices', prompt: '', characters: [], environment: null }];
    const written = assignSceneIds([], made, records);
    assert.equal((written[0] as S).sceneId, undefined);
    const text = script(MARKET, PIER, TOWER, KITCHEN);
    const { records: now, follow } = syncScenesWithScript(records, splitScriptIntoScenes(text), written, makeId);
    assert.deepEqual(follow(written).map((s) => [s.sceneNumber, (s as S).sceneId]), [[1, now[0].id]]);
});

test('what another version wrote in a scene follows it when the script changes, also when it is removed (#95)', () => {
    const records = start().map((record) => ({ ...record, mood: `of ${record.id}` }));
    const moods = (list: ScriptSceneRecord[]) => list.map((record) => (record as { mood?: string }).mood).sort();
    assert.deepEqual(moods(run(records, script(PIER, KITCHEN))), ['of s1', 'of s2', 'of s3']);
});
