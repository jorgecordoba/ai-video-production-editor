import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RUNWAY_PRESET_VOICES,
  buildRunwaySpeechBody, RUNWAY_TTS_MODELS,
  characterVoicePatch,
  describeVoice,
  estimateRunwaySpeechCredits,
  normalizeElevenLabsVoices,
  normalizeRunwayVoices,
  presetSampleLine,
  resolveCharacterVoice,
} from './characterVoice.ts';

test('old ElevenLabs fields still give the character a voice; the new field wins', () => {
  assert.equal(resolveCharacterVoice({}), undefined);
  assert.equal(resolveCharacterVoice({ elevenLabsVoiceId: '  ' }), undefined);
  assert.deepEqual(resolveCharacterVoice({ elevenLabsVoiceId: 'abc', elevenLabsModelId: 'eleven_v3', elevenLabsOutputFormat: '' }), { provider: 'elevenlabs', id: 'abc', modelId: 'eleven_v3', outputFormat: undefined });
  assert.deepEqual(resolveCharacterVoice({ voice: { provider: 'runway', id: 'Maya', kind: 'preset' }, elevenLabsVoiceId: 'abc' }), { provider: 'runway', id: 'Maya', kind: 'preset' });
});

test('assigning keeps the old fields in step', () => {
  const eleven = characterVoicePatch({ provider: 'elevenlabs', id: 'abc', modelId: 'eleven_v4' });
  assert.equal(eleven.elevenLabsVoiceId, 'abc');
  assert.equal(eleven.elevenLabsModelId, 'eleven_v4');
  const runway = characterVoicePatch({ provider: 'runway', id: 'Maya', kind: 'preset' });
  assert.equal(runway.voice.id, 'Maya');
  assert.equal(runway.elevenLabsVoiceId, undefined);
  assert.ok('elevenLabsVoiceId' in runway, 'the old id is cleared, not left behind');
  assert.equal(characterVoicePatch(undefined).voice, undefined);
});

test('describe a voice', () => {
  assert.equal(describeVoice({ provider: 'runway', id: 'Maya', kind: 'preset', name: 'Maya' }), 'Maya · Runway preset');
  assert.equal(describeVoice({ provider: 'runway', id: 'u-1', kind: 'custom', name: 'Narrator' }), 'Narrator · Runway voice');
  assert.equal(describeVoice({ provider: 'elevenlabs', id: 'abc' }), 'abc · ElevenLabs');
});

test('Runway speech request: preset, custom voice, settings and limits', () => {
  assert.deepEqual(buildRunwaySpeechBody(' Hello ', { id: 'Maya', kind: 'preset' }), { model: 'eleven_v4', promptText: 'Hello', voice: { type: 'runway-preset', presetId: 'Maya' } });
  const custom = buildRunwaySpeechBody('Hello', { id: '11111111-2222-4333-8444-555555555555', kind: 'custom', modelId: 'eleven_v3', settings: { speed: 2, stability: 0.3, languageCode: ' es ' } });
  assert.deepEqual(custom, { model: 'eleven_v3', promptText: 'Hello', voice: { type: 'custom', id: '11111111-2222-4333-8444-555555555555' }, stability: 0.3, speed: 1.2, languageCode: 'es' });
  // Multilingual v2 takes no settings and at most 1000 characters.
  assert.deepEqual(Object.keys(buildRunwaySpeechBody('Hi', { id: 'Maya', kind: 'preset', modelId: 'eleven_multilingual_v2', settings: { speed: 1 } })), ['model', 'promptText', 'voice']);
  assert.throws(() => buildRunwaySpeechBody('x'.repeat(1001), { id: 'Maya', kind: 'preset', modelId: 'eleven_multilingual_v2' }), /at most 1000/);
  assert.throws(() => buildRunwaySpeechBody('  ', { id: 'Maya' }), /words to speak/);
});

test('a preset sample costs one credit', () => {
  assert.equal(estimateRunwaySpeechCredits(presetSampleLine('Bernard')), 1);
  assert.equal(estimateRunwaySpeechCredits('x'.repeat(1000), 'eleven_v3'), 20);
});

test('voice lists from both providers', () => {
  const eleven = normalizeElevenLabsVoices([{ voice_id: 'v1', name: 'Anna', category: 'premade', labels: { accent: 'british' }, preview_url: 'https://x/a.mp3' }]);
  assert.deepEqual(eleven, [{ provider: 'elevenlabs', id: 'v1', name: 'Anna', description: undefined, labels: ['premade', 'british'], previewUrl: 'https://x/a.mp3', status: 'ready' }]);
  const runway = normalizeRunwayVoices([
    { id: 'c1', name: 'Narrator', description: null, status: 'READY', previewUrl: 'https://x/n.mp3' },
    { id: 'c2', name: 'Draft', status: 'PROCESSING' },
    { id: 'c3', name: 'Broken', status: 'FAILED', failureReason: 'Too short' },
  ]);
  assert.deepEqual(runway.slice(0, 3).map((voice) => [voice.id, voice.kind, voice.status, voice.description]), [
    ['c1', 'custom', 'ready', undefined], ['c2', 'custom', 'processing', undefined], ['c3', 'custom', 'failed', 'Too short'],
  ]);
  assert.equal(runway.length, 3 + RUNWAY_PRESET_VOICES.length);
  assert.deepEqual(runway[3], { provider: 'runway', id: 'Maya', kind: 'preset', name: 'Maya', status: 'ready' });
});

test('the longest text of each voice model of Runway is the one of its guide (#284)', () => {
  assert.deepEqual(Object.fromEntries(RUNWAY_TTS_MODELS.map(({ id, maxChars }) => [id, maxChars])), { eleven_v4: 2500, eleven_v4_turbo: 2500, eleven_v3: 5000, eleven_multilingual_v2: 1000 });
});
