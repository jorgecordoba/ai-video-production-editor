import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectiveRunwayResolution, runwayResolutionOptions, shownRunwayResolution } from './runwayVideoOptions.ts';

test('a resolution kept from another model shows what is sent and billed (review 5, R5-3)', () => {
  assert.equal(runwayResolutionOptions('runway-seedance25').includes('2k' as never), false, 'Seedance 2.5 has no 2K');
  const shown = shownRunwayResolution('runway-seedance25', '2k');
  assert.equal(shown, effectiveRunwayResolution('runway-seedance25', '2k'));
  assert.ok(runwayResolutionOptions('runway-seedance25').includes(shown as never), 'the shown value is one of the options');
  assert.notEqual(shown, runwayResolutionOptions('runway-seedance25')[0], 'not the first option (480p) the select used to fall back to');
  assert.equal(shownRunwayResolution('runway-seedance25', '1080p'), '1080p', 'a valid pick is shown as is');
  assert.equal(shownRunwayResolution('kling-v3-pro-i2v-fal', '2k'), '2k', 'non-Runway models are left alone');
});
