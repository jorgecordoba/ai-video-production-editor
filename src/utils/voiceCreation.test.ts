import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildElevenLabsDesignBody,
  buildRunwayVoiceFromAudio,
  buildRunwayVoiceFromText,
  isOwnElevenLabsVoice,
  voiceCloneProblem,
  voiceDesignProblem,
} from './voiceCreation.ts';

const PROMPT = 'A warm, low female voice with a slight Scottish accent.';

test('design checks', () => {
  assert.equal(voiceDesignProblem({ provider: 'runway', name: 'Mara', prompt: PROMPT }), null);
  assert.match(voiceDesignProblem({ provider: 'runway', name: '', prompt: PROMPT }) || '', /name/);
  assert.equal(voiceDesignProblem({ provider: 'runway', name: '', prompt: PROMPT }, { forPreview: true }), null);
  assert.match(voiceDesignProblem({ provider: 'runway', name: 'Mara', prompt: 'too short' }) || '', /at least 20/);
  assert.match(voiceDesignProblem({ provider: 'elevenlabs', name: 'Mara', prompt: PROMPT, previewText: 'Hello there.' }) || '', /100–1000/);
  assert.equal(voiceDesignProblem({ provider: 'runway', name: 'Mara', prompt: PROMPT, previewText: 'Hello there.' }), null, 'Runway ignores preview text');
});

test('clone checks', () => {
  const ok = { name: 'sample.mp3', bytes: 1_000_000, durationSecs: 40, mimeType: 'audio/mpeg' };
  assert.equal(voiceCloneProblem({ provider: 'runway', name: 'Mara', samples: [ok], consent: true }), null);
  assert.match(voiceCloneProblem({ provider: 'runway', name: 'Mara', samples: [ok], consent: false }) || '', /right to clone/);
  assert.match(voiceCloneProblem({ provider: 'runway', name: 'Mara', samples: [{ ...ok, durationSecs: 6 }], consent: true }) || '', /at least 10 seconds/);
  assert.match(voiceCloneProblem({ provider: 'runway', name: 'Mara', samples: [{ ...ok, bytes: 6 * 1024 * 1024 }], consent: true }) || '', /about 3\.9 MB/);
  // Sent as base64, a 4.5 MB file is over Runway's 5,242,880-character data URI limit.
  assert.match(voiceCloneProblem({ provider: 'runway', name: 'Mara', samples: [{ ...ok, bytes: 4_500_000 }], consent: true }) || '', /about 3\.9 MB/);
  assert.equal(voiceCloneProblem({ provider: 'runway', name: 'Mara', samples: [{ ...ok, bytes: 3_900_000 }], consent: true }), null);
  assert.match(voiceCloneProblem({ provider: 'runway', name: 'Mara', samples: [ok, ok], consent: true }) || '', /one sample/);
  assert.equal(voiceCloneProblem({ provider: 'elevenlabs', name: 'Mara', samples: [ok, { ...ok, bytes: 9e6, durationSecs: 4 }], consent: true }), null);
  assert.match(voiceCloneProblem({ provider: 'elevenlabs', name: 'Mara', samples: [{ ...ok, mimeType: 'video/mp4' }], consent: true }) || '', /audio files/);
  assert.match(voiceCloneProblem({ provider: 'elevenlabs', name: 'Mara', samples: [], consent: true }) || '', /sample/);
});

test('request bodies', () => {
  assert.deepEqual(buildRunwayVoiceFromText({ name: ' Mara ', prompt: ` ${PROMPT} `, model: 'eleven_ttv_v3' }), { name: 'Mara', description: null, from: { type: 'text', prompt: PROMPT, model: 'eleven_ttv_v3' } });
  assert.deepEqual(buildRunwayVoiceFromAudio({ name: 'Mara', description: 'Lead', audio: 'data:audio/mpeg;base64,AAA' }), { name: 'Mara', description: 'Lead', from: { type: 'audio', audio: 'data:audio/mpeg;base64,AAA' } });
  assert.deepEqual(buildElevenLabsDesignBody({ prompt: PROMPT, model: 'eleven_multilingual_ttv_v2' }), { voice_description: PROMPT, model_id: 'eleven_multilingual_ttv_v2', auto_generate_text: true });
  assert.equal(buildElevenLabsDesignBody({ prompt: PROMPT, model: 'eleven_ttv_v3', previewText: ' x '.repeat(60) }).text, ' x '.repeat(60).trim());
  assert.deepEqual(['cloned', 'generated', 'professional', 'premade', undefined].map(isOwnElevenLabsVoice), [true, true, true, false, false]);
});
