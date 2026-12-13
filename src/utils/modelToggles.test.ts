import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildModelCatalog, modelFamilyKey, parseModelToggles, setHostEnabled, setModelsEnabled, TOGGLEABLE_HOSTS } from './modelToggles.ts';
import { autoVideoModelPool, groupVideoModels, resolveVideoModelHost, type VideoHostEnv } from './videoModelHosts.ts';
import { groupImageModelsByHost, imageModelBlockReason, resolveImageModelHost, type ImageHostEnv } from './imageModelHosts.ts';
import type { KeyedHost, ModelToggles } from './modelHosts.ts';

const videoEnv = (keys: KeyedHost[], toggles?: ModelToggles): VideoHostEnv => ({
    hasKey: (host) => keys.includes(host),
    googleProvider: 'gemini',
    catalogHost: () => 'fal',
    byteDanceOnBytePlus: () => false,
    magi2Preference: 'auto',
    isRunwayModel: (id) => id.startsWith('runway-'),
    isCatalogModel: () => false,
    toggles,
});

const imageEnv = (keys: KeyedHost[], toggles?: ModelToggles, extra: Partial<ImageHostEnv> = {}): ImageHostEnv => ({
    ...videoEnv(keys, toggles),
    midjourneyAvailable: true,
    ...extra,
});

const VIDEO = [
    { id: 'auto', label: 'Auto', provider: 'Studio' },
    { id: 'runway-seedance25', label: 'Seedance 2.5 (Runway)', provider: 'Runway' },
    { id: 'runway-gen45', label: 'Gen-4.5', provider: 'Runway' },
    { id: 'kling-v3-pro-i2v-fal', label: 'Kling v3 Pro (FAL)', provider: 'FAL' },
    { id: 'seedance-2.0-fal', label: 'Seedance 2.0 (FAL)', provider: 'FAL' },
];

test('parseModelToggles keeps known hosts and string ids only', () => {
    assert.deepEqual(parseModelToggles(null), { offHosts: [], offModels: [] });
    assert.deepEqual(parseModelToggles('x'), { offHosts: [], offModels: [] });
    assert.deepEqual(
        parseModelToggles({ offHosts: ['fal', 'nope', 'studio', 'fal', 3], offModels: ['a', 'a', '', 7, 'x'.repeat(200), 'b'] }),
        { offHosts: ['fal'], offModels: ['a', 'b'] },
        'unknown hosts, Studio, non-strings, empty, too long and duplicates are dropped',
    );
    assert.ok(!TOGGLEABLE_HOSTS.includes('studio'), 'Auto always stays');
});

test('setHostEnabled / setModelsEnabled', () => {
    let toggles = setHostEnabled({ offHosts: [], offModels: [] }, 'fal', false);
    assert.deepEqual(toggles.offHosts, ['fal']);
    toggles = setHostEnabled(toggles, 'fal', false);
    assert.deepEqual(toggles.offHosts, ['fal'], 'no duplicate');
    toggles = setModelsEnabled(toggles, ['a', 'b'], false);
    toggles = setModelsEnabled(toggles, ['a'], true);
    assert.deepEqual(toggles, { offHosts: ['fal'], offModels: ['b'] });
    assert.deepEqual(setHostEnabled(toggles, 'fal', true).offHosts, []);
});

test('a provider turned off leaves the picker even with its key; the reason says so', () => {
    const keys: KeyedHost[] = ['runway', 'fal'];
    const grouped = groupVideoModels(VIDEO, 'seedance-2.0-fal', videoEnv(keys, { offHosts: ['fal'], offModels: [] }));
    assert.deepEqual(grouped.groups.map((group) => group.host), ['studio', 'runway']);
    assert.equal(grouped.turnedOff, 2);
    assert.deepEqual(grouped.hidden, [], 'not counted as "no API key"');
    assert.equal(grouped.selectedUnavailable?.blockedBy, 'off');
    assert.match(grouped.selectedUnavailable?.reason || '', /fal is turned off/);
});

test('single models: only Seedance on Runway, only Kling on fal', () => {
    const toggles = { offHosts: [], offModels: ['runway-gen45', 'seedance-2.0-fal'] };
    const grouped = groupVideoModels(VIDEO, 'auto', videoEnv(['runway', 'fal'], toggles));
    const ids = grouped.groups.flatMap((group) => group.options.map((option) => option.id));
    assert.deepEqual(ids, ['auto', 'runway-seedance25', 'kling-v3-pro-i2v-fal']);
    assert.equal(resolveVideoModelHost('runway-gen45', videoEnv(['runway'], toggles)).reason, 'Turned off (Settings → Models)');
    // Auto never picks a model that is off.
    const { pool } = autoVideoModelPool(['runway-seedance25', 'runway-gen45', 'seedance-2.0-fal'] as const, videoEnv(['runway', 'fal'], toggles), 'runway-gen45');
    assert.deepEqual(pool, ['runway-seedance25']);
});

test('Auto with everything off says how to turn something on', () => {
    const grouped = groupVideoModels(VIDEO, 'auto', videoEnv(['runway', 'fal'], { offHosts: ['runway', 'fal'], offModels: [] }));
    assert.match(grouped.selectedUnavailable?.reason || '', /Settings → Models/);
    assert.equal(grouped.selectedUnavailable?.blockedBy, 'off', 'Auto shows "off", not "no key", when its models are turned off');
    assert.equal(groupVideoModels(VIDEO, 'auto', videoEnv([])).selectedUnavailable?.blockedBy, 'key', 'no key at all stays "no key"');
    assert.throws(() => autoVideoModelPool(['runway-gen45'] as const, videoEnv(['runway'], { offHosts: ['runway'], offModels: [] }), 'runway-gen45'), /Settings → Models/);
});

test('switches apply after the routing: a provider off is not replaced by another one', () => {
    // The Images workspace falls back to Replicate only without a Gemini key. With the key present the
    // request goes to Gemini, so Gemini off must block, not show the model under Replicate.
    const env = imageEnv(['gemini', 'replicate'], { offHosts: ['gemini'], offModels: [] }, { geminiReplicateFallback: true });
    const result = resolveImageModelHost('gemini-pro', env);
    assert.equal(result.available, false);
    assert.equal(result.host, 'gemini');
    assert.match(imageModelBlockReason('gemini-pro', env, []) || '', /Google \(Gemini\) is turned off/);
    // Keyless hosts can be turned off too.
    assert.equal(resolveImageModelHost('comfyui', imageEnv([], { offHosts: ['local'], offModels: [] })).available, false);
    // Pseudo-options stay.
    const grouped = groupImageModelsByHost([{ id: 'project', label: 'Project', provider: '' }], 'project', imageEnv([], { offHosts: [...TOGGLEABLE_HOSTS], offModels: [] }), ['project']);
    assert.equal(grouped.groups[0]?.host, 'studio');
});

test('no toggles: same result as before', () => {
    const a = groupVideoModels(VIDEO, 'auto', videoEnv(['runway', 'fal']));
    const b = groupVideoModels(VIDEO, 'auto', videoEnv(['runway', 'fal'], { offHosts: [], offModels: [] }));
    assert.deepEqual(a, b);
    assert.equal(a.turnedOff, 0);
});

test('buildModelCatalog: one row per model family and host, all pickers named, pseudo-options left out', () => {
    const seen: string[] = [];
    const catalog = buildModelCatalog([
        { source: 'Filming', kind: 'video', options: [{ id: 'auto', label: 'Auto' }, { id: 'runway-gen45', label: 'Gen-4.5' }, { id: 'kling-fal', label: 'Kling (FAL)' }, { id: 'seedance-2.0-fal', label: 'Seedance 2.0 I2V (FAL)' }] },
        { source: 'Video workspace', kind: 'video', options: [{ id: 'runway-gen45', label: 'Runway Gen-4.5' }, { id: 'seedance-2-fal', label: 'Seedance 2.0' }] },
        { source: 'Outfits', kind: 'image', options: [{ id: 'same', label: 'Same as image' }, { id: 'flux', label: 'Flux' }, { id: 'project', label: 'Project' }] },
    ], (kind, id, source) => {
        seen.push(`${source}:${id}`);
        return id.startsWith('runway-') ? 'runway' : id === 'flux' ? 'replicate' : id === 'auto' ? 'studio' : 'fal';
    });
    assert.ok(seen.includes('Video workspace:seedance-2-fal'), 'hostOf gets the picker, for per-picker routing');
    assert.deepEqual(catalog.map((group) => group.host), ['runway', 'fal', 'replicate'], 'MODEL_HOST_ORDER');
    assert.deepEqual(catalog[0].models, [{ key: 'video|runway|gen 4.5', label: 'Gen-4.5', kind: 'video', host: 'runway', ids: ['runway-gen45'], sources: ['Filming', 'Video workspace'] }]);
    const seedance = catalog[1].models.find((model) => model.label === 'Seedance 2.0');
    assert.deepEqual(seedance?.ids, ['seedance-2.0-fal', 'seedance-2-fal'], 'the same model under two ids is one row');
    assert.deepEqual(catalog[2].models.flatMap((model) => model.ids), ['flux']);
});

test('modelFamilyKey drops host and variant words, keeps the version', () => {
    assert.equal(modelFamilyKey('Seedance 2.0 I2V (FAL)'), modelFamilyKey('Seedance 2.0'));
    assert.equal(modelFamilyKey('Kling v3 Pro Text to Video'), modelFamilyKey('Kling v3 Pro (FAL)'));
    assert.notEqual(modelFamilyKey('Seedance 2.0'), modelFamilyKey('Seedance 2.5'));
    assert.equal(modelFamilyKey('Nano Banana 2.1 · up to 14 refs'), modelFamilyKey('Nano Banana 2.1 (FAL)'), 'a "· note" suffix is not part of the name');
});

test('buildModelCatalog: listed aliases share one row even with unrelated labels', () => {
    const catalog = buildModelCatalog([
        { source: 'Filming', kind: 'video', options: [{ id: 'grok-imagine-video', label: 'Grok Imagine (Text)' }, { id: 'kling-v2.5-turbo-pro', label: 'Kling 2.6 Turbo Pro' }] },
        { source: 'Video workspace', kind: 'video', options: [{ id: 'grok-video', label: 'Grok Imagine Video' }, { id: 'kling-25', label: 'Kling 2.5 Turbo' }] },
    ], (_kind, id) => (id.startsWith('grok') ? 'xai' : 'replicate'));
    const rows = catalog.flatMap((group) => group.models.map((model) => model.ids));
    assert.deepEqual(rows, [['kling-v2.5-turbo-pro', 'kling-25'], ['grok-imagine-video', 'grok-video']], 'Replicate before xAI (MODEL_HOST_ORDER)');
});
