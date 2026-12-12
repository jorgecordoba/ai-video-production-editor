import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceTestKey } from './characterVoice.ts';

// Review 4, L4: an unchanged test line is replayed from memory instead of being paid for (and saved) again.
test('voiceTestKey: same line, voice and settings match; any change makes a new test', () => {
  const voice = { provider: 'runway' as const, id: 'Maya', kind: 'preset' as const, modelId: 'eleven_v3', settings: { stability: 0.5, speed: 1 } };
  const key = voiceTestKey('Hello there.', voice);
  assert.equal(voiceTestKey('  Hello there. ', { ...voice, settings: { speed: 1, stability: 0.5 } }), key, 'whitespace and settings order do not matter');
  assert.notEqual(voiceTestKey('Hello there!', voice), key);
  assert.notEqual(voiceTestKey('Hello there.', { ...voice, id: 'Leo' }), key);
  assert.notEqual(voiceTestKey('Hello there.', { ...voice, modelId: 'other' }), key);
  assert.notEqual(voiceTestKey('Hello there.', { ...voice, settings: { stability: 0.6, speed: 1 } }), key);
});
