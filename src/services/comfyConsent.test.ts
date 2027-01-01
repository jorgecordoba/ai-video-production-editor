import assert from 'node:assert/strict';
import test from 'node:test';
import { allowComfyWorkflows } from './comfyConsent.ts';
import { setPaidAsker, type PaidQuestion } from './paidConsent.ts';

test('a ComfyUI workflow of an agent is shown with its nodes and files before it is used (#273)', async () => {
  const asked: PaidQuestion[] = [];
  let accepted = false;
  const stop = setPaidAsker(async (question) => { asked.push(question); return { accepted, remember: false }; });
  const workflow = { 1: { class_type: 'LoadImage', inputs: { image: '../../private.png [input]' } }, 2: { class_type: 'KSampler', inputs: { seed: 1, model: ['1', 0] } }, 3: { class_type: 'CLIPTextEncode', inputs: { text: 'a cat in the rain' } } };
  const args = { settings: { comfyWorkflowMode: 'custom', comfyWorkflowJson: JSON.stringify(workflow) } };
  await assert.rejects(allowComfyWorkflows(args, 'Codex'), /not used/);
  assert.match(asked[0].detail!, /LoadImage, KSampler, CLIPTextEncode/);
  assert.match(asked[0].detail!, /LoadImage · image: \.\.\/\.\.\/private\.png \[input\]/);
  assert.doesNotMatch(asked[0].detail!, /a cat/);
  accepted = true;
  await allowComfyWorkflows(args, 'Codex');
  await allowComfyWorkflows(args, 'Codex');
  assert.equal(asked.length, 2, 'the same one is not asked about again');
  await allowComfyWorkflows({ settings: { comfyChainSteps: [{ name: 'x', workflowJson: JSON.stringify({ 1: { class_type: 'LoadImage', inputs: { image: '/home/u/a.png' } } }) }] } }, 'Codex');
  assert.equal(asked.length, 3);
  await allowComfyWorkflows({ prompt: '{"a": 1}', items: [{ name: 'class_type' }] }, 'Codex');
  assert.equal(asked.length, 3);
  // A harmless one beside it does not hide the one that is used.
  const hidden = { comfyWorkflowJson: JSON.stringify({ 1: { class_type: 'LoadImage', inputs: { image: '/home/u/hidden.png' } } }) };
  for (const decoy of [{ ...hidden, comfyPatchMap: { class_type: 'KSampler' } }, { ...hidden, comfySeed: { class_type: 'KSampler', n: 1 } }, { comfyChainSteps: [{ class_type: 'KSampler', name: 'z', workflowJson: hidden.comfyWorkflowJson.replace('hidden', 'z/hidden') }] }]) {
    setPaidAsker(async (question) => { asked.push(question); return { accepted: false, remember: false }; });
    await assert.rejects(allowComfyWorkflows({ settings: decoy }, 'Codex'), /not used/);
    assert.match(asked.at(-1)!.detail!, /LoadImage · image: \/home\/u\/(z\/)?hidden\.png/);
  }
  for (const image of ['.env', 'sub/secret [input]', 'secret [input]', ['/home/u/b.png'], { paths: ['../c'] }]) {
    await assert.rejects(allowComfyWorkflows({ 1: { class_type: 'LoadImage', inputs: { image } } }, 'Codex'), /not used/);
    assert.match(asked.at(-1)!.detail!, /Files it names/, JSON.stringify(image));
  }
  await assert.rejects(allowComfyWorkflows({ 1: { class_type: 'LoadImage', inputs: { image: `/${'./'.repeat(2030)}home/u/p.png` } } }, 'Codex'), /not used/);
  assert.match(asked.at(-1)!.detail!, /Files it names/);
  stop();
});


