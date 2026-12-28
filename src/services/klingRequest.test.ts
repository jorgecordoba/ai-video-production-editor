import assert from 'node:assert/strict';
import { test } from 'node:test';
import { klingElementInputs, klingElementsText, klingSegments, klingSegmentsProblem, klingStory } from './klingRequest.ts';
import { parseKlingMultiPrompt } from '../utils/klingText.ts';
import { filmingSettingControls, mergeFilmingSettings, type FilmingModelSettings } from '../utils/filmingShotSettings.ts';

const segments = (text: string) => parseKlingMultiPrompt(text);

test('Kling reads a text or segments, never both, and the segments fill the take (#150)', () => {
  assert.deepEqual(klingStory('A walk', [], 5), { prompt: 'A walk' });
  assert.deepEqual(klingStory('A walk', undefined, 5, 'intelligent'), { prompt: 'A walk', shot_type: 'intelligent' });
  assert.deepEqual(klingStory('A walk', undefined, 5, 'dynamic'), { prompt: 'A walk' }, 'a word that Kling never took');
  assert.deepEqual(klingStory('A walk', segments('3| First\nSecond'), 5, 'intelligent'), { multi_prompt: [{ prompt: 'First', duration: '3' }, { prompt: 'Second', duration: '2' }], shot_type: 'customize' });
  assert.deepEqual(klingSegments(segments('a\nb\nc'), 10).map(({ duration }) => duration), [3, 3, 4]);
});

test('segments that Kling would refuse are told before anything is sent (#150)', () => {
  const problem = (text: string, seconds: number, end = false) => klingSegmentsProblem(segments(text), seconds, end);
  assert.equal(problem('', 5, true), null);
  assert.equal(problem('3| First\nSecond', 5), null);
  assert.match(problem('3| First\nSecond', 5, true)!, /no end frame with multi-shot segments.*Nothing was sent/);
  assert.match(problem('3| First', 5)!, /add up to 3 s and the take has 5 s/);
  assert.match(problem('5| First\nSecond', 5)!, /do not fit in 5 s/);
  assert.match(problem('9| First\nSecond', 5)!, /do not fit in 5 s/);
  assert.match(problem('2.5| First\n2.5| Second', 5)!, /whole number of seconds/);
  assert.match(problem(`a\n${'b'.repeat(513)}`, 5)!, /segment 2 has more than the 512/);
});

test('an element is an image or the clip to follow, and the text names it by its number (#150)', () => {
  const image = (name: string) => ({ name, image: { base64: name, mimeType: 'image/png' } });
  const url = ({ base64 }: { base64: string }) => base64;
  assert.equal(klingElementInputs([], url), undefined);
  assert.deepEqual(klingElementInputs([image('a')], url, { base64: 'v', mimeType: 'video/mp4' }), [{ frontal_image_url: 'a', reference_image_urls: ['a'] }, { video_url: 'v' }]);
  assert.equal(klingElementInputs(['a', 'b', 'c', 'd', 'e'].map(image), url, { base64: 'v', mimeType: 'video/mp4' })!.length, 4);
  assert.equal(klingElementsText(['Marta', 'Harbour'], true), '@Element1 is Marta. @Element2 is Harbour. @Element3 is the reference video: follow its movement.');
  assert.equal(klingElementsText([]), '');
});

test('a shot saved with words that the providers never took uses the project\'s setting (#150)', () => {
  const base = { ltxCameraMotion: 'none', klingShotType: 'customize', ltxFps: 24 } as unknown as FilmingModelSettings;
  const merged = mergeFilmingSettings(base, { ltxCameraMotion: 'high', klingShotType: 'static', ltxFps: 50 } as never);
  assert.deepEqual([merged.ltxCameraMotion, merged.klingShotType, merged.ltxFps], ['none', 'customize', 50]);
  assert.equal(mergeFilmingSettings(base, { ltxCameraMotion: 'jib_up' }).ltxCameraMotion, 'jib_up');
  assert.deepEqual(filmingSettingControls('ltx-audio-to-video'), [], 'it only takes the audio, an image and a text');
});
