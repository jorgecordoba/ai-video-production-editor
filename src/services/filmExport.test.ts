import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { MediaItem } from '../types';
import { forgetOutsideFiles, keepOutsideFiles } from './projectService.ts';

const scope = globalThis as { window?: unknown };
afterEach(() => { forgetOutsideFiles(); delete scope.window; });

test('the server is told which originals came with the project from outside it, to ask about them (#268)', async () => {
  const sent: Array<{ outside?: string[] }> = [];
  scope.window = {
    localStorage: { getItem: () => null, setItem: () => undefined },
    studioBackend: { project: { exportFilm: async (payload: { outside?: string[] }) => { sent.push(payload); return sent.length === 1 ? { ok: true, outputPath: '/p/exports/f.mp4', seconds: 1 } : { ok: false, cancelled: true }; } } },
  };
  const { exportFilm } = await import('./filmExport.ts');
  const away = 'file:///other/private.mov';
  const video = (id: string, sourceUrl?: string) => ({ id, name: id, type: 'video', url: `file:///p/media/${id}.mp4`, ...(sourceUrl ? { sourceUrl } : {}) }) as MediaItem;
  const project = { projectPath: '/p', projectName: 'P', mediaItems: [video('a', away), video('b', 'file:///p/media/b-original.mov'), video('c')], timelineTracks: [], timelineClips: [{ id: 'c', mediaId: 'a', trackId: 'v', start: 0, end: 1 }] } as never;
  keepOutsideFiles({ mediaItems: [{ url: away }] }, {});
  assert.equal((await exportFilm(project)).status, 'done');
  assert.deepEqual(sent[0].outside, [away]);
  assert.equal((await exportFilm(project)).status, 'cancelled', 'the user said no to the film');
});
