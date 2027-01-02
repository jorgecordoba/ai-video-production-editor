import assert from 'node:assert/strict';
import { test } from 'node:test';
import { imageSizeOf } from './imageHeader.ts';

const uri = (hex: string) => `data:image/x;base64,${Buffer.from(hex.replace(/\s/g, ''), 'hex').toString('base64')}`;

test('the size of a picture is read from its first bytes', () => {
  assert.deepEqual(imageSizeOf(uri('89504e470d0a1a0a 0000000d49484452 00000780 00000438 0806000000')), { width: 1920, height: 1080 });
  // A JPEG with a block before its size.
  assert.deepEqual(imageSizeOf(uri('ffd8 ffe00004aabb ffc4000401ff ffc2001108 0438 0956 03011100021101031101')), { width: 2390, height: 1080 });
  assert.deepEqual(imageSizeOf(uri(`52494646 00000000 57454250 56503858 0a000000 00000000 7f0700 370400 ${'00'.repeat(8)}`)), { width: 1920, height: 1080 });
  assert.deepEqual(imageSizeOf(uri(`52494646 00000000 57454250 56503820 00000000 000000 9d012a 8007 3804 ${'00'.repeat(8)}`)), { width: 1920, height: 1080 });
  // VP8L: 14 bits of width - 1, then 14 of height - 1.
  assert.deepEqual(imageSizeOf(uri(`52494646 00000000 57454250 5650384c 00000000 2f 7fc70d01 ${'00'.repeat(8)}`)), { width: 1920, height: 1080 });
});

test('what is not a picture with a size has none', () => {
  for (const image of ['https://cdn.example.com/a.png', 'data:image/png,abc', 'data:image/png;base64,', 'data:image/png;base64,%%%', uri('ffd8ffe0ffff'), uri('89504e47'), uri('00000000'), uri('524946460000000057454250 56503858'), uri('524946460000000057454250 5650384c 00000000 2f7fc7')]) assert.equal(imageSizeOf(image), null, image);
});
