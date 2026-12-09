#!/usr/bin/env node
// Refresh the vendored Runway OpenAPI spec used by the offline contract tests
// (src/services/runwayContract.test.ts) and print what changed per model variant.
//
//   node scripts/update-runway-spec.mjs            # download and write
//   node scripts/update-runway-spec.mjs --check    # download and compare only
//
// The spec is public; no API key is sent.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SPEC_URL = 'https://docs.dev.runwayml.com/openapi.json';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, 'src', 'services', '__fixtures__', 'runway-openapi.json');
const checkOnly = process.argv.includes('--check');

/** endpoint → model → { field: compact schema summary } for every POST requestBody oneOf variant. */
const variantsOf = (spec) => {
  const out = {};
  for (const [path, item] of Object.entries(spec.paths || {})) {
    const schema = item.post?.requestBody?.content?.['application/json']?.schema;
    if (!schema) continue;
    const variants = schema.oneOf || schema.anyOf || [schema];
    for (const variant of variants) {
      const model = variant.properties?.model?.const ?? variant.properties?.model?.enum?.join('|') ?? '(no model)';
      const fields = {};
      for (const [name, prop] of Object.entries(variant.properties || {})) {
        fields[name] = JSON.stringify({
          type: prop.type, enum: prop.enum, const: prop.const, minimum: prop.minimum, maximum: prop.maximum,
          minLength: prop.minLength, maxLength: prop.maxLength, maxItems: prop.maxItems, anyOf: prop.anyOf?.length, oneOf: prop.oneOf?.length,
          required: (variant.required || []).includes(name),
        });
      }
      (out[path] ||= {})[model] = fields;
    }
  }
  return out;
};

const diff = (before, after) => {
  const lines = [];
  for (const path of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const b = before[path] || {};
    const a = after[path] || {};
    for (const model of new Set([...Object.keys(b), ...Object.keys(a)])) {
      if (!b[model]) { lines.push(`+ ${path} ${model} (new variant)`); continue; }
      if (!a[model]) { lines.push(`- ${path} ${model} (removed variant)`); continue; }
      for (const field of new Set([...Object.keys(b[model]), ...Object.keys(a[model])])) {
        if (!(field in b[model])) lines.push(`  ${path} ${model}: + ${field}`);
        else if (!(field in a[model])) lines.push(`  ${path} ${model}: - ${field}`);
        else if (b[model][field] !== a[model][field]) lines.push(`  ${path} ${model}: ~ ${field} ${b[model][field]} -> ${a[model][field]}`);
      }
    }
  }
  return lines;
};

const response = await fetch(SPEC_URL);
if (!response.ok) {
  console.error(`Could not download ${SPEC_URL}: ${response.status} ${response.statusText}`);
  process.exit(1);
}
const text = await response.text();
const next = JSON.parse(text);
const previous = existsSync(target) ? JSON.parse(readFileSync(target, 'utf8')) : { paths: {} };
const changes = diff(variantsOf(previous), variantsOf(next));

console.log(`Runway spec ${next.info?.version ?? ''} (${Object.keys(next.paths || {}).length} paths)`);
console.log(changes.length ? changes.join('\n') : 'No changes to request body variants.');

if (!checkOnly) {
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`Wrote ${target}`);
}
