#!/usr/bin/env node
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { testNetworkEnv, networkAttempts } from '../tests/support/test-network.mjs';

const root = process.cwd();
const testFiles = [];

const walk = (dir, predicate) => {
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const stats = statSync(fullPath);
    if (stats.isDirectory()) {
      walk(fullPath, predicate);
      continue;
    }
    if (stats.isFile() && predicate(entry, fullPath)) {
      testFiles.push(relative(root, fullPath));
    }
  }
};

walk(join(root, 'src'), (entry) => entry.endsWith('.test.ts') || entry.endsWith('.test.tsx'));
walk(join(root, 'electron'), (entry) => entry.endsWith('.test.js'));
walk(join(root, 'server'), (entry) => entry.endsWith('.test.ts'));

testFiles.sort();

if (testFiles.length === 0) {
  console.error('No test files found.');
  process.exit(1);
}

// Extra arguments go to node, for example the reporters of CI.
const env = testNetworkEnv();
const result = spawnSync(process.execPath, ['--test', ...process.argv.slice(2), ...testFiles], {
  cwd: root,
  stdio: 'inherit',
  env,
});

const attempts = networkAttempts(env);
if (attempts.length) console.error(`\nThe tests tried to use the network (refused):\n${attempts.join('\n')}`);
process.exit(attempts.length ? 1 : result.status ?? 1);
