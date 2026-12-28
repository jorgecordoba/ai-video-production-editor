#!/usr/bin/env node
// What fal, Replicate and ElevenLabs say that each model takes (#128): the baseline of the offline contract test
// (src/services/providerContract.test.ts), and what has changed since. It only reads public pages: no key, no paid call.
//
//   node scripts/update-provider-schemas.mjs --check   # compare only; ends with 1 if something that the app may use changed
//   node scripts/update-provider-schemas.mjs           # compare and write the new baseline: then run the contract test
//
// --only TEXT: only the names with that text. The names are the models that the app has.
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VIDEO_MODEL_SPECS } from '../src/services/videoModelSpecs.ts';
import { removedModel } from '../src/utils/removedModels.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = join(root, 'src/services/__fixtures__/provider-schemas.json');
const ELEVENLABS = ['/v1/text-to-speech/{voice_id}', '/v1/text-to-voice/design', '/v1/text-to-voice', '/v1/voices/{voice_id}/edit', '/v1/voices/add'];
const MOST_BYTES = 20 * 1024 * 1024;
/** The largest schema of today has some 250 parts. */
const MOST_PARTS = 20_000;

/** What a provider wrote, for a line of the log: nothing in it starts another line or a command of GitHub Actions. */
export const plain = (value) => {
  const line = String(value).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replaceAll('##[', '## [');
  return line.length > 400 ? `${line.slice(0, 400)}…` : line;
};

/** Every name whose schema is kept: `fal …`, `replicate owner/name[:version]`, `elevenlabs /path`. */
export const schemaNames = () => {
  const names = new Set(ELEVENLABS.map((path) => `elevenlabs ${path}`));
  for (const [provider, file] of [['fal', 'falAiService.ts'], ['replicate', 'replicateService.ts']]) {
    const source = readFileSync(join(root, 'src/services', file), 'utf8');
    const table = /^(?:export )?const MODELS\b[^=]*= \{([\s\S]*?)^\}/m.exec(source)?.[1] ?? '';
    const found = [...table.matchAll(/^\s+[A-Z0-9_]+: ["']([\w.-]+\/[\w./:-]+)["']/gm)];
    if (!found.length) throw new Error(`No models were found in ${file}: this script looks for its MODELS table.`);
    for (const [, name] of found) names.add(`${provider} ${name}`);
    if (provider === 'replicate') names.add(`replicate ${['MODEL', 'VERSION'].map((what) => new RegExp(`FAST_FLUX_TRAINER_${what} = '([^']+)'`).exec(source)[1]).join(':')}`);
  }
  for (const { host, request } of VIDEO_MODEL_SPECS) if (host === 'fal') for (const path of Object.values(request?.paths ?? {})) names.add(`fal ${path}`);
  for (const { url } of JSON.parse(readFileSync(join(root, 'tests/fixtures/provider-requests.json'), 'utf8')).requests) {
    const name = schemaNameOf(url);
    if (name) names.add(name);
  }
  return [...names].filter((name) => !removedModel(name.split(' ')[1])).sort();
};

/** Whose schema a request must follow. Undefined: of another provider, or one that names only a version, in its body. */
export const schemaNameOf = (url) => {
  const [, fal] = /^https:\/\/queue\.fal\.run\/([^?]+)$/.exec(url) ?? [];
  if (fal) return `fal ${fal}`;
  const [, trainer, version] = /^https:\/\/api\.replicate\.com\/v1\/models\/([^/]+\/[^/]+)\/versions\/([^/]+)\/trainings$/.exec(url) ?? [];
  if (trainer) return `replicate ${trainer}:${version}`;
  const [, model] = /^https:\/\/api\.replicate\.com\/v1\/models\/([^/]+\/[^/]+)\/predictions$/.exec(url) ?? [];
  return model && `replicate ${model}`;
};

const KEPT = ['type', 'enum', 'const', 'default', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'pattern', 'nullable'];
/** A schema with its references in place, and without its texts. */
export const compact = (schema, spec, depth = 0, count = { parts: 0 }) => {
  if (!schema || typeof schema !== 'object' || depth > 12) return {};
  if ((count.parts += 1) > MOST_PARTS) throw new Error('its schema is larger than expected');
  const inner = (entry) => compact(entry, spec, depth + 1, count);
  if (typeof schema.$ref === 'string') {
    const { $ref, ...beside } = schema;
    const target = inner($ref.split('/').slice(1).map((name) => name.replace(/~1/g, '/').replace(/~0/g, '~')).reduce((at, name) => (at && Object.hasOwn(at, name) ? at[name] : undefined), spec));
    return { ...target, ...inner(beside) };
  }
  const made = Object.fromEntries(KEPT.filter((name) => schema[name] !== undefined).map((name) => [name, schema[name]]));
  // A long text (a prompt of its author) says only whether it is the same.
  if (typeof made.default === 'string' && made.default.length > 100) made.default = `${made.default.length} characters, ${createHash('sha256').update(made.default).digest('hex').slice(0, 12)}`;
  for (const name of ['anyOf', 'oneOf', 'allOf']) if (Array.isArray(schema[name])) made[name] = schema[name].map((entry) => inner(entry));
  if (made.allOf?.length === 1 && !made.type) { Object.assign(made, { ...made.allOf[0], ...made }); delete made.allOf; }
  if (schema.items) made.items = inner(schema.items);
  if (schema.properties) {
    made.properties = Object.fromEntries(Object.entries(schema.properties).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, entry]) => [name, inner(entry)]));
  }
  if (Array.isArray(schema.required) && schema.required.length) made.required = [...schema.required].sort();
  return made;
};

/** A public page, as text. Without a key. */
export const read = async (url) => {
  for (let tries = 0; ; tries += 1) {
    try {
      const answer = await fetch(url, { headers: { 'User-Agent': 'provider-schema-check' }, signal: AbortSignal.timeout(20_000) });
      if (answer.status === 404) throw Object.assign(new Error('gone (404)'), { isGone: true });
      if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
      const parts = [];
      let size = 0;
      for await (const part of answer.body) {
        if ((size += part.length) > MOST_BYTES) throw Object.assign(new Error('longer than expected'), { isTooLong: true });
        parts.push(part);
      }
      return Buffer.concat(parts).toString('utf8');
    } catch (error) {
      if (error.isGone || error.isTooLong || tries === 2) throw error;
      await new Promise((resolve) => { setTimeout(resolve, 1000 * 2 ** tries); });
    }
  }
};

let elevenLabs;
const readers = {
  fal: async (name) => {
    const spec = JSON.parse(await read(`https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=${encodeURIComponent(name)}`));
    return compact(spec.paths?.[`/${name}`]?.post?.requestBody?.content?.['application/json']?.schema, spec);
  },
  // Its API needs a key; its page has the same schema.
  replicate: async (name) => {
    const [model, version] = name.split(':');
    const page = await read(`https://replicate.com/${model}${model.endsWith('-trainer') ? '/train' : version ? `/versions/${version}/api` : '/api/schema'}`);
    for (const part of page.split('<script').slice(1)) {
      const [start, end] = [part.indexOf('>'), part.indexOf('</script>')];
      if (end < 0 || !part.slice(0, start).includes('application/json')) continue;
      let found;
      try { found = JSON.parse(part.slice(start + 1, end))?.version; } catch { continue; }
      const spec = found?._extras?.dereferenced_openapi_schema;
      if (spec && (!version || found.id === version)) return compact(spec.components?.schemas?.TrainingInput ?? spec.components?.schemas?.Input, spec);
    }
    return {};
  },
  elevenlabs: async (path) => {
    const spec = JSON.parse(await (elevenLabs ??= read('https://api.elevenlabs.io/openapi.json')));
    const content = spec.paths?.[path]?.post?.requestBody?.content ?? {};
    return compact((content['application/json'] ?? content['multipart/form-data'])?.schema, spec);
  },
};

const text = (value) => JSON.stringify(value);
/** `breaks`: the app may send something that is refused now, or miss something. `news`: the rest. */
export const driftOf = (before, after, at = '') => {
  const found = [];
  const say = (kind, what) => found.push({ kind, text: `${at || '(the whole request)'}: ${what}` });
  if (text(before.type) !== text(after.type)) say('breaks', `type ${text(before.type) ?? 'any'} → ${text(after.type) ?? 'any'}`);
  const values = ({ enum: list, const: only }) => list ?? (only === undefined ? undefined : [only]);
  const [had, has] = [values(before), values(after)];
  if (has && !had) say('breaks', `only ${has.map(text).join(', ')} now`);
  else if (had && has) {
    const [gone, added] = [had.filter((value) => !has.includes(value)), has.filter((value) => !had.includes(value))];
    if (gone.length) say('breaks', `no longer takes ${gone.map(text).join(', ')}`);
    if (added.length) say('news', `also takes ${added.map(text).join(', ')}`);
  } else if (had) say('news', 'takes any value now');
  for (const [name, isTighter] of [['minimum', (a, b) => b > a], ['exclusiveMinimum', (a, b) => b > a], ['minLength', (a, b) => b > a], ['minItems', (a, b) => b > a], ['maximum', (a, b) => b < a], ['exclusiveMaximum', (a, b) => b < a], ['maxLength', (a, b) => b < a], ['maxItems', (a, b) => b < a]]) {
    const [old, now] = [before[name], after[name]];
    if (old !== now) say(now !== undefined && (old === undefined || isTighter(old, now)) ? 'breaks' : 'news', `${name} ${old ?? 'none'} → ${now ?? 'none'}`);
  }
  if (before.pattern !== after.pattern) say(after.pattern ? 'breaks' : 'news', `pattern ${before.pattern ?? 'none'} → ${after.pattern ?? 'none'}`);
  if (!before.nullable !== !after.nullable) say(after.nullable ? 'news' : 'breaks', after.nullable ? 'takes null now' : 'no longer takes null');
  // What the app leaves out is this.
  if (text(before.default) !== text(after.default)) say('breaks', `default ${text(before.default) ?? 'none'} → ${text(after.default) ?? 'none'}`);
  const [old, now] = [before.properties ?? {}, after.properties ?? {}];
  const nameAt = (name) => (at ? `${at}.${name}` : name);
  for (const name of new Set([...Object.keys(old), ...Object.keys(now)])) {
    const [was, is] = [before.required?.includes(name), after.required?.includes(name)];
    if (!Object.hasOwn(now, name)) found.push({ kind: 'breaks', text: `${nameAt(name)}: removed` });
    else if (!Object.hasOwn(old, name)) found.push({ kind: is ? 'breaks' : 'news', text: `${nameAt(name)}: new${is ? ' and required' : ''}` });
    else {
      if (!was !== !is) found.push({ kind: is ? 'breaks' : 'news', text: `${nameAt(name)}: ${is ? 'required now' : 'no longer required'}` });
      found.push(...driftOf(old[name], now[name], nameAt(name)));
    }
  }
  // A form can ask for a field that is described outside it.
  for (const name of new Set([...(before.required ?? []), ...(after.required ?? [])])) {
    if (Object.hasOwn(old, name) || Object.hasOwn(now, name) || before.required?.includes(name) === after.required?.includes(name)) continue;
    if (!before.required?.includes(name)) found.push({ kind: 'breaks', text: `${nameAt(name)}: required now` });
    else if (!after.required?.includes(name)) found.push({ kind: 'news', text: `${nameAt(name)}: no longer required` });
  }
  if (before.items || after.items) found.push(...driftOf(before.items ?? {}, after.items ?? {}, `${at}[]`));
  for (const name of ['anyOf', 'oneOf', 'allOf']) if (text(before[name]) !== text(after[name])) {
    // In any order: the forms that are the same on both sides say nothing.
    const [was, is] = [before[name] ?? [], after[name] ?? []].map((forms) => forms.map(text));
    const [a, b] = [(before[name] ?? []).filter((_, index) => !is.includes(was[index])), (after[name] ?? []).filter((_, index) => !was.includes(is[index]))];
    if (a.length === b.length) a.forEach((entry, index) => found.push(...driftOf(entry, b[index], at)));
    else say(!a.length && was.length && name !== 'allOf' ? 'news' : 'breaks', `${name}: ${was.length} forms → ${is.length}`);
  }
  return found;
};

const main = async () => {
  const isCheck = process.argv.includes('--check');
  const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] ?? '' : '';
  const names = schemaNames().filter((name) => name.includes(only));
  let kept = {};
  try { kept = JSON.parse(readFileSync(TARGET, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (!names.length) throw new Error(`No model has "${only}" in its name.`);
  const next = only ? { ...kept } : {};
  const failed = [];
  let breaks = 0;
  if (!only) for (const name of Object.keys(kept).filter((name) => !names.includes(name))) { console.log(`- ${name}: in the copy, and no longer in the app`); breaks += 1; }
  const waiting = [...names];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let name = waiting.shift(); name; name = waiting.shift()) {
      const [provider, id] = name.split(' ');
      let schema;
      let drift;
      try {
        schema = await readers[provider](id);
        if (!Object.keys(schema.properties ?? {}).length) throw new Error('its page has no input schema');
        drift = kept[name] && driftOf(kept[name], schema);
      } catch (error) {
        if (kept[name]) next[name] = kept[name];
        failed.push(plain(`${name}: ${error.message}`));
        if (error.isGone) breaks += 1;
        continue;
      }
      next[name] = schema;
      if (!drift) { console.log(`+ ${name}: not in the baseline yet`); breaks += 1; continue; }
      if (drift.length) console.log(`${name}\n${drift.map(({ kind, text: line }) => `  ${kind === 'breaks' ? '!' : ' '} ${plain(line)}`).join('\n')}`);
      breaks += drift.filter(({ kind }) => kind === 'breaks').length;
    }
  }));
  if (failed.length) console.log(`Could not be read:\n${failed.sort().map((line) => `  ${line}`).join('\n')}`);
  console.log(`${names.length} models read, ${breaks} changes to look at (!, +, -), ${failed.length} not read. Nothing was generated.`);
  if (isCheck) { process.exitCode = breaks || failed.length ? 1 : 0; return; }
  const lines = Object.entries(next).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, schema]) => `${text(name)}: ${text(schema)}`);
  writeFileSync(TARGET, `{\n${lines.join(',\n')}\n}\n`);
  console.log(`Written: ${TARGET}`);
};

if (process.argv[1]?.endsWith('update-provider-schemas.mjs') && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
