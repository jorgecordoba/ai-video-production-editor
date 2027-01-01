/**
 * The files that FFmpeg reads, held open from their check to the end (#271). FFmpeg opens a file by its name, later, and in a folder
 * that others can write to that name can be a link to a private file by then. On Linux it is given the open file itself;
 * elsewhere the names are looked at again when it ends, and what it made of another file is thrown away.
 */
const fs = require('fs');
const { openPlainFile } = require('./project-paths');
const { realPathOf } = require('./file-access');

const createHeldFiles = (guard) => {
  const held = new Map();
  const hold = async (source) => {
    const known = held.get(source);
    if (known) return known.name;
    const real = await realPathOf(source);
    guard.assertReadable(real);
    const { file, stats } = await openPlainFile(real);
    const name = process.platform === 'linux' ? `/proc/${process.pid}/fd/${file.fd}` : real;
    held.set(source, { file, real, stats, name });
    return name;
  };
  return {
    hold,
    /** Throws when a name leads to another file than the one that was checked. */
    assertSame: async () => {
      if (process.platform === 'linux') return;
      for (const [source, { real, stats }] of held) {
        const now = await fs.promises.stat(source).catch(() => null);
        if (!now || now.ino !== stats.ino || now.dev !== stats.dev || (await realPathOf(source)) !== real) throw new Error('A file was changed for another one while it was read, so nothing was made. Try again.');
      }
    },
    close: async () => { await Promise.all([...held.values()].map(({ file }) => file.close().catch(() => undefined))); held.clear(); },
  };
};

module.exports = { createHeldFiles };
