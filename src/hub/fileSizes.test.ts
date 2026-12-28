import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** #114: Project Hub was one file of 24,000 lines. Split a file before it goes over, by what it does. */
const MOST_LINES = 830;

test('no file of Project Hub grows past what can be read in one go', () => {
  const folder = import.meta.dirname;
  const long = readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name) && !name.includes('.test.'))
    .map((name) => ({ name, lines: readFileSync(join(folder, name), 'utf8').split('\n').length }))
    .filter(({ lines }) => lines > MOST_LINES);
  assert.deepEqual(long, []);
});
