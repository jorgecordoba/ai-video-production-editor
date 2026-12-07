import test from 'node:test';
import assert from 'node:assert/strict';

import { buildAgentScreenplayPrompt, cleanAgentScript, isScriptProvider, writeScriptWithProvider, type ScriptWriterDeps } from './scriptWriter.ts';

const recordingDeps = () => {
  const calls: string[] = [];
  const deps: ScriptWriterDeps = {
    gemini: async (idea, length, mode) => { calls.push(`gemini:${idea}:${length}:${mode}`); return 'GEMINI SCRIPT'; },
    agent: async (agent, prompt) => { calls.push(`agent:${agent}`); calls.push(prompt); return '```\nINT. LIGHTHOUSE - NIGHT\n```'; },
  };
  return { calls, deps };
};

test('Gemini keeps its own service and Fast/Quality model choice', async () => {
  const { calls, deps } = recordingDeps();
  const script = await writeScriptWithProvider('gemini', { idea: '  A lighthouse keeper  ', length: 'trailer', mode: 'slow' }, deps);
  assert.equal(script, 'GEMINI SCRIPT');
  assert.deepEqual(calls, ['gemini:A lighthouse keeper:trailer:slow']);
});

test('terminal agents get the shared brief as a text-only prompt and a cleaned reply', async () => {
  const { calls, deps } = recordingDeps();
  const script = await writeScriptWithProvider('codex', { idea: 'A lighthouse keeper', length: 'teaser', mode: 'fast' }, deps);
  assert.equal(script, 'INT. LIGHTHOUSE - NIGHT');
  assert.equal(calls[0], 'agent:codex');
  assert.match(calls[1], /Write a script based on the idea: "A lighthouse keeper"/);
  assert.match(calls[1], /30-second teaser/);
  assert.match(calls[1], /Do not use tools/);
  assert.match(calls[1], /tight, efficient first draft/);
});

test('empty ideas, unknown providers and empty replies fail before anything is replaced', async () => {
  const { deps } = recordingDeps();
  await assert.rejects(writeScriptWithProvider('claude-code', { idea: '   ', length: 'short', mode: 'fast' }, deps), /enter an idea/);
  await assert.rejects(writeScriptWithProvider('nope' as never, { idea: 'x', length: 'short', mode: 'fast' }, deps), /Unknown script provider/);
  await assert.rejects(writeScriptWithProvider('antigravity', { idea: 'x', length: 'short', mode: 'fast' }, { ...deps, agent: async () => '  ' }), /Antigravity returned an empty script/);
});

test('agent errors propagate unchanged', async () => {
  const { deps } = recordingDeps();
  await assert.rejects(
    writeScriptWithProvider('antigravity', { idea: 'x', length: 'short', mode: 'slow' }, { ...deps, agent: async () => { throw new Error('Antigravity is not signed in.'); } }),
    /not signed in/,
  );
});

test('quality mode asks for a polished draft', () => {
  assert.match(buildAgentScreenplayPrompt('idea', 'feature', 'slow'), /polished draft/);
});

test('cleanAgentScript strips fences and a leading "here is" line only', () => {
  assert.equal(cleanAgentScript("Here's your screenplay:\n\nFADE IN:"), 'FADE IN:');
  assert.equal(cleanAgentScript('```text\nFADE IN:\nINT. ROOM\n```'), 'FADE IN:\nINT. ROOM');
  assert.equal(cleanAgentScript('FADE IN:\nHere is the plan: run.'), 'FADE IN:\nHere is the plan: run.');
});

test('isScriptProvider guards stored preferences', () => {
  assert.equal(isScriptProvider('codex'), true);
  assert.equal(isScriptProvider('gemini'), true);
  assert.equal(isScriptProvider('gpt'), false);
});
