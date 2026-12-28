#!/usr/bin/env node
// Refresh the vendored Runway OpenAPI spec used by the offline contract tests
// (src/services/runwayContract.test.ts) and print what changed per model variant.
//
//   node scripts/update-runway-spec.mjs            # download and write
//   node scripts/update-runway-spec.mjs --check    # download and compare only; ends with 1 if something was removed or changed
//
// The spec is public; no API key is sent.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compact, driftOf, plain, read } from './update-provider-schemas.mjs';

const SPEC_URL = 'https://docs.dev.runwayml.com/openapi.json';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, 'src', 'services', '__fixtures__', 'runway-openapi.json');
const checkOnly = process.argv.includes('--check');

/** "endpoint model" → what that variant of the request takes. */
const variantsOf = (spec) => {
  const out = new Map();
  for (const [path, item] of Object.entries(spec.paths || {})) {
    const schema = item.post?.requestBody?.content?.['application/json']?.schema;
    if (!schema) continue;
    for (const variant of schema.oneOf || schema.anyOf || [schema]) {
      const name = `${path} ${variant.properties?.model?.const ?? variant.properties?.model?.enum?.join('|') ?? '(no model)'}`;
      let key = name;
      for (let copy = 2; out.has(key); copy += 1) key = `${name} (${copy})`;
      out.set(key, compact(variant, spec));
    }
  }
  return out;
};

/** `kind: 'breaks'`: not only something new. */
const diff = (before, after) => [...new Set([...before.keys(), ...after.keys()])].flatMap((name) => {
  if (!before.has(name)) return [{ kind: 'news', text: `+ ${name} (new variant)` }];
  if (!after.has(name)) return [{ kind: 'breaks', text: `- ${name} (removed variant)` }];
  return driftOf(before.get(name), after.get(name)).map(({ kind, text: line }) => ({ kind, text: `${kind === 'breaks' ? '!' : ' '} ${name}: ${line}` }));
});

if (checkOnly && !existsSync(target)) throw new Error(`There is no copy to compare with: ${target}`);
const text = await read(SPEC_URL);
const next = JSON.parse(text);
if (!variantsOf(next).size) throw new Error('What was read has no requests.');
const previous = existsSync(target) ? JSON.parse(readFileSync(target, 'utf8')) : { paths: {} };
const changes = diff(variantsOf(previous), variantsOf(next));

console.log(`Runway spec ${plain(next.info?.version ?? '')} (${Object.keys(next.paths || {}).length} paths)`);
console.log(changes.length ? changes.map(({ text: line }) => plain(line)).join('\n') : 'No changes to request body variants.');

// A new variant or field breaks nothing.
if (checkOnly && changes.some(({ kind }) => kind === 'breaks')) process.exitCode = 1;
if (!checkOnly) {
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`Wrote ${target}`);
}
