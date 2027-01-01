/**
 * The timeline for DaVinci Resolve (#117): FCPXML, OTIO and the list of the files they use, in the project's `deliver` folder.
 * The media stay where they are: the files name them as the computer with Resolve sees them.
 */
const fs = require('fs/promises');
const path = require('path');
const { randomBytes } = require('crypto');
const { buildHandoff, RESOLVE_FORMATS } = require('../../src/utils/resolveFiles.ts');
const { filmName } = require('../../src/utils/filmSettings.ts');
const { projectFileUrl, projectRelativePath } = require('../../src/utils/fileUrl.ts');
const { onHost } = require('../../src/utils/hostFolder.ts');
const { realPathOf } = require('./file-access');
const { inCheckedFolder } = require('./project-file');

const FOLDER = 'deliver';
/** A page can send anything: no project comes near this. */
const MOST = 100_000;
const list = (value) => {
  if (!Array.isArray(value)) return [];
  if (value.length > MOST) throw new Error('The project is too large for this.');
  return value.filter((entry) => entry && typeof entry === 'object');
};
const text = (value) => (typeof value === 'string' ? value : '');

/** `look({ folderPath, path, url })`: whether a file is there, and what it is, measured. `guard`: of the files the app may write. `around`: where the projects are outside this container. */
const createHandoff = ({ look, guard, around = null }) => {
  let isBusy = false; // it measures every file with FFmpeg

  return async ({ folderPath, project, formats, settings, hostFolder, includeText } = {}, sender, signal) => {
    if (typeof folderPath !== 'string' || !path.isAbsolute(folderPath)) throw new Error('Save the project first: the files go to its deliver folder.');
    if (!Array.isArray(formats) || !formats.length || new Set(formats).size !== formats.length || formats.some((format) => !RESOLVE_FORMATS.includes(format))) throw new Error(`The formats are ${RESOLVE_FORMATS.join(' and ')}.`);
    const name = filmName(text(settings?.filename), null, folderPath);
    const folder = path.join(folderPath, FOLDER);
    // Each has its list: two made at different times can lead to different places.
    const fileNames = [...formats.map((format) => `${name}.${format}`), ...formats.map((format) => `${name}.${format}.paths.json`)];
    const mayWrite = async () => {
      for (const fileName of fileNames) guard.assertWritable(path.join(folder, fileName));
      await guard.allowInside?.(folderPath, folder, sender);
      for (const fileName of fileNames) if ((await fs.lstat(path.join(folder, fileName)).catch(() => null))?.isDirectory()) throw new Error(`There is a folder named ${fileName} in ${FOLDER}. Nothing was written.`);
    };
    const write = async () => {
      const folderUrl = projectFileUrl(folderPath, '');
      const { files, paths } = await buildHandoff(formats, { name, width: Number(settings?.width) || 1920, height: Number(settings?.height) || 1080, fps: Number(settings?.fps) || 24, hostFolder: text(hostFolder).trim() || onHost(around, folderPath) || '', around },
        { mediaItems: list(project?.mediaItems), timelineClips: list(project?.timelineClips), timelineTracks: list(project?.timelineTracks), markers: list(project?.markers) }, folderPath, {
          projectPath: (url) => projectRelativePath(url, folderUrl),
          look: ({ path: inside, url }) => { signal?.throwIfAborted(); return look({ folderPath, path: inside, url }); },
        });
      signal?.throwIfAborted();

      await mayWrite(); // a folder may have changed meanwhile
      await fs.mkdir(folder, { recursive: true });
      // With its links followed once, and held until the last name: it can become a link to another place at any moment (#272).
      const real = await realPathOf(folder);
      for (const fileName of fileNames) guard.assertWritable(path.join(real, fileName));
      await guard.allowInside?.(folderPath, real, sender);
      const contents = [...files.map((file) => file.text), ...formats.map(() => paths)];
      await inCheckedFolder(real, async (held, fsHere) => {
        const partials = fileNames.map(() => path.join(held, `.${randomBytes(6).toString('hex')}.partial`));
        const replaced = [];
        try {
          // All of them whole before the first one takes the place of an earlier file, or of a link with its name.
          for (const [index, partial] of partials.entries()) await fs.writeFile(partial, contents[index], { flag: 'wx' });
          for (const [index, fileName] of fileNames.entries()) {
            const target = path.join(held, fileName);
            const isThere = await fs.lstat(target).then(() => true, () => false);
            if (isThere) await fsHere.rename(target, `${partials[index]}.earlier`);
            replaced.push({ target, earlier: isThere ? `${partials[index]}.earlier` : null });
            await fsHere.rename(partials[index], target);
          }
        } catch (error) {
          // All of them or none: another program may hold one of the earlier files.
          for (const { target, earlier } of replaced.splice(0)) await (earlier ? fsHere.rename(earlier, target) : fs.rm(target, { force: true })).catch(() => undefined);
          throw error;
        } finally {
          for (const partial of partials) await fs.rm(partial, { force: true });
          for (const { earlier } of replaced) if (earlier) await fs.rm(earlier, { force: true }).catch(() => undefined);
        }
      });
      return { files: fileNames.map((fileName) => `${FOLDER}/${fileName}`), notes: files.map(({ note }) => note), ...(includeText === true ? { texts: files.map((file) => file.text) } : {}) };
    };
    await mayWrite(); // before the work. It can wait for the user, and nobody else waits for that

    if (isBusy) throw new Error('Another file for Resolve is being made. Try again when it ends.');
    isBusy = true;
    try {
      return await write();
    } finally { isBusy = false; }
  };
};

module.exports = { createHandoff };
