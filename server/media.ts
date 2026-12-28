/** Files of the open projects for the player (#116): by parts, so that a long take can be scrubbed, and never as a page of the app. */
import { createHmac, randomBytes } from 'node:crypto';
import { readFile, realpath, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { openPlainFile } from './services/project-paths.js';
import { Refused } from './guards.ts';

export const TYPES: Record<string, string | undefined> = {
  __proto__: null as never,
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif',
};
/**
 * A browser opens six connections to a server, for all its tabs, and a paused player keeps its own. So a player that asks
 * for "the rest" gets the next part, and asks again when it needs more.
 */
const PART = 4 * 1024 * 1024;

/** `bytes=a-b`, `bytes=a-` or `bytes=-last`. Null: the whole file; 'none': there is nothing there. */
export const rangeOf = (header: string | null, size: number): { from: number; to: number } | 'none' | null => {
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(header ?? '') ?? [];
  if (first === undefined || (!first && !last)) return null;
  if (!first && Number(last) > PART) return null; // its end is what was asked for, and a part would not reach it
  const from = first ? Number(first) : Math.max(0, size - Number(last));
  if (from >= size || (first && last && Number(last) < from) || (!first && Number(last) === 0)) return 'none';
  return { from, to: Math.min(size - 1, first && last ? Number(last) : size - 1, from + PART - 1) };
};

const MOST_WHOLE = 100 * 1024 * 1024;
/** A file of a project, whole. */
export const readWhole = async (path: string, assertReadable: (path: string) => void) => {
  assertReadable(path);
  const real = await realpath(path);
  assertReadable(real);
  const { file, stats } = await openPlainFile(real);
  try { if (stats.size > MOST_WHOLE) throw new Error('This file is too large.'); return await file.readFile(); } finally { await file.close(); }
};

/** What the ids of the folders are made from, the same at each start: a page that was open goes on playing (#152). */
export const mediaSecret = async (dataFolder: string): Promise<Buffer> => {
  const file = join(dataFolder, 'media-ids');
  const known = await readFile(file).catch(() => null);
  if (known?.length === 32) return known;
  const made = randomBytes(32);
  await writeFile(file, made, { mode: 0o600 }).catch((error) => console.warn('[media] the addresses of this start are not kept', error));
  return made;
};

/** `assertReadable` throws for a file that may not be read, also by where its links lead. */
export const createMedia = ({ assertReadable, secret = randomBytes(32) }: { assertReadable: (path: string) => void; secret?: Buffer }) => {
  const idOf = new Map<string, string>();
  const folderOf = new Map<string, string>();
  return {
    /** The id of a folder in the addresses of its files. They are served from when the project is opened. */
    serve: (folder: string) => {
      const full = resolve(folder);
      let id = idOf.get(full);
      if (!id) { id = createHmac('sha256', secret).update(full).digest('base64url').slice(0, 22); idOf.set(full, id); folderOf.set(id, full); }
      return id;
    },
    folderOf: (id: string) => folderOf.get(id),
    read: async (id: string, encodedPath: string, headers: Headers, isHead = false): Promise<Response> => {
      const folder = folderOf.get(id);
      let names: string[] = [];
      try { names = encodedPath.split('/').map(decodeURIComponent); } catch { /* below */ }
      if (!folder || !names.length || names.some((name) => name === '' || name === '.' || name === '..' || /[\\/\0]/.test(name))) throw new Refused(404, 'There is no such file.');
      const path = join(folder, ...names);
      const check = (file: string) => { try { assertReadable(file); } catch { throw new Refused(403, 'This file is outside the project.'); } };
      check(path); // before its links are followed
      const real = await realpath(path).catch(() => { throw new Refused(404, 'There is no such file.'); });
      check(real);
      const { file, stats } = await openPlainFile(real).catch(() => { throw new Refused(404, 'There is no such file.'); });
      let isStreaming = false;
      try {
        const type = TYPES[extname(real).slice(1).toLowerCase()];
        const etag = `"${stats.size.toString(36)}-${Math.round(stats.mtimeMs).toString(36)}"`;
        const answer: Record<string, string> = {
          'Content-Type': type ?? 'application/octet-stream',
          ...(type ? {} : { 'Content-Disposition': 'attachment' }),
          'Content-Security-Policy': "default-src 'none'; sandbox",
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'private, no-cache',
          ETag: etag,
        };
        if (headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: answer });
        const ifRange = headers.get('if-range');
        const range = ifRange && ifRange !== etag ? null : rangeOf(headers.get('range'), stats.size);
        if (range === 'none') return new Response(null, { status: 416, headers: { ...answer, 'Content-Range': `bytes */${stats.size}` } });
        const { from, to } = range ?? { from: 0, to: stats.size - 1 };
        answer['Content-Length'] = String(to - from + 1);
        if (range) answer['Content-Range'] = `bytes ${from}-${to}/${stats.size}`;
        const status = range ? 206 : 200;
        if (isHead || stats.size === 0) return new Response(null, { status, headers: answer });
        isStreaming = true;
        const stream = file.createReadStream({ start: from, end: to, highWaterMark: 256 * 1024 }); // it closes the file
        return new Response(Readable.toWeb(stream) as ReadableStream, { status, headers: answer });
      } finally {
        if (!isStreaming) await file.close();
      }
    },
  };
};
