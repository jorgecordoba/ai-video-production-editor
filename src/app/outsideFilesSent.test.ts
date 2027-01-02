// A file that a project names outside its folder, and the user left there, is never read to be sent: every reader of the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startHeadlessApp } from '../../tests/support/headless-app.mjs';

const app = await startHeadlessApp({
  projects: 'services/projectService.ts', session: 'project/session.ts', state: 'app/appState.ts', tools: 'app/agentTools.ts', open: 'project/lifecycle/open.ts',
  take: 'hub/takeFiles.ts', gemini: 'services/geminiService.ts', burst: 'services/burstStoryboardRuntime.ts', split: 'services/burstVideoSplit.ts',
  still: 'services/videoFrameStill.ts', kling: 'hub/kling.ts', upscale: 'workspaces/upscale-pro/upscaleRuntime.ts', helpers: 'utils/helpers.ts', trim: 'utils/audioTrim.ts',
  images: 'hub/images.ts', outside: 'utils/outsideFiles.ts', outfits: 'hub/outfits.ts', input: 'mcp/mediaInput.ts', item: 'mcp/libraryItem.ts',
}) as any;
const agent = app.tools.projectAgentExecutor;
const secret = 'file:///home/other/film/media/secret.mp4';
const LEFT = /was left where it is/;

test('a clip of another project, left where it is, is not read by anything that sends files', async () => {
  await agent.project_new({});
  await agent.project_upsert_shots({ shots: [{ description: 'A walk', motionPrompt: 'A walk' }] });
  await agent.project_save_as({ folderPath: '/p/theirs', name: 'theirs' });
  app.disk.get('/p/theirs').projectHub.shotPrompts[0].motionReferencePath = secret;
  app.answers.confirm = false;
  await app.open.handleLoadProject('/p/theirs', false);
  const [shot] = app.session.projectStore.now().shotPrompts;
  assert.equal(shot.motionReferenceUrl, secret);
  assert.deepEqual(app.state.app.now().openedOutsideFiles, [secret], 'the user is asked');
  app.state.setOpenedOutsideFiles([]); // "Leave them where they are"

  const readers: Record<string, (url: string) => unknown> = {
    getBase64FromUrl: app.helpers.getBase64FromUrl,
    extractFrameFromVideo: (url) => app.helpers.extractFrameFromVideo(url, 0),
    trimVoiceSample: app.trim.trimVoiceSample,
    prepareVideoFileDataForGemini: app.gemini.prepareVideoFileDataForGemini,
    loadBurstImage: app.burst.loadBurstImage,
    splitBurstVideo: (url) => app.split.splitBurstVideo(url, {}),
    captureVideoFrame: (url) => app.still.captureVideoFrame({ url, time: 0 }),
    loadImageElementFromUrl: app.kling.loadImageElementFromUrl,
    cropImageToAspectRatio: (url) => app.images.cropImageToAspectRatio(url, 1),
    resolveImageReferencePayloads: (url) => app.outfits.resolveImageReferencePayloads([url]), // not skipped, and paid without it
    urlToPayload: app.input.urlToPayload,
    runUpscaleJob: (url) => app.upscale.runUpscaleJob({ input: { url, kind: 'image' }, job: {}, plan: { steps: [] }, settings: {} }),
    grabFrame: (url) => app.upscale.grabFrame(url, 0),
    captureRange: (url) => app.upscale.captureRange(url, { start: 0, end: 1 }, () => {}, () => false),
  };
  const before = app.requests.length;
  for (const [name, read] of Object.entries(readers)) await assert.rejects(async () => read(secret), LEFT, name);
  assert.throws(() => app.take.ownClip('auto', secret, '/p/theirs'), LEFT);
  assert.equal(app.take.ownClip('veo-3.1-fast-generate-preview', secret, '/p/theirs'), undefined, 'a model that takes no clip films without it');
  assert.equal(app.requests.length, before, 'nothing was asked for');

  app.answers.allowFiles = async () => []; // the agent may see it
  await assert.rejects(app.item.allowLibraryItem(secret), /it is not used/);
  app.answers.allowFiles = null;

  app.projects.copyOutsideFiles([secret]); // "Copy into the project"
  assert.equal(app.take.ownClip('auto', secret, '/p/theirs'), secret);
});

test('the file that is opened is the one that was checked: what comes after a # or a ? is no part of its path', async () => {
  const url = 'file:///p/theirs/%61#/../../../home/other/film/media/secret.mp4';
  const opened: string[] = [];
  const api = (globalThis as any).window.studioBackend.project;
  const before = api.readFile;
  localStorage.setItem('gemini_api_key', 'made-up');
  api.readFile = async ({ filePath }: { filePath: string }) => { opened.push(filePath); throw new Error('stop here'); };
  try {
    await assert.rejects(app.gemini.prepareVideoFileDataForGemini(url));
    await assert.rejects(app.gemini.reviewShotVideoWithGemini({ video: url, prompt: 'x', references: [] }));
  } finally { api.readFile = before; localStorage.removeItem('gemini_api_key'); }
  assert.deepEqual(opened, ['/p/theirs/a', '/p/theirs/a']);
});

test('a text with a million spaces inside does not stop the page', () => {
  const started = performance.now();
  app.outside.staysOutsideProject(`a${' '.repeat(1_000_000)}b`);
  assert.ok(performance.now() - started < 2000);
});
