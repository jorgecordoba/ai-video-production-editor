// Making an angle or an outfit never throws away a picture, and Simple keeps what is in use (#234).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startHeadlessApp } from '../../tests/support/headless-app.mjs';
import type { ReferenceItem } from '../types.ts';

const app = await startHeadlessApp({
  session: 'project/session.ts', state: 'hub/state.ts', angles: 'hub/characterAngles.ts', sheets: 'hub/characterSheets.ts', outfitAngles: 'hub/outfitAngles.ts',
  outfits: 'hub/outfits.ts', parts: 'hub/castParts.ts', mode: 'app/appState.ts', wardrobe: 'hub/wardrobe.ts', status: 'hub/status.ts', lists: 'utils/savedLists.ts',
});
const { missingAngles, presetOfAngle, viewsNotMade, withNewAngles } = app.angles;
localStorage.setItem('fal_api_key', 'fake');
app.state.setAngleImageModelState('seedream-v55-edit-fal');
app.state.setOutfitImageModelState('seedream-v55-edit-fal');
app.state.setReferenceAspectRatio('16:9');
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const view = (id: string, url: string, more: object = {}) => ({ id, angleId: id, label: id, url, ...more });
const person = (more: object = {}) => ({ id: 'c1', type: 'character', name: 'Marta', prompt: 'A sailor', description: '', baseAge: 40, imageUrl: 'main', imageVersions: ['old', 'main'], ...more }) as unknown as ReferenceItem;

test('a new view is added: the others and the main image stay', () => {
  const made = withNewAngles(person({ multiAngleMeta: [view('left', 'l1')] }), [view('back', 'b1')], 'Model');
  assert.deepEqual(made.multiAngleMeta?.map(({ url }: { url: string }) => url), ['l1', 'b1']);
  assert.deepEqual([made.imageUrl, made.imageVersions, made.generatedBy], ['main', ['old', 'main'], undefined]);
});

test('a view made again takes its own place and name, also when it was the main image', () => {
  const before = person({ imageUrl: 'l1', imageVersions: ['main', 'l1'], multiAngleStale: true, multiAngleMeta: [{ ...view('left', 'l1'), id: 'angle-7', label: 'My left' }, view('back', 'b1')] });
  const one = withNewAngles(before, [view('left', 'l2')], 'Model');
  assert.equal(one.imageUrl, 'l1');
  assert.deepEqual(one.multiAngleMeta?.map(({ id, label, url }: { id: string; label: string; url: string }) => [id, label, url]), [['angle-7', 'My left', 'l2'], ['back', 'back', 'b1']]);
  assert.equal(one.multiAngleStale, true, 'the other one is still old');
  assert.equal(withNewAngles(before, [view('left', 'l2'), view('back', 'b2')], 'Model').multiAngleStale, undefined);
});

test('what a view shows is known from its angle before its name, and an unknown one is not guessed', () => {
  assert.equal(presetOfAngle(view('custom-1', 'x', { label: 'Back', yaw: 30, pitch: 0 }))?.yaw, 30);
  assert.equal(presetOfAngle({ id: 'angle-0', label: 'Left Side', url: 'x' })?.yaw, -90);
  assert.equal(presetOfAngle({ id: 'angle-0', label: 'Angle 1', url: 'x' }), null);
  assert.deepEqual(missingAngles(person({ multiAngleMeta: [{ id: 'angle-0', label: 'Left Side', url: 'x' }] })).map(({ id }: { id: string }) => id), ['right', 'back', 'face-closeup']);
  const custom = { id: 'custom-2', label: 'Front (10°/5°)', yaw: 10, pitch: 5 };
  assert.deepEqual(viewsNotMade(person({ multiAngleMeta: [view('custom-1', 'x', { label: custom.label, yaw: 10, pitch: 5 })] }), [custom]), [custom]);
});

test('views made from a main image that was changed meanwhile are out of date', () => {
  assert.equal(withNewAngles(person(), [view('left', 'l1')], 'Model', 'before').multiAngleStale, true);
  assert.equal(withNewAngles(person(), [view('left', 'l1')], 'Model', 'main').multiAngleStale, undefined);
});

test('a plan does not replace outfits while a piece of them is being made', async () => {
  const character = person({ imageUrl: PIXEL, outfits: [{ id: 'o1', name: 'Coat', prompt: 'a coat', garmentPieces: [{ id: 'g', category: 'top', isGenerating: true }] }] });
  app.session.resetReferences([character]);
  const plan = [{ id: 'o2', name: 'New', prompt: 'a dress' }] as never;
  await assert.rejects(app.outfits.confirmPlannedOutfits([{ character, outfits: plan }]), /being made/);
  await assert.rejects(app.outfits.renderPlannedOutfits(character, plan, () => true), /being made/);
  assert.equal(app.session.projectStore.now().references[0].outfits![0].id, 'o1');
});

test('another picture of an outfit keeps the one before and its angles', () => {
  app.session.resetReferences([person({ outfits: [{ id: 'o1', name: 'Coat', prompt: 'a coat', imageUrl: 'one', multiAngleUrls: ['side'] }] })]);
  const outfit = () => app.session.projectStore.now().references[0].outfits![0];
  app.outfits.setOutfitImage('c1', 'o1', 'two');
  assert.deepEqual([outfit().imageUrl, outfit().multiAngleUrls], ['two', ['side', 'one']]);
  app.outfits.setOutfitImage('c1', 'o1', 'side');
  assert.deepEqual([outfit().imageUrl, outfit().multiAngleUrls], ['side', ['one', 'two']]);
});

test('an outfit just added is not worn in a shot until something is written in it', () => {
  app.session.resetReferences([person()]);
  app.outfits.addOutfit('c1');
  const [character] = app.session.projectStore.now().references;
  assert.equal(character.outfits!.length, 1);
  assert.equal(app.wardrobe.pickOutfitForShot({ shot: 1, prompt: 'Marta walks' } as never, character), null);
  app.outfits.removeOutfit('c1', character.outfits![0].id);
  assert.deepEqual(app.session.projectStore.now().references[0].outfits, []);
});

test('the angles of everyone: only the missing ones are asked for', async () => {
  const all = ['left', 'right', 'back', 'face-closeup'].map((id) => view(id, PIXEL));
  app.session.resetReferences([person({ imageUrl: PIXEL, multiAngleMeta: all }), person({ id: 'c2', name: 'Iris', imageUrl: PIXEL, multiAngleMeta: all.slice(0, 3) })]);
  app.requests.length = 0;
  const run = app.outfitAngles.handleGenerateAllCharacterAngles();
  for (let tries = 0; tries < 200 && !app.state.hub.now().openReview; tries += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  const { openReview } = app.state.hub.now();
  assert.ok(openReview, 'no review opened');
  const text = JSON.stringify(openReview);
  assert.match(text, /Iris/);
  assert.doesNotMatch(text, /Marta/);
  assert.doesNotMatch(text, /Left Side/);
  if (openReview.kind === 'one') openReview.resolve({ approved: false, excludedUrls: [], prompt: '' } as never); else openReview.resolve(false);
  await run;
  assert.deepEqual(app.requests, []);
});

test('Simple shows the basics of a character, what it has and what is open; Pro shows all', () => {
  const tabs = (character: ReferenceItem, open = 'portrait') => app.parts.sheetParts(character, open as never).map(({ tab }: { tab: string }) => tab);
  app.mode.setUiMode('beginner');
  assert.deepEqual(tabs(person()), ['portrait', 'profile']);
  assert.deepEqual(tabs(person({ multiAngleMeta: [view('left', 'l1')], ageVariants: [{ id: 'a' }] })), ['portrait', 'angles', 'ages', 'profile']);
  assert.deepEqual(tabs(person({ swimsuitBaseUrl: 'x' }), 'sheet'), ['portrait', 'sheet', 'outfits', 'profile']);
  assert.deepEqual(tabs(person({ turnaroundUrls: { front: 'x' } })), ['portrait', 'sheet', 'profile']);
  assert.deepEqual(tabs(person({ isCreature: true })), ['portrait', 'profile', 'creature']);
  app.mode.setUiMode('pro');
  assert.deepEqual(tabs(person()), ['portrait', 'angles', 'sheet', 'outfits', 'ages', 'profile']);
});

test('no picture of swimwear is turned, chosen or made for who is not known to be an adult', async () => {
  const bikini = { id: 'o1', name: 'Beach', prompt: 'a red bikini', imageUrl: PIXEL, multiAngleUrls: ['earlier'] };
  const raincoat = { ...bikini, name: 'Coat', prompt: 'a raincoat', hasSwimwearPicture: true };
  app.requests.length = 0;
  const outfit = () => app.session.projectStore.now().references[0].outfits![0];
  const refusal = async (baseAge: number | undefined, worn: object, click: () => unknown) => {
    app.status.setError(null);
    app.session.resetReferences([person({ imageUrl: PIXEL, baseAge, outfits: [worn] })]);
    let isDone = false;
    void Promise.resolve(click()).then(() => { isDone = true; });
    while (!isDone && !app.state.hub.now().openReview) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(app.state.hub.now().openReview, null, 'it asked');
    return String(app.state.hub.now().error);
  };
  for (const baseAge of [9, undefined]) for (const worn of [bikini, raincoat]) {
    assert.match(await refusal(baseAge, worn, () => app.outfitAngles.handleGenerateOutfitAngles('c1', 'o1')), /swimwear or underwear/);
    assert.match(await refusal(baseAge, worn, () => app.outfits.pickOutfitImage(app.session.projectStore.now().references[0], outfit(), 'earlier')), /swimwear or underwear/);
    assert.equal(outfit().imageUrl, PIXEL);
  }
  const dressed = { ...bikini, prompt: 'a coat', garmentPieces: [{ id: 'g', category: 'top', prompt: 'a top', referenceUrls: [PIXEL], hasSwimwearPicture: true }] };
  assert.match(await refusal(9, dressed, () => app.outfits.handleRegenerateOutfitImage('c1', 'o1')), /swimwear or underwear/);
  assert.match(await refusal(9, bikini, () => app.outfits.handleGenerateOutfitGarmentPiece('c1', 'o1', 'top')), /swimwear or underwear/);
  assert.deepEqual(app.requests, []);
  // The mark is of what the picture was made from, and stays when the text changes.
  app.session.resetReferences([person({ outfits: [{ ...bikini, imageUrl: undefined }] })]);
  app.outfits.setOutfitImage('c1', 'o1', 'made', 'a red bikini');
  assert.equal(outfit().hasSwimwearPicture, true);
  app.outfits.pickOutfitImage(app.session.projectStore.now().references[0], outfit(), 'earlier');
  assert.equal(outfit().imageUrl, 'earlier', 'an adult may');
});

test('a picture saved before the mark gets it from its text when the project opens', () => {
  const [saved] = app.lists.referencesOf([{ id: 'c1', outfits: [{ id: 'o1', prompt: 'a red bikini', imagePath: 'a.png' }, { id: 'o2', prompt: 'a coat', imagePath: 'b.png', garmentPieces: [{ category: 'top', prompt: 'ｂｉｋｉｎｉ top', referencePaths: ['c.png'] }] }] }]) as unknown as ReferenceItem[];
  assert.deepEqual(saved.outfits!.map(({ hasSwimwearPicture }) => hasSwimwearPicture), [true, undefined]);
  assert.equal(saved.outfits![1].garmentPieces![0].hasSwimwearPicture, true);
});

test('one character whose angles are refused is not in the list of the others, and it is said', async () => {
  const child = person({ id: 'c2', name: 'Leo', baseAge: 9, imageUrl: PIXEL, consistencyLocks: ['red swimsuit'] });
  app.status.setError(null);
  app.session.resetReferences([person({ imageUrl: PIXEL }), child]);
  const run = app.outfitAngles.handleGenerateAllCharacterAngles();
  while (!app.state.hub.now().openReview) await new Promise((resolve) => setTimeout(resolve, 5));
  const review = app.state.hub.now().openReview!;
  assert.doesNotMatch(JSON.stringify(review), /Leo/);
  (review.resolve as (answer: unknown) => void)(false);
  await run;
  app.session.resetReferences([child]);
  await app.outfitAngles.handleGenerateAllCharacterAngles();
  assert.match(String(app.state.hub.now().error), /Leo.*swimwear/);
});

test('damaged lists: a view is paid once, and a text that is a number can be drawn', () => {
  const twice = person({ multiAngleMeta: [view('left', 'a'), { ...view('left', 'b'), id: 'other' }] });
  assert.equal(app.angles.repeatableAngles(twice).length, 1);
  const [fixed] = app.lists.referencesOf([{ id: 'c1', outfits: [{ id: 'o1', prompt: 5, garmentPieces: [{ category: 'top', prompt: 5, name: {} }] }] }]) as unknown as ReferenceItem[];
  assert.deepEqual([fixed.outfits![0].prompt, fixed.outfits![0].garmentPieces![0].prompt, fixed.outfits![0].garmentPieces![0].name], ['5', '5', '']);
});
