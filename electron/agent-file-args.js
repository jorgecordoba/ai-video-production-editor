// The files and folders an agent names in a tool call.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const MEDIA_PATH_KEY = /^(file|image|video|audio|sketch|mask|frame|startFrame|endFrame)Path$/;
const FOLDER_KEY = /^(folder|directory|projectFolder|outputFolder)(Path)?$/;
const expandHome = (value) => path.resolve(value.replace(/^~(?=$|\/)/, os.homedir()));

/** Local media files become file:// URLs the renderer can load (the page is a file:// one, or runs with webSecurity off in development); folders get ~ expanded. */
const resolveFileArgs = (args, guard) => {
  if (!args || typeof args !== 'object') return args || {};
  const out = Array.isArray(args) ? [...args] : { ...args };
  for (const [key, value] of Object.entries(out)) {
    if (typeof value === 'string' && value && MEDIA_PATH_KEY.test(key) && !/^(https?|data|file|blob):/i.test(value)) {
      const absolute = expandHome(value);
      guard.assertReadable(absolute); // before the disk, or another computer, is touched
      if (!fs.existsSync(absolute)) throw new Error(`File not found: ${absolute}`);
      out[key] = pathToFileURL(absolute).href;
    } else if (typeof value === 'string' && value && FOLDER_KEY.test(key)) {
      const folder = expandHome(value);
      guard.assertKnownComputer(folder);
      out[key] = folder;
    } else if (value && typeof value === 'object') {
      out[key] = resolveFileArgs(value, guard);
    }
  }
  return out;
};

module.exports = { resolveFileArgs };
