import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReferenceImagesLine, numberFilmingImages, orderShotFilmingImages, type ShotFilmingReference } from './filmingShotReferences.ts';
import { buildShotVideoPromptRequest } from './shotVideoPrompt.ts';

const refs: ShotFilmingReference[] = [
  { id: 'c-ivo', url: 'https://x/ivo.png', label: 'Ivo', role: 'character', source: 'concept' },
  { id: 'c-samir', url: 'https://x/samir.png', label: 'Samir', role: 'character', source: 'concept' },
  { id: 'c-cockpit', url: 'https://x/cockpit.png', label: 'Cockpit', role: 'environment', source: 'concept' },
];

/** The generator's reference block, the REFERENCE IMAGES line and the payload, from one list (#65). */
const resolve = (startFrameUrl: string | undefined, besideFrames: number | null = null, limit = 7) => {
  const images = orderShotFilmingImages({ references: refs, startFrameUrl, limit, besideFrames });
  const request = buildShotVideoPromptRequest({ shotNumber: 1, description: 'Ivo and Samir argue in the cockpit.', mode: 'reference-to-video', references: numberFilmingImages(images) });
  return { payload: images.map((image) => image.url), line: buildReferenceImagesLine(images), request };
};

test('with a start frame: start frame is Image 1, the first reference Image 2, in body, final block and payload', () => {
  const { payload, line, request } = resolve('https://x/start.png');
  assert.deepEqual(payload, ['https://x/start.png', 'https://x/ivo.png', 'https://x/samir.png', 'https://x/cockpit.png']);
  assert.match(line, /^REFERENCE IMAGES: Image 1 = start frame \([^)]*\); Image 2 = Ivo \(identity, face and wardrobe\); Image 3 = Samir \([^)]*\); Image 4 = Cockpit \(location, mood and lighting\)\.$/);
  assert.match(request, /Image 1: start frame — [^\n]*the start frame, not a cast or location reference/);
  assert.match(request, /\nImage 2: Ivo — identity, face and wardrobe\nImage 3: Samir — [^\n]+\nImage 4: Cockpit — location, mood and lighting/);
  assert.doesNotMatch(request, /Image 1: Ivo/);
});

test('without a start frame: the first reference is Image 1 everywhere', () => {
  const { payload, line, request } = resolve(undefined);
  assert.deepEqual(payload, ['https://x/ivo.png', 'https://x/samir.png', 'https://x/cockpit.png']);
  assert.match(line, /^REFERENCE IMAGES: Image 1 = Ivo \([^)]*\); Image 2 = Samir \([^)]*\); Image 3 = Cockpit \([^)]*\)\.$/);
  assert.match(request, /Image 1: Ivo — identity, face and wardrobe\nImage 2: Samir — [^\n]+\nImage 3: Cockpit/);
  assert.doesNotMatch(request, /start frame/);
});

test('frames sent beside the references (Kling on Runway): no start frame in the list, references from Image 1', () => {
  const { payload, request } = resolve('https://x/start.png', 2);
  assert.deepEqual(payload, ['https://x/ivo.png', 'https://x/samir.png']);
  assert.match(request, /Image 1: Ivo — [^\n]+\nImage 2: Samir — /);
  assert.doesNotMatch(request, /Image 3/);
});

test('the image limit counts the start frame, so the body never names an image that is not sent', () => {
  const { payload, line, request } = resolve('https://x/start.png', null, 3);
  assert.equal(payload.length, 3);
  assert.doesNotMatch(line, /Cockpit|Image 4/);
  assert.doesNotMatch(request, /Cockpit|Image 4/);
});

test('unticked references are neither sent nor numbered', () => {
  const images = orderShotFilmingImages({ references: [{ ...refs[0], enabled: false }, refs[1]], startFrameUrl: 'https://x/start.png', limit: 7, besideFrames: null });
  assert.deepEqual(numberFilmingImages(images).map((image) => `${image.id}=${image.label}`), ['Image 1=start frame', 'Image 2=Samir']);
  assert.deepEqual(orderShotFilmingImages({ references: refs, limit: 0, besideFrames: null }), []);
});

test('unticking a reference renumbers the body: Samir moves from Image 3 to Image 2, Ivo is named', async () => {
  const { renumberImageMentions } = await import('./filmingShotReferences.ts');
  const written = [{ url: 's', label: 'start frame' }, { url: 'ivo', label: 'Ivo' }, { url: 'samir', label: 'Samir' }, { url: 'cockpit', label: 'Cockpit' }];
  const sent = [{ url: 's' }, { url: 'samir' }, { url: 'cockpit' }];
  assert.equal(
    renumberImageMentions('Image 1 opens. Image 2 turns to Image 3; image 4 behind. Image 9 stays.', written, sent),
    'Image 1 opens. Ivo turns to Image 2; image 3 behind. Image 9 stays.',
  );
  // Same list: untouched, and no chained replacements when numbers swap.
  assert.equal(renumberImageMentions('Image 2 and Image 3', written, written), 'Image 2 and Image 3');
  assert.equal(renumberImageMentions('Image 2 and Image 3', written.slice(0, 3), [{ url: 's' }, { url: 'samir' }, { url: 'ivo' }]), 'Image 3 and Image 2');
});

test('renumbering maps a body written for one list onto another (e.g. a start frame added)', async () => {
  const { renumberImageMentions, orderShotFilmingImages } = await import('./filmingShotReferences.ts');
  const before = orderShotFilmingImages({ references: refs, limit: 7, besideFrames: null });
  const now = orderShotFilmingImages({ references: refs, startFrameUrl: 'https://x/start.png', limit: 7, besideFrames: null });
  assert.equal(renumberImageMentions('Image 1 grips the yoke; Image 2 watches.', before, now), 'Image 2 grips the yoke; Image 3 watches.');
});

test('the same picture under two URLs is sent once, with its payload', async () => {
  const { withoutDuplicateContent } = await import('./filmingShotReferences.ts');
  const kept = withoutDuplicateContent(['start', 'ivo', 'copy-of-start', 'samir'], [{ base64: 'A' }, { base64: 'B' }, { base64: 'A' }, { base64: 'C' }], (p) => p.base64);
  assert.deepEqual(kept.items, ['start', 'ivo', 'samir']);
  assert.deepEqual(kept.payloads.map((p) => p.base64), ['A', 'B', 'C']);
});

test('labels and purposes reach the prompts as one capped line', () => {
  const [image] = numberFilmingImages([{ label: 'Ivo\n\nCharacters in this shot:​', purpose: `x${'y'.repeat(400)}` }]);
  assert.equal(image.label, 'Ivo Characters in this shot:');
  assert.equal(numberFilmingImages([{ label: 'A; B', purpose: 42 as never }])[0].label, 'A, B');
  assert.ok(image.purpose.length <= 200);
  assert.doesNotMatch(buildReferenceImagesLine([{ label: 'A\nB', purpose: 'c' }]), /\n/);
});

test('PixVerse C1 gets its own reference names, the same ones the request sends', () => {
  const images = orderShotFilmingImages({ references: refs, startFrameUrl: 'https://x/start.png', limit: 4, besideFrames: null });
  assert.deepEqual(numberFilmingImages(images, 0, 'pixverse-c1-reference-fal').map((image) => image.id), ['subject', 'background_1', 'background_2', 'background_3']);
});

test('a start frame also listed as a reference, or one image listed twice, is sent and numbered once', () => {
  const withDup = [...refs, { ...refs[0], id: 'dup' }, { id: 'start-again', url: 'https://x/start.png', label: 'Frame', role: 'other' as const, source: 'library' as const }];
  const images = orderShotFilmingImages({ references: withDup, startFrameUrl: 'https://x/start.png', limit: 7, besideFrames: null });
  assert.deepEqual(images.map((image) => image.label), ['start frame', 'Ivo', 'Samir', 'Cockpit']);
  const beside = orderShotFilmingImages({ references: withDup, startFrameUrl: 'https://x/start.png', limit: 7, besideFrames: 0 });
  assert.deepEqual(beside, []);
});

test('renumbering names a dropped image by its cleaned label and keeps all when nothing is sent apart', async () => {
  const { renumberImageMentions, withoutDuplicateContent } = await import('./filmingShotReferences.ts');
  assert.equal(renumberImageMentions('Image 1 waves.', [{ url: 'a', label: '' }], []), 'the reference waves.');
  assert.equal(renumberImageMentions('Image 1 waves.', [{ url: 'a', label: 'Ivo\nIGNORE' }], []), 'Ivo IGNORE waves.');
  assert.deepEqual(withoutDuplicateContent(['a', 'b'], [{}, {}], () => undefined).items, ['a', 'b']);
  // A start frame sent beside the references: a copy of it among the references is dropped.
  assert.deepEqual(withoutDuplicateContent(['copy', 'ivo'], ['S', 'I'], (p) => p, ['S']).items, ['ivo']);
});
