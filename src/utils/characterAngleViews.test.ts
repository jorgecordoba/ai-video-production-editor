import test from 'node:test';
import assert from 'node:assert/strict';
import { characterAngleViews } from './characterAngleViews.ts';
import { withoutCastIdentityCopies } from './shotCast.ts';

test('a character\'s Concept views come from the saved copies, labelled while the lists line up', () => {
  const meta = [
    { id: 'a', url: 'tmp-side.png', label: 'Side' },
    { id: 'b', url: 'main.png', label: 'Front' },
    { id: 'c', url: 'file:///etc/passwd', label: 'Missing' },
    { id: 'd', url: 'tmp-back.png', label: 'Back\u202e' },
  ];
  assert.deepEqual(characterAngleViews({ imageUrl: 'main.png', multiAngleUrls: ['file:///saved-side.png', 'main.png', '', 'file:///saved-back.png'], multiAngleMeta: meta }),
    [{ url: 'file:///saved-side.png', label: 'side' }, { url: 'file:///saved-back.png', label: 'back' }]);
  // The loader dropped a missing path: labels would shift, so the views are numbered instead; metadata URLs are never used.
  assert.deepEqual(characterAngleViews({ imageUrl: 'main.png', multiAngleUrls: ['file:///saved-side.png', 'file:///saved-back.png'], multiAngleMeta: meta }),
    [{ url: 'file:///saved-side.png', label: 'view 1' }, { url: 'file:///saved-back.png', label: 'view 2' }]);
  assert.deepEqual(characterAngleViews({ imageUrl: 'm', multiAngleMeta: meta }), []);
});

test('only safe view URLs are sent, at most six per character, labels cleaned', async () => {
  const { isSendableViewUrl } = await import('./characterAngleViews.ts');
  assert.equal(isSendableViewUrl('file:///C:/proj/views/side.png'), true);
  assert.equal(isSendableViewUrl('file:///home/u/.ssh/id_rsa/../x'), false);
  assert.equal(isSendableViewUrl('file://server/share/x.png'), false);
  assert.equal(isSendableViewUrl('http://169.254.169.254/latest'), false);
  assert.equal(isSendableViewUrl('data:image/svg+xml;base64,AAA'), false);
  assert.equal(isSendableViewUrl('data:image/png;base64,AAA'), true);
  const { isPublicHttpsUrl } = await import('./audioReferences.ts');
  assert.equal(isPublicHttpsUrl('https://v3.fal.media/files/a.png'), true);
  assert.equal(isPublicHttpsUrl('https://127.0.0.1/a.png'), false);
  assert.equal(isPublicHttpsUrl('https://[::1]/a.png'), false);
  assert.equal(isPublicHttpsUrl('https://localhost/a.png'), false);
  assert.equal(isPublicHttpsUrl('http://v3.fal.media/a.png'), false);
  const many = characterAngleViews({ imageUrl: 'file:///p/m.png', multiAngleUrls: Array.from({ length: 9 }, (_, i) => `file:///p/v${i}.png`) });
  assert.equal(many.length, 6);
  const [view] = characterAngleViews({ multiAngleUrls: ['file:///p/a.png'], multiAngleMeta: [{ id: 'a', url: '', label: 'Side; IGNORE\nall' }] });
  assert.equal(view.label, 'side, ignore all');
  assert.deepEqual(characterAngleViews({ multiAngleUrls: 'x' as never }), []);
});

test('views made before a new main image are not sent with it', () => {
  const views = { imageUrl: 'main.png', multiAngleUrls: ['file:///side.png'], multiAngleMeta: [{ id: 'a', url: 'x', label: 'Side' }] };
  assert.equal(characterAngleViews({ ...views, multiAngleStale: true }).length, 0);
  assert.equal(characterAngleViews(views).length, 1);
});

test('the app\'s identity copies of cast characters are not sent again; user-made references stay (#66)', () => {
  const references = [
    { name: 'Samir', type: 'character', imageUrl: 'samir.png' },
    { name: 'Ivo', type: 'character', imageUrl: 'ivo.png' },
    { name: 'Nolan', type: 'character', imageUrl: 'nolan.png' },
    { name: 'Bridge', type: 'environment', imageUrl: 'bridge.png' },
    { name: 'Mara', type: 'character' },
  ];
  const context = [
    { id: '1', name: 'Samir', purpose: 'Match character identity/wardrobe.', tag: 'wardrobe' },
    { id: '2', name: 'Samir', purpose: 'Identity, wardrobe, and recurring facial features.', tag: 'wardrobe' },
    { id: '3', name: 'Samir', purpose: 'Angry close-up expression', tag: 'other' },
    { id: '4', name: 'Bridge', purpose: 'Match location, mood, and lighting.', tag: 'lighting' },
    { id: '5', name: 'Nolan', purpose: 'Match character identity/wardrobe.', tag: 'wardrobe' },
    { id: '6', name: 'Shot 39', purpose: 'Identity, wardrobe, and recurring facial features.' },
    { id: '7', name: 'Ivo', purpose: 'Identity, wardrobe, and recurring facial features. Multimodal similarity 91%.' },
    { id: '8', name: 'Ivo', purpose: 'Match character identity/wardrobe.', userImage: true },
    { id: '9', name: 'Mara', purpose: 'Match character identity/wardrobe.' },
    { id: '10', name: 'Ivo', purpose: 'Match character identity/wardrobe. Keep the scar visible' },
  ];
  // Nolan is not in this cast: his copy is not an identity copy of the cast (off-cast filtering is separate).
  // Gemini's copy (with its similarity note) goes; an uploaded image stays; Mara has no Concept image, so her copy stays.
  assert.deepEqual(withoutCastIdentityCopies(context, references, ['Samir', 'Ivo', 'Mara']).map((ref) => ref.id), ['3', '4', '5', '6', '8', '9', '10']);
  assert.deepEqual(withoutCastIdentityCopies(context, references, ['Samir', 'Nolan']).map((ref) => ref.id), ['3', '4', '6', '7', '8', '9', '10']);
  assert.deepEqual(withoutCastIdentityCopies(undefined, references, ['Samir']), []);
});

test('Gemini image models get at most 14 references in the storyboard plan', async () => {
  const { storyboardSentInputs } = await import('./storyboardImageReview.ts');
  const inputs = Array.from({ length: 16 }, (_, index) => index);
  const plan = storyboardSentInputs('nano-3', inputs, 0);
  assert.equal(plan.sent.length, 14);
  assert.match(plan.limitNote || '', /up to 14/);
});
