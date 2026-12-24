import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AUTO_VIDEO_FALLBACKS, autoVideoModelPool, groupVideoModels, pickWithRankingIds, resolveVideoModelHost, runnableVideoModels, VIDEO_WORKSPACE_RANKING_IDS, type KeyedHost, type VideoHostEnv } from './videoModelHosts.ts';
import { pickVideoModel } from './modelAutoSelect.ts';

const CATALOG = new Set(['wan-3.0-prime-fal', 'kling-3-fal', 'higgsfield-only']);

const env = (keys: KeyedHost[], extra: Partial<VideoHostEnv> = {}): VideoHostEnv => ({
    hasKey: (host) => keys.includes(host),
    googleProvider: 'gemini',
    // Same rule as videoCatalogRouter.resolveCatalogProvider with the "auto" preference.
    catalogHost: (id) => (id === 'higgsfield-only' || id === 'higgsfield-dop-lite' ? 'higgsfield' : keys.includes('fal') || !keys.includes('higgsfield') ? 'fal' : 'higgsfield'),
    byteDanceOnBytePlus: () => keys.includes('byteplus') && !keys.includes('fal'),
    magi2Preference: 'auto',
    isRunwayModel: (id) => id.startsWith('runway-'),
    isCatalogModel: (id) => CATALOG.has(id),
    ...extra,
});

const OPTIONS = [
    { id: 'auto', label: 'Auto', provider: 'Studio' },
    { id: 'veo-3.1-fast-generate-preview', label: 'Veo 3.1 Fast', provider: 'Google' },
    { id: 'grok-imagine-video', label: 'Grok Imagine', provider: 'xAI' },
    { id: 'kling-v2.5-turbo-pro', label: 'Kling 2.6 Turbo Pro', provider: 'Bytedance' },
    { id: 'seedance-2.5-i2v-fal', label: 'Seedance 2.5 I2V (FAL)', provider: 'FAL' },
    { id: 'kling-v3-pro-i2v-fal', label: 'Kling v3 Pro (FAL) I2V', provider: 'FAL' },
    { id: 'wan-3.0-prime-fal', label: 'Wan 3.0 Prime (FAL)', provider: 'FAL' },
    { id: 'higgsfield-dop-lite', label: 'Higgsfield DoP Lite', provider: 'Higgsfield' },
    { id: 'magi-2', label: 'MAGI-2', provider: 'Sand AI' },
    { id: 'runway-gen45', label: 'Runway Gen-4.5', provider: 'Runway' },
    { id: 'runway-seedance25', label: 'Runway Seedance 2.5', provider: 'Runway' },
];

test('only providers with a key are listed, grouped by the provider that runs the model', () => {
    const grouped = groupVideoModels(OPTIONS, 'runway-seedance25', env(['runway']));
    assert.deepEqual(grouped.groups.map((group) => [group.label, group.options.map((option) => option.id)]), [
        ['Studio', ['auto']],
        ['Runway', ['runway-gen45', 'runway-seedance25']],
    ]);
    assert.equal(grouped.selectedUnavailable, null);
    assert.deepEqual(grouped.hidden.map((entry) => [entry.label, entry.count]), [['fal', 3], ['Replicate', 1], ['Higgsfield', 1], ['xAI', 1], ['Sand AI', 1]]);
    assert.equal(grouped.routeBlocked, 1, 'Veo is hidden by the Google route, not by a key');
});

test('display labels do not decide the group: Kling "Bytedance" runs on Replicate', () => {
    assert.deepEqual(resolveVideoModelHost('kling-v2.5-turbo-pro', env(['replicate'])), { host: 'replicate', available: true });
    assert.equal(resolveVideoModelHost('kling-v2.5-turbo-pro', env(['fal'])).available, false);
});

test('Seedance 2.5 follows the BytePlus routing; catalog models follow fal/Higgsfield routing', () => {
    assert.deepEqual(resolveVideoModelHost('seedance-2.5-i2v-fal', env(['byteplus'])), { host: 'byteplus', available: true });
    assert.deepEqual(resolveVideoModelHost('seedance-2.5-i2v-fal', env(['fal', 'byteplus'])), { host: 'fal', available: true });
    assert.deepEqual(resolveVideoModelHost('wan-3.0-prime-fal', env(['higgsfield'])), { host: 'higgsfield', available: true });
    assert.equal(resolveVideoModelHost('higgsfield-dop-lite', env(['fal'])).available, false);
    assert.equal(resolveVideoModelHost('higgsfield-dop-lite', env(['higgsfield'])).available, true);
});

test('Veo needs Replicate as the Google route and a Replicate key', () => {
    const veo = 'veo-3.1-generate-preview';
    assert.equal(resolveVideoModelHost(veo, env(['replicate'])).blockedBy, 'route');
    assert.equal(resolveVideoModelHost(veo, env([], { googleProvider: 'replicate' })).blockedBy, 'key');
    assert.deepEqual(resolveVideoModelHost(veo, env(['replicate'], { googleProvider: 'replicate' })), { host: 'replicate', available: true });
});

test('Gemini Omni Flash runs on the Gemini key, also when Google models run through Replicate (#22)', () => {
    for (const id of ['gemini-omni-1.2-flash', 'gemini-omni-flash']) {
        assert.deepEqual(resolveVideoModelHost(id, env(['gemini'])), { host: 'gemini', available: true });
        assert.deepEqual(resolveVideoModelHost(id, env(['gemini'], { googleProvider: 'replicate' })), { host: 'gemini', available: true });
        assert.equal(resolveVideoModelHost(id, env(['replicate'])).blockedBy, 'key');
    }
    assert.equal(VIDEO_WORKSPACE_RANKING_IDS['gemini-omni-flash'], 'gemini-omni-1.2-flash');
});

test('Gemini Omni Flash alone does not make Auto look runnable (#22: Auto never picks it)', () => {
    const options = [{ id: 'auto', label: 'Auto', provider: 'Studio' }, { id: 'gemini-omni-1.2-flash', label: 'Gemini Omni Flash 1.2', provider: 'Google' }];
    const grouped = groupVideoModels(options, 'auto', env(['gemini']));
    assert.ok(grouped.selectedUnavailable, 'Auto is shown as unable to run with only Omni available');
    assert.equal(groupVideoModels(options, 'gemini-omni-1.2-flash', env(['gemini'])).selectedUnavailable, null);
});

test('MAGI-2 runs on Sand AI or WaveSpeed, honouring a fixed preference', () => {
    assert.equal(resolveVideoModelHost('magi-2', env(['wavespeed'])).host, 'wavespeed');
    assert.equal(resolveVideoModelHost('magi-2', env(['wavespeed'], { magi2Preference: 'sandai' })).available, false);
    assert.equal(resolveVideoModelHost('magi-2', env([])).available, false);
});

test('a selected model without a key stays visible with the reason', () => {
    const grouped = groupVideoModels(OPTIONS, 'kling-v3-pro-i2v-fal', env(['runway']));
    assert.equal(grouped.selectedUnavailable?.option.id, 'kling-v3-pro-i2v-fal');
    assert.equal(grouped.selectedUnavailable?.reason, 'Needs a fal API key');
});

test('Auto only picks among models that can run', () => {
    const ids = OPTIONS.map((option) => option.id).filter((id) => id !== 'auto');
    assert.deepEqual(runnableVideoModels(ids, env(['runway'])), ['runway-gen45', 'runway-seedance25']);
    assert.deepEqual(runnableVideoModels(ids, env(['fal'])), ['seedance-2.5-i2v-fal', 'kling-v3-pro-i2v-fal', 'wan-3.0-prime-fal']);
});

test('Auto falls back to a model that can run, and stops when none can (review: Sol HIGH 1)', () => {
    const ids = OPTIONS.map((option) => option.id).filter((id) => id !== 'auto');
    assert.deepEqual(autoVideoModelPool(ids, env(['runway']), 'seedance-2.5-i2v-fal'), { pool: ['runway-gen45', 'runway-seedance25'], fallback: 'runway-gen45' });
    assert.equal(autoVideoModelPool(ids, env(['fal']), 'seedance-2.5-i2v-fal').fallback, 'seedance-2.5-i2v-fal');
    assert.throws(() => autoVideoModelPool(ids, env([]), 'seedance-2.5-i2v-fal'), /no video model it can use/);
});

test('Auto leaves out excluded models, e.g. Motion Control without a motion reference (review: Sol HIGH 2)', () => {
    const ids = ['kling-v2.6-motion-control', 'kling-v2.5-turbo-pro'];
    assert.deepEqual(autoVideoModelPool(ids, env(['replicate']), 'kling-v2.6-motion-control', ['kling-v2.6-motion-control']), { pool: ['kling-v2.5-turbo-pro'], fallback: 'kling-v2.5-turbo-pro' });
});

test('Auto is shown as unable to run when no other model can (review: Neon HIGH 1)', () => {
    const none = groupVideoModels(OPTIONS, 'auto', env([]));
    assert.equal(none.groups.length, 0);
    assert.match(none.selectedUnavailable?.reason || '', /^Auto has no video model it can pick/);
    assert.equal(groupVideoModels(OPTIONS, 'auto', env(['runway'])).selectedUnavailable, null);
});

test('a selected Veo blocked by the Google route says so, not "no key" (review: Neon HIGH 3)', () => {
    const grouped = groupVideoModels(OPTIONS, 'veo-3.1-fast-generate-preview', env(['replicate']));
    assert.equal(grouped.selectedUnavailable?.blockedBy, 'route');
});

test('an unknown id needs a Replicate key, like renderVideoAttempt\'s LTX fallback (review: Neon MINOR 1)', () => {
    assert.equal(resolveVideoModelHost('some-new-model', env([])).available, false);
    assert.deepEqual(resolveVideoModelHost('some-new-model', env(['replicate'])), { host: 'replicate', available: true });
});

test('with only Runway, Auto falls back to Runway Seedance 2.5, not Gen-4.5 (review: Sol re-check HIGH)', () => {
    const ids = OPTIONS.map((option) => option.id).filter((id) => id !== 'auto');
    assert.equal(autoVideoModelPool(ids, env(['runway']), AUTO_VIDEO_FALLBACKS).fallback, 'runway-seedance25');
    assert.equal(autoVideoModelPool(ids, env(['fal', 'runway']), AUTO_VIDEO_FALLBACKS).fallback, 'seedance-2.5-i2v-fal');
    // Seedance 2.5 turned off: Seedance 2.6 next, still not Gen-4.5 (#61 review: Neon LOW).
    assert.equal(autoVideoModelPool([...ids.filter((id) => id !== 'runway-seedance25'), 'runway-seedance26'], env(['runway']), AUTO_VIDEO_FALLBACKS).fallback, 'runway-seedance26');
});

test('Video workspace ids follow the same routing as their Filming twins', () => {
    const e = env(['fal', 'replicate', 'machgen', 'xai']);
    const hostOf = (id: string, en = e) => { const r = resolveVideoModelHost(id, en); return r.available ? r.host : `-${r.host}`; };
    assert.equal(hostOf('veo'), '-replicate', 'Veo needs the Replicate route');
    assert.equal(hostOf('veo-fast', env(['replicate'], { googleProvider: 'replicate' })), 'replicate');
    assert.equal(hostOf('grok-video'), 'xai');
    assert.equal(hostOf('kling-26'), 'replicate');
    assert.equal(hostOf('ltx-audio'), 'replicate');
    assert.equal(hostOf('happy-horse-t2v-fal'), 'fal');
    assert.equal(hostOf('seedance-25-ref-fal', env(['byteplus'])), 'byteplus');
    assert.equal(hostOf('machgen-minimax-h3'), 'machgen');
    assert.equal(hostOf('machgen-minimax-h3', env(['fal'])), '-machgen');
    assert.equal(hostOf('ltx-23-local', env([])), 'local');
});

test('Video workspace Auto: the ranking finds workspace ids, so a text-only shot gets text-to-video', () => {
    const pool = ['seedance-25-i2v-fal', 'seedance-25-t2v-fal', 'machgen-minimax-h3'] as const;
    const pick = (hasStartFrame: boolean) => pickWithRankingIds(pool, 'seedance-25-i2v-fal', VIDEO_WORKSPACE_RANKING_IDS, (available, fallback) =>
        pickVideoModel({ prompt: 'a car drives through the desert at sunset', hasStartFrame }, available, fallback));
    assert.equal(pick(false).model, 'seedance-25-t2v-fal');
    assert.equal(pick(true).model, 'seedance-25-i2v-fal');
    // Ids without an alias pass through; an unknown pick falls back.
    const passthrough = pickWithRankingIds(['x', 'y'] as const, 'y', {}, () => ({ model: 'x', reason: 'r' }));
    assert.equal(passthrough.model, 'x');
});

test('Auto in the picker counts only the models Auto may pick (Video workspace leaves Runway out)', () => {
    const options = [
        { id: 'auto', label: 'Auto', provider: 'Studio' },
        { id: 'runway-gen45', label: 'Gen-4.5', provider: 'Runway' },
    ];
    const runwayOnly = env(['runway'], { isRunwayModel: (id) => id.startsWith('runway-') });
    assert.equal(groupVideoModels(options, 'auto', runwayOnly).selectedUnavailable, null, 'Filming: Runway counts');
    assert.equal(groupVideoModels(options, 'auto', runwayOnly, (id) => !id.startsWith('runway-')).selectedUnavailable?.option.id, 'auto');
});

test('Seedance 2.5 in 4K needs BytePlus even when ByteDance models are set to fal', () => {
    const falPreferred = env(['byteplus'], { byteDanceOnBytePlus: () => false });
    assert.equal(resolveVideoModelHost('seedance-25-i2v-fal', falPreferred).available, false);
    // The Video workspace passes this env when the resolution is 4K.
    const fourK = { ...falPreferred, byteDanceOnBytePlus: () => true };
    assert.equal(resolveVideoModelHost('seedance-25-i2v-fal', fourK).host, 'byteplus');
    assert.equal(resolveVideoModelHost('seedance-25-i2v-fal', fourK).available, true);
});
