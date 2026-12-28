// Shots without the page (#112): an image asked for by an agent, filming that asks before it pays, a project
// switch while something is made, and which cards an edit of one shot draws again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startHeadlessApp } from '../../tests/support/headless-app.mjs';
import type { ShotPrompt } from '../types.ts';

const app = await startHeadlessApp({
  session: 'project/session.ts', writers: 'project/lifecycle/sessionWriters.ts', state: 'hub/state.ts', automation: 'hub/automation.ts', filmShot: 'hub/filmShot.ts', tiles: 'hub/shotTiles.ts', batch: 'hub/filmBatch.ts',
});
const { hub } = app.state;
const { projectStore } = app.session;
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
localStorage.setItem('fal_api_key', 'fake');
app.state.setReferenceImageModel('nano-banana-2-fal');
app.state.setVideoModel('seedance-2.5-i2v-fal');
app.state.setUseGeminiContextMemory(false);
app.state.setUseStoryboardContinuityAutoRefine(false);
app.state.setReferenceAspectRatio('16:9');

const shot = (number: number, more: object = {}) => ({ shot: number, prompt: `Shot ${number}`, description: `Shot ${number}`, characters: [], environment: null, motionPrompt: 'The camera moves', usePreviousShotContext: false, ...more }) as unknown as ShotPrompt;
const open = (...shots: ShotPrompt[]) => { app.writers.startProjectSession('/p'); app.session.resetShotPrompts(shots); };
const shots = () => projectStore.now().shotPrompts;
const until = async (done: () => unknown, what: string) => { for (let tries = 0; tries < 400; tries += 1) { if (done()) return; await new Promise((resolve) => setTimeout(resolve, 5)); } assert.fail(what); };
/** What fal answers when it makes the picture at once. */
const made = { images: [{ url: 'https://cdn.example.com/made.png' }] };
const isPicture = (url: string) => url.startsWith('https://cdn.example.com/');
const picture = () => new Response(Buffer.from(PIXEL.split(',')[1], 'base64'), { headers: { 'content-type': 'image/png' } });

test('an agent makes the image of a shot with nothing on the screen', async () => {
  open(shot(1), shot(2));
  app.answers.fetch = (url: string) => (isPicture(url) ? picture() : made);
  await app.automation.projectAutomation.generateShotImage({ shot: 1 });
  assert.ok(shots()[0].imageUrl);
  assert.equal(shots()[0].isGenerating, false);
  assert.equal(shots()[1].imageUrl, undefined);
  assert.equal(hub.now().filmingReview, null, 'the agent asked: no window');
});

test('an image that arrives after another project was opened is not put on its shot of the same number', async () => {
  open(shot(1));
  let answer = (_: unknown) => {};
  app.answers.fetch = (url: string) => (isPicture(url) ? picture() : new Promise((resolve) => { answer = resolve; }));
  app.requests.length = 0;
  const making = app.automation.projectAutomation.generateShotImage({ shot: 1 }).catch(() => undefined);
  await until(() => app.requests.length, 'nothing was sent');
  open(shot(1, { prompt: 'Of the other film' }));
  const other = JSON.stringify(shots());
  answer(made);
  await making;
  assert.equal(JSON.stringify(shots()), other);
});

test('filming asks before it pays, holds the shot while it asks, and lets it go when refused', async () => {
  open(shot(1, { imageUrl: PIXEL }));
  app.answers.fetch = null;
  app.requests.length = 0;
  const filming = app.filmShot.handleGenerateShotVideo(1, { review: true });
  await until(() => hub.now().filmingReview, 'no window opened');
  assert.deepEqual(app.requests, []);
  await assert.rejects(app.filmShot.handleGenerateShotVideo(1, { review: true }), /being filmed|already/i);
  const { request, resolve } = hub.now().filmingReview!;
  assert.match(request.prompt, /The camera moves/);
  resolve({ approved: false } as never);
  await filming;
  assert.deepEqual(app.requests, []);
  assert.equal(shots()[0].isFilming, false);
  assert.equal(shots()[0].videoUrl, undefined);
});

test('a take that arrives after another project was opened stays out of its Library (#112 review)', async () => {
  open(shot(1, { imageUrl: PIXEL }));
  app.session.resetMediaItems([]);
  let answer = (_: unknown) => {};
  app.requests.length = 0;
  app.answers.fetch = (url: string) => (isPicture(url) ? picture() : new Promise((resolve) => { answer = resolve; }));
  const filming = app.filmShot.handleGenerateShotVideo(1).catch((error: Error) => error);
  await until(() => app.requests.length, 'nothing was sent');
  open(shot(1, { prompt: 'Of the other film' }));
  const other = JSON.stringify(shots());
  answer({ video: { url: 'https://cdn.example.com/take.mp4' } });
  await filming;
  assert.deepEqual(projectStore.now().mediaItems, []);
  assert.equal(JSON.stringify(shots()), other);
});

test('a shot still being prepared when another project is opened is not paid for', async () => {
  let give = (_: unknown) => {};
  open(shot(1, { imageUrl: 'https://cdn.example.com/slow.png' }));
  app.requests.length = 0;
  app.answers.fetch = (url: string) => (isPicture(url) ? new Promise((resolve) => { give = resolve; }) : made);
  const filming = app.filmShot.handleGenerateShotVideo(1).then(() => null, (error: Error) => error);
  await until(() => app.requests.length, 'the frame was not read');
  open(shot(1));
  give(picture());
  assert.match(String(await filming), /Nothing was sent/);
  assert.deepEqual(app.requests.filter(({ url }) => !isPicture(url)), []);
});

test('an edit of one shot leaves the cards of the others as they are', () => {
  open(shot(1), shot(2), shot(3));
  for (const props of [app.tiles.storyboardTileProps, app.tiles.filmingTileProps]) {
    const before = shots().map(props);
    app.session.setShotPrompts((all) => all.map((entry) => (entry.shot === 2 ? { ...entry, description: `${entry.description}, closer` } : entry)));
    const after = shots().map(props);
    // What React.memo compares.
    const same = after.map((entry, index) => Object.entries(entry).every(([key, value]) => Object.is(value, before[index][key as keyof typeof entry])));
    assert.deepEqual(same, [true, false, true]);
  }
});

test('a batch that ends after another project was opened leaves its messages alone (#112 review)', async () => {
  open(shot(1, { imageUrl: PIXEL }));
  let answer = (_: unknown) => {};
  app.requests.length = 0;
  app.answers.fetch = (url: string) => (isPicture(url) ? picture() : new Promise((resolve) => { answer = resolve; }));
  const batch = app.batch.filmShotsInTurn(shots(), 'Filming', 'Nothing ready.');
  await until(() => app.requests.length, 'nothing was sent');
  open(shot(1));
  app.state.setIsLoading('Writing the other script');
  answer({ error: 'broken' });
  await batch;
  assert.equal(hub.now().isLoading, 'Writing the other script');
  assert.equal(hub.now().error, null);
});
