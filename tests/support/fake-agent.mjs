/**
 * A program that speaks as an agent does (ACP over stdio), with no model and no network but the editor's tools. Everything
 * it is started with goes to a log, one JSON per line.
 */
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';

/**
 * Runs in the agent. A prompt with "CALL [[name, args], …]" runs those tools and answers what they said,
 * "FILES [[read or write, params], …]" asks the editor for those files ("TOGETHER [[…]]": all at once), "WAIT" waits a
 * minute, "ASK [toolCall, …]" asks the user for those permissions at once and answers what they chose, "WAIT 500" those ms before anything else, and "STUBBORN" minds nobody who asks it to stop. With a file
 * "slow-start" in the home folder it takes a while to begin.
 */
const agent = (LOG) => {
  const { appendFileSync, existsSync } = process.getBuiltinModule('node:fs');
  const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
  let isStubborn = false;
  process.on('SIGTERM', () => { if (!isStubborn) process.exit(0); });
  const note = (entry) => appendFileSync(LOG, `${JSON.stringify(entry)}\n`);
  const argv = process.argv.slice(2);
  if (argv[0] === '--version') { console.log('fake-agent 1.2.3'); return; }
  if (argv.includes('--help')) { console.log('--sandbox  Run in a sandbox'); return; }
  note({ argv, pid: process.pid, cwd: process.cwd(), env: Object.keys(process.env) });
  if (argv[0] === 'mcp') return;
  const say = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  const asked = new Map();
  let studio;
  // The tools of the editor are a program that the agent starts, with the variables it was given.
  let bridge;
  const toldBy = new Map();
  const callTool = (id, method, params) => new Promise((resolve, reject) => {
    if (!bridge) {
      bridge = process.getBuiltinModule('node:child_process').spawn(studio.command, studio.args, { env: { PATH: process.env.PATH, HOME: process.env.HOME, ...Object.fromEntries(studio.env.map(({ name, value }) => [name, value])) }, stdio: ['pipe', 'pipe', 'ignore'] });
      let heard = '';
      bridge.stdout.on('data', (chunk) => {
        const lines = (heard + chunk).split('\n');
        heard = lines.pop();
        for (const line of lines.filter(Boolean)) { const answer = JSON.parse(line); toldBy.get(answer.id)?.(answer); toldBy.delete(answer.id); }
      });
      bridge.on('error', reject);
      process.on('exit', () => bridge.kill());
    }
    toldBy.set(id, resolve);
    bridge.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  const answers = {
    initialize: () => ({ protocolVersion: 1 }),
    'session/new': async (params) => { note({ session: params }); if (existsSync(`${process.env.HOME}/slow-start`)) await pause(600); [studio] = params.mcpServers; return { sessionId: 'fake-session', modes: { currentModeId: 'default', availableModes: [{ id: 'default', name: 'Default' }, { id: 'read-only', name: 'Read only' }] } }; },
    'session/set_mode': ({ modeId }) => { note({ modeId }); return {}; },
    'session/prompt': async ({ prompt }) => {
      const { text } = prompt[0];
      note({ prompt: text });
      isStubborn = text.includes('STUBBORN');
      const [, ms] = /WAIT (\d+)/.exec(text) ?? [];
      if (ms) await pause(Number(ms));
      let reply = 'Written by the fake agent.';
      const [, calls] = /CALL (\[\[.*\]\])/.exec(text) ?? [];
      if (calls) {
        await callTool(0, 'initialize', { clientInfo: { name: 'claude-code' } });
        const said = [];
        for (const [name, args] of JSON.parse(calls)) said.push((await callTool(said.length + 1, 'tools/call', { name, arguments: args })).result.content[0].text);
        reply = said.join('\n');
      }
      const [, files] = /(?:FILES|TOGETHER) (\[\[.*\]\])/.exec(text) ?? [];
      if (files) {
        const said = [];
        for (const [index, [kind, params]] of JSON.parse(files).entries()) {
          const answer = new Promise((resolve) => { const id = `file-${index}`; asked.set(id, resolve); say({ id, method: `fs/${kind}_text_file`, params: { sessionId: 'fake-session', ...params } }); });
          said.push(text.includes('TOGETHER') ? answer : await answer);
        }
        reply = JSON.stringify(await Promise.all(said));
      }
      const [, wishes] = /ASK (\[\{.*\}\])/.exec(text) ?? [];
      if (wishes) {
        const options = [{ optionId: 'yes', name: 'Allow once', kind: 'allow_once' }, { optionId: 'always', name: 'Always allow', kind: 'allow_always' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }];
        const said = JSON.parse(wishes).map((toolCall, index) => new Promise((resolve) => { const id = `ask-${index}`; asked.set(id, resolve); say({ id, method: 'session/request_permission', params: { sessionId: 'fake-session', toolCall: { toolCallId: id, ...toolCall }, options } }); }));
        reply = (await Promise.all(said)).map(({ outcome }) => outcome.optionId ?? outcome.outcome).join(' then ');
      }
      if (isStubborn || /WAIT(?! \d)/.test(text)) await pause(60_000);
      say({ method: 'session/update', params: { sessionId: 'fake-session', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: reply } } } });
      return { stopReason: 'end_turn' };
    },
  };
  let text = '';
  process.stdin.on('data', (chunk) => {
    const lines = (text + chunk).split('\n');
    text = lines.pop();
    for (const line of lines) {
      const { id, method, params, result: got, error: refused } = JSON.parse(line);
      if (!method && asked.has(id)) { asked.get(id)(refused ? refused.message : got); continue; }
      if (method === 'session/cancel') { note({ cancelled: true }); if (isStubborn) continue; process.exit(0); }
      if (id !== undefined && method) Promise.resolve().then(() => answers[method](params)).then((result) => say({ id, result }), (error) => say({ id, error: { code: -1, message: String(error) } }));
    }
  });
};

/** Writes the program at `path`. `read` gives what it has logged. */
export const makeFakeAgent = (path, log = `${path}.log`) => {
  writeFileSync(log, '');
  writeFileSync(path, `#!${process.execPath}\n(${agent})(${JSON.stringify(log)});\n`);
  chmodSync(path, 0o755);
  return { path, read: () => readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) };
};
