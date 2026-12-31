import test from 'node:test';
import assert from 'node:assert/strict';
import { loraWeightsOf } from './loraNames.ts';

test('a LoRA is a public https address or a name of its owner (#262)', () => {
  assert.deepEqual(loraWeightsOf(' https://x.example.com/a.safetensors?t=1, owner/my-lora.v2,huggingface.co/owner/name '), ['https://x.example.com/a.safetensors?t=1', 'owner/my-lora.v2', 'huggingface.co/owner/name']);
  assert.deepEqual(loraWeightsOf(), []);
  for (const odd of ['//evil.example/a', 'evil.example/a.safetensors', 'http://evil.example/a', 'https://127.0.0.1/a', 'words', 'ht\ttps://evil.example/a', '\u0001https://evil.example/a', 'https://evil.example/a\nb']) assert.throws(() => loraWeightsOf(`owner/name,${odd}`), /cannot be used/, odd);
});
