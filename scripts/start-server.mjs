/** `npm start`: the browser version on this computer. Builds it first when it is not there, or is older than its sources (#122). */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installedFfmpegProblem } from './check-ffmpeg.mjs';

/** What the two builds are made of. */
const SOURCES = ['src', 'server', 'public', 'index.html', 'index.css', 'package.json', 'package-lock.json', 'vite.config.ts', 'tsconfig.json', 'scripts/build-server.js'];
const BUILT = ['dist/index.html', 'dist-server/main.js'];

const newestOf = (path) => {
  const stats = statSync(path, { throwIfNoEntry: false });
  if (!stats) return 0;
  // A folder changes when a file of it goes away.
  return stats.isDirectory() ? Math.max(stats.mtimeMs, ...readdirSync(path).map((name) => newestOf(join(path, name)))) : stats.mtimeMs;
};

export const needsBuild = (root) => {
  const built = BUILT.map((name) => statSync(join(root, name), { throwIfNoEntry: false })?.mtimeMs ?? 0);
  return Math.min(...built) < Math.max(1, ...SOURCES.map((name) => newestOf(join(root, name))));
};

const start = () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 18)) { console.error(`This app needs Node.js 22.18 or newer, and this is ${process.versions.node}. Get it from https://nodejs.org`); process.exit(1); }
  if (!existsSync(join(root, 'node_modules/vite'))) { console.error('First: npm install'); process.exit(1); }
  const problem = installedFfmpegProblem();
  if (problem) { console.error(problem); process.exit(1); }
  if (needsBuild(root)) {
    console.log('Building the app. The next start is faster.');
    for (const args of [[join(root, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'error'], [join(root, 'scripts/build-server.js')]]) {
      const { status } = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
      if (status !== 0) process.exit(status ?? 1);
    }
  }
  createRequire(import.meta.url)(join(root, 'dist-server/main.js'));
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) start();
