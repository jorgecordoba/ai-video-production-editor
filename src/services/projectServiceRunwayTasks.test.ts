// Runway tasks not collected yet are saved with their shot and come back when the project opens.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { loadProjectFromFolder, saveProjectToFolder } from './projectService.ts';
import type { RunwayPendingTask, ShotPrompt } from '../types';

let saved: unknown = null;

afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

test('pending Runway tasks survive save and reload', async () => {
  const api = new Proxy({
    saveProject: async ({ project }: { project: unknown }) => { saved = JSON.parse(JSON.stringify(project)); return { ok: true }; },
    loadProject: async () => ({ project: JSON.parse(JSON.stringify(saved)) }),
  } as Record<string, unknown>, { get: (target, key) => target[key as string] ?? (async () => ({})) });
  (globalThis as { window?: unknown }).window = { electron: { project: api } };
  const task: RunwayPendingTask = { taskId: 'task-9', kind: 'video', label: 'Runway Seedance 2.5 image-to-video (720p, 5 s)', startedAt: '2026-12-09T10:00:00.000Z', duration: 5, model: 'seedance2_5', draft: false };
  const shot: ShotPrompt = { shot: 2, prompt: 'p', description: 'p', characters: [], environment: null, runwayPendingTasks: [task] };
  await saveProjectToFolder('/p', {
    storyBible: { logline: '', characters: [], plotBeats: '', script: '', productionGuidelines: '' },
    references: [], avatars: [], mediaItems: [], timelineClips: [], timelineTracks: [], waveformCache: {},
    projectHub: { shotPrompts: [shot] },
    videoRunwayPendingTasks: [{ ...task, taskId: 'video-ws-1' }],
  } as never);
  const loaded = await loadProjectFromFolder('/p');
  assert.deepEqual(loaded.projectHub!.shotPrompts[0].runwayPendingTasks, [task]);
  // Started in the Video workspace (no shot): kept at project level.
  assert.deepEqual(loaded.videoRunwayPendingTasks, [{ ...task, taskId: 'video-ws-1' }]);
});
