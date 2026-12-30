// The 3-View Sheet and the clay are made with the models of the project, whatever provider they are from (#238).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startHeadlessApp } from '../../tests/support/headless-app.mjs';
import type { ReferenceItem } from '../types.ts';

const KEYS = ['fal_api_key', 'replicate_api_key', 'replicate_api_token', 'gemini_api_key', 'runway_api_key', 'openai_api_key', 'xai_api_key', 'byteplus_api_key', 'machgen_api_key'];
const app = await startHeadlessApp({ session: 'project/session.ts', state: 'hub/state.ts', sheets: 'hub/characterSheets.ts', models: 'hub/sheetModels.ts', prefs: 'hub/uiPrefs.ts' });
const { hub, setReferenceImageModel, setSheetImageModel, setClayImageModel } = app.state;
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const MOOD = 'data:image/png;base64,AA==';
const only = (...keys: string[]) => { for (const key of KEYS) localStorage.removeItem(key); for (const key of keys) localStorage.setItem(key, 'fake'); };
const ivo = (more: object = {}) => ({ id: 'c1', type: 'character', name: 'Ivo', prompt: 'A pilot', description: 'A pilot', baseAge: 40, imageUrl: PIXEL, ...more }) as unknown as ReferenceItem;
const plan = (reference = ivo()) => sheets.planCharacterSheet(reference).request;
const { sheets } = app;

test('without a fal key the sheet is made with the image model of the project (#238)', () => {
  assert.equal(hub.now().sheetImageModel, 'project', 'nobody chose a model yet');
  assert.equal(hub.now().clayImageModel, 'project');
  only('gemini_api_key');
  setReferenceImageModel('nano');
  assert.equal(plan().model, 'nano');
  assert.equal(sheets.creatureStepModels().clay, 'nano');
  only('runway_api_key');
  const runway = app.models.getSheetModels(true, 'project').find(({ provider }: { provider: string }) => provider === 'Runway')!;
  setReferenceImageModel(runway.id);
  assert.equal(plan().model, runway.id);
  assert.ok(plan().images.some(({ url }: { url: string }) => url === PIXEL), 'it sees the main image');
});

test('the same model keeps the person: its edit version when it has one, a warning when it has none', () => {
  only('fal_api_key', 'gemini_api_key');
  setReferenceImageModel('seedream-v55-fal');
  assert.equal(plan().model, 'seedream-v55-edit-fal');
  assert.equal(plan(ivo({ imageUrl: undefined })).model, 'seedream-v55-fal', 'from words there is nobody to keep');
  setReferenceImageModel('krea-2-turbo-fal');
  assert.equal(plan().model, 'krea-2-turbo-fal', 'never another one without saying it');
  assert.match(app.models.describeSheetModel('krea-2-turbo-fal', PIXEL).warning, /reads only the text/);
  // Auto is worked out, so that its price is known.
  setReferenceImageModel('auto');
  const auto = app.models.sheetModelOf(ivo());
  assert.notEqual(auto, 'auto');
  assert.equal(plan().model, auto);
  assert.ok(app.models.describeSheetModel(auto, PIXEL).priceOf('16:9')?.label);
});

test('the list has the models of every provider that can do it', () => {
  const ids = (fromImage: boolean, chosen = 'project') => app.models.getSheetModels(fromImage, chosen).map(({ id }: { id: string }) => id);
  for (const id of ['nano', 'gemini-pro', 'seedream', 'seedream-v55-edit-fal', 'machgen-flux2-dev', 'qwen-image-21-local']) assert.ok(ids(true).includes(id), id);
  for (const id of ['auto', 'imagen', 'seedream-v55-fal', 'soul-2-hf', 'qwen-multiangle']) assert.ok(!ids(true).includes(id), id);
  for (const id of ['imagen', 'seedream-v55-fal', 'soul-2-hf', 'nano']) assert.ok(ids(false).includes(id), id);
  for (const id of ['qwen', 'qwen-multiangle-fal', 'firered', 'gpt-image-2-fal']) assert.ok(!ids(false).includes(id), id);
  assert.ok(ids(true, 'imagen').includes('imagen'), 'the chosen one is always there');
});

test('a model that cannot run says why, and has no price', () => {
  only('gemini_api_key');
  const fal = app.models.describeSheetModel('seedream-v55-edit-fal', PIXEL);
  assert.match(fal.problem, /cannot run: .*fal/i);
  assert.equal(fal.priceOf('16:9'), null);
  assert.match(app.models.describeSheetModel('firered', undefined).problem, /./);
  only();
  setReferenceImageModel('auto');
  assert.match(app.models.describeSheetModel(app.models.sheetModelOf(ivo()), PIXEL).problem, /cannot run: Auto found no image model/);
});

test('an agent cannot use what the window does not offer, and Auto is worked out for it too', () => {
  only('gemini_api_key', 'fal_api_key', 'replicate_api_key');
  const made = (model: string, reference = ivo()) => sheets.planCharacterSheet(reference, model).request.model;
  assert.equal(made('auto'), app.models.sheetModelOf(ivo(), 'auto'));
  assert.notEqual(made('auto'), 'auto');
  assert.throws(() => made('qwen-multiangle'), /only makes angles.*Nothing was sent/);
  assert.throws(() => made('gpt-image-26-flare-fal'), /does not make these images/, 'it would drop the main image');
  // With a moodboard it would edit the moodboard.
  app.session.setStoryBible((bible: object) => ({ ...bible, moodboard: [{ id: 'm', url: MOOD }] }) as never);
  assert.throws(() => made('firered', ivo({ imageUrl: undefined })), /needs an image to start from/);
  setClayImageModel('gpt-image-2-fal');
  assert.throws(() => sheets.creatureStepModels(), /needs an image to start from/);
  assert.equal(sheets.chosenCreatureModels().clay, null);
  setClayImageModel('nano');
  assert.deepEqual(sheets.planCreatureStep(ivo(), { concept: 'A troll' }, 'clay').request.images, [], 'the clay is only a shape: the moodboard stays here');
  assert.equal(plan().images.length, 2);
  setClayImageModel('project');
  app.session.setStoryBible((bible: object) => ({ ...bible, moodboard: [] }) as never);
});

test('no sheet nor angle from the picture of a minor in swimwear, also when the age changes while it is asked', async () => {
  only('gemini_api_key');
  setSheetImageModel('nano');
  const words = { prompt: 'A girl in a red bikini', description: 'A girl in a red bikini' };
  app.session.resetReferences([ivo({ ...words, baseAge: 12 })]);
  assert.throws(() => plan(ivo({ ...words, baseAge: 12 })), /18/, 'the text of the sheet does not say what the picture shows');
  await sheets.handleGenerateCharacterAngles('c1');
  assert.equal(hub.now().openReview, null);
  app.session.resetReferences([ivo({ ...words, baseAge: 30 })]);
  const asked = sheets.planCharacterSheet(ivo({ ...words, baseAge: 30 }));
  app.session.resetReferences([ivo({ ...words, baseAge: 12 })]);
  await assert.rejects(asked.render({ text: asked.request.prompt, excluded: [] }), /18/);
  const grown = ivo({ ...words, baseAge: 30 });
  await assert.rejects(sheets.generateAnglesForCharacter(grown, sheets.planCharacterAngles(grown)), /18/, 'the angles too');
  assert.equal(app.requests.length, 0);
  app.session.resetReferences([]);
  setSheetImageModel('project');
});

test('a project file with a number where words go does not close the window', () => {
  const odd = ivo({ prompt: 'A pilot in his uniform', outfits: [{ id: 'o', name: 'x', description: 123 }], consistencyLocks: [7], consistencyNotes: 5 });
  assert.equal(typeof app.models.sheetPrompt(odd, true), 'string');
});

test('the price of the tab is the one of the review', () => {
  only('gemini_api_key', 'fal_api_key');
  for (const model of ['nano', 'seedream-v55-edit-fal', 'nano-banana-2-fal']) {
    setSheetImageModel(model);
    const { label } = app.models.describeSheetModel(app.models.sheetModelOf(ivo()), PIXEL).priceOf('16:9')!;
    assert.ok(label, model);
    assert.ok(JSON.stringify(plan()).includes(label), `${model}: ${label}`);
  }
  setSheetImageModel('project');
  setClayImageModel('project');
});

test('every paid step of the workshop says the price of its review (#239)', () => {
  only('gemini_api_key', 'fal_api_key');
  const material = { id: 'm', part: 'horn', material: 'bone', url: MOOD };
  const creature = { concept: 'a demon', clayUrl: PIXEL, faceUrl: `${MOOD}#face`, materials: [material] };
  const monster = ivo({ isCreature: true, creature });
  const { photo, combine } = app.models.creaturePrices(monster);
  for (const [step, price] of [['face', photo], ['material', photo], ['combine', combine]] as const) {
    const { request } = sheets.planCreatureStep(monster, creature, step, { materialId: 'm' });
    assert.ok(price?.label, step);
    assert.equal(request.costPerTake, price.label, step);
  }
  assert.ok(app.models.creaturePrices(ivo()).combine?.label, 'a new character has no workshop yet');
});

test('a chosen model is kept; the fal one that older versions saved by themselves is not a choice', () => {
  const read = () => app.prefs.savedSheetModel('character_sheet_model', 'seedream-v55-edit-fal');
  const save = (before: string | null, now: string | null) => { for (const [key, value] of [['v1', before], ['v2', now]]) { if (value === null) localStorage.removeItem(`character_sheet_model_${key}`); else localStorage.setItem(`character_sheet_model_${key}`, value!); } };
  for (const [before, now, expected] of [
    [null, null, 'project'], ['seedream-v55-edit-fal', null, 'project'], ['gpt-image-2-fal', null, 'gpt-image-2-fal'],
    ['gpt-image-2-fal', 'seedream-v55-edit-fal', 'seedream-v55-edit-fal'], ['project', null, 'project'], [null, 'no-such-model', 'project'],
  ] as const) { save(before, now); assert.equal(read(), expected, `${before} / ${now}`); }
  // Saved only when it is chosen: preferences taken later from the old desktop app still count.
  save(null, null);
  app.prefs.saveSheetModel('character_sheet_model', 'seedream-v55-edit-fal', 'project');
  assert.equal(localStorage.getItem('character_sheet_model_v2'), null);
  save('gpt-image-2-fal', null);
  app.prefs.saveSheetModel('character_sheet_model', 'seedream-v55-edit-fal', 'project');
  assert.equal(read(), 'project');
  save(null, null);
});
