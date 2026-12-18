import { test } from 'node:test';
import assert from 'node:assert/strict';

import { pendingTasksWarning, deleteShots, referenceMediaUrls, archiveOriginLabel, archiveShotMedia, libraryPlacement, readArchiveOrigin, shotMediaUrls, shotReplacementQuestion, shotsGone, shotDeletionItem, shotDeletionQuestion, encodeInsertPosition, insertPositionGroups, insertShotAfter, insertShotAt, mergeShots, parseInsertPosition, moveShotToScene, moveShotWithinScene, planShotMerge, guardShotNumbers, reissueRetiredShotNumbers, relabelScenes, scenePosition, uniqueShotNumbers } from './shotEditing.ts';

type S = { shot: number; sceneNumber?: number; sceneShotNumber?: number; shotLabel?: string; multiFrameShotNumbers?: Array<number | null>; tag?: string };

/** Scene 1: shots 1,2,3; scene 2: shots 4,5; one shot without a scene (6). Shot 4 has a frame. */
const base = (): S[] => [
    { shot: 1, sceneNumber: 1, sceneShotNumber: 1, shotLabel: '1.1' },
    { shot: 2, sceneNumber: 1, sceneShotNumber: 2, shotLabel: '1.2' },
    { shot: 3, sceneNumber: 1, sceneShotNumber: 3, shotLabel: '1.3', multiFrameShotNumbers: [2, null, 4] },
    { shot: 4, sceneNumber: 2, sceneShotNumber: 1, shotLabel: '2.1', tag: 'has-frame' },
    { shot: 5, sceneNumber: 2, sceneShotNumber: 2, shotLabel: '2.2' },
    { shot: 6 },
];

const view = (shots: S[]) => shots.map((s) => `${s.shot}:${s.shotLabel ?? '-'}`).join(' ');

test('delete keeps every internal number and relabels only the scene it touched', () => {
    const next = deleteShots(base(), [2]);
    assert.equal(view(next), '1:1.1 3:1.2 4:2.1 5:2.2 6:-');
    assert.deepEqual(next.find((s) => s.shot === 3)?.multiFrameShotNumbers, [null, null, 4], 'Kling slot pointing at the deleted shot is emptied');
    assert.equal(next.find((s) => s.shot === 4)?.tag, 'has-frame', 'other shots keep their data');
});

test('delete of an unknown shot changes nothing', () => {
    const shots = base();
    assert.equal(deleteShots(shots, [99]), shots);
});

test('move to another scene goes to its end and relabels both scenes', () => {
    const next = moveShotToScene(base(), 1, 2);
    assert.equal(view(next), '2:1.1 3:1.2 4:2.1 5:2.2 1:2.3 6:-');
    assert.equal(next.find((s) => s.shot === 1)?.sceneNumber, 2);
});

test('move a shot without a scene into one, and out again', () => {
    const into = moveShotToScene(base(), 6, 1);
    assert.equal(view(into), '1:1.1 2:1.2 3:1.3 6:1.4 4:2.1 5:2.2');
    const out = moveShotToScene(into, 2, null);
    assert.equal(view(out), '1:1.1 3:1.2 6:1.3 4:2.1 5:2.2 2:-');
});

test('move to a scene with legacy positions (no sceneShotNumber) still lands last', () => {
    const shots: S[] = [{ shot: 10, sceneNumber: 3 }, { shot: 11, sceneNumber: 3 }, { shot: 1, sceneNumber: 1, sceneShotNumber: 1 }];
    assert.equal(view(moveShotToScene(shots, 1, 3)), '10:3.1 11:3.2 1:3.3');
});

test('move earlier / later swaps with the neighbour in the scene, not across scenes', () => {
    assert.equal(view(moveShotWithinScene(base(), 3, -1)), '1:1.1 3:1.2 2:1.3 4:2.1 5:2.2 6:-');
    assert.equal(view(moveShotWithinScene(base(), 1, 1)), '2:1.1 1:1.2 3:1.3 4:2.1 5:2.2 6:-');
    const shots = base();
    assert.equal(moveShotWithinScene(shots, 3, 1), shots, 'last of its scene: no move into scene 2');
    assert.equal(moveShotWithinScene(shots, 6, -1), shots, 'no scene: nothing to reorder');
});

test('scenePosition tells the menu what is possible', () => {
    assert.deepEqual(scenePosition(base(), 1), { index: 0, count: 3 });
    assert.deepEqual(scenePosition(base(), 5), { index: 1, count: 2 });
    assert.equal(scenePosition(base(), 6), null);
});

test('insert after a shot: new number at the end, same scene, nobody renumbered', () => {
    const { shots, shotNumber } = insertShotAfter(base(), { shot: 0, tag: 'new' }, 1);
    assert.equal(shotNumber, 7);
    assert.equal(view(shots), '1:1.1 7:1.2 2:1.3 3:1.4 4:2.1 5:2.2 6:-');
    assert.deepEqual(shots.map((s) => s.shot).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7]);
});

test('insert after the last shot of a scene and after a shot without a scene', () => {
    assert.equal(view(insertShotAfter(base(), { shot: 0 }, 5).shots), '1:1.1 2:1.2 3:1.3 4:2.1 5:2.2 7:2.3 6:-');
    assert.equal(view(insertShotAfter(base(), { shot: 0 }, 6).shots), '1:1.1 2:1.2 3:1.3 4:2.1 5:2.2 6:- 7:-');
});

test('relabel fixes gaps and duplicates left by older projects', () => {
    const shots: S[] = [{ shot: 1, sceneNumber: 1, sceneShotNumber: 4 }, { shot: 2, sceneNumber: 1, sceneShotNumber: 4 }, { shot: 3, sceneNumber: 1, sceneShotNumber: 9 }];
    assert.equal(view(relabelScenes(shots, [1])), '1:1.1 2:1.2 3:1.3');
});

// --- merge ---------------------------------------------------------------

type Full = S & { description: string; prompt: string; characters: string[]; environment: string | null; products?: string[]; imageUrl?: string; imageVersions?: string[]; selectedVersionIndex?: number; videoUrl?: string; videoVersions?: string[]; selectedVideoIndex?: number; contextReferences?: Array<{ id: string; name: string; purpose: string }>; analysisNotes?: string[] };
const full = (shot: number, scene: number | undefined, pos: number | undefined, extra: Partial<Full> = {}): Full => ({
    shot, sceneNumber: scene, sceneShotNumber: pos, shotLabel: scene ? `${scene}.${pos}` : undefined,
    description: `desc ${shot}`, prompt: `prompt ${shot}`, characters: [], environment: null, ...extra,
});
const film = (): Full[] => [
    full(1, 1, 1, { characters: ['Ana'], imageUrl: 'f1b', imageVersions: ['f1a', 'f1b'], selectedVersionIndex: 1 }),
    full(2, 1, 2, { characters: ['Ana', 'Leo'], environment: 'Harbour', imageUrl: 'f2', videoUrl: 'v2', videoVersions: ['v2'], contextReferences: [{ id: 'r1', name: 'Rain', purpose: 'mood' }] }),
    full(3, 1, 3, { multiFrameShotNumbers: [2, 4] }),
    full(4, 2, 1, { imageUrl: 'f4', videoUrl: 'v4b', videoVersions: ['v4a', 'v4b'], selectedVideoIndex: 1, contextReferences: [{ id: 'r1', name: 'Rain', purpose: 'mood' }] }),
    full(5, 2, 2),
];

test('planShotMerge: the first in screen order survives, whatever the click order', () => {
    assert.deepEqual(planShotMerge(film(), [4, 2]), { keep: 2, remove: [4], scenes: [1, 2] });
    assert.equal(planShotMerge(film(), [2]), null, 'one shot is not a merge');
});

test('merge in one scene: text joined, cast unioned, every frame and take kept, others not renumbered', () => {
    const next = mergeShots(film(), [1, 2]);
    assert.equal(view(next), '1:1.1 3:1.2 4:2.1 5:2.2');
    const merged = next.find((s) => s.shot === 1)!;
    assert.equal(merged.description, 'desc 1\n\ndesc 2');
    assert.equal(merged.prompt, 'prompt 1\n\nprompt 2');
    assert.deepEqual(merged.characters, ['Ana', 'Leo']);
    assert.equal(merged.environment, 'Harbour');
    assert.deepEqual(merged.imageVersions, ['f1a', 'f1b', 'f2']);
    assert.equal(merged.imageUrl, 'f1b', 'the surviving shot keeps its selected frame');
    assert.equal(merged.selectedVersionIndex, 1);
    assert.deepEqual(merged.videoVersions, ['v2']);
    assert.equal(merged.videoUrl, 'v2', 'it had no take: the first available becomes current');
    assert.match(merged.analysisNotes!.at(-1)!, /Merged from shots 1\.1, 1\.2/);
    assert.deepEqual(next.find((s) => s.shot === 3)?.multiFrameShotNumbers, [1, 4], 'Kling slot follows the merged shot');
});

test('merge across scenes: default stays in the first shot\'s scene', () => {
    const next = mergeShots(film(), [2, 4]);
    assert.equal(view(next), '1:1.1 2:1.2 3:1.3 5:2.1');
    const merged = next.find((s) => s.shot === 2)!;
    assert.deepEqual(merged.videoVersions, ['v2', 'v4a', 'v4b']);
    assert.equal(merged.videoUrl, 'v2');
    assert.deepEqual(merged.contextReferences?.map((r) => r.id), ['r1'], 'references deduplicated');
});

test('merge across scenes into the other scene: the merged shot goes last there', () => {
    const next = mergeShots(film(), [2, 4], 2);
    assert.equal(view(next), '1:1.1 3:1.2 5:2.1 2:2.2');
    assert.equal(next.find((s) => s.shot === 2)?.sceneNumber, 2);
});

test('merge of three, one without a scene, kept in no scene', () => {
    const shots = [...film(), full(9, undefined, undefined, { description: 'loose' })];
    const next = mergeShots(shots, [9, 5, 1], null);
    assert.equal(view(next), '2:1.1 3:1.2 4:2.1 1:-');
    assert.equal(next.find((s) => s.shot === 1)?.description, 'desc 1\n\ndesc 5\n\nloose');
});

// --- shot numbers are never reused -----------------------------------------

const nums = (shots: Array<{ shot: number }>) => shots.map((s) => s.shot).join(',');

test('a new shot that would reuse a deleted number gets a fresh one', () => {
    // 1..5 existed (highest 5); 5 was deleted, so a producer computing "max + 1" says 5 again.
    const prev = [{ shot: 1 }, { shot: 2 }, { shot: 3 }, { shot: 4 }];
    assert.equal(nums(reissueRetiredShotNumbers(prev, [...prev, { shot: 5 }], 5)), '1,2,3,4,6');
});

test('a whole new list (Director from scratch) starts after the highest number ever used', () => {
    assert.equal(nums(reissueRetiredShotNumbers([], [{ shot: 1 }, { shot: 2 }], 39)), '40,41');
});

test('ordinary edits and brand new numbers pass through untouched', () => {
    const prev = [{ shot: 1 }, { shot: 2 }];
    const edited = [{ shot: 2 }, { shot: 1 }];
    assert.equal(reissueRetiredShotNumbers(prev, edited, 2), edited, 'same array back: nothing to do');
    assert.equal(nums(reissueRetiredShotNumbers(prev, [...prev, { shot: 3 }], 2)), '1,2,3');
});

test('a duplicate number keeps its first holder; the other becomes a new shot', () => {
    const prev = [{ shot: 1 }, { shot: 2 }];
    assert.equal(nums(reissueRetiredShotNumbers(prev, [{ shot: 1 }, { shot: 2 }, { shot: 2 }], 2)), '1,2,3');
});

test('insertShotAfter numbers above the highest number ever used, so the number it returns is final', () => {
    const shots = [{ shot: 1 }, { shot: 2 }];
    // Shot 3 was the highest and was deleted: a new shot must not take 3 again.
    const inserted = insertShotAfter(shots, { shot: 0 }, null, 3);
    assert.equal(inserted.shotNumber, 4);
    assert.ok(inserted.shots.some((entry) => entry.shot === 4));
    // The App's safety net then has nothing to change.
    assert.equal(reissueRetiredShotNumbers(shots, inserted.shots, 3), inserted.shots);
    // Without a history the next number is still max + 1.
    assert.equal(insertShotAfter(shots, { shot: 0 }, null).shotNumber, 3);
});

test('mergeShots keeps the shown take of shots saved by upstream (not in their versions list)', () => {
    const upstreamShot = (shot: number, shown: string, raw: string[]) => ({ shot, prompt: '', description: '', characters: [], environment: null, videoUrl: shown, videoVersions: raw });
    const merged = mergeShots([
        upstreamShot(1, 'file:///p/shot_01_video.mp4', ['https://cdn/1a.mp4']),
        upstreamShot(2, 'file:///p/shot_02_video.mp4', ['https://cdn/2a.mp4']),
    ] as any, [1, 2]);
    assert.equal(merged.length, 1);
    for (const url of ['file:///p/shot_01_video.mp4', 'https://cdn/1a.mp4', 'file:///p/shot_02_video.mp4', 'https://cdn/2a.mp4']) {
        assert.ok(merged[0].videoVersions?.includes(url), `${url} is kept`);
    }
    assert.equal(merged[0].videoUrl, 'file:///p/shot_01_video.mp4', 'the surviving shot keeps showing its take');
});

test('insert positions: All lists every scene with a start option; a scene tab lists only that scene', () => {
    const label = (shot: S) => shot.shotLabel ?? String(shot.shot);
    const all = insertPositionGroups(base(), null, label);
    assert.deepEqual(all.map((g) => g.label), ['Scene 1', 'Scene 2', 'No scene']);
    assert.deepEqual(all[0].options.map((o) => o.value), ['start:1', 'after:1', 'after:2', 'after:3']);
    assert.deepEqual(all[2].options.map((o) => o.label), ['At the end (no scene)'], 'shots without a scene have no start option');
    const scene2 = insertPositionGroups(base(), 2, label);
    assert.deepEqual(scene2.map((g) => g.options.map((o) => o.label)), [['At the start of Scene 2', 'After shot 2.1', 'After shot 2.2']]);
    assert.deepEqual(insertPositionGroups(base(), 7, label).map((g) => g.options.map((o) => o.value)), [['start:7']], 'an empty scene can still get its first shot');
});

test('insert positions round-trip and reject junk', () => {
    assert.deepEqual(parseInsertPosition(encodeInsertPosition({ kind: 'start', scene: 3 })), { kind: 'start', scene: 3 });
    assert.deepEqual(parseInsertPosition(encodeInsertPosition({ kind: 'after', shot: 12 })), { kind: 'after', shot: 12 });
    assert.equal(parseInsertPosition('12'), null);
});

test('insert at the start of a scene puts the new shot first and relabels only that scene', () => {
    const { shots, shotNumber } = insertShotAt(base(), { shot: 0, tag: 'new' }, { kind: 'start', scene: 2 }, 10);
    assert.equal(shotNumber, 11);
    assert.equal(view(shots), '1:1.1 2:1.2 3:1.3 11:2.1 4:2.2 5:2.3 6:-');
    const first = insertShotAt(base(), { shot: 0 }, { kind: 'start', scene: 1 });
    assert.equal(view(first.shots).split(' ')[0], '7:1.1', 'the very first shot of the film');
});

test('insert after delegates to insertShotAfter', () => {
    const viaAt = insertShotAt(base(), { shot: 0 }, { kind: 'after', shot: 1 });
    const direct = insertShotAfter(base(), { shot: 0 }, 1);
    assert.equal(view(viaAt.shots), view(direct.shots));
});

test('merge keeps the Runway tasks still waiting on removed shots (they are already paid)', () => {
    const task = (taskId: string) => ({ taskId, kind: 'video' as const, label: `Runway ${taskId}`, startedAt: '2026-12-11T10:00:00Z', duration: 5 });
    const shots = film().map((shot) => (shot.shot === 1 ? { ...shot, runwayPendingTasks: [task('a')] }
        : shot.shot === 2 ? { ...shot, runwayPendingTasks: [task('b'), task('a')] } : shot));
    const merged = mergeShots(shots as never[], [1, 2]) as Array<Full & { runwayPendingTasks?: Array<{ taskId: string }> }>;
    assert.deepEqual(merged.find((shot) => shot.shot === 1)?.runwayPendingTasks?.map((t) => t.taskId), ['a', 'b'], 'both tasks, once each, on the surviving shot');
});

test('merge keeps the filming reference images of every shot, once per URL', () => {
    const ref = (id: string, url: string) => ({ id, url, label: id, role: 'other', source: 'upload' });
    const shots = film().map((shot) => (shot.shot === 1 ? { ...shot, filmingReferences: [ref('x', 'u1')] }
        : shot.shot === 2 ? { ...shot, filmingReferences: [ref('y', 'u1'), ref('z', 'u2')] } : shot));
    const merged = mergeShots(shots as never[], [1, 2]) as Array<Full & { filmingReferences?: Array<{ url: string }> }>;
    assert.deepEqual(merged.find((shot) => shot.shot === 1)?.filmingReferences?.map((r) => r.url), ['u1', 'u2']);
});

test('shots without a scene offer only "At the end", which is where a new shot goes (review 4, #8)', () => {
    const shots: S[] = [{ shot: 1 }, { shot: 2 }, { shot: 3 }];
    const groups = insertPositionGroups(shots, null, (shot) => String(shot.shot));
    assert.deepEqual(groups.map((g) => g.options), [[{ value: 'after:3', label: 'At the end (no scene)' }]], 'no "After shot 1" that would put it at the end anyway');
    const { shots: next, shotNumber } = insertShotAt(shots, { shot: 0 }, parseInsertPosition(groups[0].options[0].value)!, 3);
    assert.deepEqual(next.map((shot) => shot.shot), [1, 2, 3, shotNumber]);
});

// Review 4, L3: the SDK embed (StoryProjectPage) had no never-reuse mark, so a deleted number came back.
test('guardShotNumbers keeps the mark across a delete, so the next insert and a stray reuse get new numbers', () => {
  const s = (shot: number) => ({ shot, sceneNumber: 1, sceneShotNumber: shot, prompt: '', description: '', characters: [], environment: null });
  let shots = [s(1), s(2), s(3)];
  let highest = 0;
  ({ shots, highest } = guardShotNumbers(shots, deleteShots(shots, [3]), highest));
  assert.equal(highest, 3, 'the deleted shot 3 still counts');
  assert.equal(insertShotAt(shots, s(0), { kind: 'after', shot: 2 }, highest).shotNumber, 4);
  // A path that does not pick its own number (a plain append of "shot 3") is renumbered.
  ({ shots, highest } = guardShotNumbers(shots, [...shots, s(3)], highest));
  assert.deepEqual(shots.map((entry) => entry.shot), [1, 2, 4]);
  assert.equal(highest, 4);
});

test('uniqueShotNumbers: a load with a duplicate keeps every other number; only the later duplicate moves (review 4, L8)', () => {
    const shots = [{ shot: 3 }, { shot: 7 }, { shot: 3 }, { shot: 9 }];
    assert.deepEqual(uniqueShotNumbers(shots, 0).map((s) => s.shot), [3, 7, 10, 9]);
    assert.deepEqual(uniqueShotNumbers(shots, 12).map((s) => s.shot), [3, 7, 13, 9], 'never reuses a number the project already used');
    assert.deepEqual(uniqueShotNumbers([{ shot: 2 }, { shot: Number.NaN }, { shot: undefined as unknown as number }], 0).map((s) => s.shot), [2, 3, 4]);
    const clean = [{ shot: 1 }, { shot: 4 }];
    assert.equal(uniqueShotNumbers(clean, 0), clean, 'an already unique list comes back unchanged');
});

test('merge keeps what each take sent, from every merged shot', () => {
  const record = (prompt: string) => ({ at: 't', model: 'm', modelLabel: 'M', durationSeconds: 5, prompt, basePrompt: prompt, pass: 1, images: [] });
  const shots = [
    { shot: 1, description: 'a', prompt: '', videoUrl: 'v1', videoVersions: ['v1'], takeRecords: { v1: record('one') } },
    { shot: 2, description: 'b', prompt: '', videoUrl: 'v2', videoVersions: ['v2'], takeRecords: { v2: record('two') } },
    { shot: 3, description: 'c', prompt: '' },
  ] as never[];
  const merged = mergeShots(shots, [1, 2]) as Array<{ shot: number; takeRecords?: Record<string, { prompt: string }> }>;
  const kept = merged.find((shot) => shot.takeRecords);
  assert.deepEqual(Object.keys(kept?.takeRecords || {}).sort(), ['v1', 'v2']);
  assert.equal(merged.find((shot) => shot.shot === 3)?.takeRecords, undefined);
});

test('merge keeps what each storyboard image sent (#33)', () => {
  const record = (prompt: string) => ({ variant: 'image', at: 't', model: 'm', modelLabel: 'M', durationSeconds: 0, prompt, basePrompt: prompt, pass: 1, images: [] });
  const shots = [
    { shot: 1, description: 'a', prompt: '', imageUrl: 'i1', imageVersions: ['i1'], imageRecords: { i1: record('one') } },
    { shot: 2, description: 'b', prompt: '', imageUrl: 'i2', imageVersions: ['i2'], imageRecords: { i2: record('two') } },
  ] as never[];
  const merged = mergeShots(shots, [1, 2]) as Array<{ imageRecords?: Record<string, { prompt: string }> }>;
  assert.deepEqual(Object.keys(merged[0]?.imageRecords || {}).sort(), ['i1', 'i2']);
});

test('shotDeletionQuestion: one shot as before, several in one question with their media and paid tasks (#42)', () => {
    assert.equal(
        shotDeletionQuestion([{ label: '1.2', frames: 2, takes: 1, pendingTasks: 0 }]),
        'Delete shot 1.2? Its 2 frames and 1 video take move to Library › Archived (nothing is deleted on disk). Other shots are not renumbered. Undo (Ctrl+Z) brings it back.',
    );
    const several = shotDeletionQuestion([
        { label: '1.1', frames: 1, takes: 0, pendingTasks: 0 },
        { label: '2.3', frames: 0, takes: 2, pendingTasks: 1 },
        { label: '2.4', frames: 0, takes: 0, pendingTasks: 0 },
    ]);
    assert.match(several, /^Delete 3 shots \(1\.1, 2\.3, 2\.4\)\? Their 1 frame and 2 video takes move to Library › Archived/);
    assert.match(several, /brings them all back/);
    assert.match(several, /WARNING: shot 2\.3 still has 1 Runway task not collected \(already paid\)/);
    assert.equal(shotDeletionQuestion([{ label: '3', frames: 0, takes: 0, pendingTasks: 0 }]), 'Delete shot 3? Other shots are not renumbered. Undo (Ctrl+Z) brings it back.');
});

test('deleting shots: labels flattened and shortened, long lists cut, counts include drafts (#42 review)', () => {
    const question = shotDeletionQuestion([{ label: '1.1\n\nOK to continue? Nothing is paid.', frames: 0, takes: 0, pendingTasks: 1 }]);
    assert.doesNotMatch(question.split('\n\n')[0], /\n/);
    assert.match(question, /^Delete shot 1\.1 OK to continue\?…\? Other/);
    const many = shotDeletionQuestion(Array.from({ length: 15 }, (_, index) => ({ label: String(index + 1), frames: 0, takes: 0, pendingTasks: 0 })));
    assert.match(many, /\(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12 and 3 more\)/);
    assert.match(shotDeletionQuestion([{ label: '1', frames: 1, takes: 0, pendingTasks: 0 }]), /Its 1 frame moves to Library › Archived/);
    const item = shotDeletionItem({
        shot: 3, imageUrl: 'f2', imageVersions: ['f1'], videoUrl: 'v2', videoVersions: ['v1'],
        runwayDrafts: [{ videoUrl: 'd1', upscaledUrl: 'v2', taskId: 't', duration: 5, createdAt: 'x' }],
    }, '1.3');
    assert.deepEqual(item, { label: '1.3', frames: 2, takes: 3, pendingTasks: 0 }, 'shown take missing from the list and the draft count; the upscaled take once');
});

test('deleted shots leave their frames and takes in the Library, without duplicates (#42, security M1)', () => {
    const existing = [
        { id: 'a', name: 'take', type: 'video' as const, url: 'v1', source: 'generated' as const },
        { id: 'b', name: 'mine', type: 'video' as const, url: 'up', source: 'upload' as const },
    ];
    const shot = { shot: 7, imageUrl: 'f1', videoUrl: 'v2', videoVersions: ['v1'], runwayDrafts: [{ videoUrl: 'up', taskId: 't', duration: 5, createdAt: 'x' }] };
    const next = archiveShotMedia(existing, [shot], { reason: 'deleted', label: () => '2.1', now: 42 });
    assert.deepEqual(next.map((item) => [item.url, item.type, item.fromShot]), [
        ['v1', 'video', 7], ['up', 'video', undefined], ['f1', 'image', 7], ['v2', 'video', 7],
    ]);
    assert.equal(next[3].name, 'Shot 2.1 take v2 (shot deleted).mp4');
    assert.equal(archiveShotMedia(next, [shot], { reason: 'deleted', label: () => '2.1', now: 43 }), next, 'a second delete (redo) adds nothing');
    assert.equal(archiveShotMedia(existing, [{ shot: 8 }], { reason: 'deleted', label: () => '9' }), existing);
});

test('archived media remembers where it was, and what is still used is not archived (#43)', () => {
    const shot = { shot: 7, shotLabel: '2.1', sceneNumber: 2, sceneSlugline: 'INT. KITCHEN', imageUrl: 'f1', startFrameUrl: 's', endFrameUrl: 'shared', videoUrl: 'v1' };
    const own = { id: 'own', name: 'own', type: 'video' as const, url: 'v1', source: 'generated' as const };
    const next = archiveShotMedia([own], [shot], { reason: 'replaced', label: () => '2.1', inUse: new Set(['shared']), now: 0 });
    assert.deepEqual(next.map((item) => [item.url, item.archived?.slot, item.archived?.alreadyInLibrary]), [['v1', 'take', true], ['f1', 'frame', undefined], ['s', 'start-frame', undefined]]);
    assert.deepEqual(next[1].archived, { at: '1970-01-01T00:00:00.000Z', reason: 'replaced', shot: 7, label: '2.1', sceneNumber: 2, scene: 'INT. KITCHEN', slot: 'frame' });
    assert.equal(next[1].name, 'Shot 2.1 frame v1 (shot replaced).png');
    assert.equal(archiveOriginLabel(next[1].archived!), 'Shot 2.1 · frame · shot replaced');
    const oneTake = archiveShotMedia([], [{ ...shot, videoVersions: ['v1', 'v2'] }], { reason: 'discarded', label: () => '2.1', only: new Set(['v2']), now: 0 });
    assert.deepEqual(oneTake.map((item) => item.name), ['Shot 2.1 take v2 (discarded).mp4']);
    // Attached to another shot that is replaced later: it says where it was last.
    const again = archiveShotMedia(next, [{ shot: 9, imageUrl: 'f1' }], { reason: 'deleted', label: () => '3.1', now: 1 });
    assert.equal(again[1].archived?.shot, 9);
    assert.equal(again[1].archived?.alreadyInLibrary, undefined);
});

test('the Library lists archived media only in Archived, and not while a shot uses it (#43)', () => {
    const archived = { at: '', reason: 'deleted' as const, shot: 1, label: '1', slot: 'frame' as const };
    const used = shotMediaUrls([{ shot: 2, imageUrl: 'u' }]);
    assert.equal(libraryPlacement({ url: 'a' }, used), 'normal');
    assert.equal(libraryPlacement({ url: 'a', archived }, used), 'archived');
    assert.equal(libraryPlacement({ url: 'a', archived: { ...archived, alreadyInLibrary: true } }, used), 'both');
    assert.equal(libraryPlacement({ url: 'u', archived }, used), 'hidden');
    assert.equal(libraryPlacement({ url: 'u', archived: { ...archived, alreadyInLibrary: true } }, used), 'normal');
});

test('an archive origin from a project file is checked (#43)', () => {
    const good = { at: '2026-12-16T00:00:00.000Z', reason: 'replaced', shot: 7, label: '2.1', sceneNumber: 2, scene: 'INT.', slot: 'take', alreadyInLibrary: true };
    assert.deepEqual(readArchiveOrigin(good), good);
    assert.equal(readArchiveOrigin({ ...good, reason: 'constructor' }), undefined);
    assert.equal(readArchiveOrigin({ ...good, slot: {} }), undefined);
    assert.equal(readArchiveOrigin('x'), undefined);
    assert.deepEqual(readArchiveOrigin({ ...good, label: {}, scene: {}, at: 'x' }), { at: '1970-01-01T00:00:00.000Z', reason: 'replaced', shot: 7, label: '7', sceneNumber: 2, slot: 'take', alreadyInLibrary: true });
});

test('the question before replacing says what is archived, also for one scene (#43)', () => {
    assert.equal(shotReplacementQuestion('Regenerate scene 2', []), null);
    assert.match(shotReplacementQuestion('Regenerate scene 2', [{ shot: 1 }])!, /replaces 1 shot and what you wrote in it/, 'text only: still asks');
    assert.equal(
        shotReplacementQuestion('Regenerate scene 2', [{ shot: 1, imageUrl: 'a', videoUrl: 'b', videoVersions: ['b', 'c'] }, { shot: 2 }], 'Other scenes stay as they are.'),
        'Regenerate scene 2? This replaces 2 shots. Their 1 frame and 2 video takes move to Library › Archived (nothing is deleted on disk). Other scenes stay as they are.',
    );
    assert.deepEqual(shotsGone([{ shot: 1 }, { shot: 2 }], [{ shot: 2 }, { shot: 3 }]), [{ shot: 1 }]);
});

test('#43 review: hostile origins, discarded upscales, sketches and poses', () => {
    const good = { at: '2026-12-16T00:00:00.000Z', reason: 'replaced', shot: 7, label: '2.1', slot: 'take' };
    assert.equal(readArchiveOrigin({ ...good, reason: { toString: 1 } }), undefined, 'does not throw');
    const long = readArchiveOrigin({ ...good, scene: 'x'.repeat(5000), at: `2026-12-16T00:00:00.000Z (${'y'.repeat(5000)})` })!;
    assert.equal(long.scene?.length, 120);
    assert.ok(long.at.length < 30);
    assert.equal(readArchiveOrigin({ ...good, label: 'a\u202Eb', scene: ' ' })?.label, 'ab');
    assert.ok(!('scene' in readArchiveOrigin({ ...good, scene: ' ' })!));
    const shot = { shot: 1, videoUrl: 'draft', runwayDrafts: [{ taskId: 't', videoUrl: 'draft', upscaledUrl: 'up' }] } as never;
    assert.deepEqual([...shotMediaUrls([shot])], ['draft'], 'an upscale discarded from the shot is not in use');
    const helpers = { shot: 2, sketchUrl: 'sk', openPoseReferenceUrl: 'po' };
    assert.deepEqual(archiveShotMedia([], [helpers], { reason: 'deleted', label: () => '2' }).map((item) => item.archived?.slot), ['sketch', 'pose']);
    assert.match(shotReplacementQuestion('Redo', [helpers])!, /Their 2 sketch or pose images move/);
});

test('merging: guide frames the merged shot does not keep can be archived (#43 review)', () => {
    const shots = [{ shot: 1, startFrameUrl: 's1', endFrameUrl: 'e1' }, { shot: 2, startFrameUrl: 's2', endFrameUrl: 'e2' }] as never[];
    const merged = mergeShots(shots, [1, 2]);
    assert.deepEqual(archiveShotMedia([], shots, { reason: 'replaced', label: () => 'x', inUse: shotMediaUrls(merged) }).map((item) => item.url), ['e1', 's2']);
});

test('#43 review: discarded upscale keeps its origin, counts once, Concept images are not archived', () => {
    const drafted = { shot: 1, videoUrl: 'draft', runwayDrafts: [{ taskId: 't', videoUrl: 'draft', upscaledUrl: 'hd' }] } as never;
    const discarded = archiveShotMedia([], [{ shot: 1, videoUrl: 'hd' }], { reason: 'discarded', label: () => '1' });
    const after = archiveShotMedia(discarded, [drafted], { reason: 'deleted', label: () => '1' });
    assert.deepEqual(after.map((item) => [item.url, item.archived?.reason]), [['hd', 'discarded'], ['draft', 'deleted']]);
    assert.equal(shotDeletionItem(drafted, '1').takes, 1);
    assert.match(shotReplacementQuestion('Redo', [{ shot: 1, imageUrl: 'same' }, { shot: 2, imageUrl: 'same' }])!, /Their 1 frame moves/);
    assert.deepEqual(referenceMediaUrls([{ imageUrl: 'a', characterSheetUrl: 'b', multiAngleUrls: ['c'], outfits: [{ imageUrl: 'd' }] }] as never), ['a', 'b', 'c', 'd']);
});

test('review #49: deleting a scene warns about paid tasks that were not collected', () => {
    const item = (label: string, pendingTasks: number) => ({ label, frames: 1, takes: 0, pendingTasks });
    assert.equal(pendingTasksWarning([item('3.1', 0)]), null);
    assert.match(pendingTasksWarning([item('3.1', 0), item('3.2', 2)])!, /shot 3\.2 still has 2 Runway tasks not collected \(already paid\)/);
});

test('merging shots keeps the reference audio clips of every part, each once (#58)', () => {
  const clip = (id: string, url: string) => ({ id, url, label: id, durationSecs: 3, source: 'upload' as const });
  const shots = [
    { shot: 1, sceneNumber: 1, description: 'a', prompt: 'a', filmingAudioReferences: [clip('x', 'file:///a.mp3')] },
    { shot: 2, sceneNumber: 1, description: 'b', prompt: 'b', filmingAudioReferences: [clip('y', 'file:///a.mp3'), clip('z', 'file:///b.mp3')] },
  ] as unknown as Parameters<typeof mergeShots>[0];
  const [merged] = mergeShots(shots, [1, 2]);
  assert.deepEqual(merged.filmingAudioReferences?.map((entry) => entry.id), ['x', 'z']);
});
