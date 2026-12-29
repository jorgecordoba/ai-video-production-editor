/**
 * The tests every backend passes (#110), whatever it is made of. What goes in and what comes
 * out is checked against docs/openapi/studio-backend.yaml too, so the contract, the client and the backends stay together.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import yaml from 'js-yaml';
import { taskJournalKeys } from '../utils/runwayTaskJournal.ts';
import type { StudioBackendClient } from './client.ts';

type Schema = Record<string, any>;
type Operation = { operationId: string; requestBody?: { required?: boolean; content: Record<string, { schema?: Schema }> }; responses: Record<string, { $ref?: string; content?: Record<string, { schema?: Schema }> }>; 'x-planned'?: string; 'x-http-only'?: boolean };

export const contract = yaml.load(readFileSync(new URL('../../docs/openapi/studio-backend.yaml', import.meta.url), 'utf8')) as { paths: Record<string, Record<string, Operation>>; 'x-events': Record<string, Schema>; components: Record<string, Schema> };
export const operations = new Map(Object.values(contract.paths).flatMap((methods) => Object.values(methods)).filter((entry) => entry?.operationId).map((entry) => [entry.operationId, entry]));

/** Of the client; those with `x-planned` come later, and `x-http-only` ones are of the local server. */
export const events = Object.entries(contract['x-events']).filter(([, schema]) => !schema['x-planned'] && !schema['x-http-only']).map(([name]) => name);

const ajv = new Ajv2020({ strict: false, validateFormats: false, allErrors: true });
/** A field that the contract does not name is an error here: the page could depend on it, and another backend would not know. */
const strictly = (value: any): any => {
  if (Array.isArray(value)) return value.map(strictly);
  if (!value || typeof value !== 'object') return value;
  const made = Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, strictly(entry)]));
  return made.properties && made.type && made.additionalProperties === undefined ? { ...made, additionalProperties: false } : made;
};
ajv.addSchema({ $id: 'studio', ...strictly(contract) } as Schema);
const checks = new Map<Schema, ReturnType<typeof ajv.compile>>();
/** The references of the file start at its root. */
const rooted = (value: any): any => (Array.isArray(value) ? value.map(rooted) : value && typeof value === 'object'
  ? Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, name === '$ref' ? `studio${entry}` : rooted(entry)])) : value);
export const usable = (schema: Schema) => {
  if (!checks.has(schema)) checks.set(schema, ajv.compile(rooted(strictly(schema))));
  return checks.get(schema)!;
};
const assertMatches = (schema: Schema, value: unknown, what: string) => {
  const check = usable(schema);
  assert.ok(check(value), `${what} is not what the contract says: ${ajv.errorsText(check.errors)}`);
};

const isBytes = (value: unknown) => value instanceof Uint8Array || value instanceof ArrayBuffer || value instanceof Blob;
const jsonOf = (value: any): any => (Array.isArray(value) ? value.map(jsonOf) : value && typeof value === 'object'
  ? Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined && !isBytes(entry)).map(([name, entry]) => [name, jsonOf(entry)])) : value);

/** Refused by the backend itself: an answer that is not what the contract says is no refusal. */
const refused = (call: Promise<unknown>, what?: string) => assert.rejects(call, (reason) => reason instanceof Error && !(reason instanceof assert.AssertionError), what);

/** The same client, with every call and answer checked. */
const checked = (client: StudioBackendClient): Required<StudioBackendClient> => new Proxy({} as Required<StudioBackendClient>, {
  get: (_target, group: string) => new Proxy({}, {
    get: (_group, method: string) => {
      const id = `${group}.${method}`;
      const call = (client as any)[group][method];
      if (typeof call !== 'function') return call;
      if (/^on[A-Z]/.test(method)) return (listener: (value: unknown) => void) => call((value: unknown) => { assertMatches(contract['x-events'][id], value, id); listener(value); });
      return async (payload?: unknown) => {
        const { requestBody, responses } = operations.get(id)!;
        const input = requestBody?.content['application/json']?.schema;
        if (input && (payload !== undefined || requestBody!.required)) assertMatches(input, jsonOf(payload), `The request of ${id}`);
        // Bytes travel as parts of their own: every one the contract asks for is there.
        const parts = requestBody?.content['multipart/form-data']?.schema;
        if (parts && !input) {
          const { data, ...request } = payload as { data?: unknown };
          assertMatches(parts.properties.request, request, `The request of ${id}`);
          assert.ok(isBytes(data), `The request of ${id} has its bytes`);
        }
        for (const asset of (parts && (payload as { assets?: Array<{ data?: unknown }> }).assets) || []) assert.ok(typeof asset.data === 'string' || isBytes(asset.data), `${id}: a file without its content`);
        const answer = await call(payload);
        const output = responses['200']?.content?.['application/json']?.schema;
        if (output) assertMatches(output, jsonOf(answer), `The answer of ${id}`);
        else if (responses['200']) assert.ok(isBytes(answer) || (answer === null && responses['204']), `${id} answers bytes`);
        return answer;
      };
    },
  }),
});

export type BackendUnderTest = {
  client: StudioBackendClient;
  /** What the user picks in the next dialog. */
  pick: (path: string) => void;
  /** Sends an event the way the backend does. */
  emit: (event: string, value: unknown) => void;
  close: () => void | Promise<void>;
};

/** Black, 16 × 16. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAAAAAA6mKC9AAAADUlEQVR42mNgGAXIAAABEAABf80DtQAAAABJRU5ErkJggg==', 'base64');

/** `start` gets the folder where the tests work: a backend with a list of approved folders adds it. */
export const testBackendContract = (name: string, start: (approvedFolder: string) => Promise<BackendUnderTest> | BackendUnderTest) => describe(name, () => {
  let backend: BackendUnderTest;
  let client: Required<StudioBackendClient>;
  let root = '';
  const contractTest = (title: string, run: () => Promise<void>) => test(title, run);
  const makeProject = async (project: Record<string, unknown> = {}) => {
    const folderPath = join(mkdtempSync(join(root, 'p-')), 'My film ñ');
    await client.project.initFolder({ folderPath });
    await client.project.saveProject({
      folderPath,
      project: { version: 3, name: 'Film', ...project },
      assets: [{ relativePath: 'media/images/a.png', data: new Uint8Array(PNG) }, { relativePath: 'scripts/script.txt', data: 'INT. HOUSE — ñ', encoding: 'utf8' }],
    });
    return folderPath;
  };

  before(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'studio-contract-')));
    backend = await start(root);
    client = checked(backend.client);
  });
  after(async () => {
    await backend?.close();
    rmSync(root, { recursive: true, force: true });
  });

  contractTest('has every operation and event of the contract', async () => {
    const ids = [...[...operations.values()].filter((entry) => !entry['x-planned'] && !entry['x-http-only']).map((entry) => entry.operationId), ...events];
    const missing = ids.filter((id) => { const [group, method] = id.split('.'); return typeof (backend.client as any)[group]?.[method] !== 'function'; });
    assert.deepEqual(missing, []);
  });

  contractTest('a project is made, saved and read back as it was', async () => {
    const folderPath = join(root, 'new one');
    assert.deepEqual(await client.project.probeFolder({ folderPath }), { exists: false, folderExists: false, empty: true });
    const saved = await makeProject({ fieldOfAnotherVersion: { kept: [1, null, 'ñ'] } });
    assert.equal((await client.project.probeFolder({ folderPath: saved })).exists, true);
    const { project } = await client.project.loadProject({ folderPath: saved, ask: true });
    assert.deepEqual(project.fieldOfAnotherVersion, { kept: [1, null, 'ñ'] });
    assert.equal(project.name, 'Film');
    assert.equal((await client.project.statProject({ folderPath: saved })).size, readFileSync(join(saved, 'project.json')).length);
    assert.deepEqual(await client.project.statProject({ folderPath }), { exists: false });
  });

  contractTest('files of a project keep every byte', async () => {
    const folderPath = await makeProject();
    const read = (relativePath: string) => client.project.readProjectFile({ folderPath, relativePath });
    assert.deepEqual(Buffer.from((await read('media/images/a.png'))!), PNG);
    assert.equal(Buffer.from((await read('scripts/script.txt'))!).toString('utf8'), 'INT. HOUSE — ñ');
    const bytes = Buffer.from(Array.from({ length: 256 }, (_, index) => index));
    await client.project.writeProjectFile({ folderPath, relativePath: 'media/videos/ñ 1.bin', data: bytes.toString('base64'), encoding: 'base64' });
    assert.deepEqual(readFileSync(join(folderPath, 'media/videos/ñ 1.bin')), bytes);
    assert.equal((await client.project.statProjectPath({ folderPath, relativePath: 'media/videos/ñ 1.bin' })).size, 256);
    assert.deepEqual(await client.project.fingerprintFile({ folderPath, relativePath: 'media/videos/ñ 1.bin' }).then((found) => [found!.size, found!.md5]), [256, createHash('md5').update(bytes).digest('hex')]);
    assert.deepEqual(Buffer.from(await client.project.readFile({ filePath: join(folderPath, 'media/images/a.png') })), PNG);
    for (let time = 0; time < 2; time++) assert.equal((await client.project.deleteProjectFile({ folderPath, relativePath: 'media/videos/ñ 1.bin' })).ok, true);
    assert.deepEqual(await client.project.statProjectPath({ folderPath, relativePath: 'media/videos/ñ 1.bin' }), { exists: false });
    assert.equal(await client.project.fingerprintFile({ folderPath, relativePath: 'media/videos/ñ 1.bin' }), null);
    assert.equal(await read('media/videos/ñ 1.bin'), null);
  });

  contractTest('new files can go before the project that names them, and only the project counts as a save (#158)', async () => {
    const folderPath = await makeProject();
    const before = readFileSync(join(folderPath, 'project.json'), 'utf8');
    assert.deepEqual(await client.project.saveFiles({ folderPath, assets: [{ relativePath: 'media/videos/large.bin', data: new Blob([new Uint8Array(PNG)]) }] }), { ok: true });
    assert.deepEqual(readFileSync(join(folderPath, 'media/videos/large.bin')), PNG);
    assert.equal(readFileSync(join(folderPath, 'project.json'), 'utf8'), before);
    for (const relativePath of ['../out.bin', 'project.json']) await refused(client.project.saveFiles({ folderPath, assets: [{ relativePath, data: new Uint8Array(PNG) }] }), relativePath);
    assert.equal((await client.project.saveProject({ folderPath, project: { version: 3, name: 'Film' }, assets: [] })).ok, true);
  });

  contractTest('nothing is read or written outside the folder of the project', async () => {
    const folderPath = await makeProject();
    const outside = join(folderPath, '../secret.txt');
    writeFileSync(outside, 'secret');
    for (const relativePath of ['../secret.txt', 'media/../../secret.txt', outside, 'media\\..\\..\\secret.txt']) {
      await refused(client.project.readProjectFile({ folderPath, relativePath }), relativePath);
      await refused(client.project.deleteProjectFile({ folderPath, relativePath }), relativePath);
      await refused(client.project.writeProjectFile({ folderPath, relativePath, data: 'x' }), relativePath);
      await refused(client.project.saveProject({ folderPath, project: { version: 3 }, assets: [{ relativePath, data: 'x', encoding: 'utf8' }] }), relativePath);
    }
    assert.equal(readFileSync(outside, 'utf8'), 'secret');
  });

  contractTest('what fails says why, in words for the user', async () => {
    const error = await client.project.loadProject({ folderPath: join(root, 'nothing here') }).then(() => null, (reason: Error) => reason);
    assert.ok(error instanceof Error);
    assert.match(error.message, /^Failed to load project JSON/);
    const folderPath = await makeProject();
    await assert.rejects(client.project.writeProjectFile({ folderPath, relativePath: '../x.txt', data: 'x' }), (reason: Error) => !/remote method|HTTP|status/i.test(reason.message));
  });

  contractTest('a cloud pull is put in place at once, and what it replaces is kept', async () => {
    const folderPath = await makeProject();
    const data = new Uint8Array([1, 2, 3]);
    await client.project.stagePull({ folderPath, relativePath: 'media/images/a.png', data });
    assert.deepEqual(readFileSync(join(folderPath, 'media/images/a.png')), PNG, 'not yet');
    assert.deepEqual(await client.project.applyPull({ folderPath, relativePaths: ['media/images/a.png'], stamp: 's1' }), []);
    assert.deepEqual([...readFileSync(join(folderPath, 'media/images/a.png'))], [1, 2, 3]);
    assert.deepEqual(readFileSync(join(folderPath, 'conflicts/assets_s1/media/images/a.png')), PNG);
    await client.project.stagePull({ folderPath, relativePath: 'media/images/b.png', data });
    assert.ok(await client.project.clearPull({ folderPath }) > 0, 'the free space of the disk');
    assert.deepEqual(await client.project.applyPull({ folderPath, relativePaths: ['media/images/b.png'], stamp: 's2' }).then((left) => left.length, () => 1), 1, 'nothing was left to put in place');
  });

  contractTest('media are measured, and a missing one is no error', async () => {
    const folderPath = await makeProject();
    const facts = await client.project.mediaFacts({ folderPath, path: 'media/images/a.png', url: '', kind: 'image' });
    assert.deepEqual([facts.exists, facts.width, facts.height], [true, 16, 16]);
    assert.equal((await client.project.mediaFacts({ folderPath, path: 'media/images/none.png', url: '', kind: 'image' })).exists, false);
    assert.deepEqual(await client.project.mockMedia({ folderPath, media: [{ path: 'media/images/a.png', url: '' }, { path: 'media/none.png', url: '' }] }), [false, false]);
  });

  contractTest('the timeline becomes an MP4, with its progress; without clips it says so', async () => {
    const folderPath = await makeProject();
    const settings = { filename: 'cut', width: 64, height: 36, fps: 24, quality: 'draft' };
    const timelineTracks = [{ id: 'v1', name: 'V1', type: 'video' as const, isMuted: false, isLocked: false }];
    const seen: Array<{ jobId: string; percent: number }> = [];
    const stop = client.project.onExportProgress((progress) => { seen.push(progress); });
    const failed = await client.project.exportFilm({ folderPath, project: { mediaItems: [], timelineClips: [], timelineTracks }, settings, jobId: 'empty' });
    assert.equal(failed.ok, false);
    assert.ok(failed.error);
    const mediaItems = [{ id: 'm', name: 'a', type: 'image', url: pathToFileURL(join(folderPath, 'media/images/a.png')).href, duration: 1 }] as any;
    const timelineClips = [{ id: 'c', mediaId: 'm', trackId: 'v1', start: 0, end: 1, duration: 1, speed: 1, sourceIn: 0, sourceOut: 1, effect: null }] as any;
    const made = await client.project.exportFilm({ folderPath, project: { mediaItems, timelineClips, timelineTracks }, settings, jobId: 'one' });
    assert.equal(made.error, undefined);
    assert.ok(existsSync(made.outputPath!));
    assert.equal(made.frames, 24);
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    assert.ok(seen.some(({ jobId }) => jobId === 'one'), 'progress was sent');
    stop();
    assert.equal((await client.project.cancelExport({ jobId: 'one' })).ok, false, 'it had ended');
    assert.deepEqual(readdirSync(join(folderPath, 'exports')), ['cut.mp4']);
  });

  contractTest('paid work is written down: a second one with its id is not new, and its task waits for the list of the project (#118)', async () => {
    const folderPath = await makeProject();
    const jobId = 'contract-job-1';
    const work = { jobId, provider: 'fal', label: 'fal · Kling', kind: 'video', folderPath };
    assert.equal((await client.paidJobs.begin(work)).isNew, true);
    assert.deepEqual(await client.paidJobs.open({ folderPath }), [], 'it is being sent');
    assert.equal((await client.paidJobs.begin(work)).isNew, false);
    const task = { taskId: 't-1', provider: 'fal' as const, kind: 'video' as const, label: 'fal · Kling', startedAt: '2026-12-28T10:00:00Z', duration: 5 };
    await client.paidJobs.accepted({ jobId, task });
    assert.deepEqual((await client.paidJobs.open({ folderPath })).map((job) => job.task), [task]);
    await client.project.writeProjectFile({ folderPath, relativePath: 'pending-tasks.json', data: JSON.stringify({ version: 1, shots: [], video: [task] }), encoding: 'utf8' });
    assert.equal((await client.paidJobs.open({ folderPath })).length, 1, 'whatever the list of the project says');
    await client.paidJobs.taskEnded({ taskId: 't-1' });
    assert.deepEqual(await client.paidJobs.open({ folderPath }), [], 'only its end closes it');
    await client.paidJobs.begin({ ...work, jobId: 'contract-job-4' });
    assert.equal((await client.paidJobs.accepted({ jobId: 'contract-job-4', task: { ...task, taskId: 't-4' }, isCollectable: false })).state, 'sending');
    await client.paidJobs.taskEnded({ taskId: 't-4' });
    await client.paidJobs.begin({ ...work, jobId: 'contract-job-2' });
    assert.equal((await client.paidJobs.settle({ jobId: 'contract-job-2', state: 'failed' })).state, 'failed');
    await client.paidJobs.begin({ ...work, jobId: 'contract-job-5' });
    await client.paidJobs.settle({ jobId: 'contract-job-5', state: 'unknown' });
    for (const time of ['first', 'second']) assert.deepEqual((await client.paidJobs.open({ folderPath })).map((job) => [job.jobId, job.state]), [['contract-job-5', 'unknown']], `asking does not clear it, the ${time} time`);
    await client.paidJobs.checked({ jobIds: ['contract-job-2', 'contract-job-5'] });
    assert.deepEqual(await client.paidJobs.open({ folderPath }), []);
    await assert.rejects(client.paidJobs.begin({ ...work, jobId: 'contract-job-3', folderPath: undefined, label: 'x' }).then(() => client.paidJobs.settle({ jobId: 'not-recorded', state: 'done' })), /not recorded/);
  });

  contractTest('the list of paid tasks keeps what another window wrote, and loses only what this one has seen (#127)', async () => {
    const folderPath = await makeProject();
    const task = (taskId: string) => ({ taskId, provider: 'fal' as const, kind: 'video' as const, label: 'fal · Kling', startedAt: '2026-12-28T10:00:00Z', duration: 5 });
    const list = (...ids: string[]) => ({ version: 1 as const, shots: [], video: ids.map(task) });
    const written = async () => (((await client.project.loadProject({ folderPath })).taskJournals as any)['pending-tasks.json'].video as Array<{ taskId: string }>).map(({ taskId }) => taskId).sort();
    await client.project.addTasks({ folderPath, journal: list('new'), base: list('known') });
    assert.deepEqual(await written(), ['known', 'new']);
    await Promise.all(['a', 'b', 'c', 'd'].map((id) => client.project.addTasks({ folderPath, journal: list(id), base: list() })));
    assert.deepEqual(await written(), ['a', 'b', 'c', 'd', 'known', 'new'], 'at the same instant');
    await client.project.writeTasks({ folderPath, journal: list('mine', 'c'), known: taskJournalKeys(list('known', 'new', 'a', 'b', 'c')), taken: taskJournalKeys(list('known', 'new', 'a', 'b')) });
    assert.deepEqual(await written(), ['c', 'd', 'mine']);
    // A window that still has 'a', which was taken off, does not bring it back.
    await client.project.writeTasks({ folderPath, journal: list('a', 'c', 'later'), known: taskJournalKeys(list('a', 'c')), taken: [] });
    assert.deepEqual(await written(), ['c', 'd', 'later', 'mine']);
    assert.deepEqual(readdirSync(folderPath).filter((name) => name.endsWith('.tmp')), []);
  });

  contractTest('the timeline goes to deliver/ for DaVinci Resolve, with the list of its files and no copy of them (#117)', async () => {
    const folderPath = await makeProject();
    const timelineTracks = [{ id: 'v1', name: 'V1', type: 'video' as const, isMuted: false, isLocked: false }];
    const url = pathToFileURL(join(folderPath, 'media/images/a.png')).href;
    const mediaItems = [{ id: 'm', name: 'a', type: 'image', url, duration: 1 }] as any;
    const timelineClips = [0, 1].map((at) => ({ id: `c${at}`, mediaId: 'm', trackId: 'v1', start: at, end: at + 1, duration: 1, speed: 1, effect: null })) as any;
    const settings = { filename: '../My: film', width: 64, height: 36, fps: 24 };
    const media = () => readdirSync(join(folderPath, 'media'), { recursive: true }).length;
    const before = media();
    const project = { mediaItems, timelineClips, timelineTracks, markers: [] };
    const made = await client.handoff!.write({ folderPath, project, formats: ['fcpxml', 'otio'], settings });
    assert.deepEqual(made.files, ['deliver/My film.fcpxml', 'deliver/My film.otio', 'deliver/My film.fcpxml.paths.json', 'deliver/My film.otio.paths.json']);
    assert.equal(made.notes.length, 2);
    assert.deepEqual(readdirSync(join(folderPath, 'deliver')).sort(), made.files.map((file) => file.slice('deliver/'.length)).sort(), 'and nothing half made');
    assert.equal(media(), before);
    const text = (file: string) => readFileSync(join(folderPath, file), 'utf8');
    for (const file of made.files.slice(0, 2)) assert.ok(text(file).includes(url), file);
    assert.deepEqual(JSON.parse(text(made.files[2])), { version: 1, sequence: 'My film', framesPerSecond: 24, projectFolder: folderPath, files: [{ name: 'a', kind: 'image', inProject: 'media/images/a.png', path: join(folderPath, 'media/images/a.png'), address: url, clips: 2 }] });
    // As the computer with Resolve sees them, over the files of before.
    await client.handoff!.write({ folderPath, project, formats: ['otio'], settings, hostFolder: 'D:\\Films\\My film' });
    const [there] = JSON.parse(text(made.files[3])).files;
    assert.equal(JSON.parse(text(made.files[2])).projectFolder, folderPath, 'the FCPXML of before keeps its own list');
    assert.deepEqual([there.path, there.address], ['D:\\Films\\My film\\media\\images\\a.png', 'file:///D:/Films/My%20film/media/images/a.png']);
    assert.ok(text('deliver/My film.otio').includes(there.address) && text('deliver/My film.fcpxml').includes(url));
    const refused = async (more: object, why: RegExp) => assert.rejects(client.handoff!.write({ folderPath, project, formats: ['otio'], settings, ...more }), why);
    for (const formats of [[], ['otio', 'edl'], ['otio', 'otio']]) await refused({ formats }, /formats/);
    // In the order asked for, with the text when it is wanted.
    const other = await client.handoff!.write({ folderPath, project, formats: ['otio', 'fcpxml'], settings, includeText: true });
    assert.deepEqual(other.files.slice(0, 2), ['deliver/My film.otio', 'deliver/My film.fcpxml']);
    assert.deepEqual(other.texts, other.files.slice(0, 2).map(text));
    // Nothing is replaced when one of them cannot be written.
    mkdirSync(join(folderPath, 'deliver/Next.otio.paths.json'), { recursive: true });
    await refused({ settings: { ...settings, filename: 'Next' } }, /folder named/);
    assert.ok(!existsSync(join(folderPath, 'deliver/Next.otio')));
    await refused({ project: { ...project, timelineClips: [] } }, /empty/);
    await refused({ hostFolder: 'films' }, /full path/);
    await refused({ project: { ...project, mediaItems: [{ ...mediaItems[0], url: `${url}.gone` }] } }, /a/);
  });

  contractTest('a listener hears only what is sent while it listens', async () => {
    const heard: string[] = [];
    const stop = client.localAi.onStreamEvent((event) => { heard.push(event.id); });
    const settle = () => new Promise((resolve) => { setTimeout(resolve, 50); });
    backend.emit('localAi.onStreamEvent', { id: 'a', data: { text: 'x' } });
    await settle();
    stop();
    backend.emit('localAi.onStreamEvent', { id: 'b', done: true });
    await settle();
    assert.deepEqual(heard, ['a']);
  });

  contractTest('what an agent does is told with all that the page shows', async () => {
    const heard: unknown[] = [];
    const stop = client.localAgents.onEvent((event) => { heard.push(event); });
    const agent = 'codex' as const;
    const sent = [
      { type: 'update', agent, sessionId: 's', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hi' } } },
      { type: 'permission', agent, requestId: 'r', toolCall: { toolCallId: 't', title: 'Edit a file' }, options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }] },
      { type: 'turn', agent, phase: 'end', stopReason: 'end_turn' }, { type: 'session', agent, sessionId: 's' }, { type: 'exit', agent, code: null }, { type: 'log', agent, text: 'x' },
    ];
    for (const event of sent) backend.emit('localAgents.onEvent', event);
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    stop();
    assert.deepEqual(heard, sent);
    assert.ok(!usable(contract['x-events']['localAgents.onEvent'])({ type: 'permission', agent, requestId: 'r', toolCall: {} }), 'the page lists its options');
  });

  contractTest('folders and files are what the user picks', async () => {
    const folder = join(root, 'picked');
    mkdirSync(folder, { recursive: true });
    backend.pick(folder);
    assert.equal(await client.project.selectFolder({ isOutput: true }), folder);
    assert.equal((await client.project.writeProjectFile({ folderPath: folder, relativePath: 'result.txt', data: 'ok', isOutput: true })).ok, true);
    assert.deepEqual(await client.project.outputFolders(), [folder]);
    assert.deepEqual(await client.project.outputFolders({ forget: folder }), []);
    assert.equal(await client.project.selectFolder(), null, 'cancelled');
    assert.equal(await client.project.selectFile(), null, 'cancelled');
    assert.deepEqual(await client.localModels.pickFolder(), { canceled: true });
  });

  contractTest('the rest of the services answer when there is nothing to do', async () => {
    assert.deepEqual([client.providerMode.mode, client.providerMode.live], ['live', []]);
    assert.equal((await client.providerMode.get()).mode, 'live');
    assert.deepEqual(await client.providerMode.choose('mock').then(({ mode, chosen }) => [mode, chosen]), ['live', 'mock'], 'for the next start');
    await client.providerMode.choose('live');
    assert.ok((await client.voice.sampleCacheDir()).ok);
    assert.equal((await client.comfyui.status()).running, false);
    assert.equal((await client.comfyui.stop()).ok, true);
    assert.deepEqual(await client.comfyui.getLogs(), { lines: [] });
    assert.equal((await client.comfyui.clearLogs()).ok, true);
    const models = join(root, 'models');
    mkdirSync(models);
    writeFileSync(join(models, 'a.gguf'), 'abc');
    assert.deepEqual(await client.localModels.check({ root: models, files: ['a.gguf', 'b.gguf'] }).then((found) => [found['a.gguf'], found['b.gguf'].exists]), [{ exists: true, size: 3 }, false]);
    await client.localModels.cancel({ id: 'none' });
    await client.localAi.cancelStream({ id: 'none' });
    await client.localAgents.cancel({ agent: 'codex' });
    await client.localAgents.stop({ agent: 'codex' });
    assert.equal((await client.localAgents.cancelWrite({ requestId: 'none' })).ok, false);
    assert.equal((await client.localAgents.answerPermission({ agent: 'codex', requestId: 'none', optionId: 'yes' })).ok, false);
    assert.equal((await client.studioTools.register([{ name: 'a', description: 'b', inputSchema: { type: 'object' } }])).count, 1);
    assert.equal((await client.studioTools.workHere()).ok, true);
    assert.deepEqual(await client.studioTools.allowFiles({}), []);
    assert.equal(await client.studioTools.reply({ callId: 'none', error: 'late' }), undefined, 'an answer nobody waits for is no error');
    assert.equal((await client.studioConnect.status()).server.toolCount, 1);
    assert.deepEqual(await client.studioConnect.activity(), []);
  });
});
