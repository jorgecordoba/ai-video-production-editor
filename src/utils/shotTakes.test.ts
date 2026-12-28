import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectRelativePath } from './fileUrl.ts';
import { aspectMismatchWarning, aspectRatioValue, attachLibraryTake, classifyTakeFailure, discardShotTake, takeFileNumber, describeSkippedTakes, describeTakeUrl, libraryVideoDurability, linkDraftsToSavedTakes, pickSavedTakePath, removeShotTakes, resolveDraftTakeUrls, selectTake, restorePendingTakes, shownTakeIndex, stepTake, withVideoVersion, withVideoVersions } from './shotTakes.ts';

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

  // A project saved by upstream: the shown take (a project file) is not in its raw-URL versions.
  const upstream = withVideoVersion({ videoUrl: 'file:///p/shot_05_video.mp4', videoVersions: ['https://cdn/old1.mp4', 'https://cdn/old2.mp4'] }, 'new.mp4');
  assert.deepEqual(upstream.videoVersions, ['https://cdn/old1.mp4', 'https://cdn/old2.mp4', 'file:///p/shot_05_video.mp4', 'new.mp4']);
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

test('describeSkippedTakes separates takes that may load later from those that will not', () => {
  const take = (shot: number, kind: 'transient' | 'permanent') => ({ shot, take: 1, url: 'u', label: 'u', reason: 'x', kind });
  assert.equal(describeSkippedTakes([take(7, 'permanent')]), 'Saved. 1 take can no longer be read and stays until you remove it (shot 7).');
  assert.equal(
    describeSkippedTakes([take(7, 'transient'), take(4, 'transient'), take(7, 'permanent')]),
    'Saved. 2 takes are waiting to be saved (shots 4, 7); 1 take can no longer be read and stays until you remove it (shot 7).',
  );
});

test('classifyTakeFailure: what may still load later and what never will', () => {
  const network = new TypeError('Failed to fetch');
  assert.equal(classifyTakeFailure('https://cdn/x.mp4', network), 'transient');
  assert.equal(classifyTakeFailure('https://cdn/x.mp4', new Error('Failed to fetch asset: 503')), 'transient');
  assert.equal(classifyTakeFailure('https://cdn/x.mp4', new Error('Failed to fetch asset: 429')), 'transient');
  assert.equal(classifyTakeFailure('https://cdn/x.mp4', new Error('Failed to fetch asset: 404')), 'permanent');
  assert.equal(classifyTakeFailure('https://cdn/x.mp4', new Error('Failed to fetch asset: 403')), 'permanent');
  // A revoked blob: URL fails exactly like being offline, but never comes back.
  assert.equal(classifyTakeFailure('blob:http://localhost/1', network), 'permanent');
  assert.equal(classifyTakeFailure('file:///p/missing.mp4', new Error('ENOENT')), 'permanent');
  // Offline: even a 404-looking answer may be a captive portal; retry later.
  assert.equal(classifyTakeFailure('https://cdn/x.mp4', new Error('Failed to fetch asset: 404'), false), 'transient');
});

test('restorePendingTakes puts pending takes back at their places', () => {
  assert.deepEqual(restorePendingTakes(['a', 'c'], [{ url: 'b', index: 1 }]), ['a', 'b', 'c']);
  assert.deepEqual(restorePendingTakes(['a'], [{ url: 'z', index: 9 }, { url: 'p', index: 0 }]), ['p', 'a', 'z']);
  assert.deepEqual(restorePendingTakes(['a', 'b'], [{ url: 'b', index: 0 }]), ['a', 'b'], 'no duplicates');
  assert.deepEqual(restorePendingTakes(['a'], undefined), ['a']);
});

test('removeShotTakes drops only the given takes and keeps a valid selection', () => {
  const shots = [
    { shot: 1, videoVersions: ['a', 'b', 'c'], videoUrl: 'b', selectedVideoIndex: 1 },
    { shot: 2, videoVersions: ['b'], videoUrl: 'b', selectedVideoIndex: 0 },
  ];
  const [one, two] = removeShotTakes(shots, [{ shot: 1, url: 'b' }]);
  assert.deepEqual(one, { shot: 1, videoVersions: ['a', 'c'], videoUrl: 'c', selectedVideoIndex: 1 });
  assert.equal(two, shots[1], 'other shots untouched, even with the same URL');
  const [emptied] = removeShotTakes([shots[1]], [{ shot: 2, url: 'b' }]);
  assert.deepEqual(emptied, { shot: 2, videoVersions: undefined, videoUrl: undefined, selectedVideoIndex: undefined });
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

test('projectRelativePath recognises files inside the project folder only', () => {
  const folder = 'file:///Users/x/My%20Film';
  assert.equal(projectRelativePath('file:///Users/x/My%20Film/media/videos/a%20b.mp4', folder), 'media/videos/a b.mp4');
  assert.equal(projectRelativePath('file:///Users/x/My%20Film2/media/a.mp4', folder), null, 'a sibling folder is not the project');
  assert.equal(projectRelativePath('file:///Users/x/My%20Film/../other/a.mp4', folder), null);
  assert.equal(projectRelativePath('https://cdn/a.mp4', folder), null);
  assert.equal(projectRelativePath('file:///C:/Films/p/media/a.mp4', 'file:///C:/Films/p'), 'media/a.mp4');
});

test('takeFileNumber reads K from shot_NN_video_vK files', () => {
  assert.equal(takeFileNumber('media/videos/storyboards/shot_05_video_v12.mp4'), 12);
  assert.equal(takeFileNumber('media/videos/storyboards/shot_05_video_v3_2.mov'), 3);
  assert.equal(takeFileNumber('media/videos/storyboards/shot_05_video.mp4'), 0);
  assert.equal(takeFileNumber('media/videos/library/clip.mp4'), 0);
});

test('withVideoVersions keeps a shown take missing from videoVersions (upstream projects)', () => {
  // Upstream saved the shown take only in videoUrl.
  const shot = { shot: 1, videoUrl: 'old.mp4', videoVersions: ['a.mp4'], selectedVideoIndex: 0 };
  const next = withVideoVersions(shot, ['p1.mp4', 'p2.mp4', 'a.mp4'], 'p2.mp4');
  assert.deepEqual(next.videoVersions, ['a.mp4', 'old.mp4', 'p1.mp4', 'p2.mp4']);
  assert.equal(next.videoUrl, 'p2.mp4');
  assert.equal(next.selectedVideoIndex, 3);
  // The selected take is added even when it is not in urls.
  assert.deepEqual(withVideoVersions({ videoVersions: [] }, [], 'x.mp4').videoVersions, ['x.mp4']);
});

test('withVideoVersion (upscale) keeps the shown take of an upstream project', () => {
  const next = withVideoVersion({ videoUrl: 'old.mp4', videoVersions: [] }, 'hd.mp4');
  assert.deepEqual(next.videoVersions, ['old.mp4', 'hd.mp4']);
  assert.equal(next.selectedVideoIndex, 1);
});

test('stepTake walks every take and keeps the upstream shown take in the list', () => {
  const upstream = { videoUrl: 'old.mp4', videoVersions: ['a.mp4', 'b.mp4'] };
  assert.equal(shownTakeIndex(upstream), 2);
  const back = stepTake(upstream, -1);
  assert.equal(back.videoUrl, 'b.mp4');
  assert.deepEqual(back.videoVersions, ['a.mp4', 'b.mp4', 'old.mp4']);
  assert.equal(stepTake(back, 1).videoUrl, 'old.mp4');
  assert.equal(stepTake(stepTake(back, -1), -1).videoUrl, 'a.mp4', 'clamped at the first take');
  assert.equal(stepTake(upstream, 1).videoUrl, 'old.mp4', 'clamped at the last take');
});

test('upstream shot (shown take missing from videoVersions): selecting or removing a take keeps the shown take (review 5, R5-2)', () => {
  const upstream = { shot: 1, videoUrl: 'file:///p/media/videos/storyboards/shot_01_video.mp4', videoVersions: ['https://cdn/a.mp4', 'https://cdn/b.mp4'] };
  const picked = selectTake(upstream, 'https://cdn/a.mp4');
  assert.deepEqual(picked.videoVersions, ['https://cdn/a.mp4', 'https://cdn/b.mp4', upstream.videoUrl], 'the local take stays a take');
  assert.equal(picked.videoUrl, 'https://cdn/a.mp4');
  assert.equal(picked.selectedVideoIndex, 0);
  assert.equal(selectTake(upstream, 'https://elsewhere/x.mp4'), upstream, 'a URL that is not a take is ignored');
  const [removed] = removeShotTakes([upstream], [{ shot: 1, url: 'https://cdn/b.mp4' }]);
  assert.deepEqual(removed.videoVersions, ['https://cdn/a.mp4', upstream.videoUrl]);
  assert.equal(removed.videoUrl, upstream.videoUrl);
  assert.equal(removed.selectedVideoIndex, 1, 'no -1 index');
});

test('projectRelativePath: the drive letter case does not count (review 5, R5-4)', () => {
  assert.equal(projectRelativePath('file:///c:/Films/Ep1/media/videos/a.mp4', 'file:///C:/Films/Ep1'), 'media/videos/a.mp4');
  assert.equal(projectRelativePath('file:///C:/Films/Ep1/media/videos/a.mp4', 'file:///c:/Films/Ep1/'), 'media/videos/a.mp4');
  assert.equal(projectRelativePath('file:///D:/Films/Ep1/a.mp4', 'file:///C:/Films/Ep1'), null, 'another drive is another folder');
});

test('a Windows project folder typed in another letter case is the same folder (review 6, L4)', async () => {
  const { projectRelativePath: rel } = await import('./fileUrl.ts');
  assert.equal(rel('file:///C:/users/me/film/media/a.mp4', 'file:///C:/Users/Me/Film'), 'media/a.mp4');
  assert.equal(rel('file://server/Share/Film/x.png', 'file://SERVER/share/film'), 'x.png');
  assert.equal(rel('file:///Users/me/film/a.mp4', 'file:///Users/Me/Film'), null, 'POSIX paths keep their case');
});

test('the drive or volume of a file URL, so a take on an unplugged drive is not called lost (review 6, L5)', async () => {
  const { fileUrlVolumeRoot } = await import('./shotTakes.ts');
  assert.equal(fileUrlVolumeRoot('file:///e:/Footage/a.mp4'), 'E:/');
  assert.equal(fileUrlVolumeRoot('file://nas/media/Film/a.mp4'), '//nas/media/');
  assert.equal(fileUrlVolumeRoot('file:///Volumes/SSD%20T7/a.mp4'), '/Volumes/SSD T7/');
  assert.equal(fileUrlVolumeRoot('file:///media/me/Disk/a.mp4'), '/media/me/Disk/');
  assert.equal(fileUrlVolumeRoot('file:///Users/me/a.mp4'), null);
  assert.equal(fileUrlVolumeRoot('https://x/a.mp4'), null);
});

test('discardShotTake removes the shown take with its draft and record (#27)', () => {
  const shot = {
    shot: 3,
    videoUrl: 'b.mp4',
    videoVersions: ['a.mp4', 'b.mp4'],
    selectedVideoIndex: 1,
    runwayDrafts: [
      { videoUrl: 'b.mp4', taskId: 't2', duration: 5, createdAt: '2026-12-14T10:00:00Z' },
      { videoUrl: 'a.mp4', taskId: 't1', duration: 5, createdAt: '2026-12-14T09:00:00Z', upscaledUrl: 'b.mp4' },
    ],
    takeRecords: { 'b.mp4': { model: 'm' }, 'a.mp4': { model: 'n' } } as never,
  };
  const next = discardShotTake(shot, 'b.mp4');
  assert.equal(next.videoUrl, 'a.mp4');
  assert.deepEqual(next.videoVersions, ['a.mp4']);
  assert.equal(next.selectedVideoIndex, 0);
  // The upscale was paid: the draft stays upscaled, not offered for a second paid upscale.
  assert.deepEqual(next.runwayDrafts, [{ videoUrl: 'a.mp4', taskId: 't1', duration: 5, createdAt: '2026-12-14T09:00:00Z', upscaledUrl: 'b.mp4' }]);
  assert.deepEqual(Object.keys(next.takeRecords as object), ['a.mp4']);
  // The last take: the shot has no video left, nothing else stays behind.
  const empty = discardShotTake(next, 'a.mp4');
  assert.equal(empty.videoUrl, undefined);
  assert.equal(empty.videoVersions, undefined);
  assert.equal(empty.runwayDrafts, undefined);
  assert.equal(empty.takeRecords, undefined);
  // A URL that is not a take changes nothing.
  assert.equal(discardShotTake(shot, 'x.mp4'), shot);
});
