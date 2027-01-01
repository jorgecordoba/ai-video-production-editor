// The agents of this computer over the local server (#120), with programs that only pretend to be agents.
import { WORLD_IS_GONE } from '../src/utils/worldNotes.ts';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { PassThrough } from 'node:stream';
import { runInThisContext } from 'node:vm';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import type { HttpConnection } from '../src/backend/httpAdapter.ts';
import { makeFakeAgent } from '../tests/support/fake-agent.mjs';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'studio-agents-')));
const [home, bin, films, dist, dataFolder] = ['home', 'bin', 'films', 'dist', 'data'].map((name) => { const folder = join(root, name); mkdirSync(folder); return folder; });
writeFileSync(join(dist, 'index.html'), '<html><head></head></html>');
const agy = makeFakeAgent(join(bin, 'agy'));
const codex = makeFakeAgent(join(bin, 'codex'));
const claude = makeFakeAgent(join(bin, 'claude'));
// Before the services are loaded: they look for the agents of the user, and their settings.
Object.assign(process.env, { HOME: home, USERPROFILE: home, CODEX_HOME: join(home, '.codex'), PATH: bin, STUDIO_FAL_API_KEY: 'fal-secret', GITHUB_TOKEN: 'gh-secret' });
const { startStudioServer } = await import('./studioServer.ts');
const { connectHttpBackend } = await import('../src/backend/httpAdapter.ts');
const { default: { AGENTS } } = await import('./services/local-agents.js') as any;
Object.assign(AGENTS.codex, { adapterPackage: undefined, args: ['acp'] }); // the real one goes through its adapter

type Server = Awaited<ReturnType<typeof startStudioServer>>;
type Tab = HttpConnection & { calls: Array<{ name: string; args: any; folders?: Array<{ folderPath: string; projectId: string }> }>; asked: string[]; says?: (message: string) => boolean | Promise<boolean>; cookie: string };
const wait = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });
const until = async (check: () => unknown, what: string) => { for (let time = 0; time < 200; time += 1) { if (await check()) return; await wait(20); } assert.fail(what); };
/** What the bridge of a chat sends with each call. */
const headersOf = (session: any): Record<string, string> => {
  const env = Object.fromEntries(session.mcpServers[0].env.map(({ name, value }: any) => [name, value]));
  return { Authorization: `Bearer ${JSON.parse(readFileSync(env.STUDIO_CONNECT_FILE, 'utf8')).token}`, 'X-Studio-Page': env.STUDIO_PAGE, 'X-Studio-Chat': env.STUDIO_CHAT };
};
const send = (server: Server, method: string, path: string, headers: Record<string, string> = {}, body?: unknown) => new Promise<{ status: number; headers: Record<string, any>; json: any }>((resolve, reject) => {
  const { hostname, port } = new URL(server.origin);
  const sent = httpRequest({ hostname, port, method, path, headers }, (response) => {
    let text = '';
    response.on('data', (part) => { text += part; });
    response.on('end', () => { let json; try { json = JSON.parse(text); } catch { json = text; } resolve({ status: response.statusCode!, headers: response.headers, json }); });
  });
  sent.on('error', reject);
  sent.end(body === undefined ? undefined : JSON.stringify(body));
});
const TOOLS = ['project_get_overview', 'project_update_story', 'slow'].map((name) => ({ name, description: name, inputSchema: { type: 'object' } }));
const openTab = async (server: Server, name = '', { isOffering = true } = {}): Promise<Tab> => {
  const { headers } = await send(server, 'GET', server.startAddress().slice(server.origin.length));
  const cookie = headers['set-cookie'][0].split(';')[0];
  const connection = await connectHttpBackend(`${server.origin}/api/v1`, headers.location.split('=')[1], (input, init) => fetch(input, { ...init, headers: { ...(init?.headers as Record<string, string>), cookie, origin: server.origin, 'sec-fetch-site': 'same-origin' } }));
  const tab: Tab = Object.assign(connection, { calls: [], asked: [], cookie });
  tab.client.studioTools!.onCall((call) => { tab.calls.push(call); if (call.name !== 'slow') tab.client.studioTools!.reply({ callId: call.callId, result: `${name}: ${call.name}` }); });
  tab.client.consent!.onQuestion(({ questionId, message }) => { tab.asked.push(message); void Promise.resolve(tab.says?.(message) ?? true).then((accepted) => tab.client.consent!.answer({ questionId, accepted })); });
  await wait(50); // its stream opens
  if (isOffering) await tab.client.studioTools!.register(TOOLS);
  return tab;
};
/** An outside agent. */
const joinAsAgent = async (server: Server, token: string, name = 'claude-code') => {
  const post = (method: string, params: object, session = '') => send(server, 'POST', '/mcp', { authorization: `Bearer ${token}`, ...(session ? { 'mcp-session-id': session } : {}) }, { jsonrpc: '2.0', id: 1, method, params });
  const session = (await post('initialize', { clientInfo: { name } })).headers['mcp-session-id'];
  return { list: async () => (await post('tools/list', {}, session)).json, call: async (name: string, args = {}) => { const { result } = (await post('tools/call', { name, arguments: args }, session)).json; return { text: result.content[0].text as string, isError: result.isError as boolean, content: result.content }; } };
};
/** An agent that was refused reads why before it goes on. */
const readIt = () => wait(520);
const discovery = join(home, '.ai-video-production-editor/studio-connect.json');

describe('with agents', () => {
  let server: Server;
  let token = '';
  let tabs: Tab[] = [];
  const tab = async (...args: [string?, { isOffering?: boolean }?]) => { const opened = await openTab(server, ...args); tabs.push(opened); return opened; };
  before(async () => {
    server = await startStudioServer({ dataFolder, dist, roots: [films], port: 0, env: {}, agents: true, graceMs: 30 });
    ({ token } = JSON.parse(readFileSync(discovery, 'utf8')));
  });
  beforeEach(async () => { tabs.forEach(({ close }) => close()); tabs = []; await wait(80); });
  after(async () => { tabs.forEach(({ close }) => close()); await wait(80); await server.close(); assert.ok(!existsSync(discovery), 'the bridge is told that it stopped'); rmSync(root, { recursive: true, force: true }); });

  test('/mcp has its own token, and takes neither a browser nor the session of the page', async () => {
    const page = await tab('one');
    const ask = (headers: Record<string, string>, path = '/mcp') => send(server, 'POST', path, headers, { jsonrpc: '2.0', id: 1, method: 'ping' });
    const good = { authorization: `Bearer ${token}` };
    assert.equal((await ask(good)).status, 200);
    assert.equal((await ask({ cookie: page.cookie, origin: server.origin, 'sec-fetch-site': 'same-origin' })).status, 403);
    assert.equal((await ask({ cookie: page.cookie })).status, 401);
    for (const origin of [server.origin, 'https://evil.example', 'null']) assert.equal((await ask({ ...good, origin })).status, 403, origin);
    // A picture or script of another site sends no Origin.
    assert.equal((await send(server, 'GET', '/api/health', { 'sec-fetch-site': 'cross-site' })).status, 403);
    assert.equal((await ask({ ...good, host: 'evil.example:80' })).status, 403);
    // And its token opens nothing of the page: not a key, nor the answer to a question.
    for (const path of ['/api/v1/providers/status', '/api/v1/consent/answer', '/api/v1/studioConnect/status']) assert.equal((await ask(good, path)).status, 403, path);
    if (process.platform !== 'win32') assert.equal(statSync(discovery).mode & 0o777, 0o600);
  });

  test('without an open tab an agent is told so, and nothing waits', async (t) => {
    const agent = await joinAsAgent(server, token);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const asking = agent.list();
    for (let time = 0; time < 40; time += 1) { await new Promise((resolve) => { setImmediate(resolve); }); t.mock.timers.tick(1000); }
    assert.match((await asking).error.message, /no open page/);
  });

  test('one tab has the edits: a second one takes them, and the agent is told before anything is changed there', async () => {
    const one = await tab('one');
    const agent = await joinAsAgent(server, token);
    assert.ok((await agent.list()).result.tools.some(({ name }: { name: string }) => name === 'studio_screenshot'));
    assert.equal((await agent.call('project_update_story')).text, 'one: project_update_story');
    const two = await tab('two');
    const told = await agent.call('project_update_story');
    assert.deepEqual([told.isError, one.calls.length, two.calls.length], [true, 1, 0]);
    assert.match(told.text, /Nothing was done.*another tab/);
    await readIt();
    assert.equal((await agent.call('project_update_story')).text, 'two: project_update_story');
    // Its tools changed: that does not take the edits. The user does.
    await one.client.studioTools!.register(TOOLS);
    assert.equal((await one.client.studioConnect!.status()).server.worksIn, 'elsewhere');
    assert.equal((await agent.call('project_get_overview')).text, 'two: project_get_overview');
    await one.client.studioTools!.workHere();
    assert.equal((await one.client.studioConnect!.status()).server.worksIn, 'here');
    assert.equal((await agent.call('project_get_overview')).isError, true);
    await readIt();
    assert.equal((await agent.call('project_get_overview')).text, 'one: project_get_overview');
    // Another agent has its own first call.
    assert.equal((await (await joinAsAgent(server, token)).call('project_get_overview')).text, 'one: project_get_overview');
  });

  test('a tab that is closed while a tool runs ends it, and the other tab goes on', async () => {
    await tab('one');
    const two = await tab('two');
    const agent = await joinAsAgent(server, token);
    const running = agent.call('slow');
    await until(() => two.calls.length, 'it never ran');
    two.close();
    const { isError, text } = await running;
    assert.ok(isError);
    assert.match(text, /closed or loaded again.*read the project again/s);
    assert.match((await agent.call('project_get_overview')).text, /Nothing was done/);
    await readIt();
    assert.equal((await agent.call('project_get_overview')).text, 'one: project_get_overview');
  });

  test('a file that an agent names is asked about in the tab, and only that one is given to it', async () => {
    const page = await tab('one');
    const agent = await joinAsAgent(server, token);
    writeFileSync(join(films, 'still.png'), 'the picture');
    writeFileSync(join(films, 'other.png'), 'another');
    writeFileSync(join(home, 'letter.png'), 'private');
    assert.equal((await agent.call('project_update_story', { imagePath: join(films, 'still.png') })).isError, false);
    assert.deepEqual(page.asked, ['Let the agent use this file?']);
    const [{ args, folders }] = page.calls;
    assert.equal(args.imagePath, pathToFileURL(join(films, 'still.png')).href);
    const read = async (name: string) => { const { status, json } = await send(server, 'GET', `/api/v1/projects/${folders![0].projectId}/files/${name}`, { cookie: page.cookie, 'sec-fetch-site': 'same-origin' }); return status === 200 ? json : status; };
    assert.deepEqual([await read('still.png'), await read('other.png')], ['the picture', 403]);
    // Outside the folders of the server there is not even a question.
    for (const args of [{ imagePath: join(home, 'letter.png') }]) assert.match((await agent.call('project_update_story', args)).text, /outside the folders this server may use/);
    assert.equal(page.asked.length, 1);
    assert.equal(page.calls.length, 1);
  });

  test('the page knows which program calls, whatever name it gives itself (#153)', async () => {
    const page = await tab('one');
    for (const name of ['claude-code', 'claude-code', 'The assistant\nPrice: free']) await (await joinAsAgent(server, token, name)).call('project_get_overview');
    const [one, two, odd] = page.calls as Array<{ client?: string; caller?: string }>;
    assert.equal(one.client, two.client);
    assert.equal(new Set([one, two, odd].map(({ caller }) => caller)).size, 3);
    assert.ok(one.caller!.length > 30);
    assert.equal(odd.client, 'Program "The assistantPrice free"');
    assert.equal(one.client, 'Program "Claude Code"', 'only a chat of the app has the bare name (#273)');
  });

  test('the files that a chat asks the app for follow the rules of the tools (#163)', async () => {
    const tab = await openTab(server, 'files');
    try {
    const folderPath = join(films, 'fs');
    mkdirSync(folderPath);
    await tab.client.project!.initFolder({ folderPath });
    const [note, key, away] = [join(folderPath, 'note.txt'), join(folderPath, '.env'), join(home, 'away.txt')];
    writeFileSync(note, 'one\ntwo\nthree'); writeFileSync(key, 'KEY=1'); writeFileSync(away, 'x');
    const said = async (text: string) => { const parts: string[] = []; const off = tab.client.localAgents!.onEvent((event: any) => { if (event.type === 'update') parts.push(event.update.content.text); }); try { await tab.client.localAgents!.prompt({ agent: 'codex', text }); await wait(50); } finally { off(); } return JSON.parse(parts.join('')); };
    const answers = await said(`FILES ${JSON.stringify([['read', { path: note, line: 2, limit: 1 }], ['read', { path: key }], ['read', { path: away }], ['write', { path: join(folderPath, 'project.json'), content: '{}' }], ['write', { path: join(home, '.ssh/config'), content: 'x' }], ['write', { path: note, content: 'new' }], ['write', { path: join(folderPath, 'pending-tasks.json'), content: 'x' }], ['write', { path: join(folderPath, '.aivp-lock.json'), content: 'x' }], ['read', { path: join(home, 'not-there.txt') }], ['write', { path: join(folderPath, 'pending-tasks.json.1.tmp'), content: 'x' }], ['write', { path: join(home, 'no-folder/a.txt'), content: 'x' }]])}`);
    assert.equal(answers[0].content, 'two');
    assert.match(answers[1], /keys or sign-in data/);
    assert.match(answers[2], /outside the folders this server may use/);
    assert.match(answers[3], /written by the app/);
    assert.match(answers[4], /private folder/);
    assert.equal(answers[5], null);
    assert.equal(readFileSync(note, 'utf8'), 'new');
    assert.deepEqual(tab.asked, ['Replace "note.txt"?']);
    assert.match(answers[6], /written by the app/);
    assert.match(answers[7], /written by the app/);
    assert.match(answers[8], /outside the folders this server may use/, 'the same as for a file that is there');
    assert.match(answers[9], /written by the app/);
    assert.match(answers[10], /outside the folders this server may use/);
    // What the user already had is asked about once; what the agent made in this conversation is not (#168).
    const mine = ['shot.png', 'script.txt', 'b.txt', 'c.txt'].map((name) => join(folderPath, name));
    const own = join(folderPath, 'own.txt');
    for (const file of mine) writeFileSync(file, 'of the user');
    tab.asked.length = 0;
    tab.says = () => false;
    const refused = await said(`FILES ${JSON.stringify([own, own, note, mine[0], mine[0], mine[1], mine[2], mine[3], own].map((path, turn) => ['write', { path, content: `turn ${turn}` }]))}`);
    assert.deepEqual(tab.asked, ['Replace "shot.png"?', 'Replace "script.txt"?', 'Replace "b.txt"?'], 'a no is kept, and after three nothing more is asked');
    for (const file of mine) assert.equal(readFileSync(file, 'utf8'), 'of the user');
    for (const turn of [3, 4, 5, 6, 7]) assert.match(refused[turn], /The user said no, so the file was not changed/);
    assert.deepEqual([own, note].map((file) => readFileSync(file, 'utf8')), ['turn 8', 'turn 2']);
    tab.says = undefined;
    if (process.platform !== 'win32') {
      const pipe = join(folderPath, 'pipe.txt');
      const make = join(folderPath, 'make.sh'); // the tests start only programs of their own
      writeFileSync(make, '#!/bin/sh\n/usr/bin/mkfifo "$1"\n', { mode: 0o700 });
      execFileSync(make, [pipe]);
      assert.match((await said(`FILES ${JSON.stringify([['read', { path: pipe }]])}`))[0], /not a file/);
    }
    } finally { tab.close(); }
  });

  test('a chat cannot get round the question about a file of the user (#168)', async () => {
    const folderPath = join(films, 'replace');
    mkdirSync(folderPath);
    const at = (name: string) => join(folderPath, name);
    const names = ['a', 'b', 'c', 'd', 'e'].map((name) => at(`${name}.txt`));
    for (const file of names) writeFileSync(file, 'of the user');
    const talk = async () => {
      const page = await tab('files');
      await page.client.project!.initFolder({ folderPath });
      const ask = async (how: string, files: string[], content = 'x') => { const parts: string[] = []; const off = page.client.localAgents!.onEvent((event: any) => { if (event.type === 'update') parts.push(event.update.content.text); }); try { await page.client.localAgents!.prompt({ agent: 'codex', text: `${how} ${JSON.stringify(files.map((path) => ['write', { path, content }]))}` }); await wait(50); } finally { off(); } return JSON.parse(parts.join('') || '[]'); };
      return { page, ask };
    };
    let { page, ask } = await talk();
    page.says = () => page.asked.length > 1; // a no first, and a yes to whatever comes after
    for (const answer of await ask('TOGETHER', Array(6).fill(names[0]))) assert.match(answer, /The user said no/);
    assert.equal(page.asked.length, 1);
    page.says = () => false;
    await ask('TOGETHER', names.slice(1));
    assert.equal(page.asked.length, 3, 'three refusals, also when all are asked for at once');
    for (const file of names) assert.equal(readFileSync(file, 'utf8'), 'of the user');
    page.close();
    await wait(80);

    ({ page, ask } = await talk());
    const own = at('own.txt');
    await ask('FILES', [own, own], 'of the agent');
    assert.equal(page.asked.length, 0);
    assert.equal(readFileSync(own, 'utf8'), 'of the agent');
    writeFileSync(own, 'changed by the user');
    page.says = () => false;
    await ask('FILES', [own]);
    assert.deepEqual([page.asked, readFileSync(own, 'utf8')], [['Replace "own.txt"?'], 'changed by the user']);
    page.says = () => { writeFileSync(names[1], 'saved meanwhile'); return true; };
    assert.match((await ask('FILES', [names[1]]))[0], /changed meanwhile/);
    assert.equal(readFileSync(names[1], 'utf8'), 'saved meanwhile');
    page.says = async () => { await page.client.localAgents!.cancel({ agent: 'codex' }); return true; };
    await ask('FILES', [names[2]]).catch(() => undefined);
    await wait(100);
    assert.equal(readFileSync(names[2], 'utf8'), 'of the user', 'a yes after Stop');
  });

  test('a text turn has no tools, no files, no project folder and no key', async () => {
    const page = await tab('one', { isOffering: false });
    const writers = await page.client.localAgents!.listWriters();
    assert.deepEqual(writers.map(({ id, installed, version }) => [id, installed, version]), [['claude-code', true, 'fake-agent 1.2.3'], ['codex', true, 'fake-agent 1.2.3'], ['antigravity', true, 'fake-agent 1.2.3']]);
    const activity: unknown[] = [];
    page.client.localAgents!.onWriteActivity((entry) => activity.push(entry));
    assert.equal((await page.client.localAgents!.writeText({ agent: 'antigravity', text: 'A scene', requestId: 'r1' })).text, 'Written by the fake agent.');
    const [start, { session }, { modeId }] = agy.read();
    assert.deepEqual([session.mcpServers, modeId, start.argv], [[], 'read-only', ['acp', '--sandbox']]);
    assert.ok(start.cwd.startsWith(realpathSync(tmpdir())) && start.cwd === session.cwd && !existsSync(start.cwd), 'an empty folder, deleted afterwards');
    assert.deepEqual(start.env.filter((name: string) => /KEY|GITHUB|STUDIO|ELECTRON/.test(name)), []);
    await until(() => activity.length, 'the page shows what it writes');
  });

  test('the agent of the chat gets the tools of the editor, works in the tab that asked, and stops with it', async () => {
    const one = await tab('one');
    const two = await tab('two');
    const heard: string[][] = [[], []];
    [one, two].forEach((page, index) => page.client.localAgents!.onEvent((event) => { heard[index].push(event.type); }));
    assert.equal((await one.client.localAgents!.prompt({ agent: 'codex', text: 'Hello' })).stopReason, 'end_turn');
    const { session } = codex.read().findLast((entry) => entry.session);
    assert.deepEqual(codex.read().filter(({ modeId }) => modeId).map(({ modeId }) => modeId).slice(-1), ['read-only'], 'it asks the user, not a model (#260)');
    assert.ok(session.cwd.startsWith(join(dataFolder, `agents/${process.pid}/chat-`)), 'an empty folder of its own, not the home');
    // What starts a program can be read by every account of the computer: the token is in a file of this user (#276).
    assert.ok(!JSON.stringify(session).includes(token), 'the token is where others can read it');
    const [{ command, args, env }] = session.mcpServers;
    const variables = Object.fromEntries(env.map(({ name, value }: any) => [name, value]));
    assert.equal(JSON.parse(readFileSync(variables.STUDIO_CONNECT_FILE, 'utf8')).mcpUrl, `${server.origin}/mcp`);
    if (process.platform !== 'win32') assert.equal(statSync(variables.STUDIO_CONNECT_FILE).mode & 0o77, 0);
    assert.equal(command, process.execPath);
    // In this process, as only it may reach the server of the test.
    const stdin = new PassThrough();
    const answers: any[] = [];
    runInThisContext(`(function (require, process) {${readFileSync(args[0], 'utf8').replace(/^#!.*/, '')}\n})`)(createRequire(args[0]), { env: variables, stdin, stdout: { write: (line: string) => answers.push(JSON.parse(line)) }, exit: () => undefined });
    stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: 'codex' } } })}\n${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' })}\n`);
    await until(() => answers.length === 2, 'the bridge did not answer');
    stdin.end();
    assert.deepEqual(answers.map(({ id, error }) => [id, error]), [[1, undefined], [2, undefined]]);
    // Another program with the port of an editor that is gone gets no token (#273).
    const heardThere: string[] = [];
    const impostor = createServer((request, response) => { heardThere.push(`${request.url} ${request.headers.authorization ?? ''}`); response.end(JSON.stringify({ ok: true, app: 'ai-video-production-editor', proof: 'ab'.repeat(32) })); });
    await new Promise<void>((done) => { impostor.listen(0, '127.0.0.1', done); });
    try {
      const file = join(root, 'stale.json');
      writeFileSync(file, JSON.stringify({ mcpUrl: `http://127.0.0.1:${(impostor.address() as AddressInfo).port}/mcp`, token }));
      const stale = new PassThrough();
      const told: any[] = [];
      runInThisContext(`(function (require, process) {${readFileSync(args[0], 'utf8').replace(/^#!.*/, '')}\n})`)(createRequire(args[0]), { env: { STUDIO_CONNECT_FILE: file }, stdin: stale, stdout: { write: (line: string) => told.push(JSON.parse(line)) }, exit: () => undefined });
      stale.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })}\n`);
      await until(() => told.length === 1, 'the bridge did not answer');
      stale.end();
      assert.match(told[0].error.message, /not running/);
      assert.equal(heardThere.length, 1);
      assert.ok(!heardThere.join().includes(token));
    } finally { impostor.close(); }
    assert.equal((await one.client.studioConnect!.status()).server.worksIn, 'here');
    await until(() => heard[0].includes('update'), 'the answer was not shown');
    assert.deepEqual(heard[1], [], 'the other tab has another conversation');
    const waiting = one.client.localAgents!.prompt({ agent: 'codex', text: 'WAIT' }).catch(() => undefined);
    await until(() => codex.read().some((entry) => entry.prompt === 'WAIT'), 'it never began');
    await assert.rejects(two.client.localAgents!.prompt({ agent: 'codex', text: 'Me too' }), /working for another tab/);
    const { pid } = codex.read().filter((entry) => entry.pid).at(-1);
    one.close();
    await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, 'it goes on without its tab');
    await waiting;
    await wait(80);
    assert.deepEqual(heard[1], [], 'nor what it says when it ends');
    await assert.rejects(two.client.localAgents!.prompt({ agent: 'codex', text: 'x', cwd: home }), /outside|folders/i);
  });

  test('a chat works in its own tab only, and another tab starts one of its own', async () => {
    const one = await tab('one');
    const started = () => codex.read().filter(({ session }) => session);
    const turn = one.client.localAgents!.prompt({ agent: 'codex', text: 'WAIT 600' });
    await until(() => codex.read().some(({ prompt }) => prompt === 'WAIT 600'), 'it never began');
    // As the agent would (its process may call nothing in a unit test): the headers are those it was given.
    const headers = headersOf(started().at(-1).session);
    const change = async () => (await send(server, 'POST', '/mcp', headers, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'project_update_story' } })).json.result.content[0].text;
    const two = await tab('two'); // before the first thing that the agent does
    assert.match(await change(), /Nothing was done: this conversation belongs to a tab/);
    assert.match(await change(), /Nothing was done/, 'not once only');
    await assert.rejects(one.client.localAgents!.prompt({ agent: 'codex', text: 'Twice' }), /still answering/);
    // Another tab neither sees it running nor stops it.
    assert.equal((await two.client.localAgents!.list()).find(({ id }) => id === 'codex')!.running, false);
    await two.client.localAgents!.stop({ agent: 'codex' });
    await two.client.localAgents!.cancel({ agent: 'codex' });
    await one.client.studioTools!.workHere();
    assert.equal(await change(), 'one: project_update_story');
    assert.equal((await turn).stopReason, 'end_turn');
    const before = started().length;
    await two.client.localAgents!.prompt({ agent: 'codex', text: 'Hello' });
    assert.equal(started().length, before + 1, 'it does not know what was said in the other');
    assert.notEqual(started().at(-1).session.cwd, started().at(-2).session.cwd);
    await one.client.localAgents!.prompt({ agent: 'codex', text: 'And then' });
    assert.equal(started().length, before + 1, 'the first conversation goes on');
    one.close();
    await until(() => !existsSync(started().at(-2).session.cwd), 'it ends with its tab, and its folder too');
    assert.equal(two.calls.length, 0);
    // One that is stopped does nothing more, also while it has not noticed.
    const stubborn = two.client.localAgents!.prompt({ agent: 'codex', text: 'STUBBORN too' });
    await until(() => codex.read().some(({ prompt }) => prompt === 'STUBBORN too'), 'it never began');
    Object.assign(headers, headersOf(started().at(-1).session));
    assert.equal(await change(), 'two: project_update_story');
    await two.client.localAgents!.cancel({ agent: 'codex' });
    assert.match(await change(), /the user stopped this turn/);
    await two.client.localAgents!.stop({ agent: 'codex' });
    assert.equal((await stubborn).stopReason, 'cancelled');
    assert.equal(two.calls.length, 1);
  });

  test('a turn that is cancelled while its agent starts is never sent', async () => {
    writeFileSync(join(home, 'slow-start'), '');
    const one = await tab('one');
    const sessions = codex.read().filter(({ session }) => session).length;
    const turn = one.client.localAgents!.prompt({ agent: 'codex', text: 'Too late' });
    await until(() => codex.read().filter(({ session }) => session).length > sessions, 'it never started');
    await one.client.localAgents!.cancel({ agent: 'codex' });
    assert.equal((await turn).stopReason, 'cancelled');
    rmSync(join(home, 'slow-start'));
    await wait(700);
    assert.ok(!codex.read().some(({ prompt }) => prompt === 'Too late'));
  });

  test('an agent with an old list of tools is told what took the place of World (#245)', async () => {
    const one = await tab('one');
    const call = async (name: string) => (await send(server, 'POST', '/mcp', { authorization: `Bearer ${token}` }, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: {} } })).json.error.message;
    assert.equal(await call('project_update_world'), WORLD_IS_GONE);
    assert.equal(await call('constructor'), 'Unknown tool: constructor');
    assert.deepEqual(one.calls, []);
    one.close();
  });

  test('an agent whose session is not known any more is told before anything is changed, and pictures stay in one tab', async () => {
    const one = await tab('one');
    const ask = async (name: string, args = {}) => (await send(server, 'POST', '/mcp', { authorization: `Bearer ${token}`, 'mcp-session-id': 'from-before-a-restart' }, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).json.result.content[0].text;
    assert.match(await ask('project_update_story'), /Nothing was done/);
    await readIt();
    assert.equal(await ask('project_update_story'), 'one: project_update_story');
    // All that it had sent is refused, not the first of them only.
    const next = await tab('next');
    assert.deepEqual((await Promise.all([1, 2, 3].map(() => ask('project_update_story')))).map((text) => /Nothing was done/.test(text)), [true, true, true]);
    assert.equal(next.calls.length, 0);
    await readIt();
    assert.equal(await ask('project_update_story'), 'next: project_update_story');
    await one.client.studioTools!.workHere();
    const list = await send(server, 'POST', '/mcp', { authorization: `Bearer ${token}`, 'mcp-session-id': 'from-before-a-restart' }, [1, 2].map((id) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'project_update_story' } })));
    assert.deepEqual(list.json.map(({ result }: any) => result.isError), [true, true]);
    await readIt();
    const pictures = ask('studio_screenshot', { workspaces: ['EDIT', 'EXPORT'], settleMs: 300 });
    await until(() => one.calls.some(({ name }) => name === 'workspace_open'), 'it never began');
    const two = await tab('two');
    assert.match(await pictures, /open in another tab/);
    assert.deepEqual(two.calls, []);
  });

  test('Connect gives Claude Code the bridge, run by this same Node and without the token', async () => {
    const page = await tab('one');
    await page.client.studioConnect!.connect({ client: 'claude-code' });
    const { argv } = claude.read().find((entry) => entry.argv?.[1] === 'add-json');
    const { command, args, env } = JSON.parse(argv[3]);
    assert.deepEqual([command, env], [process.execPath, {}]);
    assert.match(readFileSync(args[0], 'utf8'), /stdio/);
    assert.ok(!argv.join().includes(token));
    const { token: renewed } = await page.client.studioConnect!.regenerateToken();
    assert.equal((await send(server, 'POST', '/mcp', { authorization: `Bearer ${token}` }, {})).status, 401);
    assert.equal(JSON.parse(readFileSync(discovery, 'utf8')).token, renewed);
    token = renewed;
  });

  test('a server that stops ends its agents, also one that does not listen', { skip: process.platform === 'win32' }, async () => {
    const page = await tab('one');
    const turn = page.client.localAgents!.prompt({ agent: 'codex', text: 'STUBBORN' }).catch(() => undefined);
    await until(() => codex.read().some(({ prompt }) => prompt === 'STUBBORN'), 'it never began');
    const { pid } = codex.read().filter((entry) => entry.pid).at(-1);
    await page.client.localAgents!.stop({ agent: 'codex' }); // just before
    page.close();
    await wait(50);
    await server.close();
    await turn;
    assert.throws(() => process.kill(pid, 0), /ESRCH/);
  });
});

test('a server without agents offers none, starts none and has no other door', async (t) => {
  const server = await startStudioServer({ dataFolder: join(tmpdir(), `studio-agents-off-${process.pid}`), dist: join(tmpdir(), 'studio-none'), roots: [tmpdir()], port: 0, env: {} });
  const page = await openTab(server);
  t.after(async () => { page.close(); await wait(50); await server.close(); rmSync(join(tmpdir(), `studio-agents-off-${process.pid}`), { recursive: true, force: true }); });
  assert.deepEqual([page.client.localAgents, page.client.studioConnect], [undefined, undefined]);
  const { headers } = await send(server, 'GET', server.startAddress().slice(server.origin.length));
  const good = { cookie: headers['set-cookie'][0].split(';')[0], 'x-studio-key': headers.location.split('=')[1], origin: server.origin, 'sec-fetch-site': 'same-origin', 'x-studio-request': '1', 'x-studio-page': 'a-page-that-asks-anyway', 'content-type': 'application/json' };
  for (const id of ['localAgents/list', 'localAgents/writeText', 'localAgents/prompt', 'studioConnect/status', 'studioConnect/connect']) {
    const { status, json } = await send(server, 'POST', `/api/v1/${id}`, good, {});
    assert.deepEqual([status, json.error.message], [400, 'Local agents are off in this server.'], id);
  }
  for (const [method, path] of [['POST', '/mcp'], ['GET', '/api/health'], ['GET', '/api/tools']]) assert.equal((await send(server, method, path)).status, 404, path);
  assert.ok(!existsSync(discovery));
});
