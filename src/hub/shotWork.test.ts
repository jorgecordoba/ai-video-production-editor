// Shots without the page (#112): an image asked for by an agent, filming that asks before it pays, a project
// switch while something is made, and which cards an edit of one shot draws again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startHeadlessApp } from '../../tests/support/headless-app.mjs';
import type { ShotPrompt } from '../types.ts';
import type { OpenReview } from './reviewGate.ts';

const app = await startHeadlessApp({
  session: 'project/session.ts', writers: 'project/lifecycle/sessionWriters.ts', state: 'hub/state.ts', automation: 'hub/automation.ts', filmShot: 'hub/filmShot.ts', jobs: 'services/providerTasks.ts', pending: 'utils/runwayPendingTasks.ts', journal: 'utils/runwayTaskJournal.ts', tiles: 'hub/shotTiles.ts', batch: 'hub/filmBatch.ts', render: 'hub/referenceRender.ts', conceptBatch: 'hub/conceptBatch.ts', gate: 'hub/reviewGate.ts', shotImage: 'hub/shotImage.ts', appState: 'app/appState.ts',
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
  assert.equal(hub.now().openReview, null, 'the agent asked: no window');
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
  await until(() => hub.now().openReview, 'no window opened');
  assert.deepEqual(app.requests, []);
  await assert.rejects(app.filmShot.handleGenerateShotVideo(1, { review: true }), /being filmed|already/i);
  const { request, resolve } = hub.now().openReview as OpenReview & { kind: 'one' };
  assert.match(request.prompt, /The camera moves/);
  resolve({ approved: false } as never);
  await filming;
  assert.deepEqual(app.requests, []);
  assert.equal(shots()[0].isFilming, false);
  assert.equal(shots()[0].videoUrl, undefined);
});

test('the task of a take stays on its shot until the take is there, and an Undo does not bring it back (#174)', async () => {
  open(shot(1, { imageUrl: PIXEL }));
  const session = projectStore.now().projectSession;
  app.jobs.providerJobs.setScope(() => session); // as the page does, with the list
  const list = app.writers.taskListOf(session, false);
  const tasks = () => shots().flatMap((entry) => entry.runwayPendingTasks ?? []).map(({ taskId }) => taskId);
  const stop = app.pending.trackProviderJobs({ add: list.add, remove: list.remove });
  let atEnd: unknown;
  const stopLooking = app.jobs.providerJobs.subscribe((event: { type: string }) => { if (event.type === 'ended') atEnd ??= [tasks(), shots()[0].videoUrl]; });
  const at = 'https://queue.fal.run/fal-ai/x/requests/task-1';
  let isDone = false;
  let output: object = { video: { url: 'https://cdn.example.com/take.mp4' } };
  app.answers.fetch = (url: string) => (isPicture(url) ? picture() : url.endsWith('/status') ? { status: isDone ? 'COMPLETED' : 'IN_PROGRESS' } : url === at ? output : { request_id: 'task-1', status_url: `${at}/status`, response_url: at });
  try {
    const filming = app.filmShot.handleGenerateShotVideo(1);
    await until(() => tasks().length, 'the task is not on the shot');
    app.session.setShotPrompts((all) => all.map((entry) => ({ ...entry, description: 'Edited while it was filmed' })));
    isDone = true;
    await filming;
    assert.deepEqual(atEnd, [['task-1'], undefined], 'the provider ended, and the take is not on the shot yet');
    assert.ok(shots()[0].videoUrl);
    const unsaved = app.journal.unsavedDeliveries.current().takes;
    assert.equal(unsaved.at(-1)?.task?.taskId, 'task-1', 'the journal can ask for it again');
    assert.deepEqual([tasks(), app.pending.runwayTasksInFlight.has('task-1')], [[], false]);
    const all = projectStore.now().shotPrompts;
    app.session.setShotPromptsInWholeHistory((prev: ShotPrompt[]) => { assert.ok(prev.every((entry) => !entry.runwayPendingTasks?.length), 'an Undo brings it back'); return prev; });
    assert.equal(projectStore.now().shotPrompts, all);

    // The shot was gone before the provider took the task.
    open(shot(1, { imageUrl: PIXEL }));
    app.jobs.providerJobs.setScope(() => projectStore.now().projectSession);
    const { fetch } = app.answers;
    app.answers.fetch = (url: string) => { if (!isPicture(url) && !url.startsWith(at)) app.session.setShotPrompts(() => []); return fetch(url); };
    await app.filmShot.handleGenerateShotVideo(1);
    assert.deepEqual([projectStore.now().videoRunwayPendingTasks, projectStore.now().mediaItems.at(-1)?.type], [[], 'video']);
    app.answers.fetch = fetch;

    // One that failed leaves nothing.
    open(shot(1, { imageUrl: PIXEL }));
    app.jobs.providerJobs.setScope(() => projectStore.now().projectSession);
    output = { detail: 'broken' };
    await app.filmShot.handleGenerateShotVideo(1).catch(() => undefined);
    assert.deepEqual([tasks(), app.pending.runwayTasksInFlight.has('task-1')], [[], false]);
  } finally { stop(); stopLooking(); app.jobs.providerJobs.setScope(() => undefined); }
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

test('the shot with the same number of another project can be filmed; back in the first one it is still held (#113)', async () => {
  const goTo = (folder: string) => { open(shot(1, { imageUrl: PIXEL })); app.appState.setProjectPath(folder); };
  const takes: Array<(value: unknown) => void> = [];
  app.requests.length = 0;
  app.answers.fetch = (url: string) => (isPicture(url) ? picture() : new Promise((resolve) => { takes.push(resolve); }));
  goTo('/films/a');
  const ofA = app.batch.filmShotsInTurn(shots(), 'Filming', 'Nothing ready.');
  await until(() => takes.length === 1, 'the shot of the first project was not sent');

  goTo('/films/b');
  const ofB = app.batch.filmShotsInTurn(shots(), 'Filming', 'Nothing ready.');
  await until(() => takes.length === 2, `the shot of the second project was refused: ${hub.now().error}`);

  goTo('/films/a');
  await assert.rejects(app.filmShot.handleGenerateShotVideo(1), /already being filmed/);
  assert.match(String((await app.batch.filmShotsInTurn(shots(), 'Filming', 'Nothing ready.')).error), /Another batch/);
  assert.equal(takes.length, 2, 'nothing is paid twice');

  takes.forEach((answer) => answer({ error: 'broken' }));
  await Promise.all([ofA, ofB]);
  const again = app.filmShot.handleGenerateShotVideo(1).catch(() => undefined);
  await until(() => takes.length === 3, 'it can be filmed when the first take ended');
  takes[2]({ error: 'broken' });
  await again;
  app.appState.setProjectPath(null);
});

test('the price beside a new version of an image is the one of its review: the image of now goes too (#239)', async () => {
  app.writers.startProjectSession('/p');
  const place = { id: 'e1', type: 'environment', name: 'Dock', prompt: 'A dock', description: 'A dock', imageUrl: PIXEL } as never;
  const asked = () => hub.now().openReview as OpenReview & { kind: 'one' };
  for (const model of ['seedream-v55-edit-fal', 'krea-3-edit-fal', 'nano-banana-2-fal']) {
    app.state.setReferenceImageModel(model as never);
    app.session.resetReferences([place]);
    const run = app.render.regenerateReferenceImage('e1', { includeCamera: false, promptSuffix: 'at dusk' });
    await until(asked, `${model}: no review`);
    assert.equal(app.conceptBatch.priceOfVariant(place)?.label, asked().request.costPerTake, model);
    asked().resolve({ approved: false } as never);
    await run;
  }
  app.state.setReferenceImageModel('nano-banana-2-fal');
});

test('the review gate: one at a time from any phase, and "Don\'t ask again" is of what was asked and of its project (#113)', async () => {
  open(shot(1));
  const { reviewGate } = app.gate;
  const image = { url: 'ana', label: 'Ana', purpose: 'Identity', kind: 'reference' };
  const request = (variant: 'image' | 'video') => ({ variant, prompt: `The ${variant}`, images: [{ url: 'start', label: 'Start', purpose: '', kind: 'start' }, image], motionReferences: [], boundElements: [] }) as never;
  const asked = () => hub.now().openReview as OpenReview & { kind: 'one' };
  const first = reviewGate.ask(request('image'));
  const second = reviewGate.askBatch({ headline: '', cost: '', lines: [] } as never);
  const third = reviewGate.ask(request('video'));
  await until(asked, 'no window opened');
  assert.equal(asked().request.prompt, 'The image');
  asked().resolve({ approved: true, prompt: 'My text', edited: true, excludedUrls: ['ana', 'start'], dontAskAgain: true });
  assert.deepEqual(await first, { excluded: ['ana'], editedText: 'My text' }, 'a frame of the shot cannot be left out');
  assert.deepEqual([hub.now().skipImageReview, hub.now().skipFilmingReview], [true, false]);
  await until(() => hub.now().openReview?.kind === 'batch', 'the second one waited');
  (hub.now().openReview as OpenReview & { kind: 'batch' }).resolve(true);
  assert.equal(await second, true);
  await until(() => asked()?.kind === 'one', 'the third one waited');
  const old = asked();
  open(shot(1));
  assert.equal(await third, null, 'another project: no');
  old.resolve({ approved: true, prompt: '', excludedUrls: [], dontAskAgain: true });
  assert.equal(hub.now().skipFilmingReview, false);
  assert.equal(hub.now().openReview, null);
});

test('the image of a shot is paid once: a second click, or an agent while the review is open, is refused (#113)', async () => {
  open(shot(1));
  app.requests.length = 0;
  app.answers.fetch = null;
  const first = app.shotImage.handleGenerateShotImage(1, { review: true });
  const second = await app.shotImage.handleGenerateShotImage(1, { review: true });
  assert.equal(second.status, 'failed');
  await until(() => hub.now().openReview, 'no window opened');
  await assert.rejects(app.automation.projectAutomation.generateShotImage({ shot: 1 }), /already being generated/);
  assert.deepEqual(app.requests, []);
  (hub.now().openReview as OpenReview & { kind: 'one' }).resolve({ approved: false });
  await first;
  assert.equal(shots()[0].isGenerating, false);
});

test('a reverse angle asked for by the review of an image is made once that image is done, with no page (#113)', async () => {
  open(shot(1));
  app.requests.length = 0;
  app.answers.fetch = (url: string) => (isPicture(url) ? picture() : made);
  const waiting = app.gate.pendingReverseRendersRef.current;
  waiting.set(1, { excludedUrls: [], model: 'nano-banana-2-fal', project: app.session.getProjectSession() });
  await app.shotImage.handleGenerateShotImage(1);
  assert.equal(app.requests.filter(({ url }) => !isPicture(url)).length, 2, 'both were made when it answers');
  assert.equal(shots()[0].isGenerating, false);
  assert.equal(waiting.size, 0);
});

test('an agent hears about its own image, not about a click that was refused meanwhile (#113 review)', async () => {
  open(shot(1));
  app.requests.length = 0;
  let answer = (_: unknown) => {};
  app.answers.fetch = (url: string) => (isPicture(url) ? picture() : new Promise((resolve) => { answer = resolve; }));
  const making = app.automation.projectAutomation.generateShotImage({ shot: 1 });
  await until(() => app.requests.length, 'nothing was sent');
  assert.equal((await app.shotImage.handleGenerateShotImage(1, { review: true })).status, 'failed');
  answer(made);
  await making;
  assert.ok(shots()[0].imageUrl);
});
