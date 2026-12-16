import test from 'node:test';
import assert from 'node:assert/strict';
import type { MediaItem, ScriptSceneRecord, ShotPrompt } from '../types.ts';
import { tagsFull, uniqueTags, autoTags, moveToFolder, readFolders, readTags, saveFolder, restoreAsNewShot, restoreToShot, withoutTag, withTag } from './libraryItems.ts';
import { libraryPlacement, shotMediaUrls } from './shotEditing.ts';

const shot = (value: Partial<ShotPrompt>) => ({ shot: 1, prompt: 'p', description: '', characters: [], environment: null, ...value } as ShotPrompt);
const item = (value: Partial<MediaItem>) => ({ id: 'i', name: 'Old', type: 'image', url: 'file:///old.png', source: 'generated', ...value } as MediaItem);
const origin = { at: '2026-01-01T00:00:00.000Z', reason: 'replaced' as const, shot: 1, label: '1.1', sceneNumber: 1, scene: 'INT. ROOM - DAY', slot: 'frame' as const };

test('#50 tags are cleaned, unique and limited', () => {
    assert.deepEqual(readTags([' #Hero ', 'hero', 3, '', 'a‮b', 'x'.repeat(90)]), ['Hero', 'a b', 'x'.repeat(40)]);
    assert.equal(readTags('Hero'), undefined);
    assert.equal(readTags(Array.from({ length: 50 }, (_, index) => `t${index}`))?.length, 20);
    const tagged = withTag([item({}), item({ id: 'j' })], new Set(['i']), 'Hero');
    assert.deepEqual(tagged.map((entry) => entry.tags), [['Hero'], undefined]);
    assert.equal(withoutTag(tagged, new Set(['i']), 'HERO')[0].tags, undefined);
});

test('#50 automatic tags say where an item is or was', () => {
    assert.deepEqual(autoTags({ archived: origin }).map((tag) => tag.name), ['Archived', 'Shot replaced', 'Scene 1', 'Shot 1.1']);
    assert.deepEqual(autoTags({ sceneNumber: 2, shotLabel: '2.1' }).map((tag) => tag.name), ['Scene 2', 'Shot 2.1']);
    assert.deepEqual(autoTags({}), []);
});

test('#50 a restored frame is shown and the one it replaces stays as a version', () => {
    const before = shot({ imageUrl: 'file:///new.png' });
    const items = [item({ archived: origin })];
    const result = restoreToShot([before], items, 'i', 1)!;
    assert.equal(result.shots[0].imageUrl, 'file:///old.png');
    assert.deepEqual(result.shots[0].imageVersions, ['file:///new.png', 'file:///old.png']);
    assert.equal(result.shots[0].selectedVersionIndex, 1);
    assert.equal(result.items, items);
    assert.equal(libraryPlacement(result.items[0], shotMediaUrls(result.shots)), 'hidden', 'it is in the shot, no longer in Archived');
});

test('#50 a restored take keeps the other takes', () => {
    const result = restoreToShot([shot({ videoUrl: 'file:///b.mp4', videoVersions: ['file:///b.mp4'] })], [item({ type: 'video', url: 'file:///a.mp4', archived: { ...origin, slot: 'take' } })], 'i', 1)!;
    assert.equal(result.shots[0].videoUrl, 'file:///a.mp4');
    assert.deepEqual(result.shots[0].videoVersions, ['file:///b.mp4', 'file:///a.mp4']);
});

test('#50 a start frame that is replaced goes to Archived', () => {
    const result = restoreToShot([shot({ startFrameUrl: 'file:///now.png', shotLabel: '1.1' })], [item({ archived: { ...origin, slot: 'start-frame' } })], 'i', 1)!;
    assert.equal(result.shots[0].startFrameUrl, 'file:///old.png');
    assert.equal(result.archived, true);
    const kept = result.items.find((entry) => entry.url === 'file:///now.png')!;
    assert.deepEqual([kept.archived?.reason, kept.archived?.slot, kept.archived?.label], ['replaced', 'start-frame', '1.1']);
});

test('#50 a video never goes where an image is, and audio goes nowhere', () => {
    const result = restoreToShot([shot({ imageUrl: 'file:///f.png' })], [item({ type: 'video', url: 'file:///a.mp4', archived: origin })], 'i', 1)!;
    assert.equal(result.shots[0].imageUrl, 'file:///f.png');
    assert.equal(result.shots[0].videoUrl, 'file:///a.mp4');
    assert.equal(restoreToShot([shot({})], [item({ type: 'audio' })], 'i', 1), null);
    assert.equal(restoreToShot([shot({})], [item({})], 'i', 9), null, 'the shot is gone');
});

test('#50 a new shot goes to the end of its scene, also when the scene has another number now', () => {
    const scenes = [{ id: 'a', number: 1, slugline: 'EXT. SEA - DAY', text: '' }, { id: 'b', number: 2, slugline: 'INT. ROOM - DAY', text: '' }] as ScriptSceneRecord[];
    const shots = [shot({ shot: 5, sceneNumber: 2, sceneShotNumber: 1, shotLabel: '2.1' })];
    const result = restoreAsNewShot(shots, item({ archived: origin }), scenes, 9)!;
    assert.deepEqual([result.sceneNumber, result.shotNumber], [2, 10]);
    assert.equal(result.shots.find((entry) => entry.shot === 10)?.shotLabel, '2.2');
    const gone = restoreAsNewShot(shots, item({ archived: { ...origin, scene: 'INT. CAVE - DAY' } }), scenes)!;
    assert.equal(gone.sceneNumber, null);
    assert.equal(gone.shots.length, 2);
});

test('#51 folders: names are unique, files keep their data when they move', () => {
    const folders = saveFolder([], { id: 'f1', name: '  Rejected ' }) as Array<{ id: string; name: string }>;
    assert.deepEqual(folders, [{ id: 'f1', name: 'Rejected' }]);
    assert.equal(typeof saveFolder(folders, { id: 'f2', name: 'rejected' }), 'string');
    assert.equal(typeof saveFolder(folders, { id: 'f2', name: ' ' }), 'string');
    assert.deepEqual(saveFolder(folders, { id: 'f1', name: 'Later' }), [{ id: 'f1', name: 'Later' }]);
    const items = [item({ tags: ['Hero'] }), item({ id: 'j' })];
    const moved = moveToFolder(items, new Set(['i']), 'f1');
    assert.deepEqual(moved.map((entry) => entry.folderId), ['f1', undefined]);
    assert.equal(moved[1], items[1]);
    assert.deepEqual(moveToFolder(moved, new Set(['i']), null)[0], items[0]);
});

test('#51 folders of a damaged project file', () => {
    assert.deepEqual(readFolders([{ id: 'a', name: 'One' }, { id: 'a', name: 'Two' }, null, { id: '../x', name: 'Bad' }, { id: 'b', name: 7 }]), [{ id: 'a', name: 'One' }]);
    assert.equal(readFolders({}), undefined);
});

test('review #50: a damaged prompt does not reach the new shot, and full items are counted', () => {
    const made = restoreAsNewShot([shot({})], item({ prompt: { a: 1 } as never }))!;
    assert.equal(made.shots.at(-1)!.prompt, 'From the Library: Old');
    const full = item({ id: 'full', tags: Array.from({ length: 20 }, (_, index) => `t${index}`) });
    assert.equal(tagsFull([full, item({})], new Set(['full', 'i']), 'new'), 1);
    assert.equal(tagsFull([full], new Set(['full']), 'T3'), 0);
});

test('review #50: two scenes with one heading are told apart by id, and an unclear origin gets no scene', () => {
    const scenes = [{ id: 'new', number: 1, slugline: origin.scene, text: '' }, { id: 'old', number: 2, slugline: origin.scene, text: '' }] as ScriptSceneRecord[];
    assert.equal(restoreAsNewShot([shot({ sceneNumber: 2 })], item({ archived: { ...origin, sceneId: 'old' } }), scenes)!.sceneNumber, 2);
    assert.equal(restoreAsNewShot([shot({ sceneNumber: 2 })], item({ archived: origin }), scenes)!.sceneNumber, null);
});

test('review #50: what a restored start frame replaces is archived also in undo states from before the item', () => {
    const result = restoreToShot([shot({ startFrameUrl: 'file:///now.png' })], [item({ archived: { ...origin, slot: 'start-frame' } })], 'i', 1)!;
    assert.deepEqual(result.archive([]).map((entry) => [entry.url, entry.archived?.slot]), [['file:///now.png', 'start-frame']]);
    assert.deepEqual(uniqueTags(['Hero', 'hero', 'Night']), ['Hero', 'Night']);
});
