/**
 * What the desktop app kept in its page (#122): Chromium's Local Storage, a LevelDB folder, read as it is on the disk. Nothing
 * is written or locked, so the app can be open. Format: github.com/google/leveldb/blob/main/doc (table_format, log_format).
 */
import { constants } from 'node:fs';
import { open, readdir } from 'node:fs/promises';
import { join } from 'node:path';

const MB = 1024 * 1024;
const MOST_FILE = 128 * MB;
const MOST_FILES = 500;
/** Of all the files together, unpacked: a small file can name one block a thousand times. */
const MOST_BYTES = 512 * MB;
const MOST_ENTRIES = 500_000;
const BLOCK = 32 * 1024;
const TABLE = 0xdb4775248b80fb57n;

type Entry = { key: Buffer; value: Buffer | null; order: bigint };
class Broken extends Error {}
const createBudget = () => {
  let [bytes, entries] = [0, 0];
  return (more: number, isEntry = false) => {
    bytes += more;
    if (isEntry) entries += 1;
    if (bytes > MOST_BYTES || entries > MOST_ENTRIES) throw new Error('The settings of the desktop app are larger than expected.');
  };
};
type Spend = ReturnType<typeof createBudget>;

/** A place in some bytes that never leaves them. */
const reader = (bytes: Buffer, at = 0) => {
  const take = (length: number) => {
    if (length < 0 || at + length > bytes.length) throw new Broken('It ends too soon.');
    at += length;
    return bytes.subarray(at - length, at);
  };
  const number = () => {
    let value = 0;
    for (let shift = 0; shift < 49; shift += 7) {
      const [byte] = take(1);
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
    }
    throw new Broken('A number is too long.');
  };
  return { take, number, text: () => take(number()), isAtEnd: () => at >= bytes.length };
};

/** Snappy, the compression of the tables. */
export const unsnappy = (packed: Buffer, spend: Spend = createBudget()): Buffer => {
  const from = reader(packed);
  const size = from.number();
  if (size > MOST_FILE) throw new Broken('A block is too large.');
  spend(size);
  const out = Buffer.alloc(size);
  let end = 0;
  while (!from.isAtEnd()) {
    const [tag] = from.take(1);
    let length = (tag >> 2) + 1;
    if ((tag & 3) === 0) {
      if (length > 60) length = from.take(length - 60).reduce((sum, byte, index) => sum + byte * 256 ** index, 0) + 1;
      if (end + length > size) throw new Broken('A block does not fit.');
      from.take(length).copy(out, end);
      end += length;
      continue;
    }
    let back: number;
    if ((tag & 3) === 1) { length = ((tag >> 2) & 7) + 4; back = ((tag >> 5) << 8) + from.take(1)[0]; } else back = (tag & 3) === 2 ? from.take(2).readUInt16LE() : from.take(4).readUInt32LE();
    if (!back || back > end || end + length > size) throw new Broken('A block does not fit.');
    for (const stop = end + length; end < stop; end += 1) out[end] = out[end - back]; // it can repeat what it writes
  }
  if (end !== size) throw new Broken('A block is not whole.');
  return out;
};

const entriesOfBlock = (block: Buffer, spend: Spend) => {
  if (block.length < 4) throw new Broken('A block is not whole.');
  const end = block.length - 4 - 4 * block.readUInt32LE(block.length - 4);
  if (end < 0) throw new Broken('A block is not whole.');
  const from = reader(block.subarray(0, end));
  const found: Array<{ key: Buffer; value: Buffer }> = [];
  let key = Buffer.alloc(0);
  while (!from.isAtEnd()) {
    const [shared, own, length] = [from.number(), from.number(), from.number()];
    if (shared > key.length) throw new Broken('A name is not whole.');
    spend(shared + own, true);
    key = Buffer.concat([key.subarray(0, shared), from.take(own)]);
    found.push({ key, value: from.take(length) });
  }
  return found;
};

const entriesOfTable = (file: Buffer, spend: Spend): Entry[] => {
  if (file.length < 48 || file.readBigUInt64LE(file.length - 8) !== TABLE) throw new Broken('This is not a table.');
  const read = new Set<number>();
  const blockAt = (handle: ReturnType<typeof reader>) => {
    const [start, size] = [handle.number(), handle.number()];
    if (read.has(start)) throw new Broken('A block is named twice.');
    read.add(start);
    const from = reader(file, start);
    const [body, [kind]] = [from.take(size), from.take(1)];
    if (kind > 1) throw new Broken('A block has an unknown compression.');
    return entriesOfBlock(kind ? unsnappy(body, spend) : body, spend);
  };
  const footer = reader(file.subarray(file.length - 48));
  footer.number(); footer.number(); // of the filters
  return blockAt(footer).flatMap(({ value }) => blockAt(reader(value))).map(({ key, value }) => {
    if (key.length < 8) throw new Broken('A name is not whole.');
    const order = key.readBigUInt64LE(key.length - 8);
    return { key: key.subarray(0, -8), value: order & 1n ? value : null, order: order >> 8n };
  });
};

/** What was written since the last table. The end can be half written. */
const entriesOfLog = (file: Buffer, spend: Spend): Entry[] => {
  const found: Entry[] = [];
  let parts: Buffer[] = [];
  for (let at = 0; at + 7 <= file.length;) {
    if (BLOCK - (at % BLOCK) < 7) { at += BLOCK - (at % BLOCK); continue; }
    const [length, kind] = [file.readUInt16LE(at + 4), file[at + 6]];
    const body = file.subarray(at + 7, at + 7 + length);
    at += 7 + length;
    if (kind < 1 || kind > 4 || body.length < length) break;
    if (kind <= 2) parts = []; else if (!parts.length) break;
    parts.push(body);
    if (kind === 2 || kind === 3) continue;
    try {
      const batch = Buffer.concat(parts);
      parts = [];
      if (batch.length < 12) break;
      const first = batch.readBigUInt64LE(0);
      const from = reader(batch, 12);
      const written: Entry[] = [];
      for (let index = 0n; !from.isAtEnd(); index += 1n) {
        const [isValue] = from.take(1);
        spend(0, true);
        if (isValue > 1) throw new Broken('An entry is of an unknown kind.');
        written.push({ key: from.text(), value: isValue ? from.text() : null, order: first + index });
      }
      if (written.length !== batch.readUInt32LE(8)) break; // all of it or nothing
      for (const entry of written) found.push(entry);
    } catch (error) { if (!(error instanceof Broken)) throw error; break; }
  }
  return found;
};

/** A name or a value: its first byte says how the rest is written. */
const textOf = (bytes: Buffer) => bytes.subarray(1).toString(bytes[0] === 0 ? 'utf16le' : 'latin1');

/** Every value of the page at `origin` ("file://" for the installed app), by its name. Null: there is no such folder. */
export const readLocalStorage = async (folder: string, origins: readonly string[]): Promise<Map<string, Map<string, string>> | null> => {
  const names = await readdir(folder).catch((error) => { if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null; throw error; });
  if (!names) return null;
  const newest = new Map<string, Entry>();
  const files = names.filter((name) => /^\d+\.(ldb|sst|log)$/.test(name));
  if (files.length > MOST_FILES) throw new Error('The settings of the desktop app have more files than expected.');
  const spend = createBudget();
  for (const name of files) {
    let bytes: Buffer;
    try {
      const file = await open(join(folder, name), constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0)); // a pipe would wait for ever
      try {
        const stats = await file.stat();
        if (!stats.isFile()) continue;
        spend(stats.size);
        if (stats.size > MOST_FILE) throw new Error('The settings of the desktop app are larger than expected.');
        bytes = await file.readFile();
      } finally { await file.close(); }
    } catch (error) { if (['ENOENT', 'ELOOP'].includes((error as NodeJS.ErrnoException).code!)) continue; throw error; } // the open app has just put it together with others; or it is a link, which it never makes
    let entries: Entry[];
    try { entries = name.endsWith('.log') ? entriesOfLog(bytes, spend) : entriesOfTable(bytes, spend); } catch (error) {
      if (error instanceof Broken) throw new Error(`The settings of the desktop app cannot be read (${name}). Close the desktop app and try again.`);
      throw error;
    }
    for (const entry of entries) {
      const key = entry.key.toString('latin1');
      const known = newest.get(key);
      if (!known || known.order < entry.order) newest.set(key, entry);
    }
  }
  return new Map(origins.map((origin) => {
    const start = `_${origin}\0`;
    return [origin, new Map([...newest.values()].filter(({ key, value }) => value?.length && key.length > start.length && key.toString('latin1', 0, start.length) === start)
      .map(({ key, value }) => [textOf(key.subarray(start.length)), textOf(value!)]))];
  }));
};
