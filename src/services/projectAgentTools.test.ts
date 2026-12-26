import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectAgentExecutor, describeMediaUrl, mergeWorld, upsertOutfits, upsertReference, upsertShots, withImageVersion, type ProjectAgentState } from './projectAgentTools.ts';
import type { MediaItem, ShotPrompt } from '../types';
import { runwayTasksInFlight } from '../utils/runwayPendingTasks.ts';

const ids = () => { let n = 0; return () => `ref-${++n}`; };

test('upsertReference creates a new character and requires name and type', () => {
  const result = upsertReference([], { type: 'character', name: 'Elena', description: 'Detective, 40s' }, ids());
  assert.equal(result.created, true);
  assert.equal(result.reference.id, 'ref-1');
  assert.equal(result.reference.prompt, 'Detective, 40s');
  assert.throws(() => upsertReference([], { type: 'character' }, ids()), /needs a name/);
  assert.throws(() => upsertReference([], { name: 'X' }, ids()), /needs a type/);
  assert.throws(() => upsertReference([], { name: 'X', type: 'monster' }, ids()), /type must be one of/);
});

test('upsertReference matches by type + name and appends an image version', () => {
  const first = upsertReference([], { type: 'environment', name: 'Rooftop', imageUrl: 'https://a/1.png' }, ids());
  const second = upsertReference(first.references, { type: 'environment', name: 'rooftop ', description: 'Night, rain', imageUrl: 'https://a/2.png' }, ids());
  assert.equal(second.created, false);
  assert.equal(second.references.length, 1);
  assert.equal(second.reference.description, 'Night, rain');
  assert.deepEqual(second.reference.imageVersions, ['https://a/1.png', 'https://a/2.png']);
  assert.equal(second.reference.imageUrl, 'https://a/2.png');
  assert.equal(second.reference.selectedVersionIndex, 1);
});

test('upsertShots merges by number, adds new shots in order, and fills prompt/description', () => {
  const base = [{ shot: 1, prompt: 'Wide city', description: 'Wide city', characters: [], environment: 'City' }];
  const { shots, touched } = upsertShots(base, [
    { shot: 1, cameraAngle: 'low_angle' },
    { description: 'Elena enters', characters: ['Elena'] },
    { shot: 5, prompt: 'Close on the badge', imagePath: 'file:///tmp/s5.png' },
  ]);
  assert.deepEqual(touched, [1, 2, 5]);
  assert.deepEqual(shots.map((shot) => shot.shot), [1, 2, 5]);
  assert.equal(shots[0].prompt, 'Wide city');
  assert.equal(shots[0].cameraAngle, 'low_angle');
  assert.equal(shots[1].prompt, 'Elena enters');
  assert.deepEqual(shots[1].characters, ['Elena']);
  assert.equal(shots[2].description, 'Close on the badge');
  assert.equal(shots[2].imageUrl, 'file:///tmp/s5.png');
});

test('upsertShots replace swaps the whole list', () => {
  const base = [{ shot: 1, prompt: 'a', description: 'a', characters: [], environment: null }];
  const { shots, touched } = upsertShots(base, [{ shot: 3, prompt: 'b' }], true);
  // The old shot 1 is retired; the new one is numbered above it.
  assert.deepEqual(shots.map((shot) => shot.shot), [2]);
  assert.deepEqual(touched, [2]);
});

test('upsertShots never reuses a deleted shot number and reports final numbers', () => {
  const shot = (n: number) => ({ shot: n, prompt: `s${n}`, description: `s${n}`, characters: [], environment: null });
  // Shots 3–5 existed once (highestEver 5) and were deleted.
  const base = [shot(1), shot(2)];
  const { shots, touched } = upsertShots(base, [{ prompt: 'new' }, { shot: 2, prompt: 'edited' }, { prompt: 'newer' }], false, 5);
  assert.deepEqual(touched, [6, 2, 7]);
  assert.deepEqual(shots.map((entry) => entry.shot), [1, 2, 6, 7]);
  assert.equal(shots[1].prompt, 'edited');
  // Asking for a deleted number is an error, not a new shot under a different number.
  assert.throws(() => upsertShots(base, [{ shot: 4, prompt: 'x' }], false, 5), /Shot 4 was deleted or merged.*it will be 6/);
  // A number above everything ever used is a new shot with exactly that number.
  assert.deepEqual(upsertShots(base, [{ shot: 9, prompt: 'x' }], false, 5).touched, [9]);
  // replace retires every current number (review 2, #5): no new shot takes shot 1's files,
  // reviews or Scene Wall links. Repeated numbers in the input are the same new shot.
  const replaced = upsertShots(base, [{ shot: 1, prompt: 'a' }, { prompt: 'b' }, { shot: 3, prompt: 'c' }, { shot: 1, description: 'a2' }], true, 5);
  assert.deepEqual(replaced.touched, [6, 7, 8, 6]);
  assert.deepEqual(replaced.shots.map((entry) => entry.shot), [6, 7, 8]);
  assert.equal(replaced.shots[0].prompt, 'a');
  assert.equal(replaced.shots[0].description, 'a2');
  // Nothing applied when one input is rejected.
  assert.throws(() => upsertShots(base, [{ prompt: 'ok' }, { shot: 5 }], false, 5));
});

test('project_upsert_shots tells the agent the numbers the shots really get', async () => {
  const state: ProjectAgentState = {
    storyBible: { logline: '', characters: [], plotBeats: '', script: '', productionGuidelines: '' },
    references: [],
    shotPrompts: [{ shot: 1, prompt: 'a', description: 'a', characters: [], environment: null }],
    projectPath: null,
    projectName: 'Test',
    activePhase: 'storyboard',
    activeWorkspace: 'PROJECT',
  };
  const executor = createProjectAgentExecutor({
    getState: () => state,
    setStoryBible: () => undefined,
    setReferences: () => undefined,
    setShotPrompts: (update) => { state.shotPrompts = update(state.shotPrompts); },
    highestShotNumber: () => 8, // shots 2–8 were deleted
    openPhase: async () => undefined,
    automation: async () => { throw new Error('not used'); },
    settle: async () => undefined,
    saveProject: async () => ({ folderPath: '/tmp/x', savedAt: 'now', name: 'Test' }),
    saveProjectAs: async () => ({ folderPath: '/tmp/y', savedAt: 'now', name: 'Test' }),
    newProject: async () => undefined,
    openProject: async () => undefined,
    loadImage: async () => ({ base64: '', mimeType: 'image/jpeg' }),
  });
  const result = await executor.project_upsert_shots({ shots: [{ prompt: 'Opening' }] }) as { touched: number[] };
  assert.deepEqual(result.touched, [9]);
  assert.deepEqual(state.shotPrompts.map((entry) => entry.shot), [1, 9]);
  await assert.rejects(executor.project_upsert_shots({ shots: [{ shot: 4, prompt: 'x' }] }), /Shot 4 was deleted/);
});

test('withImageVersion keeps the legacy single image as the first version', () => {
  const next = withImageVersion<{ imageUrl?: string | null; imageVersions?: string[]; selectedVersionIndex?: number }>({ imageUrl: 'https://old.png' }, 'https://new.png');
  assert.deepEqual(next.imageVersions, ['https://old.png', 'https://new.png']);
  assert.equal(next.selectedVersionIndex, 1);
});

test('describeMediaUrl hides inline data URLs', () => {
  assert.match(describeMediaUrl('data:image/png;base64,AAAA') || '', /embedded/);
  assert.equal(describeMediaUrl('https://x/y.png'), 'https://x/y.png');
  assert.equal(describeMediaUrl(null), null);
});

test('executor writes through the setters and reads its own writes before React re-renders', async () => {
  const state: ProjectAgentState = {
    storyBible: { logline: '', characters: [], plotBeats: '', script: 'Old draft', productionGuidelines: '' },
    references: [],
    shotPrompts: [],
    projectPath: null,
    projectName: 'Test',
    activePhase: 'script',
    activeWorkspace: 'PROJECT',
  };
  const opened: string[] = [];
  const executor = createProjectAgentExecutor({
    getState: () => state,
    setStoryBible: (update) => { state.storyBible = update(state.storyBible); },
    setReferences: () => undefined, // simulate a render that has not happened yet
    setShotPrompts: () => undefined,
    openPhase: async (phase) => { opened.push(phase); },
    automation: async () => { throw new Error('not used'); },
    settle: async () => undefined,
    saveProject: async () => ({ folderPath: '/tmp/x', savedAt: 'now', name: 'Test' }),
    saveProjectAs: async () => ({ folderPath: '/tmp/y', savedAt: 'now', name: 'Test' }),
    newProject: async () => undefined,
    openProject: async () => undefined,
    loadImage: async () => ({ base64: '', mimeType: 'image/jpeg' }),
  });
  await executor.project_update_story({ script: 'New draft', title: 'Night Shift' });
  assert.equal(state.storyBible.script, 'New draft');
  assert.equal(state.storyBible.scriptRevisions?.[0].script, 'Old draft');
  await executor.project_upsert_reference({ type: 'character', name: 'Elena' });
  await executor.project_upsert_shots({ shots: [{ prompt: 'Opening' }, { prompt: 'Second' }] });
  const overview = await executor.project_get_overview({}) as any;
  assert.equal(overview.references.length, 1);
  assert.equal(overview.shots.length, 2);
  await executor.project_open_phase({ phase: 'storyboard' });
  assert.deepEqual(opened, ['storyboard']);
  await assert.rejects(() => executor.project_open_phase({ phase: 'timeline' }), /phase must be one of/);
  await assert.rejects(() => executor.project_update_story({}), /at least one/);
});

test('mergeWorld fills fields and merges factions, places and glossary by name', () => {
  let n = 0;
  const id = (prefix: string) => `${prefix}-${++n}`;
  const first = mergeWorld(undefined, { universeName: 'OWNED', factions: [{ name: 'House Ashcroft', leader: 'Victor' }], glossary: [{ term: 'The Trust', meaning: '51%' }] }, id);
  assert.equal(first.universeName, 'OWNED');
  assert.equal(first.factions[0].leader, 'Victor');
  const second = mergeWorld(first, { tone: 'Glossy revenge', factions: [{ name: 'house ashcroft', agenda: 'Keep the shares' }, { name: 'The Vales' }], environments: [{ name: 'Ashcroft Tower', containerType: 'city' }], glossary: [{ term: 'the trust', meaning: '51% of Ashcroft Global' }] }, id);
  assert.equal(second.universeName, 'OWNED');
  assert.equal(second.tone, 'Glossy revenge');
  assert.equal(second.factions.length, 2);
  assert.equal(second.factions[0].leader, 'Victor');
  assert.equal(second.factions[0].agenda, 'Keep the shares');
  assert.equal(second.environments[0].containerType, 'city');
  assert.equal(second.glossary.length, 1);
  assert.equal(second.glossary[0].meaning, '51% of Ashcroft Global');
});

test('upsertOutfits adds by name, updates in place and can replace the wardrobe', () => {
  let n = 0;
  const id = () => `o-${++n}`;
  const nora = { id: 'n', type: 'character' as const, name: 'Nora Vale', description: '', prompt: '', imageUrl: 'x', isGenerating: false };
  const first = upsertOutfits(nora, [{ name: 'Night uniform', prompt: 'grey uniform' }, { name: 'Black dress' }], id);
  assert.deepEqual(first.outfits.map((o) => o.name), ['Night uniform', 'Black dress']);
  assert.equal(first.outfits[1].prompt, 'Black dress');
  const second = upsertOutfits({ ...nora, outfits: first.outfits }, [{ name: 'night UNIFORM', description: 'E1–E9' }], id);
  assert.equal(second.outfits.length, 2);
  assert.equal(second.outfits[0].prompt, 'grey uniform');
  assert.equal(second.outfits[0].description, 'E1–E9');
  assert.deepEqual(second.touched, ['o-1']);
  const replaced = upsertOutfits({ ...nora, outfits: second.outfits }, [{ name: 'Red dress', prompt: 'blood-red gown' }], id, true);
  assert.deepEqual(replaced.outfits.map((o) => o.name), ['Red dress']);
});

test('long batches run as background jobs with live shot progress', async () => {
  const { withBackgroundJobs } = await import('./projectAgentTools.ts');
  let shots = [1, 2, 3].map((shot) => ({ shot, prompt: '', description: '', characters: [], environment: null } as any));
  let finish: () => void = () => undefined;
  const tools = withBackgroundJobs({
    project_generate_shot_images: () => new Promise((resolve) => { finish = () => resolve({ results: 'done' }); }),
  }, () => shots);
  const small = tools.project_generate_shot_images({ shots: [1], wait: true });
  finish();
  assert.deepEqual(await small, { results: 'done' });
  const started = await tools.project_generate_shot_images({ shots: [1, 2, 3] }) as any;
  assert.equal(started.status, 'running');
  shots = shots.map((shot) => (shot.shot === 1 ? { ...shot, imageUrl: 'https://x/1.png' } : shot.shot === 2 ? { ...shot, isGenerating: true } : shot));
  let status = (await tools.project_job_status({ jobId: started.jobId }) as any).jobs[0];
  assert.deepEqual(status.progress, { total: 3, done: 1, rendering: [2] });
  finish();
  await new Promise((resolve) => setTimeout(resolve, 0));
  status = (await tools.project_job_status({ jobId: started.jobId }) as any).jobs[0];
  assert.equal(status.status, 'done');
  assert.deepEqual(status.result, { results: 'done' });
});

test('upsertShots drops a stale continuity-refined prompt when the shot changes', () => {
  const base = [{ shot: 1, prompt: 'old', description: 'd', characters: [], environment: null, continuityRefinedPrompt: 'refined old', continuityRefinementPasses: 2 }];
  const edited = upsertShots(base, [{ shot: 1, prompt: 'new prompt' }]).shots[0];
  assert.equal(edited.prompt, 'new prompt');
  assert.equal(edited.continuityRefinedPrompt, undefined);
  const untouched = upsertShots(base, [{ shot: 1, characters: ['Nora'] }]).shots[0];
  assert.equal(untouched.continuityRefinedPrompt, 'refined old');
  const reversed = upsertShots(base, [{ shot: 1, cameraYaw: 180 }]).shots[0];
  assert.equal(reversed.continuityRefinedPrompt, undefined);
  assert.equal(upsertShots(base, [{ shot: 1, resetContinuity: true }]).shots[0].continuityRefinedPrompt, undefined);
});

test('a cancelled background job stops between shots and keeps finished work', async () => {
  const { withBackgroundJobs } = await import('./projectAgentTools.ts');
  const rendered: number[] = [];
  const tools = withBackgroundJobs({
    project_generate_shot_images: async (args: any) => {
      for (const shot of args.shots) {
        if (args.__isCancelled?.()) break;
        await new Promise((resolve) => setTimeout(resolve, 5));
        rendered.push(shot);
      }
      return { rendered };
    },
  }, () => []);
  const { jobId } = await tools.project_generate_shot_images({ shots: [1, 2, 3, 4, 5, 6] }) as { jobId: string };
  await new Promise((resolve) => setTimeout(resolve, 12));
  await tools.project_cancel_job({ jobId });
  await new Promise((resolve) => setTimeout(resolve, 30));
  const status = await tools.project_job_status({ jobId }) as { jobs: Array<{ status: string }> };
  assert.equal(status.jobs[0].status, 'cancelled');
  assert.ok(rendered.length > 0 && rendered.length < 6);
});

test('upsertShots: a new video prompt replaces the filming-continuity rewrite', () => {
  const shots = [{ shot: 1, prompt: 'p', description: 'd', characters: [], environment: null, motionPrompt: 'old', filmingContinuityRefinedPrompt: 'rewritten' }] as ShotPrompt[];
  const { shots: next } = upsertShots(shots, [{ shot: 1, motionPrompt: 'SCENE CONTEXT: new\nFinal frame: door.', voiceoverText: 'Take it.' }]);
  assert.equal(next[0].motionPrompt, 'SCENE CONTEXT: new\nFinal frame: door.');
  assert.equal(next[0].voiceoverText, 'Take it.');
  assert.equal(next[0].filmingContinuityRefinedPrompt, undefined);
});

test('project_review_videos reports takes as 1-based versions and the best take with its reason', async () => {
  const state: ProjectAgentState = {
    storyBible: { logline: '', characters: [], plotBeats: '', script: '', productionGuidelines: '' },
    references: [],
    shotPrompts: [{ shot: 4, prompt: 'Gala', description: 'Nora crosses the gala', characters: ['Nora'], environment: null, videoUrl: 'v1.mp4', videoVersions: ['v1.mp4', 'v2.mp4'] }],
    projectPath: null, projectName: 'Test', activePhase: 'filming', activeWorkspace: 'PROJECT',
  };
  const calls: unknown[] = [];
  const takeReview = (videoUrl: string, score: number) => ({
    videoUrl, score, verdict: score >= 8 ? 'keep' as const : 'reshoot' as const, frozenBackground: score < 6, summary: `take ${videoUrl}`,
    scores: { visualQuality: score, animation: score, cameraMotion: null, backgroundMotion: score, consistency: score, lipSync: null, audio: null },
    issues: score < 6 ? [{ category: 'background' as const, severity: 'high' as const, message: 'Guests frozen.', timestamp: '00:02' }] : [],
    reviewedAt: 'now',
  });
  const executor = createProjectAgentExecutor({
    getState: () => state,
    setStoryBible: () => undefined, setReferences: () => undefined, setShotPrompts: () => undefined,
    openPhase: async () => undefined,
    automation: async (phase) => {
      assert.equal(phase, 'filming');
      return { reviewVideos: async (payload: unknown) => {
        calls.push(payload);
        return [{
          shot: 4, takes: ['v1.mp4', 'v2.mp4'], reviews: [takeReview('v1.mp4', 4.5), takeReview('v2.mp4', 8.6)], selectedVideoUrl: 'v1.mp4',
          comparison: { bestVideoUrl: 'v2.mp4', reason: 'The crowd moves.', decidedBy: 'comparison' as const, comparedAt: 'now', ranking: [{ videoUrl: 'v2.mp4', rank: 1, reason: 'alive' }, { videoUrl: 'v1.mp4', rank: 2, reason: 'frozen' }] },
        }, { shot: 9, error: 'No shot 9.' }];
      } } as any;
    },
    settle: async () => undefined,
    saveProject: async () => ({ folderPath: '/tmp/x', savedAt: 'now', name: 'Test' }),
    saveProjectAs: async () => ({ folderPath: '/tmp/y', savedAt: 'now', name: 'Test' }),
    newProject: async () => undefined, openProject: async () => undefined,
    loadImage: async () => ({ base64: '', mimeType: 'image/jpeg' }),
  });
  const result = await executor.project_review_videos({ shots: [4, 9], compareVersions: true, wait: true }) as any;
  assert.equal((calls[0] as any).compareVersions, true);
  assert.equal((calls[0] as any).selectBest, false);
  const [shot4, shot9] = result.reviews;
  assert.equal(shot4.selectedTake, 1);
  assert.deepEqual(shot4.takes.map((take: any) => [take.take, take.score]), [[1, 4.5], [2, 8.6]]);
  assert.equal(shot4.takes[0].frozenBackground, true);
  assert.deepEqual(shot4.takes[0].issues, ['[high] 00:02 background: Guests frozen.']);
  assert.equal(shot4.takes[1].scores.lipSync, null);
  assert.deepEqual(shot4.best, { take: 2, reason: 'The crowd moves.', decidedBy: 'comparison', ranking: ['v2: alive', 'v1: frozen'] });
  assert.deepEqual(shot9, { shot: 9, error: 'No shot 9.' });
});

test('project_renumber_shots only relabels: shot numbers never change', async () => {
  const make = (shot: number, sceneNumber: number, sceneShotNumber: number) => ({ shot, sceneNumber, sceneShotNumber, prompt: '', description: '', characters: [], environment: null });
  const state: ProjectAgentState = {
    storyBible: { logline: '', characters: [], plotBeats: '', script: '', productionGuidelines: '' },
    references: [],
    // Shots 2, 3 and 5–8 were deleted; positions have gaps.
    shotPrompts: [make(9, 2, 4), make(4, 1, 3), make(1, 1, 1)],
    projectPath: null,
    projectName: 'Test',
    activePhase: 'storyboard',
    activeWorkspace: 'PROJECT',
  };
  const executor = createProjectAgentExecutor({
    getState: () => state,
    setStoryBible: () => undefined,
    setReferences: () => undefined,
    setShotPrompts: (update) => { state.shotPrompts = update(state.shotPrompts); },
    openPhase: async () => undefined,
    automation: async () => { throw new Error('not used'); },
    settle: async () => undefined,
    saveProject: async () => ({ folderPath: '/tmp/x', savedAt: 'now', name: 'Test' }),
    saveProjectAs: async () => ({ folderPath: '/tmp/y', savedAt: 'now', name: 'Test' }),
    newProject: async () => undefined,
    openProject: async () => undefined,
    loadImage: async () => ({ base64: '', mimeType: 'image/jpeg' }),
  });
  const result = await executor.project_renumber_shots({}) as { labels: Array<{ shot: number; label: string }>; firstShotOfScene: Record<string, number> };
  assert.deepEqual(result.labels, [{ shot: 1, label: '1.1' }, { shot: 4, label: '1.2' }, { shot: 9, label: '2.1' }]);
  assert.deepEqual(result.firstShotOfScene, { 1: 1, 2: 9 });
  assert.deepEqual(state.shotPrompts.map((shot) => shot.shot).sort((a, b) => a - b), [1, 4, 9]);
});

test('agents cannot delete or replace rendering shots, nor paid uncollected ones without force (review 2, #5)', async () => {
  const { shotDeletionBlockers } = await import('./projectAgentTools.ts');
  const make = (n: number, extra: Record<string, unknown> = {}) => ({ shot: n, prompt: '', description: '', characters: [], environment: null, ...extra }) as never;
  assert.equal(shotDeletionBlockers([make(1)]), null);
  assert.match(shotDeletionBlockers([make(1, { isFilming: true })], true)!, /Shot 1 is still rendering/);
  assert.match(shotDeletionBlockers([make(2, { isUpscalingDraft: true })])!, /still rendering/);
  const paid = make(3, { runwayPendingTasks: [{ kind: 'video', taskId: 't', label: 'l', startedAt: '', duration: 5 }] });
  assert.match(shotDeletionBlockers([paid])!, /paid for but not collected.*force=true/);
  assert.equal(shotDeletionBlockers([paid], true), null);
});

test('project_delete_shots clears Kling slots, and refuses rendering or paid shots (review 2, #5)', async () => {
  const shot = (n: number, extra: Record<string, unknown> = {}) => ({ shot: n, prompt: '', description: '', characters: [], environment: null, ...extra }) as ShotPrompt;
  const state: ProjectAgentState = {
    storyBible: { logline: '', characters: [], plotBeats: '', script: '', productionGuidelines: '' },
    references: [],
    shotPrompts: [
      shot(1, { multiFrameShotNumbers: [2, null] }),
      shot(2, { imageUrl: 'frame-2', videoUrl: 'take-2' }),
      shot(3, { isFilming: true }),
      shot(4, { runwayPendingTasks: [{ kind: 'video', taskId: 't', label: 'l', startedAt: '', duration: 5 }] }),
      shot(5, { retouching: 1 }),
    ],
    projectPath: null, projectName: 'Test', activePhase: 'storyboard', activeWorkspace: 'PROJECT',
  };
  const executor = createProjectAgentExecutor({
    getState: () => state,
    setStoryBible: () => undefined,
    setReferences: () => undefined,
    setShotPrompts: (update) => { state.shotPrompts = update(state.shotPrompts); },
    setMediaItems: (update) => { library = update(library); },
    openPhase: async () => undefined,
    automation: async () => { throw new Error('not used'); },
    settle: async () => undefined,
    saveProject: async () => ({ folderPath: '/tmp/x', savedAt: 'now', name: 'Test' }),
    saveProjectAs: async () => ({ folderPath: '/tmp/y', savedAt: 'now', name: 'Test' }),
    newProject: async () => undefined,
    openProject: async () => undefined,
    loadImage: async () => ({ base64: '', mimeType: 'image/jpeg' }),
  });
  let library: MediaItem[] = [];
  await assert.rejects(executor.project_delete_shots({ shots: [3] }), /still rendering/);
  await assert.rejects(executor.project_delete_shots({ shots: [5] }), /still rendering/, 'a Relight/Inpaint running (#42 review)');
  runwayTasksInFlight.add('t');
  await assert.rejects(executor.project_delete_shots({ shots: [4], force: true }), /still rendering/, 'a task the app still waits for: not even with force (#42 review)');
  runwayTasksInFlight.delete('t');
  await assert.rejects(executor.project_delete_shots({ shots: [4] }), /not collected/);
  await assert.rejects(executor.project_upsert_shots({ replace: true, shots: [{ prompt: 'x' }] }), /replace would remove/);
  assert.equal(state.shotPrompts.length, 5, 'nothing deleted');
  await executor.project_delete_shots({ shots: [2] });
  assert.deepEqual(state.shotPrompts.map((entry) => entry.shot), [1, 3, 4, 5]);
  assert.deepEqual(library.map((item) => [item.url, item.type, item.fromShot]), [['frame-2', 'image', 2], ['take-2', 'video', 2]], 'its frame and take stay in the Library (#42, security)');
  assert.deepEqual(state.shotPrompts[0].multiFrameShotNumbers, [null, null], 'no Kling slot points at the deleted shot');
  await executor.project_delete_shots({ shots: [4], force: true });
  assert.deepEqual(state.shotPrompts.map((entry) => entry.shot), [1, 3, 5]);
});

test('an agent replacing shots archives their frames and takes (#43)', async () => {
  const shot = (n: number, scene: number) => ({ shot: n, prompt: 'p', description: 'p', characters: [], environment: null, sceneNumber: scene, sceneShotNumber: 1, shotLabel: `${scene}.1`, imageUrl: `frame-${n}`, videoUrl: `take-${n}` }) as ShotPrompt;
  let library: MediaItem[] = [];
  const state: ProjectAgentState = {
    storyBible: { logline: '', characters: [], plotBeats: '', script: 'INT. KITCHEN - DAY\nAnna cooks.\n\nINT. HALL - DAY\nAnna waits.', productionGuidelines: '' },
    references: [],
    shotPrompts: [shot(1, 1), shot(2, 2)],
    projectPath: null, projectName: 'Test', activePhase: 'storyboard', activeWorkspace: 'PROJECT',
  };
  const executor = createProjectAgentExecutor({
    getState: () => state,
    setStoryBible: () => undefined,
    setReferences: () => undefined,
    setShotPrompts: (update) => { state.shotPrompts = update(state.shotPrompts); },
    setMediaItems: (update) => { library = update(library); },
    openPhase: async () => undefined,
    automation: async () => { throw new Error('not used'); },
    settle: async () => undefined,
    saveProject: async () => ({ folderPath: '/tmp/x', savedAt: 'now', name: 'Test' }),
    saveProjectAs: async () => ({ folderPath: '/tmp/y', savedAt: 'now', name: 'Test' }),
    newProject: async () => undefined,
    openProject: async () => undefined,
    loadImage: async () => ({ base64: '', mimeType: 'image/jpeg' }),
  });
  await assert.rejects(executor.project_director_write_scene({ sceneNumber: 1, shots: [{ prompt: 'Anna cooks' }], replaceFrames: true }), /need the revision/, 'another scene can have that number now');
  const { revision } = await executor.project_director_scenes({ sceneNumber: 1 }) as { revision: string };
  await executor.project_director_write_scene({ sceneNumber: 1, shots: [{ prompt: 'Anna cooks' }], replaceFrames: true, revision });
  assert.deepEqual(library.map((item) => [item.url, item.archived?.reason, item.archived?.label]), [['frame-1', 'replaced', '1.1'], ['take-1', 'replaced', '1.1']], 'only the replaced scene');
  await assert.rejects(executor.project_upsert_shots({ replace: true, shots: [{ prompt: 'x' }] }), /replaceFrames: true/, 'the user is asked first');
  await executor.project_upsert_shots({ replace: true, replaceFrames: true, shots: [{ prompt: 'x' }] });
  assert.deepEqual(library.map((item) => item.url), ['frame-1', 'take-1', 'frame-2', 'take-2']);
  // A shot the user adds right after an agent's write (before it is forgotten) counts too (#43 review).
  await executor.project_upsert_shots({ shots: [{ prompt: 'y' }] });
  state.shotPrompts = [...state.shotPrompts, { ...state.shotPrompts[0], shot: 90, imageUrl: 'frame-90', videoUrl: undefined }];
  await assert.rejects(executor.project_upsert_shots({ replace: true, shots: [{ prompt: 'z' }] }), /replaceFrames: true/);
  await executor.project_upsert_shots({ replace: true, replaceFrames: true, shots: [{ prompt: 'z' }] });
  assert.ok(library.some((item) => item.url === 'frame-90' && item.archived));
});

test('project_director_write_scene refuses to replace rendering or paid shots (review 2, follow-up)', async () => {
  const shot = (n: number, extra: Record<string, unknown> = {}) => ({ shot: n, prompt: 'p', description: 'p', characters: [], environment: null, sceneNumber: 1, sceneShotNumber: n, ...extra }) as ShotPrompt;
  const state: ProjectAgentState = {
    storyBible: { logline: '', characters: [], plotBeats: '', script: 'INT. KITCHEN - DAY\nAnna cooks.', productionGuidelines: '' },
    references: [],
    shotPrompts: [shot(1, { isFilming: true })],
    projectPath: null, projectName: 'Test', activePhase: 'storyboard', activeWorkspace: 'PROJECT',
  };
  const executor = createProjectAgentExecutor({
    getState: () => state,
    setStoryBible: () => undefined,
    setReferences: () => undefined,
    setShotPrompts: (update) => { state.shotPrompts = update(state.shotPrompts); },
    openPhase: async () => undefined,
    automation: async () => { throw new Error('not used'); },
    settle: async () => undefined,
    saveProject: async () => ({ folderPath: '/tmp/x', savedAt: 'now', name: 'Test' }),
    saveProjectAs: async () => ({ folderPath: '/tmp/y', savedAt: 'now', name: 'Test' }),
    newProject: async () => undefined,
    openProject: async () => undefined,
    loadImage: async () => ({ base64: '', mimeType: 'image/jpeg' }),
  });
  const { revision } = await executor.project_director_scenes({ sceneNumber: 1 }) as { revision: string };
  await assert.rejects(executor.project_director_write_scene({ sceneNumber: 1, shots: [{ prompt: 'Anna cooks' }], replaceFrames: true, revision }), /still rendering/);
  state.shotPrompts = [shot(1, { runwayPendingTasks: [{ kind: 'video', taskId: 't', label: 'l', startedAt: '', duration: 5 }] })];
  await assert.rejects(executor.project_director_write_scene({ sceneNumber: 1, shots: [{ prompt: 'Anna cooks' }], replaceFrames: true, revision }), /not collected/);
  assert.equal(state.shotPrompts[0].shot, 1, 'nothing replaced');
});

// Review 4, L2: shot numbers name files and set the never-reuse mark, so odd ones are refused.
test('upsertShots refuses fractional, zero and far-ahead new shot numbers; a small gap is fine', () => {
  const base: ShotPrompt[] = [1, 2].map((shot) => ({ shot, prompt: `p${shot}`, description: '', characters: [], environment: null }));
  assert.throws(() => upsertShots(base, [{ shot: 2.5, prompt: 'x' }], false, 2), /whole numbers from 1 \(got 2\.5\).*it will be 3/);
  assert.throws(() => upsertShots(base, [{ shot: 0, prompt: 'x' }], false, 2), /whole numbers/);
  assert.throws(() => upsertShots(base, [{ shot: 5000, prompt: 'x' }], false, 2), /Shot 5000 is far above the highest shot number \(2\)/);
  assert.deepEqual(upsertShots(base, [{ shot: 3, prompt: 'a' }, { shot: 4, prompt: 'b' }], false, 2).touched, [3, 4]);
  assert.deepEqual(upsertShots(base, [{ shot: 102, prompt: 'gap' }], false, 2).touched, [102]);
  assert.throws(() => upsertShots(base, [{ shot: 104, prompt: 'x' }], false, 2), /far above/);
  assert.deepEqual(upsertShots(base, [{ prompt: 'c' }], false, 2).touched, [3]);
  // replace: the agent's numbers only group its entries and are renumbered, so they are not checked.
  assert.deepEqual(upsertShots(base, [{ shot: 1.5, prompt: 'r' }], true, 2).touched, [3]);
});

test('project_creature_workshop checks the clay model before any paid step (#9 of the fork)', async () => {
  const state: ProjectAgentState = {
    storyBible: { logline: '', characters: [], plotBeats: '', script: '', productionGuidelines: '' },
    references: [{ id: 'c1', name: 'Grak', type: 'character', description: 'Troll' } as any],
    shotPrompts: [],
    projectPath: null, projectName: 'Test', activePhase: 'concept', activeWorkspace: 'PROJECT',
  };
  const runs: string[] = [];
  const makeExecutor = (clayRefused: boolean) => createProjectAgentExecutor({
    getState: () => state,
    setStoryBible: () => undefined, setReferences: () => undefined, setShotPrompts: () => undefined,
    openPhase: async () => undefined,
    automation: async () => ({
      runCreatureStep: async ({ step }: { step: string }) => { runs.push(step); return {}; },
      creatureStepModels: () => {
        if (clayRefused) throw new Error('Soul 2 needs a Higgsfield key.');
        return { clay: 'seedream-v55-fal', photo: 'seedream-v55-fal', combine: 'seedream-v55-edit-fal' };
      },
    }) as any,
    settle: async () => undefined,
    saveProject: async () => ({ folderPath: '/tmp/x', savedAt: 'now', name: 'Test' }),
    saveProjectAs: async () => ({ folderPath: '/tmp/y', savedAt: 'now', name: 'Test' }),
    newProject: async () => undefined, openProject: async () => undefined,
    loadImage: async () => ({ base64: '', mimeType: 'image/jpeg' }),
  });
  // Clay last in the agent's order: refused before the paid face photo.
  await assert.rejects(makeExecutor(true).project_creature_workshop({ referenceId: 'c1', steps: ['face', 'claySheet'], wait: true }), /Soul 2 needs a Higgsfield key/);
  assert.deepEqual(runs, []);
  // Without a clay step the face still runs.
  await makeExecutor(true).project_creature_workshop({ referenceId: 'c1', steps: ['face'], wait: true });
  assert.deepEqual(runs, ['face']);
  // The result names the models used.
  const result = await makeExecutor(false).project_creature_workshop({ referenceId: 'c1', steps: ['face'], wait: true }) as any;
  assert.equal(result.models.photo, 'seedream-v55-fal');
});

test('project_creature_workshop stops paying and writes nothing after a project switch (#38)', async () => {
  const state: ProjectAgentState = {
    storyBible: { logline: '', characters: [], plotBeats: '', script: '', productionGuidelines: '' },
    references: [{ id: 'c1', name: 'Grak', type: 'character', description: 'Troll' } as any],
    shotPrompts: [],
    projectPath: null, projectName: 'Test', activePhase: 'concept', activeWorkspace: 'PROJECT',
  };
  const runs: string[] = [];
  let open = true;
  let writesAfterSwitch = 0;
  const executor = createProjectAgentExecutor({
    getState: () => state,
    setStoryBible: () => undefined, setShotPrompts: () => undefined,
    setReferences: () => { if (!open) writesAfterSwitch += 1; },
    openPhase: async () => undefined,
    automation: async () => ({
      runCreatureStep: async ({ step }: { step: string }) => { runs.push(step); open = false; return { faceUrl: 'paid' }; },
    }) as any,
    settle: async () => undefined,
    projectSession: () => () => open,
    saveProject: async () => ({ folderPath: '/tmp/x', savedAt: 'now', name: 'Test' }),
    saveProjectAs: async () => ({ folderPath: '/tmp/y', savedAt: 'now', name: 'Test' }),
    newProject: async () => undefined, openProject: async () => undefined,
    loadImage: async () => ({ base64: '', mimeType: 'image/jpeg' }),
  });
  await assert.rejects(executor.project_creature_workshop({ referenceId: 'c1', steps: ['face', 'combine'], wait: true }), /Another project was opened/);
  assert.deepEqual(runs, ['face']);
  assert.equal(writesAfterSwitch, 0);
});

test('project_creature_workshop refuses a busy creature untouched, and keeps edits made while a step ran (#38)', async () => {
  let references = [{ id: 'c1', name: 'Grak', type: 'character', description: 'Troll', creature: { concept: 'a troll', bodyCovering: 'moss' } } as any];
  let busy = true;
  const executor = createProjectAgentExecutor({
    getState: () => ({
      storyBible: { logline: '', characters: [], plotBeats: '', script: '', productionGuidelines: '' },
      references, shotPrompts: [], projectPath: null, projectName: 'Test', activePhase: 'concept', activeWorkspace: 'PROJECT',
    }) as ProjectAgentState,
    setStoryBible: () => undefined, setShotPrompts: () => undefined,
    setReferences: (update: any) => { references = typeof update === 'function' ? update(references) : update; },
    openPhase: async () => undefined,
    automation: async () => ({
      isCreatureBusy: () => busy,
      runCreatureStep: async () => {
        references = references.map((ref) => ({ ...ref, creature: { ...ref.creature, bodyCovering: 'edited meanwhile' } }));
        return { faceUrl: 'face' };
      },
    }) as any,
    settle: async () => undefined,
    saveProject: async () => ({ folderPath: '/tmp/x', savedAt: 'now', name: 'Test' }),
    saveProjectAs: async () => ({ folderPath: '/tmp/y', savedAt: 'now', name: 'Test' }),
    newProject: async () => undefined, openProject: async () => undefined,
    loadImage: async () => ({ base64: '', mimeType: 'image/jpeg' }),
  });
  await assert.rejects(executor.project_creature_workshop({ referenceId: 'c1', concept: 'an ogre', steps: ['face'], wait: true }), /already being generated/);
  assert.equal(references[0].creature.concept, 'a troll');
  busy = false;
  await executor.project_creature_workshop({ referenceId: 'c1', concept: 'an ogre', steps: ['face'], wait: true });
  assert.deepEqual(references[0].creature, { concept: 'an ogre', bodyCovering: 'edited meanwhile', faceUrl: 'face' });
});
