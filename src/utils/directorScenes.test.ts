import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  batchDirectorChunks,
  isSceneHeading,
  mergeShotsIntoScenes,
  numberNewShots,
  orderDirectorShots,
  shotsReplacedByMerge,
  splitScenesForDirector,
  splitScriptIntoScenes,
  targetShotCount,
} from './directorScenes.ts';
import type { DirectorShot, ShotPrompt } from '../types.ts';
import { deleteShots } from './shotEditing.ts';

test('recognises English, German and numbered scene headings', () => {
  for (const heading of [
    'INT. KITCHEN - DAY',
    '12 EXT. ROOFTOP - NIGHT',
    'INT./EXT. CAR - MOVING',
    'I/E VAN',
    'EST. CITY SKYLINE',
    'INNEN. KÜCHE – TAG',
    '3 AUSSEN/INNEN AUTO',
    'Innen. Wohnung – Nacht',
    'Scene 3',
    'Szene 4: Hafen',
    '## Scene 5 — Harbour',
    'Bild 7',
  ]) {
    assert.equal(isSceneHeading(heading), true, heading);
  }
});

test('keeps prose that only starts like a heading', () => {
  for (const line of [
    'Intro music swells.',
    'Extra people walk by.',
    'Establishing shot of the city at dawn.',
    'Internet cafe noise fills the room.',
    'Innen ist es dunkel und still.',
    'Außen regnet es.',
    'Scenery changes slowly.',
  ]) {
    assert.equal(isSceneHeading(line), false, line);
  }
});

test('numbers scenes from the first heading and ignores a title preamble', () => {
  const scenes = splitScriptIntoScenes([
    'THE LAST HARBOUR',
    'A fisherman refuses to leave.',
    '',
    'INT. KITCHEN - DAY',
    'Anna pours coffee.',
    '',
    'EXT. HARBOUR - NIGHT',
    'Waves hit the pier.',
  ].join('\n'));

  assert.deepEqual(scenes.map((scene) => [scene.sceneNumber, scene.slugline]), [
    [1, 'INT. KITCHEN - DAY'],
    [2, 'EXT. HARBOUR - NIGHT'],
  ]);
  assert.match(scenes[0].text, /Anna pours coffee/);
  assert.doesNotMatch(scenes[0].text, /fisherman/);
});

test('the demo script of the first minutes guide is one scene, with its text (#177)', () => {
  const scenes = splitScriptIntoScenes(readFileSync(new URL('../../examples/demo-project/script.md', import.meta.url), 'utf8'));
  assert.deepEqual(scenes.map((scene) => [scene.sceneNumber, scene.slugline]), [[1, 'EXT. NEON MARKET STREET - NIGHT']]);
  assert.match(scenes[0].text, /MIRA VALE/);
});

test('treats a script without headings as one scene', () => {
  const scenes = splitScriptIntoScenes('Anna wakes up.\n\nShe walks to the window.\n\nIt is raining.');
  assert.equal(scenes.length, 1);
  assert.equal(scenes[0].sceneNumber, 1);
});

test('splits a long scene into ordered parts with the same scene number', () => {
  const paragraph = 'A'.repeat(1000);
  const chunks = splitScenesForDirector([
    { sceneNumber: 1, slugline: 'INT. A', text: 'short scene' },
    { sceneNumber: 2, slugline: 'INT. B', text: [paragraph, paragraph, paragraph].join('\n\n') },
  ], 2600);

  assert.deepEqual(chunks.map((chunk) => [chunk.sceneNumber, chunk.part, chunk.partCount]), [
    [1, 1, 1],
    [2, 1, 2],
    [2, 2, 2],
  ]);
});

test('targets more shots for longer scenes within bounds', () => {
  assert.equal(targetShotCount('short'), 3);
  assert.equal(targetShotCount('x'.repeat(2100)), 6);
  assert.equal(targetShotCount('x'.repeat(20000)), 14);
});

test('batches chunks in order by size and count', () => {
  const chunk = (sceneNumber: number, size: number) => ({ sceneNumber, slugline: '', text: 'x'.repeat(size), part: 1, partCount: 1 });
  const batches = batchDirectorChunks([chunk(1, 4000), chunk(2, 4000), chunk(3, 4000), chunk(4, 10)], 8600, 5);
  assert.deepEqual(batches.map((batch) => batch.map((item) => item.sceneNumber)), [[1, 2], [3, 4]]);
});

test('orders shots by scene and keeps the written order of long-scene parts', () => {
  const shot = (sceneNumber: number, sceneShotNumber: number, description: string): DirectorShot => ({
    shotNumber: 0,
    sceneNumber,
    sceneShotNumber,
    description,
    rationale: '',
    shotTypePresetId: 'wide',
    lightingPresetId: 'natural',
    prompt: description,
    cameraAngle: '',
    visualTriggers: [],
    characters: [],
  });
  const ordered = orderDirectorShots([
    shot(2, 1, 'part one a'),
    shot(2, 2, 'part one b'),
    shot(1, 1, 'scene one'),
    shot(2, 1, 'part two a'),
  ], [1, 2]);

  assert.deepEqual(ordered.map((item) => [item.shotLabel, item.description]), [
    ['1.1', 'scene one'],
    ['2.1', 'part one a'],
    ['2.2', 'part one b'],
    ['2.3', 'part two a'],
  ]);
  assert.deepEqual(ordered.map((item) => item.shotNumber), [1, 2, 3, 4]);
});

const storyboardShot = (shot: number, sceneNumber?: number, imageUrl?: string): ShotPrompt => ({
  shot,
  sceneNumber,
  sceneShotNumber: shot,
  prompt: `shot ${shot}`,
  imageUrl,
  isGenerating: false,
} as ShotPrompt);

test('replaces only the treated scenes and keeps unnumbered shots unless asked', () => {
  const existing = [storyboardShot(1, 1, 'a.png'), storyboardShot(2, 2), storyboardShot(3, undefined, 'loose.png')];
  const incoming = [storyboardShot(10, 2)];

  const scoped = mergeShotsIntoScenes(existing, incoming, [2]);
  assert.deepEqual(scoped.map((item) => [item.sceneNumber, item.imageUrl]), [[1, 'a.png'], [2, undefined], [undefined, 'loose.png']]);

  const whole = mergeShotsIntoScenes(existing, incoming, [2], { replaceUnnumbered: true });
  assert.deepEqual(whole.map((item) => item.sceneNumber), [1, 2]);

  assert.deepEqual(shotsReplacedByMerge(existing, [2], { replaceUnnumbered: true }).map((item) => item.shot), [2, 3]);
});

test('new director shots never take the number of a shot they replace or a deleted one', () => {
  // Scene 2 holds the highest number (9); shots 10–12 were deleted earlier.
  const existing = [storyboardShot(1, 1), storyboardShot(9, 2)];
  const incoming = [storyboardShot(1, 2), storyboardShot(2, 2)];
  const merged = mergeShotsIntoScenes(existing, incoming, [2], { highestEver: 12 });
  assert.deepEqual(merged.map((item) => item.shot).sort((a, b) => a - b), [1, 13, 14]);
  // Without history the replaced number 9 is still not reused.
  assert.deepEqual(mergeShotsIntoScenes(existing, incoming, [2]).map((item) => item.shot).sort((a, b) => a - b), [1, 10, 11]);
  // A whole regeneration numbers above everything ever used; a first one keeps its numbers.
  assert.deepEqual(numberNewShots(incoming, existing, 12).map((item) => item.shot), [13, 14]);
  assert.deepEqual(numberNewShots(incoming, [], 0).map((item) => item.shot), [1, 2]);
  assert.deepEqual(numberNewShots(incoming, [], 5).map((item) => item.shot), [6, 7]);
});

test('a scoped storyboard run keeps the other scenes linked on the Scene Wall (review #18)', async () => {
  const { shotsAfterStoryboardGeneration } = await import('./directorScenes.ts');
  const { buildSceneWallFromProjectContext } = await import('../data/sceneWallTypes.ts');
  const shot = (n: number, scene: number, inScene: number) => ({ shot: n, sceneNumber: scene, sceneShotNumber: inScene, prompt: `s${n}`, description: '', characters: [], environment: null });
  const existing = [shot(1, 1, 1), shot(2, 1, 2), shot(3, 2, 1), shot(4, 2, 2)];
  // Regenerate scene 2 only.
  const incoming = [shot(0, 2, 1), shot(0, 2, 2), shot(0, 2, 3)];
  const finalShots = shotsAfterStoryboardGeneration(existing as never, incoming as never, { scopedSceneNumbers: [2], highestEver: 4 });
  assert.deepEqual(finalShots.map((entry) => entry.shot), [1, 2, 5, 6, 7], 'scene 1 kept, scene 2 renumbered above 4');
  const script = 'INT. KITCHEN - DAY\nAnna cooks.\n\nEXT. STREET - NIGHT\nBen runs.';
  const wall = buildSceneWallFromProjectContext({ scriptText: script, shotPrompts: finalShots, enabled: true, autoLinkStoryboard: true });
  const linked = wall.scenes.flatMap((scene) => scene.linkedShotNumbers || []).sort((a, b) => a - b);
  assert.deepEqual(linked, [1, 2, 5, 6, 7], "scene 1's shots stay linked");
  // Before: the wall was built from the new shots only, which unlinked scene 1.
  const { numberNewShots } = await import('./directorScenes.ts');
  const oldWall = buildSceneWallFromProjectContext({ scriptText: script, shotPrompts: numberNewShots(incoming as never, existing as never, 4), enabled: true, autoLinkStoryboard: true });
  assert.deepEqual(oldWall.scenes.flatMap((scene) => scene.linkedShotNumbers || []).filter((n) => n <= 2), []);
});

test('a Director run applied after a delete keeps the shot deleted when merged into the current list (review 4, #7)', () => {
  const make = (shot: number, sceneNumber: number, sceneShotNumber: number, extra: Partial<ShotPrompt> = {}): ShotPrompt => ({
    shot, sceneNumber, sceneShotNumber, shotLabel: `${sceneNumber}.${sceneShotNumber}`, prompt: 'p', description: 'p', characters: [], environment: null, ...extra,
  });
  // "Direct scene" starts on scene 2 with this list; the user deletes shot 2 (scene 1) meanwhile.
  const atStart = [make(1, 1, 1, { multiFrameShotNumbers: [2, null] }), make(2, 1, 2, { imageUrl: 'file:///p/shot_02.png' }), make(3, 2, 1)];
  const now = deleteShots(atStart, [2]);
  // ProjectHubWorkspace merges into the list as it is when the run ends (latestShotsRef / prev).
  const merged = mergeShotsIntoScenes(now, [make(1, 2, 1), make(2, 2, 2)], [2], { highestEver: 3 });
  assert.deepEqual(merged.map((shot) => [shot.shot, shot.sceneNumber]), [[1, 1], [4, 2], [5, 2]]);
  assert.ok(!merged.some((shot) => shot.imageUrl === 'file:///p/shot_02.png'), 'the deleted shot does not come back');
  assert.deepEqual(merged[0].multiFrameShotNumbers, [null, null], 'and no Kling slot points at it');
});

test('replacing the whole list keeps the shots of a scene removed from the script (#44 review)', () => {
  const shot = (n: number, extra: object) => ({ shot: n, prompt: '', description: '', characters: [], environment: null, ...extra });
  const now = [shot(1, { sceneNumber: 1 }), shot(2, {}), shot(3, { sceneId: 'removed' })];
  assert.deepEqual(shotsReplacedByMerge(now, [1], { replaceUnnumbered: true }).map((item) => item.shot), [1, 2]);
  assert.deepEqual(mergeShotsIntoScenes(now, [shot(1, { sceneNumber: 1 })], [1], { replaceUnnumbered: true }).map((item) => item.shot), [4, 3]);
});

test('shots of a file or of the AI with fields of another type are put right (#44 review)', async () => {
  const { readGeneratedShot, readShotTexts } = await import('./directorScenes.ts');
  const good = { shot: 1, prompt: 'p', description: 'd', characters: ['A'], environment: null };
  const [same, fixed] = readShotTexts([good, null, { shot: 2, prompt: 7, characters: 3, sceneSlugline: 5, environment: {} }] as never);
  assert.equal(same, good);
  assert.deepEqual(fixed, { shot: 2, prompt: '7', description: '', characters: [], sceneSlugline: '5', environment: null } as never);
  assert.deepEqual(readGeneratedShot({ shot: 1, sceneNumber: '2', prompt: 'x', imageUrl: 'file:///etc/passwd', isFilming: true }), { shot: 1, sceneNumber: 2, description: '', prompt: 'x', characters: [], environment: null, products: [] });
  assert.equal(readGeneratedShot({}), null);
});
