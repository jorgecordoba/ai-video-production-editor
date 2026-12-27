import test from 'node:test';
import assert from 'node:assert/strict';

import { pickReferenceImageForYaw } from './environmentAngles.ts';

test('uses the angle nearest to the shot yaw and falls back to the base image', () => {
  const reference = {
    imageUrl: 'base.png',
    multiAngleMeta: [
      { id: 'l', url: 'left.png', yaw: -90, pitch: 0 },
      { id: 'r', url: 'right.png', yaw: 90, pitch: 0 },
      { id: 't', url: 'top.png', yaw: 170, pitch: 40 },
    ],
  };
  assert.equal(pickReferenceImageForYaw(reference, 80), 'right.png');
  assert.equal(pickReferenceImageForYaw(reference, -100), 'left.png');
  assert.equal(pickReferenceImageForYaw(reference, 180), 'base.png');
  assert.equal(pickReferenceImageForYaw(reference, 0), 'base.png');
  assert.equal(pickReferenceImageForYaw(reference, undefined), 'base.png');
});

test('a party location keeps its crowd in new views; an empty office stays empty', async () => {
  const { environmentHasCrowd, environmentPeopleClause } = await import('./environmentAngles.ts');
  assert.equal(environmentHasCrowd('Penthouse ballroom, champagne tower, elegant guests in evening wear'), true);
  assert.equal(environmentHasCrowd('Glass office, desk, skyline at night'), false);
  assert.match(environmentPeopleClause('engagement party'), /crowd/);
  assert.equal(environmentPeopleClause('janitor closet with shelves'), 'empty set, no people');
});

test('a view rendered again for the same yaw wins over the older one', async () => {
  const { pickReferenceImageForYaw } = await import('./environmentAngles.ts');
  const ref = { imageUrl: 'base', multiAngleMeta: [{ id: 'a', url: 'old-180', yaw: 180, pitch: 0 }, { id: 'b', url: 'new-180', yaw: 180, pitch: 0 }] };
  assert.equal(pickReferenceImageForYaw(ref as never, 180), 'new-180');
  assert.equal(pickReferenceImageForYaw(ref as never, 0), 'base');
});

test('the yaw picker prefers the project copy of an angle over the provider link', async () => {
  const { pickReferenceImageForYaw } = await import('./environmentAngles.ts');
  const ref = { imageUrl: 'base', multiAngleUrls: ['file:///p/angle_1.png'], multiAngleMeta: [{ id: 'a', url: 'https://fal.media/x.png', yaw: 180, pitch: 0 }] };
  assert.equal(pickReferenceImageForYaw(ref as never, 175), 'file:///p/angle_1.png');
});

test('a turned location view becomes background text for the shot prompt', async () => {
  const { describeLocationView, pickReferenceAngleForYaw } = await import('./environmentAngles.ts');
  const ref = { multiAngleUrls: ['file:///a.png'], multiAngleMeta: [{ id: 'a', url: 'x', yaw: 180, pitch: 0, description: 'the elevator doors and the staircase' }] };
  const text = describeLocationView('Penthouse Ballroom', pickReferenceAngleForYaw(ref as never, 180));
  assert.match(text, /reverse side/);
  assert.match(text, /elevator doors/);
  assert.equal(describeLocationView('Penthouse Ballroom', pickReferenceAngleForYaw(ref as never, 0)), '');
});
