// Every button that pays for an image (#38), run without its page (#112): it asks before anything leaves,
// a refusal sends nothing, and a second click while it asks does nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startHeadlessApp } from '../../tests/support/headless-app.mjs';
import type { ReferenceItem, ShotPrompt } from '../types.ts';

const app = await startHeadlessApp({
  session: 'project/session.ts', state: 'hub/state.ts', ages: 'hub/ageVariants.ts', angles: 'hub/angles.ts', outfits: 'hub/outfits.ts',
  sheets: 'hub/characterSheets.ts', outfitAngles: 'hub/outfitAngles.ts', shotImage: 'hub/shotImage.ts', marketing: 'hub/marketing.ts', models: 'hub/models.ts', prompts: 'hub/prompts/references.ts',
});
const { hub } = app.state;
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
for (const key of ['fal_api_key', 'replicate_api_key', 'replicate_api_token', 'gemini_api_key', 'openai_api_key', 'xai_api_key', 'byteplus_api_key', 'machgen_api_key']) localStorage.setItem(key, 'fake');
app.state.setReferenceImageModel('nano-banana-2-fal');
app.state.setAngleImageModelState('seedream-v55-edit-fal');
app.state.setOutfitImageModelState('seedream-v55-edit-fal');
app.state.setMarketingImageModel('nano-banana-2-fal');
app.state.setReferenceAspectRatio('16:9');

const outfit = { id: 'o1', name: 'Raincoat', description: 'A yellow raincoat', prompt: 'yellow raincoat', imageUrl: PIXEL, garmentPieces: [{ category: 'top', prompt: 'coat', referenceUrls: [PIXEL] }] };
const person = (id: string, more: object = {}) => ({ id, type: 'character', name: 'Marta', prompt: 'A sailor, 40 years old', description: 'A sailor, 40 years old', imageUrl: PIXEL, outfits: [outfit], ...more }) as unknown as ReferenceItem;
const open = (references: ReferenceItem[]) => {
  app.session.resetReferences(references);
  app.session.resetShotPrompts([{ shot: 1, scene: 1, prompt: 'The harbour', description: 'The harbour', imageUrl: PIXEL } as unknown as ShotPrompt]);
  app.session.setStoryBible({ ...app.session.INITIAL_BIBLE, title: 'P', script: 'INT. HOUSE\nMARTA wears a coat.', extraAssets: { assets: [{ id: 'poster', name: 'Poster', type: 'poster', prompt: 'A poster', aspectRatio: '16:9', imageUrl: null }] } } as never);
};
const turn = () => new Promise((resolve) => setTimeout(resolve, 5));
const review = async () => {
  for (let tries = 0; tries < 200; tries += 1) {
    const { filmingReview, filmingBatchReview } = hub.now();
    if (filmingReview || filmingBatchReview) {
      return { answer: (approved: boolean) => (filmingReview ? filmingReview.resolve({ approved, excludedUrls: [], prompt: filmingReview.request.prompt } as never) : filmingBatchReview!.resolve(approved)) };
    }
    await turn();
  }
  throw new Error(`No review opened: ${hub.now().error || 'no message'}`);
};

const twoAges = { ageVariants: [{ id: 'a8', label: 'Young', age: 24, imageUrl: null }, { id: 'a9', label: 'Old', age: 72, imageUrl: null }] };
const { ages, angles, outfits, sheets, outfitAngles, shotImage, marketing } = app;
/** Planning an outfit or a location asks the text AI: that is the only request allowed before the review. */
const plan = { candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify({ outfits: [{ name: 'Coat', description: 'A coat', prompt: 'a coat' }] }) }] } }] };
const BUTTONS: Array<[string, () => Promise<unknown>, { references?: ReferenceItem[]; planned?: true }?]> = [
  ['one age', () => ages.generateAgeVariant('c1', 'a8'), { references: [person('c1', twoAges)] }],
  ['all ages', () => ages.generateAllAgeVariants('c1'), { references: [person('c1', twoAges)] }],
  ['angles of a prop', () => angles.handleGenerateReferenceAngles('p1'), { references: [person('p1', { type: 'product', outfits: [] })] }],
  ['angles of all props', () => angles.handleGenerateAllReferenceAngles('product'), { references: [person('p1', { type: 'product' }), person('p2', { type: 'product' })] }],
  ['a garment', () => outfits.handleGenerateOutfitGarmentPiece('c1', 'o1', 'top')],
  ['a garment from text', () => outfits.handleGenerateOutfitGarmentPiece('c1', 'o1', 'shoes')],
  ['the body base', () => outfits.handleGenerateCharacterSwimsuitBase('c1')],
  ['the outfits of a character', () => outfits.handleGenerateCharacterOutfits('c1'), { planned: true }],
  ['one outfit again', () => outfits.handleRegenerateOutfitImage('c1', 'o1')],
  ['the character sheet', () => sheets.handleGenerateCharacterSheet('c1')],
  ['the angles of a character', () => sheets.handleGenerateCharacterAngles('c1')],
  ['a creature step', () => sheets.handleCreatureStep('c1', 'clay')],
  ['the angles of an outfit', () => outfitAngles.handleGenerateOutfitAngles('c1', 'o1')],
  ['the outfits of everyone', () => outfitAngles.handleGenerateSceneWallOutfits(), { planned: true }],
  ['the angles of everyone', () => outfitAngles.handleGenerateAllCharacterAngles(), { references: [person('c1'), person('c2')] }],
  ['a new angle of a shot', () => shotImage.handleRegenerateShotAngle(1)],
  ['a marketing image', () => marketing.handleGenerateMarketingAsset('poster')],
];

const isPlan = (url: string) => /generateContent/.test(url);
for (const [name, click, { references = [person('c1')], planned = undefined } = {}] of BUTTONS) {
  test(`${name}: asks first, once, and sends nothing when refused (#38)`, async () => {
    open(references);
    app.answers.fetch = planned ? (url: string) => (isPlan(url) ? plan : null) : null;
    app.requests.length = 0;
    const paid = () => app.requests.filter(({ url }) => !(planned && isPlan(url)));
    const before = JSON.stringify(app.session.projectStore.now().references.map((ref) => [ref.imageUrl, ref.outfits?.length, ref.characterSheetUrl]));

    const run = click();
    const asked = await review();
    assert.deepEqual(paid(), [], 'nothing leaves before the answer');
    await click();
    assert.ok(hub.now().filmingReview || hub.now().filmingBatchReview, 'the second click does not take the window away');
    asked.answer(false);
    await run;
    await turn();
    assert.equal(hub.now().filmingReview ?? hub.now().filmingBatchReview, null, 'the second click asked nothing');
    assert.deepEqual(paid(), []);
    assert.equal(JSON.stringify(app.session.projectStore.now().references.map((ref) => [ref.imageUrl, ref.outfits?.length, ref.characterSheetUrl])), before);

    const again = click();
    (await review()).answer(true);
    await again;
    assert.ok(paid().length > 0, 'approved: now it is sent');
  });
}

test('an answer that comes after another project was opened sends nothing', async () => {
  open([person('c1')]);
  app.answers.fetch = null;
  app.requests.length = 0;
  const run = sheets.handleGenerateCharacterSheet('c1');
  const asked = await review();
  app.session.nextProjectSession();
  asked.answer(true);
  await run;
  assert.deepEqual(app.requests, []);
});

test('the body base is refused for characters under 18, before any window', async () => {
  open([person('c1', { prompt: 'A girl, 9 years old', description: 'A girl, 9 years old' })]);
  app.requests.length = 0;
  await outfits.handleGenerateCharacterSwimsuitBase('c1');
  assert.equal(hub.now().filmingReview, null);
  assert.match(String(hub.now().error), /18/);
  assert.deepEqual(app.requests, []);
  // The neutral base asks for underwear or swimwear: not even when it was chosen by hand.
  const mode = (description: string) => app.prompts.resolveBaseReferenceMode({ ...person('c1', { prompt: description, description }), baseReferenceMode: 'neutral' } as never);
  assert.deepEqual([mode('A girl, 9 years old'), mode('A sailor, 40 years old')], ['outfit', 'neutral']);
});

test('Marketing: each model of the list has its own way to make the picture, one per approval', async () => {
  const image = { base64: PIXEL.split(',')[1], mimeType: 'image/png' };
  // The app answers with an error of the provider: only what was sent matters here.
  app.answers.fetch = () => new Response('{"detail":"no"}', { status: 400 });
  let sent = 0;
  for (const { id } of app.models.MARKETING_PICKER_OPTIONS) {
    app.requests.length = 0;
    const failure = await marketing.renderMarketingImage(id, 'A poster', '16:9', image, [image]).then(() => '', (error: Error) => String(error?.message ?? error));
    assert.doesNotMatch(failure, /cannot make marketing images here/, `${id} has no branch`);
    if (/removed|shut/i.test(failure)) continue;
    sent += Number(app.requests.length > 0);
    for (const { body } of app.requests) assert.doesNotMatch(body, /"(num_images|num_outputs|numOutputs|n)":\s*([2-9]|1\d)/, `${id}: one image per approval`);
  }
  assert.ok(sent > 10, `${sent} models reached their provider`);
});

test('Marketing, sheet and creature images are stored with an address that survives a restart (#38)', async () => {
  open([person('c1', { creature: { clayUrl: PIXEL, faceUrl: PIXEL } })]);
  // This provider's images arrive as an address of the page (blob:), which is gone after a restart.
  app.state.setSheetImageModel('machgen-hidream-o1');
  app.state.setClayImageModel('machgen-hidream-o1');
  app.state.setMarketingImageModel('machgen-hidream-o1');
  app.answers.fetch = (url: string) => (url.endsWith('/generate') ? { task_id: 't1' } : url.includes('/tasks/') ? { task_id: 't1', status: 'COMPLETED', task_output: { image: '/made.png' } }
    : new Response(Buffer.from(PIXEL.split(',')[1], 'base64'), { headers: { 'content-type': 'image/png' } }));
  const making: Array<Promise<unknown>> = [];
  for (const click of [() => sheets.handleGenerateCharacterSheet('c1'), () => sheets.handleCreatureStep('c1', 'clay'), () => marketing.handleGenerateMarketingAsset('poster')]) {
    making.push(click());
    (await review()).answer(true);
    await turn();
  }
  const byAgent = sheets.renderCharacterSheet(app.session.projectStore.now().references[0]);
  await Promise.all(making);
  const { references: [made], storyBible } = app.session.projectStore.now();
  for (const url of [made.characterSheetUrl, made.creature?.clayUrl, storyBible.extraAssets?.assets[0].imageUrl, await byAgent]) assert.match(String(url), /^data:image\/png/);
  assert.notEqual(storyBible.extraAssets?.assets[0].imageUrl, null);
});
