import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildCharacterSheetPrompt,
  buildClaySculptPrompt,
  buildCreatureCombinePrompt,
  buildMaterialSwatchPrompt,
  isCreatureReference,
} from './characterSheet.ts';

test('character sheet: three views, face only in the close-up', () => {
  const prompt = buildCharacterSheetPrompt({ name: 'Mara', identity: 'woman, 30s, long brown hair', outfit: 'turquoise cardigan, plaid skirt' });
  assert.match(prompt, /Left third: full-body front view/);
  assert.match(prompt, /face in this view is hidden/);
  assert.match(prompt, /Middle third: full-body back view/);
  assert.match(prompt, /Right third: front close-up portrait/);
  assert.match(prompt, /plain white studio backdrop/);
  assert.match(prompt, /turquoise cardigan, plaid skirt\./);
});

test('character sheet: a base image becomes the identity source', () => {
  const prompt = buildCharacterSheetPrompt({ name: 'Mara', identity: 'ignored', hasBaseImage: true });
  assert.match(prompt, /exact person in the reference image \(Mara\)/);
  assert.doesNotMatch(prompt, /ignored/);
});

test('creature detection uses tags and wording', () => {
  assert.equal(isCreatureReference({ tags: ['Creature'] }), true);
  assert.equal(isCreatureReference({ description: 'A cave troll with a club' }), true);
  assert.equal(isCreatureReference({ description: 'Ein Dämon aus Rauch' }), true);
  assert.equal(isCreatureReference({ description: 'A retired fisherman in his 60s' }), false);
});

test('clay sculpt keeps colour out', () => {
  const prompt = buildClaySculptPrompt('a bear-wolf warlord', 'boar tusks, topknot');
  assert.match(prompt, /grey plasteline clay/);
  assert.match(prompt, /Sculpted features: boar tusks, topknot\./);
  assert.match(prompt, /No colour/);
});

test('material swatch fills the frame', () => {
  assert.match(buildMaterialSwatchPrompt('weathered cattle skull bone'), /^Extreme macro photograph of weathered cattle skull bone, the material filling the whole frame/);
});

test('combine prompt numbers images: clay, face, then materials in order', () => {
  const prompt = buildCreatureCombinePrompt({
    concept: 'a demon king, half bear half wolf',
    shapeDetails: 'heavy brow, boar tusks',
    hasFace: true,
    faceSource: 'American black bear',
    bodyCovering: 'grey-brown grizzly fur',
    materials: [{ part: 'shoulder skulls', material: 'weathered skull bone' }, { part: 'chest plate', material: 'carved antler' }],
    extraParts: 'a cloak of trophy pelts',
  });
  assert.match(prompt, /Image 1 is the shape/);
  assert.match(prompt, /Image 2 is the face: the real American black bear/);
  assert.match(prompt, /Image 3 is the real material for the shoulder skulls/);
  assert.match(prompt, /chest plate is made of real carved antler copied from image 4/);
  assert.match(prompt, /Part 4 — pieces that were never sculpted: a cloak of trophy pelts\./);
  assert.match(prompt, /makeup test/);
});

test('combine prompt without a face starts materials at image 2', () => {
  const prompt = buildCreatureCombinePrompt({ concept: 'a sea-urchin fairy', hasFace: false, materials: [{ part: 'armour', material: 'sea urchin shell' }], photoStyle: 'phone-flash' });
  assert.match(prompt, /Image 2 is the real material for the armour/);
  assert.doesNotMatch(prompt, /is the face/);
  assert.match(prompt, /phone snapshot/);
});

test('the clay step never swaps a picked Soul 2 for another model (#9)', async () => {
  const { creatureClayModel } = await import('./characterSheet.ts');
  assert.equal(creatureClayModel('soul-2-hf', 'x', true), 'soul-2-hf');
  assert.throws(() => creatureClayModel('soul-2-hf', 'x', false), /Soul 2 needs a Higgsfield key/);
  assert.equal(creatureClayModel('project', 'flux-pro', false), 'flux-pro');
  assert.throws(() => creatureClayModel('project', 'soul-2-hf', false), /Soul 2 needs a Higgsfield key/);
  assert.equal(creatureClayModel('seedream-v55-fal', 'x', false), 'seedream-v55-fal');
});

test('Combine numbers its images again when one is unticked, and the shape always goes (#38)', async () => {
  const { creatureCombineInputs } = await import('./characterSheet.ts');
  const inputs = creatureCombineInputs({
    clayUrl: 'clay', faceUrl: 'face', faceSource: 'black bear',
    materials: [{ id: 'a', part: 'horns', material: 'antler', url: 'm1' }, { id: 'b', part: '', material: '', url: 'm2' }, { id: 'c', part: 'plate', material: 'iron', url: 'm3' }],
  }, 'a demon');
  assert.deepEqual(inputs.imagesFor([]).map((image) => image.url), ['clay', 'face', 'm1', 'm3']);
  assert.match(inputs.promptFor([]), /plate is made of real iron copied from image 4/);
  assert.deepEqual(inputs.imagesFor(['face', 'clay']).map((image) => image.url), ['clay', 'm1', 'm3']);
  assert.match(inputs.promptFor(['face']), /plate is made of real iron copied from image 3/);
  assert.doesNotMatch(inputs.promptFor(['face']), /is the face/);
  // One swatch for two parts: one image, both named.
  const shared = creatureCombineInputs({ clayUrl: 'clay', materials: [{ id: 'a', part: 'skulls', material: 'bone', url: 'm' }, { id: 'b', part: 'tusks', material: 'bone', url: 'm' }] }, 'a demon');
  assert.deepEqual(shared.imagesFor([]).map((image) => image.url), ['clay', 'm']);
  assert.match(shared.promptFor([]), /Image 2 is the real material for the skulls and tusks\./);
  // The clay used as its own face or material is sent once.
  assert.deepEqual(creatureCombineInputs({ clayUrl: 'clay', faceUrl: 'clay' }, 'a demon').imagesFor([]).map((image) => image.url), ['clay']);
});

test('Combine sends ten images at most; the next one enters when one is unticked (#38)', async () => {
  const { creatureCombineInputs } = await import('./characterSheet.ts');
  const materials = Array.from({ length: 10 }, (_, index) => ({ id: `${index}`, part: `part ${index}`, material: 'bone', url: `m${index}` }));
  const inputs = creatureCombineInputs({ claySheetUrl: 'sheet', faceUrl: 'face', materials }, 'a demon');
  assert.equal(inputs.images.length, 12);
  assert.equal(inputs.imagesFor([]).length, 10);
  assert.deepEqual(inputs.imagesFor(['m0']).slice(-1)[0].url, 'm8');
  assert.match(inputs.promptFor(['m0']), /Image 10 is the real material for the part 8/);
});

test('the user says whether it is a creature; without it, the words tell (#234)', () => {
  const troll = { name: 'Moss', description: 'An old troll' };
  assert.equal(isCreatureReference(troll), true);
  assert.equal(isCreatureReference({ ...troll, isCreature: false }), false);
  assert.equal(isCreatureReference({ name: 'Ada', description: 'A pilot', isCreature: true }), true);
});
