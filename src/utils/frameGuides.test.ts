import test from 'node:test';
import assert from 'node:assert/strict';
import { frameGuideAspect, frameGuideStyle } from './frameGuides.ts';

test('frameGuideAspect follows the shot ratio and falls back to 16 / 9', () => {
    assert.equal(frameGuideAspect('16:9'), '16 / 9');
    assert.equal(frameGuideAspect('9:16'), '9 / 16');
    assert.equal(frameGuideAspect('2.39:1'), '2.39 / 1');
    assert.equal(frameGuideAspect(' 4 / 3 '), '4 / 3');
    assert.equal(frameGuideAspect(undefined), '16 / 9');
    assert.equal(frameGuideAspect('auto'), '16 / 9');
    assert.equal(frameGuideAspect('0:9'), '16 / 9');
    assert.equal(frameGuideAspect('100:1'), '16 / 9', 'absurd ratios are ignored');
    assert.equal(frameGuideAspect(`${'9'.repeat(400)}:${'9'.repeat(400)}`), '16 / 9', 'numbers that overflow to Infinity');
});

test('frameGuideStyle keeps the ratio within the maximum height', () => {
    assert.deepEqual(frameGuideStyle('9:16'), { aspectRatio: '9 / 16', width: 'min(100%, 203px)' });
    assert.deepEqual(frameGuideStyle('16:9'), { aspectRatio: '16 / 9', width: 'min(100%, 640px)' });
    assert.deepEqual(frameGuideStyle('1280:720'), { aspectRatio: '1280 / 720', width: 'min(100%, 640px)' }, 'Runway pixel ratios');
    assert.deepEqual(frameGuideStyle('nonsense'), { aspectRatio: '16 / 9', width: 'min(100%, 640px)' });
});
