import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SPLASH_SETTINGS, SPLASH_CHOICES, SPLASH_SETTINGS_KEY, loadSplashSettings, nextSplashVariant, pickSplashVariant, resetSplashSettingsForTests, saveSplashSettings } from './splashSettings.ts';

const saved = new Map<string, string>();
beforeEach(() => {
  saved.clear();
  resetSplashSettingsForTests();
  Object.assign(globalThis, { localStorage: { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => { saved.set(key, value); } } });
});

test('by chance, all four come and none twice in a row, also after a reload', () => {
  const shown = new Set<string>();
  let before = '';
  for (let start = 0; start < 60; start += 1) {
    resetSplashSettingsForTests();
    const variant = nextSplashVariant('random', () => (start * 0.37) % 1);
    assert.notEqual(variant, before);
    shown.add(variant);
    before = variant;
  }
  assert.equal(shown.size, SPLASH_CHOICES.length - 1);
});

test('to listen to one does not count as shown', () => {
  nextSplashVariant('rec');
  for (let turn = 0; turn < 9; turn += 1) assert.notEqual(pickSplashVariant('random', () => turn / 9), 'rec');
  assert.equal(saved.get('studio.splash.last.v1'), 'rec');
});

test('a chosen one is always that one', () => {
  for (let start = 0; start < 3; start += 1) assert.equal(nextSplashVariant('prism'), 'prism');
});

test('a last one that is not known, and storage that fails, do no harm', () => {
  saved.set('studio.splash.last.v1', 'A');
  assert.ok(SPLASH_CHOICES.includes(nextSplashVariant('random', () => 0.999)));
  Object.assign(globalThis, { localStorage: { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } } });
  const first = nextSplashVariant('random');
  assert.notEqual(nextSplashVariant('random'), first);
  assert.deepEqual(loadSplashSettings(), DEFAULT_SPLASH_SETTINGS);
});

test('the settings of the old animation go on, but its sound', () => {
  saved.set('avpe.splash.settings.v1', JSON.stringify({ enabled: false, sound: true, volume: 0.3, variant: 'B', background: 'light' }));
  assert.deepEqual(loadSplashSettings(), { enabled: false, sound: false, volume: 0.3, variant: 'random', background: 'light' });
  saveSplashSettings({ sound: true, enabled: true });
  assert.deepEqual(JSON.parse(saved.get(SPLASH_SETTINGS_KEY)!), { enabled: true, sound: true, volume: 0.3, variant: 'random', background: 'light' });
  assert.equal(loadSplashSettings().sound, true);
});

test('damaged settings are the ones of a new user', () => {
  for (const value of ['{', 'null', '[]', '{"variant":"Z","volume":"loud","enabled":1}']) {
    resetSplashSettingsForTests();
    saved.set(SPLASH_SETTINGS_KEY, value);
    assert.deepEqual(loadSplashSettings(), DEFAULT_SPLASH_SETTINGS, value);
  }
});
