// Batch in Concept (#237): what it makes is what its window showed, one image after another, and nothing is paid without a prompt that can be read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startHeadlessApp } from '../../tests/support/headless-app.mjs';
import type { ReferenceItem } from '../types.ts';

const app = await startHeadlessApp({
  session: 'project/session.ts', state: 'hub/state.ts', batch: 'hub/conceptBatch.ts', prompts: 'hub/promptWriting.ts', concepts: 'hub/concepts.ts', render: 'hub/referenceRender.ts',
  automation: 'hub/automation.ts', change: 'hub/projectChange.ts', prefs: 'hub/uiPrefs.ts', lists: 'utils/savedLists.ts', ages: 'utils/characterAge.ts',
});
const { hub } = app.state;
const { batch } = app;
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
localStorage.setItem('fal_api_key', 'fake');
localStorage.setItem('gemini_api_key', 'fake');
for (const key of ['replicate_api_key', 'replicate_api_token']) localStorage.setItem(key, 'fake');
app.state.setAngleImageModelState('seedream-v55-edit-fal');
app.state.setReferenceAspectRatio('16:9');

const item = (id: string, more: object = {}) => ({ id, type: 'environment', name: id, description: `About ${id}`, prompt: `Prompt of ${id}`, imageUrl: null, tags: [], ...more }) as unknown as ReferenceItem;
const now = (id: string) => app.session.projectStore.now().references.find((reference) => reference.id === id)!;
const turn = () => new Promise((resolve) => setTimeout(resolve, 5));
const until = async (done: () => unknown, what: string) => { for (let tries = 0; tries < 400; tries += 1) { if (done()) return; await turn(); } assert.fail(what); };
const state = () => hub.now().conceptBatch;
const isPaid = (url: string) => !url.startsWith('https://cdn.example.com/') && !/generateContent/.test(url);
const paid = () => app.requests.filter(({ url }) => isPaid(url));
const picture = () => new Response(Buffer.from(PIXEL.split(',')[1], 'base64'), { headers: { 'content-type': 'image/png' } });
const text = (prompt: string) => ({ candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify({ prompt, tags: [] }) }] }, finishReason: 'STOP' }] });
/** `image`: what the provider of images says. */
const start = (references: ReferenceItem[], image: () => unknown = () => ({ images: [{ url: 'https://cdn.example.com/made.png' }] }), words: () => unknown = () => text('Of AI')) => {
  app.session.nextProjectSession();
  app.session.resetReferences(references);
  app.state.setReferenceImageModel('nano-banana-2-fal');
  app.requests.length = 0;
  app.answers.fetch = (url: string) => (/generateContent/.test(url) ? words() : isPaid(url) ? image() : picture()) as never;
  hub.patch({ conceptBatch: { isOpen: true, step: 'prompts', choice: {}, angles: [], writeEmpty: false, asked: [], making: null, result: null }, promptWriting: {}, promptBatch: null, error: null });
};

test('it makes what has no image, less what is left out, and says how it went', async () => {
  start([item('a'), item('b'), item('c'), item('done', { imageUrl: PIXEL })]);
  batch.chooseReferences(['b'], false);
  const plan = batch.getBatchPlan();
  assert.deepEqual([plan.count, plan.problem, plan.total !== ''], [2, '', true]);
  await batch.generateBatch();
  assert.equal(paid().length, 2);
  assert.deepEqual([now('a'), now('b'), now('c')].map(({ imageUrl }) => Boolean(imageUrl)), [true, false, true]);
  assert.equal(now('done').imageUrl, PIXEL);
  assert.deepEqual(state().result, { made: 2, total: 2, isStopped: false, failed: [] });
  assert.equal(hub.now().isLoading, false, 'the page was blocked');
});

test('nothing is paid with an empty prompt, unless it is asked for; and that is asked for each time', async () => {
  start([item('a', { prompt: ' ' }), item('b')]);
  await batch.generateBatch();
  assert.deepEqual(app.requests, [], 'something was sent');
  batch.setWriteEmpty(true);
  await batch.generateBatch();
  assert.equal(paid().length, 2);
  assert.equal(now('a').prompt, 'Of AI');
  assert.equal(state().writeEmpty, false);
  for (const go of [() => batch.setBatchStep('confirm'), batch.closeConceptBatch, () => batch.openConceptBatch()]) {
    batch.setWriteEmpty(true);
    go();
    assert.equal(state().writeEmpty, false, 'it was remembered');
  }
});

test('a prompt that could not be written is not paid for, and the others go on', async () => {
  start([item('a', { prompt: '' }), item('b')], undefined, () => ({ candidates: [{ content: { role: 'model', parts: [{ text: 'Sorry' }] }, finishReason: 'STOP' }] }));
  batch.setWriteEmpty(true);
  await batch.generateBatch();
  assert.equal(paid().length, 1);
  assert.deepEqual([state().result!.made, state().result!.failed.map(({ id }: { id: string }) => id)], [1, ['a']]);
  assert.equal(batch.stateInBatch(now('a')), 'failed');
});

test('Stop keeps the image being made and starts no other; a second click pays nothing', async () => {
  let end: (value: unknown) => void = () => {};
  start([item('a'), item('b')], () => new Promise((resolve) => { end = resolve; }));
  const work = batch.generateBatch();
  await until(() => paid().length === 1, 'nothing was sent');
  await batch.generateBatch();
  await app.concepts.generateAllConceptsInternal(app.session.projectStore.now().references);
  batch.stopBatch();
  assert.equal(state().making!.isStopping, true);
  end({ images: [{ url: 'https://cdn.example.com/made.png' }] });
  await work;
  assert.equal(paid().length, 1);
  assert.ok(now('a').imageUrl);
  assert.deepEqual([state().making, state().result!.made, state().result!.isStopped], [null, 1, true]);
});

test('one that fails does not stop the others, and is tried again with the next click', async () => {
  let count = 0;
  const answer = () => { count += 1; if (count === 1) throw new Error('The provider said no'); return { images: [{ url: 'https://cdn.example.com/made.png' }] }; };
  start([item('a'), item('b')], answer);
  await batch.generateBatch();
  assert.deepEqual([Boolean(now('a').imageUrl), Boolean(now('b').imageUrl)], [false, true]);
  assert.match(state().result!.failed[0].message, /provider said no/);
  await batch.generateBatch();
  assert.ok(now('a').imageUrl);
  assert.deepEqual(state().result!.failed, []);
});

test('one that has its image is made again only when it is ticked, once, and keeps the one before', async () => {
  start([item('done', { imageUrl: PIXEL, imageVersions: [PIXEL] }), item('other', { imageUrl: PIXEL })]);
  await batch.generateBatch();
  assert.deepEqual(app.requests, []);
  batch.chooseReferences(['done'], true);
  await batch.generateBatch();
  assert.equal(paid().length, 1);
  assert.notEqual(now('done').imageUrl, PIXEL);
  assert.ok(now('done').imageVersions!.includes(PIXEL), 'the image before was lost');
  await batch.generateBatch();
  assert.equal(paid().length, 1, 'it was paid again');
});

test('one made or removed meanwhile is not paid', async () => {
  let end: (value: unknown) => void = () => {};
  start([item('a'), item('b'), item('c'), item('d')], () => new Promise((resolve) => { end = resolve; }));
  const work = batch.generateBatch();
  await until(() => paid().length === 1, 'nothing was sent');
  app.session.setReferences((all: ReferenceItem[]) => all.filter(({ id }) => id !== 'c').map((reference) => (reference.id === 'b' ? { ...reference, imageUrl: PIXEL } : reference)));
  end({ images: [{ url: 'https://cdn.example.com/made.png' }] });
  await until(() => paid().length === 2, 'the last one was not made');
  end({ images: [{ url: 'https://cdn.example.com/made.png' }] });
  await work;
  assert.equal(paid().length, 2);
  assert.equal(now('b').imageUrl, PIXEL);
});

test('another project, or this one read again: nothing goes on, nor is shown as going on', async () => {
  let end: (value: unknown) => void = () => {};
  start([item('a'), item('b')], () => new Promise((resolve) => { end = resolve; }));
  const work = batch.generateBatch();
  await until(() => paid().length === 1, 'nothing was sent');
  app.session.nextProjectSession();
  batch.setWriteEmpty(true);
  batch.stopConceptBatch();
  assert.equal(state().writeEmpty, false);
  app.session.resetReferences([item('new')]);
  assert.equal(state().making, null);
  end({ images: [{ url: 'https://cdn.example.com/made.png' }] });
  await work;
  assert.equal(paid().length, 1);
  assert.deepEqual([state().making, state().result, now('new').imageUrl], [null, null, null]);
});

test('a model that cannot make them says so before anything is paid', async () => {
  start([item('a'), item('done', { imageUrl: PIXEL })]);
  app.state.setReferenceImageModel('qwen');
  assert.match(batch.getBatchPlan().problem, /edits an image, and 1 of these has none/);
  await batch.generateBatch();
  assert.deepEqual(app.requests, []);
  batch.chooseReferences(['a'], false);
  batch.chooseReferences(['done'], true);
  assert.equal(batch.getBatchPlan().problem, '');
  app.state.setReferenceImageModel('grok-image');
  assert.match(batch.getBatchPlan().problem, /cannot run/);
  localStorage.setItem('xai_api_key', 'fake');
  assert.equal(batch.getBatchPlan().problem, '', 'the key put meanwhile is not seen');
  localStorage.removeItem('xai_api_key');
});

test('the image of a character of unknown age is refused with swimwear, for free', async () => {
  start([item('kid', { type: 'character', prompt: 'A sailor in a red bikini' })]);
  await batch.generateBatch();
  assert.deepEqual(app.requests, []);
  assert.match(state().result!.failed[0].message, /swimwear or underwear/);
});

test('the missing angles: only of who was ticked, each one kept and paid once; refused ones are not offered', async () => {
  const all = ['left', 'right', 'back', 'face-closeup'].map((id) => ({ id, angleId: id, label: id, url: PIXEL }));
  const cast = (id: string, more: object = {}) => item(id, { type: 'character', baseAge: 40, imageUrl: PIXEL, ...more });
  start([cast('all', { multiAngleMeta: [...all, { id: 'front', angleId: 'front', label: 'front', url: PIXEL }] }), cast('one', { multiAngleMeta: all.slice(0, 2) }), cast('other'), cast('kid', { baseAge: 9, consistencyLocks: ['red swimsuit'] })]);
  const offered = batch.getAnglesToMake();
  assert.equal(offered.some(({ character }: { character: ReferenceItem }) => character.id === 'one'), true);
  assert.match(offered.find(({ character }: { character: ReferenceItem }) => character.id === 'kid')!.problem, /swimwear/);
  assert.equal(batch.getBatchPlan().count, 0, 'angles are never ticked by themselves');
  batch.chooseAngles(['one', 'kid'], true);
  const { count } = batch.getBatchPlan();
  assert.equal(count, offered.find(({ character }: { character: ReferenceItem }) => character.id === 'one')!.jobs.length);
  await batch.generateBatch();
  assert.equal(paid().length, count);
  assert.equal(now('one').multiAngleMeta!.length, 2 + count);
  assert.equal(now('one').imageUrl, PIXEL);
  assert.equal(now('kid').multiAngleMeta, undefined);
  assert.equal(now('one').isGeneratingAngles, false);
});

test('prompts asked for together: who wrote them, what is left, and one Undo that keeps what was changed or made', async () => {
  start([item('a', { prompt: '' }), item('b', { prompt: '' }), item('c', { prompt: '' }), item('mine')]);
  await app.prompts.writePrompts(['a', 'b', 'c', 'mine']);
  assert.equal(now('mine').prompt, 'Prompt of mine');
  const { written, by, failed, left } = batch.getAskedPrompts();
  assert.deepEqual([written.length, by, failed.length, left], [3, 'Gemini', 0, 0]);
  app.session.setReferences((all: ReferenceItem[]) => all.map((reference) => (reference.id === 'b' ? { ...reference, prompt: 'Of AI, and mine' } : reference.id === 'c' ? { ...reference, imageUrl: PIXEL } : reference)));
  batch.undoAskedPrompts();
  assert.deepEqual(['a', 'b', 'c', 'mine'].map((id) => now(id).prompt), ['', 'Of AI, and mine', 'Of AI', 'Prompt of mine']);
  assert.deepEqual(state().asked, []);
  assert.deepEqual(app.requests.filter(({ url }) => isPaid(url)), [], 'an image was paid');
});

test('a reference with a strange id is chosen as any other', () => {
  start([item('constructor'), item('__proto__')]);
  assert.equal(batch.getBatchPlan().count, 2);
  batch.chooseReferences(['constructor', '__proto__'], false);
  assert.equal(batch.getBatchPlan().count, 0);
});

test('the tabs of before open the table', () => {
  for (const [saved, open] of [['angles', 'overview'], ['ages', 'overview'], ['overview', 'overview'], ['base_ref', 'base_ref'], ['else', undefined]]) {
    localStorage.setItem(app.prefs.PROJECT_HUB_UI_PREFS_KEY, JSON.stringify({ here: { conceptCharacterSubtab: saved } }));
    assert.equal(app.prefs.readProjectHubUiPrefs('here').conceptCharacterSubtab, open);
  }
});

test('a model that was removed stays chosen in Filming, where it is told (#280)', () => {
  for (const videoModel of ['higgsfield-dop-lite', 'seedance-1.5-pro']) {
    localStorage.setItem(app.prefs.PROJECT_HUB_UI_PREFS_KEY, JSON.stringify({ here: { videoModel } }));
    assert.equal(app.prefs.readProjectHubUiPrefs('here').videoModel, videoModel);
  }
});

test('taken out before its turn, or stopped while its prompt was written: not paid', async () => {
  let end: (value: unknown) => void = () => {};
  start([item('a'), item('b'), item('c')], () => new Promise((resolve) => { end = resolve; }));
  let work = batch.generateBatch();
  await until(() => paid().length === 1, 'nothing was sent');
  batch.chooseReferences(['b', 'c'], false);
  end({ images: [{ url: 'https://cdn.example.com/made.png' }] });
  await work;
  assert.equal(paid().length, 1);
  assert.deepEqual([state().result!.made, state().result!.total], [1, 1]);

  let write: (value: unknown) => void = () => {};
  start([item('a', { prompt: '' })], undefined, () => new Promise((resolve) => { write = resolve; }));
  batch.setWriteEmpty(true);
  work = batch.generateBatch();
  await until(() => app.requests.length === 1, 'the prompt was not asked for');
  write(text('Of AI'));
  batch.stopBatch();
  await work;
  assert.deepEqual(paid(), []);
});

test('a new main image and the missing angles together: the angles are of the new one, as many as were shown', async () => {
  const OLD = `${PIXEL}#old`;
  const have = ['left', 'right'].map((id) => ({ id, angleId: id, label: id, url: PIXEL }));
  const one = () => item('one', { type: 'character', baseAge: 40, imageUrl: OLD, multiAngleMeta: have });
  start([one()]);
  batch.chooseReferences(['one'], true);
  batch.chooseAngles(['one'], true);
  const { count } = batch.getBatchPlan();
  await batch.generateBatch();
  assert.deepEqual([paid().length, state().result!.made, state().result!.failed], [count, count, []]);
  assert.ok(paid().slice(1).every((request) => !JSON.stringify(request).includes('#old')), 'an angle was made from the old image');
  assert.deepEqual(state().angles, [], 'it is ticked for the next time');

  start([one()], () => { throw new Error('No'); });
  batch.chooseReferences(['one'], true);
  batch.chooseAngles(['one'], true);
  await batch.generateBatch();
  assert.equal(paid().length, 1, 'angles of an image that was not wanted');
  assert.match(state().result!.failed.at(-1)!.message, /angles were not either/);
});

test('no angle of a minor whose own text shows swimwear, nor after the age is set meanwhile; and none that was made meanwhile', async () => {
  const cast = (more: object = {}) => item('one', { type: 'character', imageUrl: PIXEL, ...more });
  start([cast({ baseAge: 12, prompt: 'A girl in a red bikini' })]);
  assert.match(batch.getAnglesToMake()[0].problem, /swimwear/);

  let end: (value: unknown) => void = () => {};
  const made = () => end({ images: [{ url: 'https://cdn.example.com/made.png' }] });
  const wait = () => new Promise((resolve) => { end = resolve; });
  start([cast({ baseAge: 40, prompt: 'A sailor in a red bikini' })], wait);
  batch.chooseAngles(['one'], true);
  let work = batch.generateBatch();
  await until(() => paid().length === 1, 'nothing was sent');
  app.session.setReferences((all: ReferenceItem[]) => all.map((reference) => ({ ...reference, baseAge: 12 })));
  made();
  await work;
  assert.equal(paid().length, 1);
  assert.match(state().result!.failed[0].message, /swimwear/);

  start([cast({ baseAge: 40 })], wait);
  batch.chooseAngles(['one'], true);
  const { jobs } = batch.getAnglesToMake()[0];
  work = batch.generateBatch();
  await until(() => paid().length === 1, 'nothing was sent');
  app.session.setReferences((all: ReferenceItem[]) => all.map((reference) => ({ ...reference, multiAngleMeta: jobs.slice(1).map(({ preset }: { preset: { id: string } }) => ({ id: preset.id, angleId: preset.id, label: preset.id, url: PIXEL })) as never })));
  made();
  await work;
  assert.equal(paid().length, 1, 'views made by hand were paid again');
});

test('a reference of no known kind is not in the batch, and the age rule is of it too', () => {
  start([item('odd', { type: 'monster', prompt: 'in a red bikini' })]);
  assert.equal(batch.getBatchPlan().count, 0);
  const [fixed, odd] = app.lists.referencesOf([{ id: 'a', type: 'Character' }, { id: 'b', type: 'monster' }]) as unknown as ReferenceItem[];
  assert.deepEqual([fixed.type, odd.type], ['character', 'monster']);
  assert.match(app.ages.swimwearProblem(odd, 'a red bikini'), /swimwear/);
});

test('one whose prompt is cancelled is not counted: the next is 1 of 1', async () => {
  let end: (value: unknown) => void = () => {};
  start([item('a', { prompt: '' }), item('b')], () => new Promise((resolve) => { end = resolve; }), () => new Promise(() => {}));
  batch.setWriteEmpty(true);
  const work = batch.generateBatch();
  await until(() => app.requests.length === 1, 'the prompt was not asked for');
  app.prompts.cancelPromptWriting('a');
  await until(() => paid().length === 1, 'the next one was not made');
  assert.deepEqual([state().making!.index, state().making!.total], [1, 1]);
  end({ images: [{ url: 'https://cdn.example.com/made.png' }] });
  await work;
});

test('the size shown is that of the model: not the one of the page when it has its own (#283)', () => {
  start([item('a')]);
  hub.patch({ imageSize: '2K', referenceAspectRatio: '16:9' });
  const size = (model: string) => { app.state.setReferenceImageModel(model as never); return batch.getBatchSize(false); };
  assert.equal(size('seedream-v55-fal'), '2K');
  assert.equal(size('flux'), "the model's own size");
  assert.equal(size('ideogram-v4-fal'), "the model's own size, Quality");
  hub.patch({ imageSize: '4K' });
  assert.equal(size('wan-2.7-image-pro'), '4K');
  app.session.setStoryBible((bible: object) => ({ ...bible, moodboard: [{ id: 'm', url: PIXEL }] }) as never);
  assert.match(size('wan-2.7-image-pro'), /^2K /, 'the moodboard goes too, and the model makes 4K from text alone');
  app.session.setStoryBible((bible: object) => ({ ...bible, moodboard: [] }) as never);
  hub.patch({ imageSize: '2K' });
  app.state.setReferenceImageModel('flux');
  assert.equal(batch.getBatchSize(true), '2K', 'the angles are of their own model');
});
