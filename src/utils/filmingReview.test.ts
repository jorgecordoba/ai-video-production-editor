import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTEXT_MEMORY,
  contextMemoryNote,
  createReviewQueue,
  sanitizeTakeRecord,
  shotsStillReady,
  takeRecordFor,
  excludableUrls,
  filmingBatchSummary,
  filmingTakeRecord,
  reviewPromptOverride,
  takeRecordsForSave,
  takeRecordsFromSave,
  withTakeRecords,
  withoutExcluded,
  type FilmingReviewRequest,
} from './filmingReview.ts';

const request: FilmingReviewRequest = {
  shotLabel: '1.1',
  requestedModel: 'auto',
  model: 'runway-seedance-2.5',
  modelLabel: 'Runway Seedance 2.5',
  durationSeconds: 5,
  prompt: 'Slow push over wet boards.',
  images: [
    { url: 'start', label: 'start frame', purpose: 'composition', kind: 'start' },
    { url: 'mara', label: 'Mara', purpose: 'identity', kind: 'reference', source: 'concept' },
    { url: 'pier', label: 'Harbour Pier', purpose: 'location', kind: 'reference', source: 'context' },
    { url: 'end', label: 'end frame', purpose: 'final frame', kind: 'end' },
  ],
  motionReferences: [],
  boundElements: [],
  extraPasses: 0,
  costPerTake: null,
  notes: [],
};

test('an edited final text is sent exactly; an unchanged one is not an override', () => {
  assert.equal(reviewPromptOverride(request, { approved: true, prompt: ' Slow push over wet boards. ', excludedUrls: [], dontAskAgain: false }), null);
  assert.equal(reviewPromptOverride(request, { approved: true, prompt: 'Static wide of the pier.', excludedUrls: [], dontAskAgain: false }), 'Static wide of the pier.');
  assert.equal(reviewPromptOverride(request, { approved: true, prompt: '   ', excludedUrls: [], dontAskAgain: false }), null, 'an emptied text keeps the composed one');
  assert.equal(reviewPromptOverride(request, { approved: false }), null);
});

test('unticked references leave the images and their payloads together; frames cannot be unticked', () => {
  const images = request.images.filter((image) => image.kind !== 'end');
  const payloads = ['p-start', 'p-mara', 'p-pier'];
  const kept = withoutExcluded(images, payloads, excludableUrls(request, ['mara', 'start', 'end']));
  assert.deepEqual(kept.items.map((image) => image.url), ['start', 'pier']);
  assert.deepEqual(kept.payloads, ['p-start', 'p-pier']);
});

test('the take record keeps labels and roles, not image data', () => {
  const record = filmingTakeRecord({ at: 't', model: 'm', modelLabel: 'M', durationSeconds: 5, prompt: 'P', basePrompt: 'B', pass: 1, images: request.images });
  assert.deepEqual(record.images[1], { label: 'Mara', purpose: 'identity', kind: 'reference' });
  assert.ok(!JSON.stringify(record).includes('"url"'));
});

test('records follow the takes that still exist', () => {
  const rec = filmingTakeRecord({ at: 't', model: 'm', modelLabel: 'M', durationSeconds: 5, prompt: 'P', basePrompt: 'B', pass: 1, images: [] });
  const next = withTakeRecords({ old: rec, gone: rec }, [['new', rec]], ['old', 'new']);
  assert.deepEqual(Object.keys(next), ['old', 'new']);
  const many = withTakeRecords(undefined, Array.from({ length: 40 }, (_, i) => [`v${i}`, rec] as [string, typeof rec]), Array.from({ length: 40 }, (_, i) => `v${i}`));
  // Every take still on the shot keeps its record (a merge can bring many).
  assert.equal(Object.keys(many).length, 40);
  const capped = withTakeRecords(undefined, Array.from({ length: 40 }, (_, i) => [`v${i}`, rec] as [string, typeof rec]), Array.from({ length: 40 }, (_, i) => `v${i}`), 30);
  assert.equal(Object.keys(capped)[29], 'v39');
});

test('Film all summary counts shots, extra passes and known credits', () => {
  const summary = filmingBatchSummary([
    { shotLabel: '1.1', modelLabel: 'Runway Gen-4.5', durationSeconds: 5, credits: 60 },
    { shotLabel: '1.2', modelLabel: 'Kling', durationSeconds: 5, credits: null },
  ], 2);
  assert.match(summary.headline, /2 shots will be filmed.*up to 2 extra paid takes per shot/);
  assert.match(summary.cost, /60 Runway credits for 1 shot per pass; 1 shot on models without a price/);
  assert.equal(summary.lines[0], '1.1 · Runway Gen-4.5 · 5 s · 60 credits');
  assert.match(filmingBatchSummary([{ shotLabel: '1', modelLabel: 'Veo', durationSeconds: 8 }], 0).cost, /no price/);
});

test('records survive save and load: keyed by the take file, back to its URL on load', () => {
  const record = filmingTakeRecord({ at: 't', model: 'm', modelLabel: 'M', durationSeconds: 5, prompt: 'p', basePrompt: 'b', pass: 1, images: [] });
  const saved = takeRecordsForSave(
    { 'blob:take-1': record, 'https://pending/take-2.mp4': record, 'data:video/mp4;base64,AAAA': record },
    new Map([['blob:take-1', 'videos/shot_1_v1.mp4']]),
  );
  assert.deepEqual(Object.keys(saved || {}).sort(), ['https://pending/take-2.mp4', 'project-file:videos/shot_1_v1.mp4']);
  const loaded = takeRecordsFromSave(saved, (path) => (path === 'videos/shot_1_v1.mp4' ? 'file:///proj/videos/shot_1_v1.mp4' : null));
  assert.deepEqual(Object.keys(loaded || {}).sort(), ['file:///proj/videos/shot_1_v1.mp4', 'https://pending/take-2.mp4']);
  assert.equal(takeRecordsFromSave({ 'project-file:gone.mp4': record }, () => null), undefined);
});

test('the panel decides whether the text was edited (its baseline follows unticked references)', () => {
  const base = { approved: true as const, excludedUrls: [], dontAskAgain: false };
  // The ticks rewrote the REFERENCE IMAGES line, but the user typed nothing: no override.
  assert.equal(reviewPromptOverride(request, { ...base, prompt: 'Slow push.\n\nREFERENCE IMAGES: Image 1 = start frame', edited: false }), null);
  assert.equal(reviewPromptOverride(request, { ...base, prompt: 'My own text', edited: true }), 'My own text');
  // An emptied text is never sent as an override.
  assert.equal(reviewPromptOverride(request, { ...base, prompt: '   ', edited: true }), null);
});

test('reviews open one at a time; closing the workspace cancels the open and the waiting ones', async () => {
  const queue = createReviewQueue();
  const opened: string[] = [];
  const settles: Record<string, (value: string) => void> = {};
  const closed: string[] = [];
  const ask = (name: string) => queue.ask<string>((settle) => { opened.push(name); settles[name] = settle; }, 'cancelled', () => closed.push(name));
  const first = ask('A');
  const second = ask('B');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(opened, ['A']);
  settles.A('film A');
  assert.equal(await first, 'film A');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(opened, ['A', 'B']);
  const third = ask('C');
  queue.cancelAll();
  assert.equal(await second, 'cancelled');
  // The open panel is closed too (a project switch keeps the workspace mounted).
  assert.ok(closed.includes('B'));
  assert.equal(await third, 'cancelled');
  assert.deepEqual(opened, ['A', 'B']);
  // A request after the workspace closed never opens a panel.
  assert.equal(await ask('D'), 'cancelled');
  assert.deepEqual(opened, ['A', 'B']);
});

test('records from a project file are checked: bad shapes, unsafe keys and paths are dropped', () => {
  const good = { at: 't', model: 'm', modelLabel: 'M', durationSeconds: 5, prompt: 'p', basePrompt: 'b', pass: 1, images: [{ label: 'start frame', purpose: 'x', kind: 'start' }, { label: 1, purpose: 'x', kind: 'start' }] };
  assert.equal(sanitizeTakeRecord({ ...good, basePrompt: 1 }), null);
  assert.equal(sanitizeTakeRecord({ ...good, images: null }), null);
  assert.equal(sanitizeTakeRecord(null), null);
  assert.equal(sanitizeTakeRecord(good)?.images.length, 1);
  assert.deepEqual(sanitizeTakeRecord({ ...good, ages: { mara: 'a12' } })?.ages, { mara: 'a12' }, 'the ages of the frame are lost on opening (#242)');
  const resolve = (path: string) => `file:///proj/${path}`;
  const loaded = takeRecordsFromSave({
    'project-file:videos/a.mp4': good,
    'project-file:../../etc/x.mp4': good,
    'project-file:/etc/x.mp4': good,
    'project-file:file:///etc/x.mp4': good,
    'https://host/b.mp4': { ...good, prompt: { evil: true } },
    'DATA:video/mp4;base64,AA': good,
  } as never, resolve);
  assert.deepEqual(Object.keys(loaded || {}), ['file:///proj/videos/a.mp4']);
  assert.equal(takeRecordsFromSave([] as never, resolve), undefined);
  assert.equal(takeRecordsForSave({ 'BLOB:x': good as never }, new Map()), undefined);
  // Lookups read own keys only.
  assert.equal(takeRecordFor({}, 'constructor'), undefined);
  assert.equal(takeRecordFor(loaded, 'file:///proj/videos/a.mp4')?.prompt, 'p');
});

test('a batch approved late skips shots filmed or started while its summary was open', () => {
  const ready = [{ shot: 1 }, { shot: 2 }, { shot: 3, videoUrl: 'old' }, { shot: 4 }];
  const latest = [{ shot: 1 }, { shot: 2, videoUrl: 'new take' }, { shot: 3, videoUrl: 'old' }];
  assert.deepEqual(shotsStillReady(ready, latest, (shot) => shot === 3).map((shot) => shot.shot), [1]);
});

test('a request whose turn came just before cancelAll does not open after reopen', async () => {
  const queue = createReviewQueue();
  const opened: string[] = [];
  const first = queue.ask<string>((settle) => { opened.push('A'); settle('done'); }, 'cancelled', () => undefined);
  const second = queue.ask<string>((settle) => { opened.push('B'); settle('film B'); }, 'cancelled', () => undefined);
  await first;
  // B's turn has come (A settled) but it has not opened yet: the project changes now.
  queue.cancelAll();
  queue.reopen();
  assert.equal(await second, 'cancelled');
  assert.deepEqual(opened, ['A']);
});

test('a storyboard image record keeps its variant and composition images across save and load (#33)', () => {
  const record = filmingTakeRecord({
    variant: 'image',
    at: '2026-12-15T10:00:00.000Z',
    model: 'nano-3',
    modelLabel: 'Nano Banana 3',
    durationSeconds: 0,
    prompt: 'noir. A woman at a window',
    basePrompt: 'A woman at a window',
    pass: 1,
    images: [
      { url: 'data:image/png;base64,AAA', label: 'Sketch', purpose: 'Composition', kind: 'composition' },
      { url: 'file:///p/ana.png', label: 'Ana', purpose: 'Identity', kind: 'reference', source: 'Concept' },
    ],
  });
  assert.deepEqual(record.images, [
    { label: 'Sketch', purpose: 'Composition', kind: 'composition' },
    { label: 'Ana', purpose: 'Identity', kind: 'reference' },
  ]);
  const saved = takeRecordsForSave({ 'blob:new-image': record }, new Map([['blob:new-image', 'media/storyboard/shot_1_v2.png']]));
  assert.deepEqual(Object.keys(saved || {}), ['project-file:media/storyboard/shot_1_v2.png']);
  const loaded = takeRecordsFromSave(JSON.parse(JSON.stringify(saved)), (path) => `file:///p/${path}`);
  assert.deepEqual(loaded, { 'file:///p/media/storyboard/shot_1_v2.png': record });
  assert.equal(sanitizeTakeRecord({ ...record, variant: 'other' })?.variant, undefined);
});

test('reference audio in the review: sendable clips can be unticked, take records keep their names (#58)', async () => {
  const { excludableUrls: allowed, sanitizeTakeRecord: clean } = await import('./filmingReview.ts');
  const request = {
    images: [{ url: 'start.png', label: 'Start', purpose: 'start', kind: 'start' as const }],
    audio: [{ url: 'a.mp3', label: 'A', length: '3 s' }, { url: 'b.mp3', label: 'B', length: '3 s', notSent: 'Not sent: x' }],
  };
  assert.deepEqual(allowed(request, ['a.mp3', 'b.mp3', 'start.png']), ['a.mp3']);
  const record = clean({ at: 'now', model: 'm', modelLabel: 'M', prompt: 'p', basePrompt: 'p', durationSeconds: 5, pass: 1, images: [], audio: ['Line.mp3', 4] });
  assert.deepEqual(record?.audio, ['Line.mp3']);
  assert.equal(clean({ at: 'now', model: 'm', modelLabel: 'M', prompt: 'p', basePrompt: 'p', durationSeconds: 5, pass: 1, images: [] })?.audio, undefined);
});

test('Film all: Gemini Omni Flash shots show their US$ list price beside Runway credits (#22)', () => {
  const summary = filmingBatchSummary([
    { shotLabel: 'Shot 1', modelLabel: 'Runway Gen-4.5', durationSeconds: 5, credits: 60 },
    { shotLabel: 'Shot 2', modelLabel: 'Gemini Omni Flash 1.2', durationSeconds: 10, usd: 0.69504 },
    { shotLabel: 'Shot 3', modelLabel: 'Kling', durationSeconds: 5 },
  ], 0);
  assert.equal(summary.cost, 'Known cost: 60 Runway credits for 1 shot and about US$ 0.70 for 1 shot; 1 shot on models without a price in the app.');
  assert.equal(summary.lines[1], 'Shot 2 · Gemini Omni Flash 1.2 · 10 s · about US$ 0.70');
});

test('Film all names the reference images of a shot (#71)', () => {
  const { lines } = filmingBatchSummary([
    { shotLabel: 'Shot 1A', modelLabel: 'Omni', durationSeconds: 8, usd: 0.5, references: ['Mara', 'Dock'] },
    { shotLabel: 'Shot 1B', modelLabel: 'Omni', durationSeconds: 8, usd: 0.5, references: [] },
  ], 0);
  assert.equal(lines[0], 'Shot 1A · Omni · 8 s · about US$ 0.50 · reference images: “Mara”, “Dock”');
  assert.equal(lines[1], 'Shot 1B · Omni · 8 s · about US$ 0.50');
});

test('the review counts only the images of context memory that go with the take (#200)', () => {
  const suggested = [{ imageUrl: 'pier' }, { imageUrl: 'dock' }];
  assert.deepEqual(contextMemoryNote([], [{ source: undefined }]), []);
  assert.deepEqual(contextMemoryNote(suggested, [{ source: undefined }, { source: CONTEXT_MEMORY }]), ['Smart reference matching added 1 image for this take (marked "reference matching").']);
  assert.deepEqual(contextMemoryNote(suggested, [{ source: undefined }]), ['Smart reference matching found 2 images, but this take sends none of them.']);
});
