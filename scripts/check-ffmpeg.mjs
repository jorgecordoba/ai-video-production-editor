/**
 * The FFmpeg that ffmpeg-static downloads when it is installed is not in package-lock.json, so it is compared here with the
 * one this app was made with (#279). After a new version of ffmpeg-static, the new hashes are those that GitHub shows for the
 * files without ".gz" of its release.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** SHA-256 of release b6.1.1 (ffmpeg-static 5.3.0). */
export const KNOWN = {
  'darwin-arm64': 'a90e3db6a3fd35f6074b013f948b1aa45b31c6375489d39e572bea3f18336584',
  'darwin-x64': 'ebdddc936f61e14049a2d4b549a412b8a40deeff6540e58a9f2a2da9e6b18894',
  'linux-arm': '0afba4a11110e6e402053e0fc14c33a7eb207d7a588688ae87dba471a0f06c71',
  'linux-arm64': '6bb182d0d75d23028db82e9e4f723ca69b853d055698486e6984ddb2c06fb8ce',
  'linux-ia32': 'c6472eb993612db72ca50893a34137ba11173e60a1a4c028d4660a3f755d2490',
  'linux-x64': 'e7e7fb30477f717e6f55f9180a70386c62677ef8a4d4d1a5d948f4098aa3eb99',
  'win32-x64': '04e1307997530f9cf2fe35cba2ca7e8875ca91da02f89d6c7243df819c94ad00',
};

/** Why it must not run, or null. Without the file there is nothing to run: the app says that by itself. */
export const ffmpegProblem = (path, platform = `${process.platform}-${process.arch}`) => {
  if (!path || !existsSync(path)) return null;
  const found = createHash('sha256').update(readFileSync(path)).digest('hex');
  if (found === KNOWN[platform]) return null;
  return `The FFmpeg in ${path} is not the one this app was made with, so nothing was started.\nDelete the folder node_modules/ffmpeg-static and run: npm install\nIf it says this again, do not use it, and open an issue. (${platform}, SHA-256 ${found})`;
};

/** FFMPEG_BIN: a program that the user chose. */
export const installedFfmpegProblem = () => (process.env.FFMPEG_BIN ? null : ffmpegProblem(createRequire(import.meta.url)('ffmpeg-static')));

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problem = installedFfmpegProblem();
  if (problem) { console.error(problem); process.exit(1); }
}
