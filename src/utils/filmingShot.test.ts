import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filmingBlocker, filmingBlockerAdvice, filmingModelFlags, filmingSettingControls, mergeFilmingSettings, pruneFilmingOverride, type FilmingModelSettings } from './filmingShotSettings.ts';
import { buildAutoShotReferences, buildReferenceImagesLine, enabledExtraReferences, selectFilmingReferenceImages, type ShotFilmingReference } from './filmingShotReferences.ts';

const BASE: FilmingModelSettings = {
  videoModel: 'veo-3.1-fast-generate-preview', durationSeconds: 5,
  ltxAspectRatio: '16:9', ltxResolution: '1080p', ltxFps: 24, ltxCameraMotion: 'static', ltxGenerateAudio: true,
  pVideoAspectRatio: '16:9', pVideoResolution: '720p', pVideoFps: 24, pVideoDraftMode: false, pVideoPromptUpsampling: true,
  klingAspectRatio: '16:9', klingGenerateAudio: true, klingShotType: 'customize', klingNegativePrompt: '', klingCfgScale: 0.5,
  klingMultiPromptText: '', klingBindConceptElements: true, klingUseReferenceVideoForO3: false,
  veoElementsText: '', veoBindConceptElements: true,
  runwayResolution: '720p', runwayImageMode: 'keyframes', runwayAudio: true, runwayAspectRatio: '16:9', runwayDraft: false,
};

test('a shot override wins over the project default; empty values do not', () => {
  const merged = mergeFilmingSettings(BASE, { videoModel: 'runway-kling4', durationSeconds: 10, klingShotType: undefined });
  assert.equal(merged.videoModel, 'runway-kling4');
  assert.equal(merged.durationSeconds, 10);
  assert.equal(merged.klingShotType, 'customize');
  assert.equal(mergeFilmingSettings(BASE, { videoModel: '' }).videoModel, BASE.videoModel);
  assert.equal(mergeFilmingSettings(BASE, undefined), BASE);
  // Words of older projects that no provider takes (#150).
  const old = mergeFilmingSettings(BASE, { ltxCameraMotion: 'medium', klingShotType: 'dynamic' } as never);
  assert.deepEqual([old.ltxCameraMotion, old.klingShotType], ['static', 'customize']);
});

test('pruning keeps only real changes', () => {
  assert.deepEqual(pruneFilmingOverride(BASE, { videoModel: BASE.videoModel, durationSeconds: 8 }), { durationSeconds: 8 });
  assert.equal(pruneFilmingOverride(BASE, { durationSeconds: 5 }), undefined);
});

test('model flags: references, end frame and Runway image mode', () => {
  assert.equal(filmingModelFlags('seedance-2.5-omni-fal').referenceImageLimit, 9);
  assert.equal(filmingModelFlags('seedance-2.5-omni-fal').usesEndFrame, false);
  assert.equal(filmingModelFlags('seedance-2.5-i2v-fal').usesEndFrame, true);
  assert.equal(filmingModelFlags('veo-3.1-generate-preview').referenceImageLimit, 0);
  const wanKeys = filmingModelFlags('runway-wan3', { runwayImageMode: 'keyframes' });
  assert.deepEqual([wanKeys.referenceImageLimit, wanKeys.usesEndFrame, wanKeys.usesStartFrame], [0, true, true]);
  const wanRefs = filmingModelFlags('runway-wan3', { runwayImageMode: 'references' });
  assert.deepEqual([wanRefs.referenceImageLimit, wanRefs.usesEndFrame, wanRefs.usesStartFrame], [9, false, false]);
  const kling = filmingModelFlags('runway-kling4', { runwayImageMode: 'references' });
  assert.deepEqual([kling.referenceImageLimit, kling.usesEndFrame, kling.usesStartFrame, kling.runwayChoosesImageMode], [9, true, true, false]);
  assert.equal(filmingModelFlags('grok-imagine-video').isTextOnlyVideoModel, true);
});

test('setting controls per model', () => {
  assert.ok(filmingSettingControls('kling-v3-pro-i2v-fal').some((control) => control.key === 'klingCfgScale'));
  assert.ok(!filmingSettingControls('kling-o3-pro-fal').some((control) => control.key === 'klingCfgScale'));
  // Only what reaches the model (#150): an image decides the shape, and a text has no elements.
  const [ratio, elements] = ['klingAspectRatio', 'klingBindConceptElements'].map((key) => ['kling-v3-pro-i2v-fal', 'kling-v3-pro-t2v-fal', 'kling-o3-pro-fal'].map((model) => filmingSettingControls(model).some((control) => control.key === key)));
  assert.deepEqual([ratio, elements], [[false, true, true], [true, false, true]]);
  assert.deepEqual(filmingSettingControls('runway-wan3', ['480p', '720p', '1080p']).map((control) => control.key), ['runwayAspectRatio', 'runwayResolution', 'runwayImageMode', 'runwayAudio']);
  assert.deepEqual(filmingSettingControls('runway-kling4', ['720p', '1080p']).map((control) => control.key), ['runwayAspectRatio', 'runwayResolution']);
  assert.deepEqual(filmingSettingControls('seedance-2.5-omni-fal'), []);
  assert.equal(filmingSettingControls('runway-seedance25', ['480p', '720p', '1080p']).at(-1)?.key, 'runwayDraft');
});

test('auto references: Concept first, then new context and burst images, no duplicates', () => {
  const refs = buildAutoShotReferences({
    concept: [
      { url: 'u-mara', label: 'Mara · reference sheet', kind: 'character' },
      { url: 'u-coat', label: 'Mara · Rain coat', kind: 'outfit' },
      { url: 'u-harbor', label: 'Harbor', kind: 'environment' },
    ],
    context: [
      { id: 'c1', name: 'Mara', purpose: 'Match character identity/wardrobe.', tag: 'wardrobe', imageUrl: 'u-mara' },
      { id: 'c2', name: 'Lantern', purpose: 'Match this prop exactly.', tag: 'props', imageUrl: 'u-lantern' },
      { id: 'c3', name: 'No image', purpose: '', tag: 'other' },
    ],
    burst: [{ id: 'b1', name: 'Dock', kind: 'location', imageUrl: 'u-dock' }],
  });
  assert.deepEqual(refs.map((ref) => [ref.label, ref.role, ref.source]), [
    ['Mara · reference sheet', 'character', 'concept'],
    ['Mara · Rain coat', 'outfit', 'concept'],
    ['Harbor', 'environment', 'concept'],
    ['Lantern', 'prop', 'context'],
    ['Dock (location)', 'other', 'burst'],
  ]);
});

test('selected images and the REFERENCE IMAGES line', () => {
  const refs = buildAutoShotReferences({ concept: [
    { url: 'u-mara', label: 'Mara', kind: 'character' },
    { url: 'u-harbor', label: 'Harbor', kind: 'environment' },
    { url: 'u-lamp', label: 'Lamp', kind: 'prop' },
  ] });
  refs[2].enabled = false;
  const images = selectFilmingReferenceImages({ references: refs, startFrameUrl: 'u-start', startFrameFirst: true, limit: 9 });
  assert.deepEqual(images.map((image) => image.label), ['start frame', 'Mara', 'Harbor']);
  assert.equal(
    buildReferenceImagesLine(images),
    'REFERENCE IMAGES: Image 1 = start frame (composition, pose and the opening moment); Image 2 = Mara (identity, face and wardrobe); Image 3 = Harbor (location, mood and lighting).',
  );
  assert.equal(selectFilmingReferenceImages({ references: refs, startFrameUrl: 'u-start', startFrameFirst: true, limit: 2 }).length, 2);
  assert.deepEqual(selectFilmingReferenceImages({ references: refs, startFrameFirst: false, limit: 9 }).map((image) => image.label), ['Mara', 'Harbor']);
  assert.equal(buildReferenceImagesLine([]), '');
});

test('Kling extra references: ticked non-Concept entries only', () => {
  const list: ShotFilmingReference[] = [
    { id: 'c', url: 'u1', label: 'Mara', role: 'character', source: 'concept' },
    { id: 'x', url: 'u2', label: 'Pier at dusk', role: 'environment', source: 'context' },
    { id: 'y', url: 'u3', label: 'Theodore', role: 'character', source: 'context', enabled: false },
    { id: 'z', url: 'u4', label: 'Upload', role: 'other', source: 'upload' },
  ];
  assert.deepEqual(enabledExtraReferences(list).map((ref) => ref.id), ['x', 'z']);
});

test('end frame alone: no model offers it (#28: Runway refused Seedance 2.5 live)', () => {
  for (const model of ['runway-seedance25', 'runway-happywan', 'runway-wan3', 'runway-hailuo3', 'runway-kling3-pro', 'seedance-2.5-i2v-fal']) {
    assert.equal(filmingModelFlags(model, { runwayImageMode: 'keyframes' }).filmsFromEndFrameAlone, false, model);
  }
  const base = { modelLabel: 'M', hasVoiceover: false, hasStartFrame: false, burstReferenceCount: 0, burstReferenceModels: [], hasMotionReference: false, canAutoResolveMotionReference: false };
  const keyframes = { runwayImageMode: 'keyframes' as const, klingUseReferenceVideoForO3: false };
  // A shot saved with "No start frame" ticked needs a start frame again.
  assert.equal(filmingBlocker({ ...base, model: 'runway-seedance25', settings: keyframes, endFrameOnly: true }), 'no storyboard or start frame');
  assert.equal(filmingBlocker({ ...base, model: 'runway-seedance25', settings: keyframes, hasStartFrame: true, endFrameOnly: true }), null);
});

test('filmingBlockerAdvice says what to do about a disabled Film (#27)', () => {
  assert.match(filmingBlockerAdvice('no storyboard or start frame', { hasEndFrame: true, endFrameAlone: true }), /tick "No start frame/);
  assert.doesNotMatch(filmingBlockerAdvice('no storyboard or start frame', { hasEndFrame: true, endFrameAlone: false }), /No start frame/);
  assert.match(filmingBlockerAdvice('no storyboard or start frame', { hasEndFrame: false, endFrameAlone: true }), /Add a start frame/);
  assert.equal(filmingBlockerAdvice('Seedance needs a voiceover audio track', { hasEndFrame: false, endFrameAlone: false }), "Can't film: Seedance needs a voiceover audio track.");
});
