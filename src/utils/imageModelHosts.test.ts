import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoImageModelPool, groupImageModelsByHost, imageModelBlockReason, isAutoImageCandidate, resolveImageModelHost, type ImageHostEnv } from './imageModelHosts.ts';
import type { KeyedHost } from './modelHosts.ts';

const env = (keys: KeyedHost[], extra: Partial<ImageHostEnv> = {}): ImageHostEnv => ({
    hasKey: (host) => keys.includes(host),
    googleProvider: 'gemini',
    catalogHost: () => 'fal',
    byteDanceOnBytePlus: () => keys.includes('byteplus') && !keys.includes('fal'),
    magi2Preference: 'auto',
    isRunwayModel: () => false,
    isCatalogModel: () => false,
    midjourneyAvailable: true,
    ...extra,
});

const host = (id: string, e: ImageHostEnv) => {
    const r = resolveImageModelHost(id, e);
    return r.available ? r.host : `-${r.host}`;
};

test('display labels do not decide the host: "(FAL)" Seedream 5 Pro on BytePlus, Seedream 4.5 on Replicate', () => {
    assert.equal(host('seedream-v5-pro-fal', env(['byteplus'])), 'byteplus');
    assert.equal(host('seedream-v5-pro-fal', env(['fal', 'byteplus'])), 'fal');
    assert.equal(host('seedream-v5-lite-fal', env(['byteplus'])), '-fal', 'v5 Lite never goes to BytePlus');
    assert.equal(host('seedream', env(['replicate'])), 'replicate');
    assert.equal(host('gpt-image-1.5', env(['replicate'])), 'replicate');
    assert.equal(host('gen4-turbo', env(['runway'])), '-replicate', 'Gen-4 Turbo image runs on Replicate, not the Runway key');
});

test('Google models follow "Run Google models via"; Imagen only on the Gemini route', () => {
    assert.equal(host('nano', env(['gemini'])), 'gemini');
    assert.equal(host('nano', env(['replicate'])), '-gemini', 'Project Hub nano has no Replicate fallback on the Gemini route');
    // Replicate runs only Gemini 3 Pro: Flash / Nano Banana are refused there, not swapped for Pro (#32).
    assert.equal(host('gemini-flash', env(['replicate'], { geminiReplicateFallback: true })), '-gemini');
    assert.equal(resolveImageModelHost('nano-3', env(['replicate'], { googleProvider: 'replicate' })).blockedBy, 'route');
    assert.equal(resolveImageModelHost('nano', env(['replicate'], { googleProvider: 'replicate' })).blockedBy, 'route');
    assert.equal(host('nano-3', env(['gemini'])), 'gemini');
    assert.equal(host('gemini-pro', env(['replicate'], { googleProvider: 'replicate' })), 'replicate');
    assert.equal(resolveImageModelHost('imagen', env(['gemini'], { googleProvider: 'replicate' })).blockedBy, 'route');
    assert.equal(host('imagen', env(['gemini'])), 'gemini');
});

test('other hosts: xAI, MachGen, Higgsfield, fal by id, local, Midjourney', () => {
    assert.equal(host('grok-image', env(['xai'])), 'xai');
    assert.equal(host('grok-image-fal', env(['fal'])), 'fal');
    assert.equal(host('machgen-flux2-dev', env(['machgen'])), 'machgen');
    assert.equal(host('soul-2-hf', env(['fal'])), '-higgsfield');
    assert.equal(host('gpt-image-26-flare-fal-edit', env(['fal'])), 'fal');
    assert.equal(host('qwen-21-fal-edit', env(['fal'])), 'fal');
    assert.equal(host('flux-3-klein-local', env([])), 'local');
    assert.equal(host('draw-things', env([])), 'local');
    assert.equal(host('midjourney', env([])), 'midjourney');
    assert.equal(resolveImageModelHost('midjourney', env([], { midjourneyAvailable: false })).blockedBy, 'route');
});

test('pseudo-options such as "same" stay visible; hidden models are counted per host', () => {
    const options = [
        { id: 'same', label: 'Same as image model', provider: '' },
        { id: 'seedream-v55-edit-fal', label: 'Seedream 5.5 Edit', provider: '' },
        { id: 'nano', label: 'Nano Banana 2', provider: '' },
        { id: 'flux-3-klein-local', label: 'FLUX.3 Klein (Local)', provider: '' },
    ];
    const grouped = groupImageModelsByHost(options, 'nano', env(['fal']), ['same']);
    assert.deepEqual(grouped.groups.map((group) => [group.host, group.options.map((option) => option.id)]), [
        ['studio', ['same']], ['fal', ['seedream-v55-edit-fal']], ['local', ['flux-3-klein-local']],
    ]);
    assert.equal(grouped.selectedUnavailable?.reason, 'Needs a Google (Gemini) API key');
    assert.deepEqual(grouped.hidden.map((entry) => [entry.host, entry.count]), [['gemini', 1]]);
});

test('Auto picks only runnable cloud models and stops when none can run', () => {
    const ids = ['auto', 'seedream-v5-pro-fal', 'nano', 'flux-3-klein-local', 'midjourney', 'z-image'].filter(isAutoImageCandidate);
    assert.deepEqual(ids, ['seedream-v5-pro-fal', 'nano', 'z-image']);
    assert.deepEqual(autoImageModelPool(ids, env(['replicate']), ['seedream-v5-pro-fal']), { pool: ['z-image'], fallback: 'z-image' });
    assert.equal(autoImageModelPool(ids, env(['fal']), ['seedream-v5-pro-fal']).fallback, 'seedream-v5-pro-fal');
    assert.throws(() => autoImageModelPool(ids, env([]), ['seedream-v5-pro-fal']), /no image model it can use/);
});

test('the Gemini-to-Replicate fallback is the Image workspace only: Project Hub sends gemini-pro to Gemini', () => {
    assert.equal(host('gemini-pro', env(['replicate'])), '-gemini', 'Project Hub has no Replicate fallback');
    assert.equal(host('gemini-pro', env(['replicate'], { geminiReplicateFallback: true })), 'replicate');
    // Auto in Project Hub with only a Replicate key never lands on Gemini 3 Pro.
    const { pool } = autoImageModelPool(['gemini-pro', 'flux', 'seedream-v5-pro-fal'], env(['replicate']), ['seedream-v5-pro-fal']);
    assert.deepEqual(pool, ['flux']);
});

test('Auto leaves out models that need a base image, and shows as runnable only when a candidate is', () => {
    for (const id of ['qwen', 'qwen-multiangle', 'qwen-multiangle-fal']) assert.equal(isAutoImageCandidate(id), false, id);
    const options = [
        { id: 'auto', label: 'Auto', provider: 'Studio' },
        { id: 'flux-3-klein-local', label: 'Klein local', provider: 'Local' },
        { id: 'midjourney', label: 'Midjourney', provider: 'Midjourney' },
        { id: 'flux', label: 'Flux', provider: 'Replicate' },
    ];
    const none = groupImageModelsByHost(options, 'auto', env([]));
    assert.equal(none.selectedUnavailable?.option.id, 'auto', 'local and Midjourney alone do not make Auto runnable');
    const withKey = groupImageModelsByHost(options, 'auto', env(['replicate']));
    assert.equal(withKey.selectedUnavailable, null);
});

test('imageModelBlockReason: the check that runs before any paid step', () => {
    assert.equal(imageModelBlockReason('flux', env(['replicate']), []), null);
    assert.match(imageModelBlockReason('flux', env([]), []) || '', /Replicate/);
    assert.match(imageModelBlockReason('imagen', env(['gemini'], { googleProvider: 'replicate' }), []) || '', /Imagen runs only/);
    assert.match(imageModelBlockReason('auto', env([]), ['flux', 'qwen']) || '', /Auto found no image model/);
    assert.match(imageModelBlockReason('auto', env(['replicate']), ['qwen-multiangle']) || '', /Auto found no image model/, 'base-image models do not count for Auto');
    assert.equal(imageModelBlockReason('auto', env(['replicate']), ['flux']), null);
});

test('Gemini 3 Pro through Replicate is priced as Replicate Nano Banana Pro (#32)', async () => {
  const { replicatePricingForGoogleImage } = await import('./imageModelHosts.ts');
  assert.deepEqual(replicatePricingForGoogleImage('gemini-pro', 'replicate', '4K'), { provider: 'replicate', kind: 'image', model: 'google/nano-banana-pro', units: 2 });
  assert.equal(replicatePricingForGoogleImage('gemini-pro', 'replicate', '2K')?.units, 1);
  assert.equal(replicatePricingForGoogleImage('gemini-pro', 'gemini', '4K'), null);
  assert.equal(replicatePricingForGoogleImage('gemini-nano-3', 'replicate', '1K'), null);
});

test('Runway image models need the Runway key (#34)', () => {
    assert.equal(host('seedream-v55-runway', env(['runway'])), 'runway');
    assert.equal(host('gpt-image-26-flare-runway', env(['fal'])), '-runway');
    assert.equal(host('gemini-3-pro-runway', env(['gemini'], { googleProvider: 'replicate' })), '-runway', 'not the Google route');
});
