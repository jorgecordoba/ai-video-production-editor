import test from 'node:test';
import assert from 'node:assert/strict';

import {
  appendConceptReferenceToShotContext,
  appendPickedImageToShotContext,
  buildShotContextReferenceFromConcept,
  removeShotContextReference,
} from './shotContextComposer.ts';
import type { ReferenceItem, ShotPrompt } from '../types.ts';

const character: ReferenceItem = {
  id: 'char-ada',
  type: 'character',
  name: 'Ada',
  description: 'Lead actor',
  prompt: '',
  imageUrl: 'data:image/png;base64,char',
  isGenerating: false,
};

const worldEnvironment: ReferenceItem = {
  id: 'env-market',
  type: 'environment',
  name: 'Night Market',
  description: '',
  prompt: '',
  imageUrl: 'data:image/png;base64,env',
  worldThumbnailUrl: 'data:image/png;base64,worldthumb',
  worldPanoramaUrl: 'data:image/png;base64,worldpano',
  isGenerating: false,
};

const shot: ShotPrompt = {
  shot: 4,
  prompt: 'Ada enters the market',
  description: 'Ada enters the market',
  characters: [],
  environment: null,
};

test('builds typed shot context from a character reference', () => {
  const ctx = buildShotContextReferenceFromConcept(character, 4);

  assert.equal(ctx.id, 'ctx-4-char-ada-wardrobe');
  assert.equal(ctx.name, 'Ada');
  assert.equal(ctx.tag, 'wardrobe');
  assert.equal(ctx.purpose, 'Integrate this character identity, face, wardrobe, and performance continuity.');
  assert.equal(ctx.imageUrl, character.imageUrl);
});

test('a location gives its own picture, and that of its old 3D world only when it has none (#106)', () => {
  const ctx = buildShotContextReferenceFromConcept(worldEnvironment, 4);
  assert.equal(ctx.id, 'ctx-4-env-market-lighting');
  assert.equal(ctx.tag, 'lighting');
  assert.equal(ctx.imageUrl, worldEnvironment.imageUrl);
  assert.equal(buildShotContextReferenceFromConcept({ ...worldEnvironment, imageUrl: null }, 4).imageUrl, worldEnvironment.worldThumbnailUrl);
});

test('appends context references without duplicating existing concept anchors', () => {
  const once = appendConceptReferenceToShotContext(shot, character);
  const twice = appendConceptReferenceToShotContext(once, character);

  assert.equal(twice.contextReferences?.length, 1);
  assert.equal(twice.contextReferences?.[0].name, 'Ada');
});

test('adding a character by hand puts them in the shot cast, once', () => {
  const once = appendConceptReferenceToShotContext(shot, character);
  assert.deepEqual(once.characters, ['Ada']);
  const twice = appendConceptReferenceToShotContext(once, character);
  assert.deepEqual(twice.characters, ['Ada']);
  const location = appendConceptReferenceToShotContext(shot, worldEnvironment);
  assert.deepEqual(location.characters, [], 'a location does not join the cast');
  // Already in the context list but missing from the cast: the cast is fixed.
  const stale = appendConceptReferenceToShotContext({ ...once, characters: [] }, character);
  assert.deepEqual(stale.characters, ['Ada']);
  assert.equal(stale.contextReferences?.length, 1);
});

test('a Concept character picked from the library joins the cast; removing it undoes only that', () => {
  const sheet = { ...character, characterSheetUrl: 'data:image/png;base64,sheet' };
  const picked = appendPickedImageToShotContext(shot, { url: 'data:image/png;base64,sheet', label: 'Ada · reference sheet' }, [sheet, worldEnvironment], 'ctx-a');
  assert.deepEqual(picked.characters, ['Ada']);
  assert.equal(picked.contextReferences?.[0].addedToCast, 'Ada');
  const place = appendPickedImageToShotContext(shot, { url: 'data:image/png;base64,env', label: 'Night Market' }, [sheet, worldEnvironment], 'ctx-b');
  assert.deepEqual(place.characters, []);
  assert.equal(appendPickedImageToShotContext(picked, { url: 'data:image/png;base64,sheet', label: 'again' }, [sheet], 'ctx-c'), picked, 'same image twice is a no-op');

  const removed = removeShotContextReference(picked, 'ctx-a', [sheet]);
  assert.deepEqual(removed.characters, []);
  assert.deepEqual(removed.contextReferences, []);
  // Ada was already in the cast from the script: removing her context image keeps her in the cast.
  const scripted = appendPickedImageToShotContext({ ...shot, characters: ['Ada'] }, { url: 'data:image/png;base64,sheet', label: 'Ada · reference sheet' }, [sheet], 'ctx-d');
  assert.deepEqual(removeShotContextReference(scripted, 'ctx-d', [sheet]).characters, ['Ada']);
});

test('the cast change follows the remaining references of that character', () => {
  const sheet = { ...character, characterSheetUrl: 'data:image/png;base64,sheet' };
  const refs = [sheet];
  const one = appendPickedImageToShotContext(shot, { url: 'data:image/png;base64,sheet', label: 'Ada · reference sheet' }, refs, 'a');
  const two = appendPickedImageToShotContext(one, { url: 'data:image/png;base64,char', label: 'Ada' }, refs, 'b');
  const afterFirst = removeShotContextReference(two, 'a', refs);
  assert.deepEqual(afterFirst.characters, ['Ada'], 'Ada stays while her other image is listed');
  assert.equal(afterFirst.contextReferences?.[0].addedToCast, 'Ada', 'the flag moves to the remaining entry');
  assert.deepEqual(removeShotContextReference(afterFirst, 'b', refs).characters, []);

  // Re-adding an entry that is already listed but missing from the cast marks it.
  const listed = { ...shot, contextReferences: [buildShotContextReferenceFromConcept(character, 4)] };
  const readded = appendConceptReferenceToShotContext(listed, character);
  assert.deepEqual(readded.characters, ['Ada']);
  assert.equal(readded.contextReferences?.[0].addedToCast, 'Ada');
  assert.deepEqual(removeShotContextReference(readded, readded.contextReferences![0].id, [character]).characters, []);
});

test('a renamed reference still undoes the cast change on Remove', () => {
  const picked = appendPickedImageToShotContext(shot, { url: character.imageUrl!, label: 'Ada' }, [character], 'r');
  const renamed = { ...picked, contextReferences: picked.contextReferences!.map((ctx) => ({ ...ctx, name: 'Raincoat' })) };
  assert.deepEqual(removeShotContextReference(renamed, 'r', [character]).characters, []);
});
