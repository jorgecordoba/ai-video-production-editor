#!/usr/bin/env node
// Real Runway smoke test: ONE cheapest request per model family, built by the editor's own pure
// builders, then polled to completion. It spends credits, so it is opt-in and capped:
//
//   RUNWAY_API_KEY=... node scripts/runway-smoke.mjs                       # dry run: plan + estimate only
//   RUNWAY_API_KEY=... node scripts/runway-smoke.mjs --confirm-spend --max-credits 60
//   ... --only seedance2_5,tts                                             # a subset of families
//
// Never runs in CI. The key comes from RUNWAY_API_KEY only (never from CLI logins or files).
// The total is estimated before anything is sent; the run aborts if it exceeds --max-credits.
// Credits are read before and after with GET /v1/organization.
import { buildRunwayVideoRequestFromInput } from '../src/services/runwayService.ts';
import { estimateRunwayVideoCost } from '../src/services/runwayVideoPricing.ts';
import { RUNWAY_VIDEO_SPECS } from '../src/services/runwayVideoRequest.ts';
import { buildRunwaySpeechBody, estimateRunwaySpeechCredits } from '../src/utils/characterVoice.ts';

const API = 'https://api.dev.runwayml.com/v1';
const VERSION = '2024-11-06';
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };

if (process.env.CI) {
  console.error('runway-smoke spends real credits and never runs in CI.');
  process.exit(1);
}
const key = (process.env.RUNWAY_API_KEY || '').trim();
if (!key) {
  console.error('Set RUNWAY_API_KEY to run the smoke test.');
  process.exit(1);
}
const confirm = flag('--confirm-spend');
const maxCredits = Number(option('--max-credits'));
const only = option('--only')?.split(',').map((value) => value.trim()).filter(Boolean);
if (confirm && !(maxCredits > 0)) {
  console.error('--confirm-spend needs a --max-credits cap, e.g. --max-credits 60.');
  process.exit(1);
}

const PROMPT = 'A paper boat drifts across a still pond at dawn, gentle ripples, soft light.';
const cheapestResolution = (model) => {
  const spec = RUNWAY_VIDEO_SPECS[model];
  const priced = spec.resolutions.map((resolution) => ({ resolution, cost: estimateRunwayVideoCost(model, resolution, spec.duration.min) }))
    .filter((entry) => entry.cost);
  priced.sort((a, b) => a.cost.credits - b.cost.credits);
  return priced[0]?.resolution ?? spec.defaultResolution;
};

/** One text-to-video request per model, at its shortest duration and cheapest resolution (Seedance as a draft). */
const plan = Object.keys(RUNWAY_VIDEO_SPECS).map((model) => {
  const spec = RUNWAY_VIDEO_SPECS[model];
  const draft = Boolean(spec.draft);
  const resolution = cheapestResolution(model);
  const input = { model, prompt: PROMPT, ratio: '16:9', duration: spec.duration.min, resolution, draft, audio: spec.audio === 'toggle' ? false : undefined };
  const request = buildRunwayVideoRequestFromInput(input);
  const credits = estimateRunwayVideoCost(model, resolution, spec.duration.min, { draft })?.credits ?? NaN;
  return { family: model, endpoint: request.endpoint, body: request.body, credits };
});
const speechText = 'Smoke test.';
plan.push({
  family: 'tts',
  endpoint: '/text_to_speech',
  body: buildRunwaySpeechBody(speechText, { id: 'Maya', kind: 'preset', modelId: 'eleven_v4_turbo' }),
  credits: estimateRunwaySpeechCredits(speechText, 'eleven_v4_turbo'),
});

const selected = only ? plan.filter((entry) => only.includes(entry.family)) : plan;
const total = selected.reduce((sum, entry) => sum + entry.credits, 0);
console.log('Plan (estimated credits):');
for (const entry of selected) console.log(`  ${entry.family.padEnd(12)} ${entry.endpoint.padEnd(16)} ${String(entry.credits).padStart(4)}  ${JSON.stringify(entry.body)}`);
console.log(`  total ≈ ${total} credits`);

if (!confirm) {
  console.log('\nDry run. Add --confirm-spend --max-credits N to send these requests.');
  process.exit(0);
}
if (!Number.isFinite(total) || total > maxCredits) {
  console.error(`Estimated ${total} credits exceeds --max-credits ${maxCredits}. Nothing was sent.`);
  process.exit(1);
}

const call = async (method, path, body) => {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, 'X-Runway-Version': VERSION, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
};
const balance = async () => (await call('GET', '/organization')).creditBalance;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const before = await balance();
console.log(`\nCredit balance before: ${before}`);
const results = [];
for (const entry of selected) {
  const started = Date.now();
  try {
    const task = await call('POST', entry.endpoint, entry.body);
    let state = task;
    for (let i = 0; i < 120 && !['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(state.status); i += 1) {
      await sleep(5000);
      state = await call('GET', `/tasks/${task.id}`);
    }
    results.push({ family: entry.family, status: state.status ?? 'TIMEOUT', output: state.output?.[0], failure: state.failure, seconds: Math.round((Date.now() - started) / 1000) });
  } catch (error) {
    results.push({ family: entry.family, status: 'ERROR', failure: error instanceof Error ? error.message : String(error) });
  }
  console.log(JSON.stringify(results[results.length - 1]));
}
const after = await balance();
console.log(`\nCredit balance after: ${after} (spent ${before - after}, estimated ${total})`);
process.exit(results.every((result) => result.status === 'SUCCEEDED') ? 0 : 1);
