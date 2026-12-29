import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { resetSplashPausesForTests } from './splashTools.ts';
import { createMcpHarness, createTestContext } from '../mcpHarness.ts';
import { registerLiveCommands } from '../liveCommands.ts';
import { DEFAULT_SPLASH_SETTINGS, resetSplashSettingsForTests } from '../../splash/splashSettings.ts';

const TOOLS = ['splash_settings_get', 'splash_settings_set', 'splash_play', 'splash_sound_preview'];

beforeEach(resetSplashPausesForTests);

test('splash tools are published', async () => {
  const { ctx } = createTestContext();
  const mcp = await createMcpHarness(ctx);
  try {
    const listed = mcp.list();
    for (const name of TOOLS) assert.ok(listed.some((tool) => tool.name === name), `${name} missing`);
  } finally {
    mcp.dispose();
  }
});

test('settings get/set validate and persist (in-memory without localStorage)', async () => {
  resetSplashSettingsForTests();
  const { ctx } = createTestContext();
  const mcp = await createMcpHarness(ctx);
  try {
    const initial = await mcp.call('splash_settings_get');
    assert.deepEqual(initial.settings, DEFAULT_SPLASH_SETTINGS);
    assert.deepEqual((initial.variants as Array<{ id: string }>).map(({ id }) => id), ['rec', 'cut', 'gels', 'prism']);
    for (const { durationSeconds } of initial.variants as Array<{ durationSeconds: number }>) assert.ok(durationSeconds > 2 && durationSeconds < 4);

    const set = await mcp.call('splash_settings_set', { variant: 'gels', volume: 0.25, sound: true });
    assert.equal(set.ok, true);
    assert.deepEqual(set.settings, { enabled: true, sound: true, volume: 0.25, variant: 'gels', background: 'auto' });
    const again = await mcp.call('splash_settings_get');
    assert.equal((again.settings as { variant: string }).variant, 'gels');
    assert.equal((await mcp.call('splash_settings_set', { variant: 'random' })).ok, true);

    assert.equal((await mcp.call('splash_settings_set', { volume: 2 })).ok, false);
    assert.equal((await mcp.call('splash_settings_set', { variant: 'Z' })).ok, false);
    assert.equal((await mcp.call('splash_settings_set', {})).ok, false);
    const dark = await mcp.call('splash_settings_set', { background: 'dark' });
    assert.equal((dark.settings as { background: string }).background, 'dark');
    assert.equal((await mcp.call('splash_settings_set', { background: 'blue' })).ok, false);
    assert.equal((await mcp.call('splash_settings_set', { enabled: false })).ok, true);
    assert.equal(((await mcp.call('splash_settings_get')).settings as { enabled: boolean }).enabled, false);
  } finally {
    mcp.dispose();
    resetSplashSettingsForTests();
  }
});

test('splash_play and splash_sound_preview go through the host live commands', async () => {
  const { ctx } = createTestContext();
  const mcp = await createMcpHarness(ctx);
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const dispose = registerLiveCommands({
    'splash.play': (args) => { calls.push({ name: 'play', args }); return { playing: true, variant: args.variant ?? 'rec', durationSeconds: 3.35 }; },
    'splash.sound.preview': (args) => { calls.push({ name: 'sound', args }); return { variant: args.variant ?? 'cut', played: true, volume: args.volume ?? 0.6 }; },
  });
  try {
    const play = await mcp.call('splash_play', { variant: 'cut' });
    assert.equal(play.ok, true);
    assert.equal(play.playing, true);
    assert.equal(play.variant, 'cut');
    assert.equal((await mcp.call('splash_play', { variant: 'X' })).ok, false);

    const sound = await mcp.call('splash_sound_preview', { volume: 0.4 });
    assert.equal(sound.ok, true);
    assert.equal(sound.played, true);
    assert.equal(sound.variant, 'cut');
    assert.equal((await mcp.call('splash_sound_preview', { variant: 'X' })).ok, false);
    const measured = sound.sound as { lufs: number; peakDb: number; durationSeconds: number };
    assert.ok(Math.abs(measured.lufs - -18) <= 1, `loudness ${measured.lufs}`);
    assert.ok(measured.peakDb <= -3, `peak ${measured.peakDb}`);
    assert.ok(measured.durationSeconds < 3.5);
    assert.deepEqual(calls.map((c) => c.name), ['play', 'sound']);
  } finally {
    dispose();
    mcp.dispose();
  }
});

test('splash_sound_preview stays silent without a host', async () => {
  const { ctx } = createTestContext();
  const mcp = await createMcpHarness(ctx);
  try {
    const sound = await mcp.call('splash_sound_preview');
    assert.equal(sound.ok, true);
    assert.equal(sound.played, false);
    assert.equal((await mcp.call('splash_play')).ok, false);
  } finally {
    mcp.dispose();
  }
});

test('an agent cannot repeat them without end, nor play over a window that waits for the user', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const { ctx } = createTestContext();
  const mcp = await createMcpHarness(ctx);
  let played = 0;
  const dispose = registerLiveCommands({
    'splash.play': () => { played += 1; return { playing: true }; },
    'splash.sound.preview': () => { played += 1; return { played: true }; },
  });
  const page = { isAsking: true };
  Object.assign(globalThis, { document: { querySelector: (selector: string) => (page.isAsking && selector === '[aria-modal="true"]' ? {} : null) } });
  try {
    for (const tool of ['splash_play', 'splash_sound_preview']) {
      page.isAsking = true;
      assert.match(String((await mcp.call(tool)).message), /waiting for the user/);
      page.isAsking = false;
      assert.equal((await mcp.call(tool)).ok, true);
      assert.match(String((await mcp.call(tool)).message), /Wait 10 s/);
      t.mock.timers.setTime(Date.now() + 10_001);
      assert.equal((await mcp.call(tool)).ok, true);
    }
    assert.equal(played, 4);
  } finally {
    delete (globalThis as { document?: unknown }).document;
    dispose();
    mcp.dispose();
  }
});
