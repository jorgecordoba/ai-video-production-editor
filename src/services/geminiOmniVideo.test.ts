import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildGeminiOmniRequest,
    geminiOmniDuration,
    geminiOmniDurationOptions,
    geminiOmniRateModel,
    geminiOmniResolutionOrDefault,
    geminiOmniUriTakesKey,
    geminiOmniVideoUriAllowed,
    geminiOmniAspectOrDefault,
    geminiOmniPollableId,
    geminiOmniReplyTooLarge,
    geminiOmniUsdPerSecond,
    readGeminiOmniInteraction,
} from './geminiOmniVideo.ts';

const png = { base64: 'AAAA', mimeType: 'image/png' };

test('text to video: the prompt is the input and the options go in response_format', () => {
    const body = buildGeminiOmniRequest({ prompt: '  A marble rolls.  ', aspectRatio: '9:16', resolution: '1080p', durationSeconds: 12 });
    assert.deepEqual(body, {
        model: 'gemini-omni-1.2-flash',
        input: 'A marble rolls.',
        response_format: { type: 'video', aspect_ratio: '9:16', resolution: '1080p', duration: '12s' },
        background: false,
        store: false,
        stream: false,
    });
});

test('start and end frame: two image items, then the text', () => {
    const body = buildGeminiOmniRequest({ prompt: 'Walks in.', aspectRatio: '16:9', resolution: '720p', durationSeconds: 8, startFrame: { base64: 'data:image/jpg;base64,QUJD', mimeType: 'image/jpg' }, endFrame: png });
    assert.deepEqual(body.input, [
        { type: 'image', data: 'QUJD', mime_type: 'image/jpeg' },
        { type: 'image', data: 'AAAA', mime_type: 'image/png' },
        { type: 'text', text: 'Walks in.' },
    ]);
});

test('nothing is built for input that cannot work', () => {
    const base = { prompt: 'x', aspectRatio: '16:9' as const, resolution: '720p' as const, durationSeconds: 8 };
    assert.throws(() => buildGeminiOmniRequest({ ...base, prompt: '  ' }), /needs a prompt/);
    assert.throws(() => buildGeminiOmniRequest({ ...base, endFrame: png }), /end frame only with a start frame/);
    assert.throws(() => buildGeminiOmniRequest({ ...base, durationSeconds: 16 }), /3 to 15 seconds/);
    assert.throws(() => buildGeminiOmniRequest({ ...base, durationSeconds: 7.5 }), /3 to 15 seconds/);
    assert.throws(() => buildGeminiOmniRequest({ ...base, durationSeconds: 12, startFrame: png, endFrame: png }), /3 to 10 seconds/);
    assert.throws(() => buildGeminiOmniRequest({ ...base, resolution: '2k' as never }), /360p, 720p, 1080p or 4K/);
    assert.throws(() => buildGeminiOmniRequest({ ...base, startFrame: { base64: 'AAAA', mimeType: 'image/svg+xml' } }), /PNG, JPEG or WebP/);
});

test('durations: whole seconds 3–15, at most 10 between two frames', () => {
    assert.deepEqual(geminiOmniDurationOptions(false), [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    assert.equal(Math.max(...geminiOmniDurationOptions(true)), 10);
    assert.equal(geminiOmniDuration(20, false), 15);
    assert.equal(geminiOmniDuration(15, true), 10);
    assert.equal(geminiOmniDuration(1, false), 3);
    assert.equal(geminiOmniDuration(Number.NaN, false), 8);
});

test('price per second follows the output tokens of each resolution at US$ 12 per million', () => {
    const close = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} vs ${expected}`);
    close(geminiOmniUsdPerSecond('360p'), 1931 * 12 / 1e6);
    close(geminiOmniUsdPerSecond('720p') * 15, 1.04256); // Google: about US$ 1.04 for 15 s at 720p
    close(geminiOmniUsdPerSecond('1080p'), 0.104256);
    close(geminiOmniUsdPerSecond('4k'), 0.208512);
    assert.equal(geminiOmniRateModel('4k'), 'gemini-omni-1.2-flash:4k');
    assert.equal(geminiOmniResolutionOrDefault('2k'), '720p');
});

test('reading the reply: the inline video in the model output step', () => {
    const reply = readGeminiOmniInteraction({
        id: 'v1_abc',
        status: 'completed',
        steps: [
            { type: 'user_input', content: [{ type: 'text', text: 'x' }] },
            { type: 'thought', content: [{ type: 'thought', text: '...' }] },
            { type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', data: 'BASE64' }] },
        ],
    });
    assert.deepEqual(reply, { state: 'done', id: 'v1_abc', video: { data: 'BASE64', mimeType: 'video/mp4' } });
});

test('reading the reply: running, failed, blocked and odd replies', () => {
    assert.deepEqual(readGeminiOmniInteraction({ id: 'v1_x', status: 'in_progress' }), { state: 'running', id: 'v1_x' });
    assert.equal(readGeminiOmniInteraction({ status: 'failed', error: { message: 'Quota\nexceeded' } }).state, 'failed');
    const failed = readGeminiOmniInteraction({ error: { message: 'Quota\nexceeded' } });
    assert.equal(failed.state === 'failed' && failed.message, 'Quota exceeded');
    const blocked = readGeminiOmniInteraction({ status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: 'no' }] }] });
    assert.match(blocked.state === 'failed' ? blocked.message : '', /without a video/);
    assert.equal(readGeminiOmniInteraction(null).state, 'failed');
    // A video in the user's own input step is not the result; a non-https link is ignored.
    assert.equal(readGeminiOmniInteraction({ status: 'completed', steps: [{ type: 'user_input', content: [{ type: 'video', data: 'X' }] }] }).state, 'failed');
    assert.equal(readGeminiOmniInteraction({ status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'video', uri: 'http://evil.test/v.mp4' }] }] }).state, 'failed');
});

test('the Gemini key goes only to the Gemini API host', () => {
    assert.equal(geminiOmniUriTakesKey('https://generativelanguage.googleapis.com/v1beta/files/abc:download?alt=media'), true);
    assert.equal(geminiOmniUriTakesKey('https://generativelanguage.googleapis.com.evil.test/x'), false);
    assert.equal(geminiOmniUriTakesKey('https://storage.googleapis.com/x'), false);
    assert.equal(geminiOmniUriTakesKey('not a url'), false);
    assert.equal(geminiOmniUriTakesKey('https://generativelanguage.googleapis.com:8443/x'), false);
    assert.equal(geminiOmniUriTakesKey('https://u:p@generativelanguage.googleapis.com/x'), false);
});

test('a video link in a reply must point to a Google host', () => {
    assert.equal(geminiOmniVideoUriAllowed('https://storage.googleapis.com/b/v.mp4'), true);
    assert.equal(geminiOmniVideoUriAllowed('https://lh3.googleusercontent.com/v'), true);
    for (const bad of ['https://127.0.0.1/v.mp4', 'https://[::1]/v', 'https://169.254.169.254/x', 'https://evil.test/v.mp4', 'https://googleusercontent.com.evil.test/v', 'http://storage.googleapis.com/v']) {
        assert.equal(geminiOmniVideoUriAllowed(bad), false, bad);
    }
    assert.equal(readGeminiOmniInteraction({ status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'video', uri: 'https://127.0.0.1/v.mp4' }] }] }).state, 'failed');
});

test('poll ids: no dot segments or slashes go into the URL path; oversized replies are refused', () => {
    assert.equal(geminiOmniPollableId('v1_ChdabcDEF-123'), true);
    for (const bad of ['..', '.', '../x', 'a/b', '', undefined, 'a'.repeat(201)]) assert.equal(geminiOmniPollableId(bad as string | undefined), false, String(bad));
    assert.equal(geminiOmniReplyTooLarge(null), false);
    assert.equal(geminiOmniReplyTooLarge('1000'), false);
    assert.equal(geminiOmniReplyTooLarge(String(600 * 1024 * 1024)), true);
});

test('reading the reply: every status Google lists, and a video link', () => {
    assert.equal(readGeminiOmniInteraction({ id: 'v1_a', status: 'requires_continuation' }).state, 'running');
    for (const status of ['cancelled', 'incomplete', 'requires_action']) assert.equal(readGeminiOmniInteraction({ status }).state, 'failed', status);
    assert.deepEqual(readGeminiOmniInteraction({ status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', uri: 'https://generativelanguage.googleapis.com/v1beta/files/x:download' }] }] }),
        { state: 'done', id: undefined, video: { uri: 'https://generativelanguage.googleapis.com/v1beta/files/x:download', mimeType: 'video/mp4' } });
    assert.equal(geminiOmniAspectOrDefault('9:16'), '9:16');
    assert.equal(geminiOmniAspectOrDefault('1:1'), '16:9');
    assert.throws(() => buildGeminiOmniRequest({ prompt: 'x', aspectRatio: '16:9', resolution: '720p', durationSeconds: 8, startFrame: { base64: '', mimeType: 'image/png' } }), /empty/);
    assert.throws(() => buildGeminiOmniRequest({ prompt: 'x', aspectRatio: '16:9', resolution: '720p', durationSeconds: 8, startFrame: { base64: '   ', mimeType: 'image/png' } }), /empty/);
    assert.throws(() => buildGeminiOmniRequest({ prompt: 'x', aspectRatio: '16:9', resolution: '720p', durationSeconds: 8, startFrame: { base64: 'A'.repeat(28 * 1024 * 1024), mimeType: 'image/png' } }), /larger/);
});
