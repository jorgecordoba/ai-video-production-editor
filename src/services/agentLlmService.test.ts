import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildAgentPrompt,
  extractJson,
  generateContentWithAgent,
  isAgentServable,
  routeAgentRequest,
  selectedAgentTextProvider,
  trackedAgentWrite,
  agentStep,
  validateJson,
  withAgentLlm,
} from './agentLlmService.ts';
import { getTasks } from './taskCenter.ts';

const schema = {
  type: 'OBJECT',
  properties: {
    scenes: { type: 'ARRAY', items: { type: 'OBJECT', properties: { heading: { type: 'STRING' }, number: { type: 'INTEGER' } }, required: ['heading'] } },
  },
  required: ['scenes'],
};

// ---------------------------------------------------------------------------
// Request → prompt

test('single user turn: system instruction, the text and the text-only rules', () => {
  const prompt = buildAgentPrompt({ contents: 'Summarise this script.', config: { systemInstruction: 'You are a script supervisor.' } });
  assert.match(prompt, /^Instructions:\nYou are a script supervisor\./);
  assert.match(prompt, /\n\nSummarise this script\.\n\n/);
  assert.match(prompt, /Do not use tools, read or write files, or run commands/);
  assert.doesNotMatch(prompt, /Conversation so far/);
  assert.doesNotMatch(prompt, /JSON/);
});

test('system instruction given as Content parts', () => {
  const prompt = buildAgentPrompt({ contents: 'Hi', config: { systemInstruction: { parts: [{ text: 'Line one' }, { text: 'Line two' }] } } });
  assert.match(prompt, /Instructions:\nLine one\nLine two/);
});

test('multi-turn contents become a labelled transcript; thoughts are dropped', () => {
  const prompt = buildAgentPrompt({
    contents: [
      { role: 'user', parts: [{ text: 'Pitch a short film.' }] },
      { role: 'model', parts: [{ text: 'secret reasoning', thought: true }, { text: 'A lighthouse keeper...' }] },
      { role: 'user', parts: [{ text: 'Make it darker.' }] },
    ],
  });
  assert.match(prompt, /Conversation so far:\n\n\[User\]\nPitch a short film\.\n\n\[Assistant\]\nA lighthouse keeper\.\.\.\n\n\[User\]\nMake it darker\.\n\nWrite the next Assistant reply\./);
  assert.doesNotMatch(prompt, /secret reasoning/);
});

test('JSON requests carry the schema as plain JSON Schema', () => {
  const prompt = buildAgentPrompt({ contents: 'Break down the script.', config: { responseMimeType: 'application/json', responseSchema: schema } });
  assert.match(prompt, /Reply with exactly one JSON value and nothing else/);
  assert.match(prompt, /"type": "object"/);
  assert.match(prompt, /"required": \[\n\s+"scenes"/);
  assert.doesNotMatch(prompt, /"OBJECT"/);
});

// ---------------------------------------------------------------------------
// JSON extraction and validation

test('extractJson handles fences, prose and reasoning tags', () => {
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('Here you go:\n{"a":[1,2]}\nHope that helps.'), { a: [1, 2] });
  assert.deepEqual(extractJson('<think>hmm</think>[{"b":true}]'), [{ b: true }]);
  assert.throws(() => extractJson('no json here'), /not valid JSON/);
});

test('validateJson reports type, required and nested problems', () => {
  const json = { type: 'object', properties: { scenes: { type: 'array', items: { type: 'object', required: ['heading'], properties: { number: { type: 'integer' } } } } }, required: ['scenes'] };
  assert.equal(validateJson({ scenes: [{ heading: 'INT.', number: 1 }] }, json), null);
  assert.equal(validateJson({}, json), '$.scenes is missing');
  assert.equal(validateJson({ scenes: [{ number: 1 }] }, json), '$.scenes[0].heading is missing');
  assert.equal(validateJson({ scenes: [{ heading: 'x', number: 1.5 }] }, json), '$.scenes[0].number should be integer, got number');
  assert.equal(validateJson('x', { type: 'string', enum: ['a', 'b'] }), '$ should be one of "a", "b"');
});

test('JSON reply is parsed, validated and returned as clean JSON text', async () => {
  const calls: string[] = [];
  const response = await generateContentWithAgent(
    { contents: 'Break down.', config: { responseMimeType: 'application/json', responseSchema: schema } },
    'claude-code',
    async (_agent, prompt) => { calls.push(prompt); return 'Sure!\n```json\n{"scenes":[{"heading":"INT. LAB - NIGHT","number":1}]}\n```'; },
  );
  assert.equal(calls.length, 1);
  assert.equal(response.text, '{"scenes":[{"heading":"INT. LAB - NIGHT","number":1}]}');
  assert.equal(response.candidates[0].content.parts[0].text, response.text);
  assert.equal(response.candidates[0].finishReason, 'STOP');
});

test('invalid JSON is retried once with the parse error, then succeeds', async () => {
  const prompts: string[] = [];
  const replies = ['{"scenes": [ {"number": 1} ]}', '{"scenes":[{"heading":"EXT. ROAD"}]}'];
  const response = await generateContentWithAgent(
    { contents: 'Break down.', config: { responseMimeType: 'application/json', responseSchema: schema } },
    'codex',
    async (_agent, prompt) => { prompts.push(prompt); return replies.shift()!; },
  );
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /Your previous reply could not be used: the JSON does not match the expected format: \$\.scenes\[0\]\.heading is missing\./);
  assert.match(prompts[1], /Previous reply:\n\{"scenes": \[ \{"number": 1\} \]\}/);
  assert.equal(response.text, '{"scenes":[{"heading":"EXT. ROAD"}]}');
});

test('a second bad reply throws a clear error', async () => {
  let calls = 0;
  await assert.rejects(
    generateContentWithAgent({ contents: 'x', config: { responseMimeType: 'application/json' } }, 'antigravity', async () => { calls += 1; return 'not json'; }),
    /Antigravity did not return usable JSON after one retry: the reply is not valid JSON/,
  );
  assert.equal(calls, 2);
});

test('text replies are trimmed and unwrapped; empty replies fail', async () => {
  const response = await generateContentWithAgent({ contents: 'x' }, 'claude-code', async () => '```\nFADE IN:\n```');
  assert.equal(response.text, 'FADE IN:');
  await assert.rejects(generateContentWithAgent({ contents: 'x' }, 'codex', async () => '  '), /Codex returned an empty reply/);
});

// ---------------------------------------------------------------------------
// Routing

const textRequest = { model: 'gemini-3-pro-preview', contents: 'Analyze this script.' };
const imageRequest = { model: 'gemini-3-pro-preview', contents: [{ role: 'user', parts: [{ text: 'Describe' }, { inlineData: { mimeType: 'image/png', data: 'AAAA' } }] }] };
const videoRequest = { model: 'gemini-3-pro-preview', contents: [{ role: 'user', parts: [{ text: 'Review' }, { fileData: { mimeType: 'video/mp4', fileUri: 'files/1' } }] }] };
const imageModelRequest = { model: 'gemini-3-pro-image', contents: 'A castle' };
const toolRequest = { model: 'gemini-3-pro-preview', contents: 'Cut the silence', config: { tools: [{ functionDeclarations: [{ name: 'cut' }] }] } };
const searchRequest = { model: 'gemini-3-pro-preview', contents: 'News?', config: { tools: [{ googleSearch: {} }] } };
const functionHistory = { contents: [{ role: 'model', parts: [{ functionCall: { name: 'cut', args: {} } }] }, { role: 'user', parts: [{ functionResponse: { name: 'cut', response: {} } }] }] };

test('only text-in, text-out requests are agent-servable', () => {
  assert.equal(isAgentServable(textRequest), true);
  assert.equal(isAgentServable({ ...textRequest, config: { responseMimeType: 'application/json', responseSchema: schema } }), true);
  assert.equal(isAgentServable(imageRequest), false);
  assert.equal(isAgentServable(videoRequest), false);
  assert.equal(isAgentServable(imageModelRequest), false);
  assert.equal(isAgentServable({ ...textRequest, config: { responseModalities: ['IMAGE'] } }), false);
  assert.equal(isAgentServable(toolRequest), false);
  assert.equal(isAgentServable(searchRequest), false);
  assert.equal(isAgentServable(functionHistory), false);
});

test('agent selected: text goes to the agent, the rest is delegated when something can serve it', () => {
  const base = { agent: 'claude-code' as const, hasGeminiKey: false, localCanServe: false };
  assert.deepEqual(routeAgentRequest(textRequest, base), { kind: 'agent', agent: 'claude-code' });
  assert.deepEqual(routeAgentRequest(textRequest, { ...base, hasGeminiKey: true }), { kind: 'agent', agent: 'claude-code' });
  assert.deepEqual(routeAgentRequest(imageRequest, { ...base, hasGeminiKey: true }), { kind: 'delegate' });
  assert.deepEqual(routeAgentRequest(imageRequest, { ...base, localCanServe: true }), { kind: 'delegate' });
  assert.deepEqual(routeAgentRequest(toolRequest, { ...base, hasGeminiKey: true }), { kind: 'delegate' });
});

test('agent selected without Gemini or local: media and tool steps explain what they need', () => {
  const base = { agent: 'codex' as const, hasGeminiKey: false, localCanServe: false };
  const media = routeAgentRequest(videoRequest, base);
  assert.equal(media.kind, 'unavailable');
  assert.match((media as { message: string }).message, /needs Gemini \(it makes or reads images, video or audio\); Codex only handles text/);
  const tools = routeAgentRequest(toolRequest, base);
  assert.match((tools as { message: string }).message, /function calling, which Codex cannot do/);
});

test('no agent selected: everything is delegated unchanged', () => {
  for (const request of [textRequest, imageRequest, toolRequest]) {
    assert.deepEqual(routeAgentRequest(request, { agent: null, hasGeminiKey: false, localCanServe: false }), { kind: 'delegate' });
  }
});

test('the agent setting only counts where there are local agents', () => {
  assert.equal(selectedAgentTextProvider({ textProvider: 'codex' }, true), 'codex');
  assert.equal(selectedAgentTextProvider({ textProvider: 'codex' }, false), null);
  assert.equal(selectedAgentTextProvider({ textProvider: 'local' }, true), null);
  assert.equal(selectedAgentTextProvider({ textProvider: 'gemini' }, true), null);
});

test('withAgentLlm is idempotent and delegates when no agent is selected', async () => {
  const seen: unknown[] = [];
  const ai = { models: { generateContent: async (params: unknown) => { seen.push(params); return { text: 'gemini' }; } } } as never;
  const wrapped = withAgentLlm(withAgentLlm(ai, true), true);
  assert.equal(wrapped, ai);
  // No backend here, so no agent is selected and the original client answers.
  const result = await (wrapped as any).models.generateContent(textRequest);
  assert.equal(result.text, 'gemini');
  assert.equal(seen.length, 1);
});

// #54: Codex with no allowance left was asked 5 times by the Gemini retry loop, then the app crashed.
test('a failed agent turn is final: retry loops do not ask the agent again', async () => {
  let turns = 0;
  const ai = { models: { generateContent: async () => ({ text: 'gemini' }) } } as never;
  const wrapped = withAgentLlm(ai, true, async () => { turns += 1; throw new Error('Codex failed: Internal error'); }, () => 'codex');
  // The same rule as geminiService's withRetry: an error marked final is thrown at once.
  const retry = async <T>(call: () => Promise<T>) => {
    for (let attempt = 1; ; attempt += 1) {
      try { return await call(); } catch (error: any) { if (error?.final === true || attempt >= 5) throw error; }
    }
  };
  await assert.rejects(retry(() => (wrapped as any).models.generateContent(textRequest)), (error: any) => {
    assert.equal(error.final, true);
    assert.match(error.message, /Codex failed: Internal error/);
    return true;
  });
  assert.equal(turns, 1);
});

// Review 4, #19: text steps run in the background, so each turn is an Activity center task that can be cancelled.
test('a text step is an Activity center task: done when the agent answers', async () => {
  const write = trackedAgentWrite(async () => 'reply', () => undefined);
  assert.equal(await write('codex', 'p', 'req-done'), 'reply');
  const task = getTasks().find((t) => t.label === 'Codex text step' && t.status === 'done');
  assert.ok(task, 'recorded as done');
  assert.equal(task!.kind, 'agent');
});

test('Cancel in the Activity center stops that turn and records it as cancelled', async () => {
  const cancelled: string[] = [];
  let rejectTurn: (error: Error) => void = () => {};
  const write = trackedAgentWrite(
    () => new Promise<string>((_, reject) => { rejectTurn = reject; }),
    (requestId) => { cancelled.push(requestId); rejectTurn(new Error('The Claude Code turn was cancelled.')); },
  );
  const running = write('claude-code', 'p', 'req-cancel');
  const task = getTasks().find((t) => t.label === 'Claude Code text step' && t.status === 'running');
  assert.ok(task?.cancel, 'the running task offers Cancel');
  task!.cancel!();
  await assert.rejects(running, /Claude Code text step was cancelled/);
  assert.equal(cancelled[0], 'req-cancel');
  assert.equal(getTasks().find((t) => t.id === task!.id)?.status, 'cancelled');
});

test('a failed turn is recorded as failed with its message', async () => {
  const write = trackedAgentWrite(async () => { throw new Error('sent nothing for 5 minutes; the turn was stopped'); }, () => undefined);
  await assert.rejects(write('codex', 'p', 'req-fail'), /sent nothing/);
  assert.ok(getTasks().some((t) => t.status === 'failed' && /sent nothing/.test(t.error || '')));
});

test('the step name reaches the writer: the caller\'s label, else the request\'s first line; the retry says so', async () => {
  const labels: Array<string | undefined> = [];
  const replies = ['not json', '{"scenes":[{"heading":"A"}]}'];
  const params = agentStep('Scene breakdown', { contents: 'Break down.', config: { responseMimeType: 'application/json', responseSchema: schema } });
  await generateContentWithAgent(params, 'codex', async (_agent, _prompt, _id, label) => { labels.push(label); return replies.shift()!; });
  await generateContentWithAgent({ contents: 'Write a logline for a heist film' }, 'codex', async (_agent, _prompt, _id, label) => { labels.push(label); return 'ok'; });
  assert.deepEqual(labels, ['Scene breakdown', 'Scene breakdown (retry)', 'Write a logline for a heist film']);
  assert.deepEqual(Object.keys(params), ['contents', 'config'], 'nothing is added to the request');
});
