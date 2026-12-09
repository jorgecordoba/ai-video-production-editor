import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aspectMismatchWarning, aspectRatioValue, attachLibraryTake, describeSkippedTakes, describeTakeUrl, libraryVideoDurability, linkDraftsToSavedTakes, pickSavedTakePath, resolveDraftTakeUrls, withVideoVersion } from './shotTakes.ts';

test('withVideoVersion appends, de-duplicates and selects', () => {
  const empty = withVideoVersion({}, 'a.mp4');
  assert.deepEqual(empty, { videoUrl: 'a.mp4', videoVersions: ['a.mp4'], selectedVideoIndex: 0 });

  // A legacy shot with only videoUrl keeps it as take 1.
  const legacy = withVideoVersion({ videoUrl: 'old.mp4' }, 'new.mp4');
  assert.deepEqual(legacy, { videoUrl: 'new.mp4', videoVersions: ['old.mp4', 'new.mp4'], selectedVideoIndex: 1 });

  const shot = { videoUrl: 'b.mp4', videoVersions: ['a.mp4', 'b.mp4', 'c.mp4'], selectedVideoIndex: 1, prompt: 'keep me' };
  const added = withVideoVersion(shot, 'd.mp4');
  assert.deepEqual(added.videoVersions, ['a.mp4', 'b.mp4', 'c.mp4', 'd.mp4']);
  assert.equal(added.selectedVideoIndex, 3);
  assert.equal(added.prompt, 'keep me');
  assert.deepEqual(shot.videoVersions, ['a.mp4', 'b.mp4', 'c.mp4'], 'input not mutated');

  const again = withVideoVersion(shot, 'a.mp4');
  assert.deepEqual(again.videoVersions, ['a.mp4', 'b.mp4', 'c.mp4']);
  assert.equal(again.selectedVideoIndex, 0);
  assert.equal(again.videoUrl, 'a.mp4');
});

test('libraryVideoDurability', () => {
  const cases: Array<[string, boolean, string]> = [
    ['blob:http://localhost:5173/1234', true, 'copy'],
    ['blob:http://localhost:5173/1234', false, 'warn'],
    ['data:video/mp4;base64,AAAA', true, 'copy'],
    ['data:video/mp4;base64,AAAA', false, 'warn'],
    ['https://cdn.example.com/v.mp4', true, 'copy'],
    ['http://cdn.example.com/v.mp4', false, 'warn'],
    ['file:///C:/Projects/film/media/videos/a.mp4', true, 'keep'],
    ['file:///C:/Projects/film/media/videos/a.mp4', false, 'keep'],
    ['C:\\Videos\\a.mp4', false, 'keep'],
    ['/Users/me/a.mp4', false, 'keep'],
  ];
  for (const [url, folder, expected] of cases) assert.equal(libraryVideoDurability(url, folder), expected, `${url} folder=${folder}`);
});

test('aspect ratio checks', () => {
  assert.ok(Math.abs(aspectRatioValue('16:9')! - 16 / 9) < 1e-9);
  assert.equal(aspectRatioValue('2.39:1'), 2.39);
  assert.equal(aspectRatioValue('235:100'), 2.35);
  assert.equal(aspectRatioValue('nonsense'), null);
  assert.equal(aspectMismatchWarning(1920, 1080, '16:9'), null);
  assert.equal(aspectMismatchWarning(1280, 536, '2.39:1'), null, 'within 3 %');
  assert.match(aspectMismatchWarning(1080, 1920, '16:9') || '', /1080×1920 \(0\.56:1\); the shot is 16:9/);
  assert.equal(aspectMismatchWarning(0, 0, '16:9'), null, 'unknown size: no warning');
});

test('attachLibraryTake selects the new take and notes its origin', () => {
  const shot = { videoUrl: 'a.mp4', videoVersions: ['a.mp4'], selectedVideoIndex: 0, analysisNotes: ['Earlier note'] };
  const next = attachLibraryTake(shot, 'file:///p/media/lib.mp4', 'Drone pass');
  assert.equal(next.videoUrl, 'file:///p/media/lib.mp4');
  assert.deepEqual(next.videoVersions, ['a.mp4', 'file:///p/media/lib.mp4']);
  assert.equal(next.selectedVideoIndex, 1);
  assert.deepEqual(next.analysisNotes, ['Earlier note', 'Take v2 attached from the Library: "Drone pass".']);
  assert.deepEqual(attachLibraryTake(next, 'file:///p/media/lib.mp4', 'Drone pass').analysisNotes, next.analysisNotes, 'no duplicate note');
});

test('pickSavedTakePath keeps the selected take, else the newest saved one', () => {
  const saved = ['a.mp4', null, 'c.mp4', null];
  assert.equal(pickSavedTakePath(saved, 0), 'a.mp4');
  // The selected take could not be read: fall back to the newest take that was saved.
  assert.equal(pickSavedTakePath(saved, 1), 'c.mp4');
  assert.equal(pickSavedTakePath(saved, 3), 'c.mp4');
  // A missing selection (-1) also falls back.
  assert.equal(pickSavedTakePath(saved, -1), 'c.mp4');
  assert.equal(pickSavedTakePath([null, null], 0), null);
  assert.equal(pickSavedTakePath([], 0), null);
});

test('describeTakeUrl never logs payloads or query strings', () => {
  assert.equal(describeTakeUrl('blob:http://localhost/0b6e-11'), 'blob:http://localhost/0b6e-11');
  assert.equal(describeTakeUrl('https://cdn.example.com/v.mp4?X-Amz-Signature=secret#t=1'), 'https://cdn.example.com/v.mp4');
  assert.equal(describeTakeUrl('data:video/mp4;base64,AAAAIGZ0eXBpc29t'), 'data:video/mp4;base64,…');
  assert.ok(describeTakeUrl(`https://example.com/${'x'.repeat(300)}.mp4`).length <= 120);
});

test('describeSkippedTakes names the count and the shots once each', () => {
  assert.equal(
    describeSkippedTakes([{ shot: 7, take: 1, url: 'blob:a', reason: 'x' }]),
    'Saved. 1 old take could not be read and was left out (shot 7).',
  );
  assert.equal(
    describeSkippedTakes([
      { shot: 7, take: 1, url: 'blob:a', reason: 'x' },
      { shot: 4, take: 2, url: 'blob:b', reason: 'x' },
      { shot: 7, take: 3, url: 'blob:c', reason: 'x' },
    ]),
    'Saved. 3 old takes could not be read and were left out (shots 4, 7).',
  );
});

test('Runway drafts keep finding their take after a save renames it and a reload resolves it', () => {
  const draft = { videoUrl: 'file:///p/media/runway/draft-abc.mp4', taskId: 'abc', duration: 5, createdAt: '2026-12-09T10:00:00Z' };
  const other = { videoUrl: 'blob:http://localhost/gone', taskId: 'def', duration: 5, createdAt: '2026-12-09T10:00:00Z' };
  const saved = linkDraftsToSavedTakes([draft, other], new Map([[draft.videoUrl, 'media/videos/storyboards/shot_03_video_v2.mp4']]));
  assert.deepEqual(saved?.[0], { ...draft, videoPath: 'media/videos/storyboards/shot_03_video_v2.mp4' });
  // A draft whose take was not saved is left as it was.
  assert.deepEqual(saved?.[1], other);

  const loaded = resolveDraftTakeUrls(saved, (path) => `file:///p/${path}`);
  assert.equal(loaded?.[0].videoUrl, 'file:///p/media/videos/storyboards/shot_03_video_v2.mp4');
  assert.equal(loaded?.[1].videoUrl, other.videoUrl);

  // Saving again after the reload: the draft's URL is now the shot file, which maps to the same path.
  const resaved = linkDraftsToSavedTakes(loaded, new Map([[loaded![0].videoUrl, 'media/videos/storyboards/shot_03_video_v2.mp4']]));
  assert.equal(resaved?.[0].videoPath, 'media/videos/storyboards/shot_03_video_v2.mp4');
  // If that take could not be read this time, the previous path is kept.
  assert.equal(linkDraftsToSavedTakes(loaded, new Map())?.[0].videoPath, 'media/videos/storyboards/shot_03_video_v2.mp4');
  assert.equal(linkDraftsToSavedTakes(undefined, new Map()), undefined);
});
