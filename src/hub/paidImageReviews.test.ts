// Every button that pays for an image (#38), run without its page (#112): it asks before anything leaves,
// a refusal sends nothing, and a second click while it asks does nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startHeadlessApp } from '../../tests/support/headless-app.mjs';
import type { ReferenceItem, ShotPrompt } from '../types.ts';

const app = await startHeadlessApp({
  session: 'project/session.ts', state: 'hub/state.ts', ages: 'hub/ageVariants.ts', angles: 'hub/angles.ts', outfits: 'hub/outfits.ts',
  sheets: 'hub/characterSheets.ts', outfitAngles: 'hub/outfitAngles.ts', shotImage: 'hub/shotImage.ts', shotAngle: 'hub/shotAngle.ts', marketing: 'hub/marketing.ts', automation: 'hub/automation.ts', status: 'hub/status.ts', concepts: 'hub/concepts.ts', referenceRender: 'hub/referenceRender.ts', models: 'hub/models.ts', prompts: 'hub/prompts/references.ts',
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
const person = (id: string, more: object = {}) => ({ id, type: 'character', name: 'Marta', prompt: 'A sailor, 40 years old', description: 'A sailor, 40 years old', baseAge: 40, imageUrl: PIXEL, outfits: [outfit], ...more }) as unknown as ReferenceItem;
const open = (references: ReferenceItem[]) => {
  app.session.resetReferences(references);
  app.session.resetShotPrompts([{ shot: 1, scene: 1, prompt: 'The harbour', description: 'The harbour', imageUrl: PIXEL } as unknown as ShotPrompt]);
  app.session.setStoryBible({ ...app.session.INITIAL_BIBLE, title: 'P', script: 'INT. HOUSE\nMARTA wears a coat.', extraAssets: { assets: [{ id: 'poster', name: 'Poster', type: 'poster', prompt: 'A poster', aspectRatio: '16:9', imageUrl: null }] } } as never);
};
const turn = () => new Promise((resolve) => setTimeout(resolve, 5));
const review = async () => {
  for (let tries = 0; tries < 200; tries += 1) {
    const { openReview } = hub.now();
    if (openReview) {
      return { answer: (approved: boolean) => (openReview.kind === 'one' ? openReview.resolve({ approved, excludedUrls: [], prompt: openReview.request.prompt } as never) : openReview.resolve(approved)) };
    }
    await turn();
  }
  throw new Error(`No review opened: ${hub.now().error || 'no message'}`);
};

const twoAges = { ageVariants: [{ id: 'a8', label: 'Young', age: 24, imageUrl: null }, { id: 'a9', label: 'Old', age: 72, imageUrl: null }] };
const { ages, angles, outfits, sheets, outfitAngles, shotImage, shotAngle, marketing } = app;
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
  ['a new angle of a shot', () => shotAngle.handleRegenerateShotAngle(1)],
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
    assert.ok(hub.now().openReview, 'the second click does not take the window away');
    asked.answer(false);
    await run;
    await turn();
    assert.equal(hub.now().openReview, null, 'the second click asked nothing');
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
  app.requests.length = 0;
  for (const more of [{ prompt: 'A girl, 9 years old', description: '', baseAge: undefined }, { baseAge: undefined }, { baseAge: 9 }]) {
    open([person('c1', more)]);
    await outfits.handleGenerateCharacterSwimsuitBase('c1');
    assert.equal(hub.now().openReview, null);
    assert.match(String(hub.now().error), /18/);
    // Neither an outfit of swimwear, nor a body base made before the age was known.
    const beach = { ...outfit, prompt: 'wearing a red bikini', clothingReferenceUrls: ['ref.png'] };
    open([person('c1', { ...more, swimsuitBaseUrl: 'body.png', outfits: [beach] })]);
    await outfits.handleRegenerateOutfitImage('c1', outfit.id);
    assert.equal(hub.now().openReview, null);
    assert.match(String(hub.now().error), /swimwear or underwear/);
    assert.equal(outfits.collectOutfitReferenceUrls(person('c1', { ...more, swimsuitBaseUrl: 'body.png' }), beach).includes('body.png'), false);
    assert.equal(outfits.collectOutfitReferenceUrls(person('c1', { swimsuitBaseUrl: 'body.png' }), beach).includes('body.png'), true);
  }
  assert.deepEqual(app.requests, []);
  // The neutral base asks for underwear or swimwear: not even when it was chosen by hand.
  const mode = (description: string, baseAge?: number) => app.prompts.resolveBaseReferenceMode({ ...person('c1', { prompt: description, description, baseAge }), baseReferenceMode: 'neutral' } as never);
  assert.deepEqual([mode('A girl, 9 years old'), mode('A sailor, 40 years old'), mode('A sailor', 40)], ['outfit', 'outfit', 'neutral']);
});

test('no image of a character of unknown age, or shown under 18, is made from a text with swimwear (#234)', async () => {
  const bikini = { prompt: 'A sailor in a red bikini', description: '' };
  const young = { ageVariants: [{ id: 'a8', label: 'Child', age: 10, imageUrl: null }] };
  const image = () => app.referenceRender.generateConceptReferenceImage('c1', app.prompts.composeCharacterBaseReferencePrompt);
  app.requests.length = 0;
  for (const [more, click] of [
    [{ baseAge: 9 }, image], [{ baseAge: undefined }, image], [{ baseAge: undefined, imageUrl: null }, () => app.concepts.runGenerateProjectConcepts()],
    [{ baseAge: 9, imageUrl: null }, () => sheets.handleGenerateCharacterSheet('c1')],
    [{ baseAge: 40, ...young }, () => ages.generateAgeVariant('c1', 'a8')],
    [{ baseAge: 9, consistencyLocks: ['red bikini'] }, () => sheets.handleGenerateCharacterAngles('c1')],
    [{ baseAge: 9, consistencyLocks: ['red bikini'], outfits: [outfit] }, () => outfitAngles.handleGenerateOutfitAngles('c1', 'o1')],
    [{ baseAge: 9, isCreature: true }, () => sheets.handleCreatureStep('c1', 'clay')],
  ] as Array<[object, () => Promise<unknown>]>) {
    app.status.setError(null);
    open([person('c1', { ...bikini, outfits: [], ...more })]);
    let isDone = false;
    void click().catch(() => {}).then(() => { isDone = true; });
    while (!isDone && !hub.now().openReview) await turn();
    assert.equal(hub.now().openReview, null, `it asked: ${JSON.stringify(more)}`);
    assert.match(String(hub.now().error), /swimwear or underwear/, JSON.stringify(more));
  }
  assert.deepEqual(app.requests, []);
  // An adult is asked about as always.
  open([person('c1', { ...bikini, baseAge: 40 })]);
  const adult = image();
  (await review()).answer(false);
  await adult;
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

test('a click and an agent never pay for the same image twice (#113)', async () => {
  const { projectAutomation: agent } = app.automation;
  const place = person('e1', { type: 'environment', name: 'Harbour', outfits: [] });
  const both: Array<[string, () => Promise<unknown>, () => Promise<unknown>, ReferenceItem[]]> = [
    ['the sheet', () => sheets.handleGenerateCharacterSheet('c1'), () => agent.generateCharacterSheet({ referenceId: 'c1' }), [person('c1')]],
    ['an outfit', () => outfits.handleRegenerateOutfitImage('c1', 'o1'), () => agent.renderOutfit({ characterId: 'c1', outfitId: 'o1' }), [person('c1')]],
    ['the outfits', () => outfits.handleGenerateCharacterOutfits('c1'), () => agent.planOutfits({ characterId: 'c1' }), [person('c1')]],
    ['the angles', () => angles.handleGenerateReferenceAngles('e1'), () => agent.generateEnvironmentAngles({}), [place]],
  ];
  for (const [name, click, ask, references] of both) {
    // The agent first: the click asks nothing and sends nothing.
    open(references);
    app.requests.length = 0;
    let end = (_: unknown) => {};
    app.answers.fetch = () => new Promise((resolve) => { end = resolve; });
    const made = ask().catch(() => undefined);
    for (let tries = 0; tries < 200 && !app.requests.length; tries += 1) await turn();
    const sent = app.requests.length;
    assert.ok(sent > 0, `${name}: the agent sent it`);
    await click();
    assert.equal(hub.now().openReview, null, `${name}: the click asked`);
    assert.equal(app.requests.length, sent, `${name}: the click paid`);
    app.answers.fetch = () => ({ error: 'broken' });
    end({ error: 'broken' });
    await made;

    // The click first, still asking: the agent is told.
    open(references);
    app.answers.fetch = (url: string) => (isPlan(url) ? plan : null);
    const clicked = click();
    const asked = await review();
    app.requests.length = 0;
    await assert.rejects(ask(), /already being generated/, name);
    assert.deepEqual(app.requests, [], `${name}: the agent paid`);
    asked.answer(false);
    await clicked;
  }
});

test('all the ages and one of them: the same image is not asked for twice (#113)', async () => {
  open([person('c1', twoAges)]);
  app.answers.fetch = null;
  app.requests.length = 0;
  const all = ages.generateAllAgeVariants('c1');
  const asked = await review();
  await ages.generateAgeVariant('c1', 'a8');
  asked.answer(false);
  await all;
  await turn();
  assert.equal(hub.now().openReview, null, 'the one asked nothing');
  assert.deepEqual(app.requests, []);
});

test('Concept: a card that "Generate all" is making is not paid again by a click or an agent (#113)', async () => {
  open([person('c1', { imageUrl: null, outfits: [] })]);
  app.requests.length = 0;
  let end = (_: unknown) => {};
  app.answers.fetch = () => new Promise((resolve) => { end = resolve; });
  const all = app.concepts.runGenerateProjectConcepts().catch(() => undefined);
  for (let tries = 0; tries < 200 && !app.requests.length; tries += 1) await turn();
  const sent = app.requests.length;
  assert.ok(sent > 0);
  await app.referenceRender.generateConceptReferenceImage('c1', () => 'A sailor');
  assert.equal(hub.now().openReview, null);
  await assert.rejects(app.automation.projectAutomation.generateReferenceImage({ referenceId: 'c1' }), /already being generated/);
  assert.equal(app.requests.length, sent);
  app.answers.fetch = () => ({ error: 'broken' });
  end({ error: 'broken' });
  await all;
});

test('a new angle of a shot whose frame is still being read when another project opens is not paid (#113)', async () => {
  open([person('c1')]);
  app.session.setShotPrompts((all: ShotPrompt[]) => all.map((entry) => ({ ...entry, imageUrl: 'https://cdn.example.com/slow.png' })));
  app.requests.length = 0;
  let give = (_: unknown) => {};
  app.answers.fetch = (url: string) => (url.includes('slow.png') ? new Promise((resolve) => { give = resolve; }) : null);
  const run = shotAngle.handleRegenerateShotAngle(1);
  (await review()).answer(true);
  for (let tries = 0; tries < 200 && !app.requests.length; tries += 1) await turn();
  app.session.nextProjectSession();
  give(new Response(Buffer.from(PIXEL.split(',')[1], 'base64'), { headers: { 'content-type': 'image/png' } }));
  await run;
  assert.deepEqual(app.requests.filter(({ url }) => !url.includes('slow.png')), []);
});

test('an outfit that waits its turn in a set is not paid for by an agent meanwhile (#113 review)', async () => {
  const second = { ...outfit, id: 'o2', name: 'Suit' };
  open([person('c1', { outfits: [outfit, second] })]);
  app.requests.length = 0;
  let end = (_: unknown) => {};
  app.answers.fetch = () => new Promise((resolve) => { end = resolve; });
  const set = outfits.renderPlannedOutfits(person('c1'), [outfit, second] as never, () => true);
  for (let tries = 0; tries < 200 && !app.requests.length; tries += 1) await turn();
  await assert.rejects(app.automation.projectAutomation.renderOutfit({ characterId: 'c1', outfitId: 'o2' }), /already being generated/);
  assert.equal(app.requests.length, 1);
  app.answers.fetch = () => ({ error: 'broken' });
  end({ error: 'broken' });
  await set;
});

test('an agent hears about its own reference image and its own outfits, not about another error (#113 review)', async () => {
  const agent = app.automation.projectAutomation;
  open([person('c1', { imageUrl: null, outfits: [] })]);
  let end = (_: unknown) => {};
  app.requests.length = 0;
  app.answers.fetch = (url: string) => (url.startsWith('https://cdn.example.com/') ? new Response(Buffer.from(PIXEL.split(',')[1], 'base64'), { headers: { 'content-type': 'image/png' } }) : new Promise((resolve) => { end = resolve; }));
  const making = agent.generateReferenceImage({ referenceId: 'c1' });
  for (let tries = 0; tries < 200 && !app.requests.length; tries += 1) await turn();
  app.status.setError('A shot failed elsewhere.');
  end({ images: [{ url: 'https://cdn.example.com/made.png' }] });
  await making;
  assert.ok(app.session.projectStore.now().references[0].imageUrl);

  app.answers.fetch = () => null;
  await assert.rejects(agent.generateReferenceImage({ referenceId: 'c1' }), /no network/);
  open([person('c1', { imageUrl: null })]);
  await assert.rejects(agent.planOutfits({ characterId: 'c1' }), /Generate a base character image/);
});

test('Concept, "Generate all": one batch at a time, and a card made while its review was open is not paid again (#113 review)', async () => {
  open([person('c1', { imageUrl: null, outfits: [] }), person('c2', { imageUrl: null, outfits: [] })]);
  app.requests.length = 0;
  app.answers.fetch = (url: string) => (url.startsWith('https://cdn.example.com/') ? new Response(Buffer.from(PIXEL.split(',')[1], 'base64'), { headers: { 'content-type': 'image/png' } }) : { images: [{ url: 'https://cdn.example.com/made.png' }] });
  const all = app.concepts.handleGenerateAllConcepts();
  const asked = await review();
  await app.concepts.handleGenerateAllConcepts();
  await app.automation.projectAutomation.generateReferenceImage({ referenceId: 'c1' });
  const paid = () => app.requests.filter(({ url }) => !url.startsWith('https://cdn.example.com/')).length;
  assert.equal(paid(), 1);
  asked.answer(true);
  await all;
  await turn();
  assert.equal(paid(), 2, 'only the other one');
  assert.equal(hub.now().openReview, null, 'the second click asked nothing');
  await assert.rejects(app.automation.projectAutomation.generateReferenceImage({ referenceId: 'nobody' }), /Unknown reference/);
});
