import test from 'node:test';
import assert from 'node:assert/strict';

import { exportLib } from './exportTools.ts';
import { createMcpHarness, createTestContext } from '../mcpHarness.ts';
import { overrideProjectFileWriter } from '../projectFiles.ts';
import { DEFAULT_FILM_SETTINGS, normalizeFilmSettings } from '../../utils/filmSettings.ts';
import type { FilmState } from '../../services/filmExport.ts';
import type { MediaItem, TimelineClip } from '../../types.ts';

const clip = { id: 'c1', mediaId: 'm1', trackId: 'v1', start: 0, end: 4, duration: 4, speed: 1, effect: null } as unknown as TimelineClip;
const item: MediaItem = { id: 'm1', name: 'a.mp4', type: 'video', url: 'file:///proj/media/a.mp4', source: 'upload', duration: 4 };

/** The real settings, with an export that ends when the test says so. */
const mount = async (partial: Parameters<typeof createTestContext>[0] = {}) => {
  const film: FilmState = { settings: DEFAULT_FILM_SETTINGS, job: { status: 'idle', percent: 0 } };
  const exported: unknown[] = [];
  const written: Array<[string, string, string]> = [];
  const test = createTestContext({ timelineClips: [clip], mediaItems: [item], projectPath: '/proj', projectName: 'My film', ...partial });
  exportLib.override({
    getFilmState: () => film,
    setFilmSettings: (patch) => { film.settings = normalizeFilmSettings({ ...film.settings, ...patch }); },
    canExportFilm: () => true,
    exportFilm: async (project) => { exported.push(project); film.job = { status: 'running', percent: 0, projectPath: '/proj' }; return film.job; },
    cancelFilm: async () => { const running = film.job.status === 'running'; film.job = { status: 'cancelled', percent: 0, projectPath: '/proj' }; return running; },
    withSavedFiles: (items) => items,
    buildResolveFile: async (format, _settings, project) => ({ fileName: `${project.projectName}.${format}`, mimeType: 'application/xml', text: `<${format}/>`, note: 'n' }),
  });
  overrideProjectFileWriter(async (folder, path, data) => { written.push([folder, path, data]); return true; });
  const mcp = await createMcpHarness(test.ctx);
  return { ...test, mcp, film, exported, written, done: () => { exportLib.override(null); overrideProjectFileWriter(null); mcp.dispose(); } };
};

test('settings are read and changed, and a wrong one changes nothing', async () => {
  const { mcp, film, done } = await mount();
  try {
    const set = await mcp.call('export_settings_set', { width: 1280, height: 720, fps: 25, quality: 'small', filename: 'Draft' });
    assert.deepEqual(set.settings, { filename: 'Draft', width: 1280, height: 720, fps: 25, quality: 'small' });
    for (const wrong of [{ width: 5 }, { height: 721 }, { fps: 26 }, { quality: 'best' }, { filename: 3 }, {}]) assert.equal((await mcp.call('export_settings_set', wrong)).ok, false, JSON.stringify(wrong));
    // Where the other computer has the project is for the user to say.
    assert.equal((await mcp.call('export_settings_set', { hostFolder: '/etc' })).ok, false);
    assert.equal(film.settings.hostFolder, '');
    assert.deepEqual((await mcp.call('export_get')).settings, set.settings);
  } finally { done(); }
});

test('an agent sees nothing of another project: neither its folder nor how its export ended', async () => {
  const { mcp, film, done } = await mount();
  try {
    film.settings = normalizeFilmSettings({ hostFolder: 'D:\\Client A', hostFolderOf: '/other' });
    film.job = { status: 'done', percent: 100, outputPath: '/other/exports/a.mp4', projectPath: '/other' };
    const text = JSON.stringify(await mcp.call('export_get'));
    assert.doesNotMatch(text, /other|Client/);
    film.settings = normalizeFilmSettings({ hostFolder: 'D:\\Mine', hostFolderOf: '/proj' });
    assert.equal(((await mcp.call('export_get')).settings as { hostFolder: string }).hostFolder, 'D:\\Mine');
  } finally { done(); }
});

test('one film at a time, of a saved project with clips', async () => {
  const { mcp, state, exported, done } = await mount();
  try {
    const started = await mcp.call('export_film');
    assert.equal((started.job as { status: string }).status, 'running');
    assert.equal((exported[0] as { projectPath: string }).projectPath, '/proj');
    assert.match(String((await mcp.call('export_film')).message), /already being exported/);
    assert.equal((await mcp.call('export_cancel')).cancelled, true);
    assert.equal((await mcp.call('export_cancel')).cancelled, false);
    state.projectPath = null;
    assert.match(String((await mcp.call('export_film')).message), /Save the project first/);
    state.timelineClips = [];
    assert.match(String((await mcp.call('export_film')).message), /empty/);
    assert.equal(exported.length, 1);
  } finally { done(); }
});

test('an agent is told what an export leaves out of an older project (#104, #108)', async () => {
  const { mcp, state, done } = await mount();
  try {
    assert.equal((await mcp.call('export_get')).notice, undefined);
    state.timelineClips = [{ ...clip, transitionOut: { type: 'fade' } } as never, { ...clip, id: 'off', disabled: true, effect: 'blur' } as never];
    assert.match(String((await mcp.call('export_get')).notice), /^1 clip has effects, .* no longer shown\.$/);
  } finally { done(); }
});

test('a file for Resolve goes to the exports folder of the project it was made from (#99)', async () => {
  const { mcp, state, written, done } = await mount();
  try {
    const made = await mcp.call('export_resolve_file', { format: 'fcpxml' });
    assert.equal(made.path, '/proj/exports/My film.fcpxml');
    assert.equal(made.text, undefined);
    assert.equal((await mcp.call('export_resolve_file', { format: 'otio', includeText: true })).text, '<otio/>');
    assert.equal((await mcp.call('export_resolve_file', { format: 'nuke' })).ok, false);
    assert.deepEqual(written, [['/proj', 'exports/My film.fcpxml', '<fcpxml/>'], ['/proj', 'exports/My film.otio', '<otio/>']]);
    exportLib.override({ ...(await exportLib.get()), buildResolveFile: async () => { state.projectPath = '/other'; return { fileName: 'a.fcpxml', mimeType: '', text: '<a/>', note: '' }; } });
    assert.match(String((await mcp.call('export_resolve_file', { format: 'fcpxml' })).message), /Another project/);
    assert.equal(written.length, 2);
  } finally { done(); }
});
