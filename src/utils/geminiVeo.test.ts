import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geminiVeoShutdownMessage, isGeminiVeoModel, withoutShutDownVeo } from './geminiVeo.ts';

test('Gemini API Veo ids are recognised; other video models are not (review 4, L9)', () => {
    for (const id of ['veo-3.1-generate-preview', 'veo-3.1-fast-generate-preview', 'veo-3.0-generate-001', 'veo-2.0-generate-001']) assert.equal(isGeminiVeoModel(id), true, id);
    for (const id of ['veo-fast', 'veo', 'seedance-2.5-i2v-fal', 'kling-v3-pro-i2v-fal', 'auto', '', null]) assert.equal(isGeminiVeoModel(id as string), false, String(id));
});

test('automatic choice leaves Veo out unless Google models run through Replicate', () => {
    const ids = ['veo-3.1-generate-preview', 'seedance-2.5-i2v-fal', 'veo-3.1-fast-generate-preview', 'kling-v3-pro-i2v-fal'];
    assert.deepEqual(withoutShutDownVeo(ids, 'gemini'), ['seedance-2.5-i2v-fal', 'kling-v3-pro-i2v-fal']);
    assert.deepEqual(withoutShutDownVeo(ids, 'replicate'), ids);
    assert.match(geminiVeoShutdownMessage('veo-3.1-generate-preview'), /October 22, 2026.*Nothing was sent or charged.*Replicate/);
});
