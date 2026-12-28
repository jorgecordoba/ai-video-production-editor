import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_FILM_SETTINGS, filmName, hostFolderFor, normalizeFilmSettings } from './filmSettings.ts';

test('settings from anywhere come out usable', () => {
  assert.deepEqual(normalizeFilmSettings(null), DEFAULT_FILM_SETTINGS);
  assert.deepEqual(normalizeFilmSettings({ filename: 7, width: 'x', height: 1e9, fps: 12, quality: 'constructor', hostFolder: {} }), DEFAULT_FILM_SETTINGS);
  const asked = normalizeFilmSettings({ filename: 'Mi corto', width: 1081, height: 1920, fps: 23.98, quality: 'small' });
  assert.deepEqual([asked.filename, asked.width, asked.height, asked.fps, asked.quality], ['Mi corto', 1082, 1920, 23.976, 'small']);
});

test('the folder on another computer is only for the project it was typed for', () => {
  const settings = { ...DEFAULT_FILM_SETTINGS, hostFolder: 'D:\\Films\\A', hostFolderOf: '/films/a' };
  assert.deepEqual([hostFolderFor(settings, '/films/a'), hostFolderFor(settings, '/films/b'), hostFolderFor(settings, null)], ['D:\\Films\\A', '', '']);
});

test('a film is called as it was asked, or as its project', () => {
  assert.equal(filmName('  Canción: final/2 ', 'P'), 'Canción final 2');
  assert.equal(filmName('...', 'Prólogo', '/x/y'), 'Prólogo');
  assert.equal(filmName('', '', '/films/El río/'), 'El río');
  assert.equal(filmName('', null, null), 'Film');
  assert.deepEqual([filmName('a\u202egnp.x'), filmName('nul'), filmName('COM1.v2'), filmName('Concha'), filmName(`${'a'.repeat(119)}.b`)], ['agnp.x', 'Film nul', 'Film COM1.v2', 'Concha', 'a'.repeat(119)]);
});
