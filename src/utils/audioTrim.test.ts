import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeWav, firstSeconds, VOICE_SAMPLE_MAX_SECONDS } from './audioTrim.ts';

test('a long voice preview is cut to its first seconds, as a valid WAV (#59 follow-up)', () => {
  // A 106 s "preview" (a custom voice's whole source recording) at 8 kHz.
  const rate = 8000;
  const long = new Float32Array(rate * 106).fill(0.5);
  const [cut] = firstSeconds([long], rate, VOICE_SAMPLE_MAX_SECONDS);
  assert.equal(cut.length, rate * VOICE_SAMPLE_MAX_SECONDS);
  assert.equal(cut[0], 0.5);
  assert.equal(cut[cut.length - 1], 0, 'fades out instead of clicking');
  assert.ok(VOICE_SAMPLE_MAX_SECONDS * 2 <= 15, 'two voice samples fit in the 15 s of Seedance 2.0');
  assert.ok(VOICE_SAMPLE_MAX_SECONDS >= 3, 'long enough for every model minimum (Grok 3 s, HappyWan 2 s)');
  const wav = encodeWav([cut], rate);
  const view = new DataView(wav.buffer);
  assert.equal(String.fromCharCode(...wav.subarray(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...wav.subarray(8, 12)), 'WAVE');
  assert.equal(view.getUint32(24, true), rate);
  assert.equal(view.getUint32(40, true), cut.length * 2);
  assert.equal(wav.length, 44 + cut.length * 2);
});

test('a short sample is kept whole', () => {
  const [same] = firstSeconds([new Float32Array(100).fill(0.2)], 8000, VOICE_SAMPLE_MAX_SECONDS);
  assert.equal(same.length, 100);
  assert.equal(same[99], Math.fround(0.2), 'no fade when nothing is cut');
});
