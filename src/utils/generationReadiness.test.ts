import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getReadinessLine } from './generationReadiness.ts';

test('the readiness line says what is missing first, and leaves out what is optional and the price', () => {
  const line = getReadinessLine([
    { label: 'Engine', detail: 'Seedance 2.5', state: 'ready' },
    { label: 'Prompt', detail: 'Add the scene description', state: 'needed' },
    { label: 'Start frame', detail: 'Required for this engine', state: 'needed' },
    { label: 'End frame', detail: 'Optional landing frame', state: 'optional' },
    { label: 'API', detail: 'Add Runway API key', state: 'needed' },
    { label: 'Cost', detail: '$2.37 provider', state: 'ready' },
  ]);
  assert.deepEqual(line.map((note) => note.text), ['Add the scene description', 'Start frame: Required for this engine', 'Add Runway API key', 'Seedance 2.5']);
  assert.deepEqual(line.map((note) => note.state), ['needed', 'needed', 'needed', 'ready']);
});

test('a prompt that is written needs no note', () => {
  assert.deepEqual(getReadinessLine([{ label: 'Prompt', detail: '40 chars ready', state: 'ready' }]), []);
});

test('the Video page shows its price once, with the date of the price', () => {
  const page = readFileSync(new URL('../workspaces/VideoGenerationWorkspace.tsx', import.meta.url), 'utf8');
  const shown = page.slice(page.indexOf('<div className="studio-workspace'));
  assert.equal(shown.split('formatUsd(generationCostEstimate.providerUsd)').length - 1, 1);
  assert.equal(shown.split('rateTitle(generationCostEstimate.rate)').length - 1, 1);
  assert.doesNotMatch(shown, /Langer/);
});
