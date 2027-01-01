/**
 * What the app does for the page whatever shows it (#116): the files of the projects, FFmpeg, the local AI and the agents,
 * with the questions that protect them. The server around it (server/studioServer.ts) gives it what is its own:
 * - `ipc`: `handle(channel, (event, payload) => answer)` and `on(channel, listener)`; `event.sender` is the page that asks;
 * - `ask(sender, { title, message, detail, buttons: [no, yes], checkboxLabel })`: false, true or 'checked'. Only the user can answer it;
 * - `pick(sender, { kind: 'folder' | 'file' | 'save', title, defaultPath, filters })`: a path, or null;
 * - `windowOf(sender)`: `{ webContents }` of the page where the tools of agents run, or null;
 * - `foldersOf(paths)`: where the page finds the files an agent named, when it cannot read the disk: `[{ folderPath, projectId }]`;
 * - `openPath(folder)`, `printPdf(html)`, and `dataFolder`, `openRoots` and `documents`.
 */
const path = require('path');
const fs = require('fs/promises');
const fsSync = require('fs');
const { pathToFileURL } = require('url');
const { randomUUID } = require('crypto');
const { spawn } = require('child_process');
const { readMediaFacts } = require('./media-facts');
const { exportMasterOf, prepareVideoProxy, resolveSourcePath, setFileGuard, ffmpegBinaryPath } = require('./ffmpeg-handler');
const { isMockFile } = require('./mock/mock-media');
const { resolveProjectTarget, openPlainFile } = require('./project-paths');
const { createFileAccess, hostNameOf, isLoopback, realPathOf } = require('./file-access');
const { oneByOne, showable, escaped, createProgramConsent, createNetworkGate, createFileConsent } = require('./consent');
const { createOutputFolders, assertSameFolder, realFolderOf } = require('./output-folders');
const { findLinks, computersOf, holdsProject, someLeaves, linksOutside } = require('./project-links');
const { programEnv } = require('./agent-env');
const { createFolderOpener } = require('./open-folder');
const { registerFilmExportIpc } = require('./film-export');
const { createHandoff } = require('./resolve-handoff');
const { joinTaskJournals, writeOver } = require('./task-journal');
const { createPaidJobs } = require('./paid-jobs');
const { registerPricePagesIpc } = require('./price-pages');
const localAgents = require('./local-agents');
const agentWriter = require('./agent-writer');
const { untilRendererResets, whileRendererLives } = require('./renderer-lifecycle');
const studioMcp = require('./studio-mcp-server');
const agentConnect = require('./agent-connect');
const localAi = require('./local-ai');

const PROJECT_FOLDERS = [
  'media/images',
  'media/images/references',
  'media/images/avatars',
  'media/images/storyboards',
  'media/videos',
  'media/videos/storyboards',
  'media/audio',
  'scripts',
  'exports',
];

/** `mayMake(folder)`: false for one that is not to be made. */
const ensureProjectFolders = async (rootPath, mayMake = async () => true) => {
  await Promise.all(PROJECT_FOLDERS.map(async (folder) => {
    // Nothing is made through a link before the user is asked (#85); media on another disk is a normal way to work (#20).
    const isLink = !isMediaPath(folder) && (await fs.lstat(path.join(rootPath, folder)).catch(() => null))?.isSymbolicLink();
    if (!isLink && await mayMake(path.join(rootPath, folder))) await fs.mkdir(path.join(rootPath, folder), { recursive: true });
  }));
};
const isMediaPath = (relativePath) => /^media\//i.test(relativePath);

const {
  PROJECT_FILE_NAME,
  PROJECT_FILE_BACKUP_NAME,
  projectFilePath,
  projectBackupFilePath,
  parseProjectJson,
  readOwnFile,
  readProjectFile,
  assertBinaryTarget,
  PENDING_TASKS_NAME,
  assertMayReplaceProject,
  assertOwnName,
  isFileOfApp,
  writeInCheckedFolder,
  inCheckedFolder,
  assertFolderNotNewer,
  prepareProjectSave,
  inTurn,
  writeProjectJsonNow,
  openProjectFile,
  repairProjectFile,
} = require('./project-file');
const { messageOfError } = require('./disk-errors');
const { applyPulledFiles, clearPulledFiles, fingerprintProjectFile, stagePulledFile } = require('./cloud-files');

const createStudioServices = ({ ipc, dataFolder, openRoots, documents, providerMode, ask: askUser, pick, openPath, printPdf, version, windowOf, foldersOf, isInRoots = (_real) => true, around }) => {
  /** What a project may make the app read (file-access.js). The data and temp folders sit under private ones. */
  const fileAccess = createFileAccess({
    storePath: path.join(dataFolder, 'known-computers.json'),
    // Not the whole data folder: it also keeps the token of Connect an agent and the browser's own files.
    ownFolders: ['media-cache', 'voice-samples'].map((name) => path.join(dataFolder, name)),
    openRoots,
  });

  const MAX_COMPUTERS = 20;

  /**
   * The computers something points to, before anything of it loads: asks the user (`mayAsk`) or refuses. Every
   * name is shown, because the answer is kept for all of them.
   */
  const allowComputers = async (event, computers, { mayAsk, what }) => {
    if (!computers.length) return;
    if (computers.length > MAX_COMPUTERS) throw new Error(`This ${what} points to ${computers.length} other computers, so it was not opened.`);
    const names = computers.join(', ');
    if (!mayAsk) throw new Error(`This ${what} points to other computers (${names}). Open it to decide whether to allow them.`);
    const yes = await askUser(event.sender, {
      buttons: ['Cancel', `Open ${what}`],
      title: `This ${what} uses other computers`,
      message: `This ${what} has files or addresses on ${computers.length === 1 ? 'another computer' : 'other computers'}:`,
      detail: `${computers.map((name) => `"${name}"`).join('\n')}\n\nOpening it connects to them, and Windows may send them your sign-in. Open it only if you know them. The app will not ask again for the same ones.`,
    });
    if (!yes) throw new Error(`Not opened: this ${what} points to other computers (${names}).`);
    fileAccess.trust(computers);
  };

  /** Only Windows contacts a computer by following a link, and not all the links of this folder could be read. */
  const uncheckedFolders = new Set();
  const allowUncheckedLinks = async (event, folderPath, { mayAsk }) => {
    if (process.platform !== 'win32' || uncheckedFolders.has(folderPath)) return;
    if (!mayAsk) throw new Error('Part of this project folder could not be checked. Open the project to decide.');
    const yes = await askUser(event.sender, {
      buttons: ['Cancel', 'Open project'],
      title: 'Part of this project could not be checked',
      message: 'Open this project without checking all its files?',
      detail: `${folderPath}\n\nThe folder has too many files, or some that cannot be listed. A link among them could lead to another computer, and Windows may send it your sign-in. Open it only if you know where the project comes from.`,
    });
    if (!yes) throw new Error('Not opened: part of the project folder could not be checked.');
    uncheckedFolders.add(folderPath);
  };

  const openFolder = createFolderOpener({ openPath, assertKnownComputer: fileAccess.assertKnownComputer });

  /** ComfyUI and the Python tools run what is typed in their settings, which agents can fill in too. */
  const allowProgram = createProgramConsent({
    storePath: path.join(dataFolder, 'allowed-programs.json'),
    ask: ({ kind, lines }, sender) => askUser(sender, {
      buttons: ['Cancel', `Start ${kind}`],
      title: `Start ${kind}`,
      message: `Start ${kind} on this computer?`,
      detail: `${lines.map(([label, value]) => `${label}:\n${value}`).join('\n\n')}\n\nIt runs with your user account and can do anything you can. Start it only if you recognise it: an agent can fill in these settings. The app asks again if anything here changes.`,
    }),
  });

  /** Files an agent names that are not in the project or in a folder the user opened (#80). */
  const askAboutAgentFiles = createFileConsent({
    isOpened: ({ path: file, isFolder }) => fileAccess.isOpened(file, { isFolder }),
    ask: ({ lines, total, folders, isFolder }, { sender, by }) => {
      const what = isFolder ? 'folder' : total === 1 ? 'file' : 'files';
      return askUser(sender, {
        buttons: ['Cancel', isFolder ? 'Show the folder' : `Use ${total === 1 ? 'this' : 'these'} ${what}`],
        title: 'An agent wants to use your files',
        message: isFolder ? 'Let the agent see and use the files in this folder?' : total === 1 ? 'Let the agent use this file?' : `Let the agent use these ${total} files?`,
        detail: `${lines.join('\n')}\n\nAsked by: ${by}\n\n${what === 'files' ? 'They are' : 'It is'} outside the project and the folders you opened. The agent can copy ${isFolder ? 'its files' : what === 'files' ? 'them' : 'it'} into the project or send ${what === 'file' ? 'it' : 'them'} to an AI service. If you did not ask for this, cancel.`,
        ...(isFolder ? {} : { checkboxLabel: `Do not ask again for the other files in ${folders === 1 ? 'this folder' : 'these folders'} until I close the app` }),
      });
    },
  });

  /** What is outside the folders of the server is refused without a question: a yes could not change it. */
  const allowAgentFiles = async (entries, context) => {
    const away = entries.find(({ real }) => !isInRoots(real));
    if (away) throw new Error(`${away.path} is outside the folders this server may use.`);
    return askAboutAgentFiles(entries, context);
  };

  /** Links of a project that lead out of its folder: a yes counts for all that is inside. */
  const allowLinks = createFileConsent({
    isOpened: ({ path: file, isFolder }) => fileAccess.isOpened(file, { isFolder }),
    isDeep: true,
    ask: ({ lines }, sender) => askUser(sender, {
      buttons: ['Open without them', 'Use them'],
      title: 'This project has links to other folders',
      message: 'Use the files these links lead to?',
      detail: `${lines.join('\n')}\n\nThey are outside the project. If it came from someone else, open it without them.`,
    }),
  });

  /** Originals of clips that a film may be made with, after a yes: until the server stops. */
  const originals = new Set();

  /** What may be read by its path: only what is in a folder the user opened, or after a yes. */
  const reading = {
    ...fileAccess,
    assertReadable: (file) => {
      fileAccess.assertReadable(file);
      let real = '';
      try { real = fsSync.realpathSync(file); } catch { /* missing */ }
      if ((!real || isInRoots(real)) && fileAccess.isOpened(file)) return;
      if (!real || !isInRoots(real) || !(originals.has(real) || [askAboutAgentFiles, allowLinks].some((consent) => consent.allows({ real })))) throw new Error('This file is outside the project and the folders you opened.');
    },
  };

  const mayRead = (file) => { try { reading.assertReadable(file); return true; } catch { return false; } };
  const MOST_SHOWN = 15;
  /**
   * A film is made with the original of a clip when it is better than the copy in the project, which is what the preview shows. One outside
   * the project can be any video of this computer (#268), so the user chooses. `outside`: the addresses that came with the project, which
   * are asked about also in a folder that is open. Gives back the project to export, without what was not allowed, or null for no film.
   */
  const allowOriginals = async (folderPath, project, outside, sender, signal) => {
    const named = new Set(Array.isArray(outside) ? outside : []);
    const used = new Set((Array.isArray(project?.timelineClips) ? project.timelineClips : []).map((clip) => clip?.mediaId));
    const wanted = new Map(); // address → where it is
    const places = new Map(); // address → the file it leads to now: the film takes that one, wherever a link leads later
    for (const item of Array.isArray(project?.mediaItems) ? project.mediaItems : []) {
      if (!item || !used.has(item.id) || places.has(item.sourceUrl)) continue;
      const file = exportMasterOf(folderPath, item);
      if (!file) continue;
      try { fileAccess.assertReadable(file); } catch { continue; } // private, or on another computer: never used
      const real = await fs.realpath(file).catch(() => null);
      if (!real || !isInRoots(real) || !(named.has(item.sourceUrl) || originals.has(real) || !mayRead(file))) continue;
      places.set(item.sourceUrl, real);
      if (!originals.has(real)) wanted.set(item.sourceUrl, { file, real });
    }
    const withPlaces = () => ({ ...project, mediaItems: project.mediaItems.map((item) => {
      const real = item && places.get(item.sourceUrl);
      return real ? { ...item, sourceUrl: originals.has(real) ? pathToFileURL(real).href : undefined } : item;
    }) });
    if (!places.size) return project;
    if (!wanted.size) return withPlaces();
    // Once each: many ways to write one address must not hide the names of the others.
    const files = [...new Map([...wanted.values()].map((entry) => [entry.real, entry])).values()].map(({ file, real }) => ({ real, line: file === real ? file : `${file} (leads to ${real})` }));
    const byFolder = new Map();
    for (const entry of files) byFolder.set(path.dirname(entry.real), [...(byFolder.get(path.dirname(entry.real)) ?? []), entry]);
    const groups = files.length <= MOST_SHOWN ? files.map((entry) => [entry.line, [entry]]) : [...byFolder].map(([folder, inside]) => [`${folder} (${inside.length} file${inside.length === 1 ? '' : 's'})`, inside]);
    const shown = groups.filter(([line]) => escaped(line).length <= 1000).slice(0, MOST_SHOWN); // a yes is only for what was read
    const answer = !shown.length || await askUser(sender, {
      buttons: ['Cancel export', 'Export'],
      title: 'Original files outside the project',
      message: 'By default, Export uses the copies inside the project. Tick the box below to use these original files instead (only if you trust them):',
      detail: `${shown.map(([line]) => `- ${escaped(line)}`).join('\n')}${shown.length < groups.length ? `\n\nAnd ${groups.length - shown.length} more (those always use the project copies).` : ''}`,
      checkboxLabel: 'Use the original files listed above',
    });
    if (!answer || signal?.aborted) return null;
    if (answer === 'checked') for (const [, inside] of shown) for (const { real } of inside) if (await fs.realpath(real).catch(() => null) === real) originals.add(real);
    return withPlaces();
  };

  const isOpenedOutput = ({ path: folder, real }) => [folder, real].every((name) => fileAccess.isOpened(name, { isFolder: true }));

  /** The folders where files may be saved, whoever asks (#85). */
  const outputFolders = createOutputFolders({
    storePath: path.join(dataFolder, 'output-folders.json'),
    isInRoots,
    isOpened: isOpenedOutput,
    ask: ({ lines }, sender) => askUser(sender, {
      buttons: ['Cancel', 'Save there'],
      title: 'Save outside the project',
      message: 'Save files in this folder?',
      detail: `${lines.join('\n')}\n\nIt is outside the project and the folders you opened. It is set as the output folder, or the project has a link that leads there. A file there with the same name can be replaced. Allow it if you know this folder; the app remembers a yes.`,
    }),
  });

  /** The folders where an agent wants files written (#81), and those of the projects it opens or makes (#85). Apart from the ones it may read: a yes to one is not a yes to the other. */
  const askAboutAgentFolder = (isProject) => createFileConsent({
    isOpened: isOpenedOutput,
    ask: ({ lines }, { sender, by }) => askUser(sender, {
      buttons: ['Cancel', 'Use this folder'],
      title: isProject ? 'An agent wants to work in another project folder' : 'An agent wants to choose where files are saved',
      message: isProject ? 'Let the agent use this folder for a project?' : 'Let the app save files in this folder?',
      detail: `${lines.join('\n')}\n\nAsked by: ${by}\n\nIt is outside the project and the folders you opened. ${isProject
        ? 'The agent can then use and save files in it, and in the folders inside it, until the app closes.'
        : 'A file there with the same name can be replaced. For Export and Upscale, it stays set as your output folder until you change it, also after a restart.'} If you did not ask for this, cancel.`,
    }),
  });
  const askAboutAgentOutput = askAboutAgentFolder(false);
  const askAboutAgentProject = askAboutAgentFolder(true);
  const allowAgentOutput = async (folder, context) => {
    if (!isInRoots(folder.real)) throw new Error(`${folder.path} is outside the folders this server may use.`);
    if (isOpenedOutput(folder)) return;
    await (context.isProject ? askAboutAgentProject : askAboutAgentOutput)([folder], context);
    await assertSameFolder(folder);
    // Not asked again when the files are saved.
    // Both names: a new folder below a link does not exist yet, so the app could not tell where it leads.
    if (context.isProject) [folder.path, folder.real].forEach((name) => fileAccess.allowFolder(name, folder.real));
    else outputFolders.rememberReal(folder.real);
  };

  /** Every web request of the page, redirects included, and those of the local AI bridge. */
  const networkAllowed = createNetworkGate({
    unknownHost: (url) => fileAccess.unknownNetworkHost(url),
    trust: (hosts) => fileAccess.trust(hosts, { web: true }),
    ask: (host, sender) => askUser(sender, {
      buttons: ['Cancel', 'Connect'],
      title: 'Connect to another computer',
      message: `Connect to "${host}" on your network?`,
      detail: 'The app is about to send a request to this address. Allow it if it is yours, such as a ComfyUI or Ollama server. If you do not know it, cancel: a project, an agent or a web link may have asked for it.\n\nThe app remembers a yes. After a Cancel it asks again when you restart it.',
    }),
  });

  /** Where the local AI programs answer unless the user changes it: ComfyUI, Ollama, LM Studio, Draw Things and the library's own. */
  const USUAL_PORTS = new Set(['8188', '11434', '1234', '7860', '8777']);
  const knownPrograms = new Set();
  /**
   * Any other program of this computer is asked about: a browser tells a program who asks, and hides its answer when it
   * does not agree, and a request of the server has neither.
   */
  const programAllowed = createNetworkGate({
    unknownHost: (url) => {
      const { port, protocol } = new URL(url);
      const program = `${hostNameOf(url)}:${port || (protocol === 'https:' ? 443 : 80)}`;
      return isLoopback(hostNameOf(url)) && !USUAL_PORTS.has(port) && !knownPrograms.has(program) ? program : '';
    },
    trust: (hosts) => hosts.forEach((host) => knownPrograms.add(host)),
    ask: (host, sender) => askUser(sender, {
      buttons: ['Cancel', 'Connect'],
      title: 'Connect to a program',
      message: `Connect to the program at "${host}" on this computer?`,
      detail: 'Allow it if it is yours, such as a ComfyUI or Ollama server with an address of your own. If you do not know it, cancel: a project or an agent may have asked for it.\n\nThe app asks again when you restart it.',
    }),
  });

  /** Nothing is written outside the folders of the server without a yes. */
  const ownFolders = (folderPath) => ensureProjectFolders(folderPath, (folder) => outputFolders.staysInside(folderPath, folder));
  const allowMedia = async (folderPath, targets, sender) => {
    for (const folder of new Set(targets.map((target) => path.dirname(target)))) await outputFolders.allowInside(folderPath, folder, sender);
  };

  /** How many saves each project had, and the last one each window has seen: two tabs may have the same one open. */
  const saves = new Map();
  const seenSaves = new Map();
  const canonical = (folderPath) => realFolderOf(path.resolve(folderPath)).catch(() => path.resolve(folderPath));
  const savesOf = async (folderPath) => saves.get(await canonical(folderPath)) ?? 0;
  /** By the id of the window: a tab that lost its connection for a while comes back as another `sender` with the same one. */
  const saveSeen = async (sender, folderPath, count) => {
    if (!sender) return;
    const id = sender.id ?? sender;
    const seen = seenSaves.get(id) ?? new Map();
    seen.set(await canonical(folderPath), count);
    seenSaves.delete(id);
    seenSaves.set(id, seen); // the last one used
    if (seenSaves.size > 500) seenSaves.delete(seenSaves.keys().next().value);
  };
  const countSave = async (sender, folderPath) => {
    const count = await savesOf(folderPath) + 1;
    saves.set(await canonical(folderPath), count);
    await saveSeen(sender, folderPath, count);
  };
  /** A project whose folder was moved or deleted while it was open is not made again: only a part of it would be there (#175). */
  const assertFolderThere = async (folderPath) => {
    const isThere = await fs.stat(folderPath).then((found) => found.isDirectory(), (error) => { if (['ENOENT', 'ENOTDIR'].includes(error.code)) return false; throw error; });
    if (!isThere) throw new Error(`The folder of this project is not there any more: ${folderPath}. It was moved, renamed or deleted, or its disk is not connected, so nothing was saved. Put it back and save again. "Save as" keeps what you have here in another folder, without the media that is gone.`);
  };
  /** Looks again: it can be moved while a write waits, and making a folder of it would make the project's again. */
  const makeFolderOf = async (folderPath, folder) => { await assertFolderThere(folderPath); await fs.mkdir(folder, { recursive: true }); };
  const assertNotSavedElsewhere = async (sender, folderPath) => {
    if (!sender) return;
    const seen = seenSaves.get(sender.id ?? sender)?.get(await canonical(folderPath)) ?? 0;
    if (seen !== await savesOf(folderPath)) throw new Error('This project was saved in another window after this one opened it, so it was not saved here: that would erase those changes. Reload this page to get them, or use "Save as" to keep what you have here as a copy.');
  };

  /** The temporary folder of the pull of each window, by project. One that nobody used for hours is of a window that is gone; of one that is known to be gone, for some minutes: it may come back. */
  const pulls = new Map();
  const PULL_LASTS_MS = 6 * 3600 * 1000;
  const PULL_OF_CLOSED_LASTS_MS = 10 * 60 * 1000;
  const pullKey = async (sender, folderPath) => JSON.stringify([sender?.id ?? '', await canonical(folderPath)]);
  const pullOf = async (sender, folderPath) => {
    const key = await pullKey(sender, folderPath);
    const known = pulls.get(key);
    const pull = { name: known?.name ?? randomUUID(), usedAt: Date.now() };
    pulls.set(key, pull);
    if (!known) sender?.once?.('destroyed', () => { const last = pulls.get(key); if (last?.name === pull.name) last.usedAt -= PULL_LASTS_MS - PULL_OF_CLOSED_LASTS_MS; });
    return pull.name;
  };
  const assertMediaInside = async (folderPath, targets) => {
    for (const folder of new Set(targets.map((target) => path.dirname(target)))) if (!(await outputFolders.isAllowedInside(folderPath, folder))) throw new Error(`${folder} leads to another place now, so nothing was saved.`);
  };

  /** The task journals hold addresses too. The page gets the ones checked here: on a shared folder the files can change. */
  const readTaskJournals = async (folderPath) => Object.fromEntries(await Promise.all([PENDING_TASKS_NAME, 'runway-tasks.json'].map(async (name) => {
    try { return [name, JSON.parse((await readOwnFile(folderPath, name)).toString('utf8').replace(/^\uFEFF/, ''))]; } catch { return [name, null]; } // missing or unreadable
  })));

  /** One that is there but cannot be read now (busy, no permission) is not written over: it may have paid tasks. */
  const textOfTasks = async (folderPath) => {
    try { return (await readOwnFile(folderPath, PENDING_TASKS_NAME)).toString('utf8'); } catch (error) {
      // Missing, a link that leaves the folder, not a file, or longer than any list.
      if (!error?.code || ['ENOENT', 'ENOTDIR', 'ELOOP', 'too large'].includes(error.code)) return null;
      throw error;
    }
  };
  /** The folder that is written at the end of a save, with its links followed once: it can be changed for a link meanwhile (#276). */
  const folderToWrite = async (folderPath) => {
    const real = await realFolderOf(path.resolve(folderPath));
    if (!isInRoots(real)) throw new Error(`${folderPath} leads outside the folders this server may use.`);
    fileAccess.assertWritable(projectFilePath(real));
    return real;
  };
  /** One at a time in each project, with what the file has at that moment (task-journal.js). */
  const changeTasks = (event, folderPath, next) => inTurn(folderPath, async () => {
    fileAccess.assertWritable(resolveProjectTarget(folderPath, PENDING_TASKS_NAME).target);
    const real = await folderToWrite(folderPath);
    await assertFolderNotNewer(folderPath);
    await assertFolderThere(folderPath);
    await outputFolders.allowInside(folderPath, path.resolve(folderPath), event.sender);
    await makeFolderOf(folderPath, path.resolve(folderPath));
    await inCheckedFolder(real, (folder, fsHere) => changeTasksIn(folder, next, fsHere));
    return { ok: true };
  });
  const changeTasksIn = async (folder, next, fsHere) => {
    const target = path.join(folder, PENDING_TASKS_NAME);
    // Whole or not at all: a file cut short by a crash would lose every task in it. A link in its place is replaced, not followed.
    const temp = `${target}.${randomUUID()}.tmp`;
    try {
      let text = await textOfTasks(folder);
      // Another server, or the old desktop app, can have the same project: what it wrote meanwhile is read again.
      for (let tries = 0; ; tries += 1) {
        let written = null;
        try { written = JSON.parse(text?.replace(/^\uFEFF/, '') ?? 'null'); } catch { /* cut short */ }
        await fs.writeFile(temp, JSON.stringify(next(written)), { encoding: 'utf8', flush: true });
        const now = await textOfTasks(folder);
        if (now === text || tries === 9) break;
        text = now;
      }
      await fsHere.rename(temp, target);
    } catch (error) { await fs.rm(temp, { force: true }).catch(() => undefined); throw error; }
  };
  ipc.handle('project:writeTasks', async (event, { folderPath, journal, known, taken } = {}) => {
    if (journal?.version !== 1) throw new Error('This is not a list of tasks.');
    return changeTasks(event, folderPath, (written) => writeOver(journal, written, { known, taken }));
  });
  ipc.handle('project:addTasks', async (event, { folderPath, journal, base } = {}) => {
    if (journal?.version !== 1) throw new Error('This is not a list of tasks.');
    return changeTasks(event, folderPath, (written) => joinTaskJournals(written ?? base, journal));
  });

  const outputGuard = { ...reading, allowOutput: outputFolders.allow, allowInside: outputFolders.allowInside, maySaveInside: outputFolders.maySaveInside };
  setFileGuard(outputGuard);
  studioMcp.register(ipc, { dataFolder, version, windowOf, foldersOf });
  /** The project each window has open. */
  const openProjects = new WeakMap();
  const setOpenProject = async (sender, folderPath) => { const real = await realFolderOf(path.resolve(folderPath)).catch(() => ''); if (sender) openProjects.set(sender, real); };
  studioMcp.setFileGuard({ ...fileAccess, isInRoots }, allowAgentFiles, allowAgentOutput, (sender, real) => openProjects.get(sender) === real);

  const isBelowFolder = (file, folder) => Boolean(folder) && path.relative(folder, file) !== '' && !path.relative(folder, file).startsWith('..') && !path.isAbsolute(path.relative(folder, file));
  /** `folder/name` with the links of the folder followed; the file itself may not be there yet. */
  const realTargetOf = async (file) => path.join(await realPathOf(path.dirname(file)), path.basename(file));
  /**
   * A file of the project, in the folder that was checked a moment before (#276): a save of many files takes a while, and
   * whoever shares the folder could change one of its folders for a link. A link with the name of the file is replaced.
   */
  const writeInProject = async (folderPath, file, data) => {
    const real = await realTargetOf(file);
    if (!isInRoots(path.dirname(real)) || !await outputFolders.isAllowedInside(folderPath, path.dirname(real))) throw new Error(`${path.dirname(file)} leads to another place now, so nothing was written there. Save again.`);
    fileAccess.assertWritable(real);
    await writeInCheckedFolder(real, data);
  };
  const isOfChat = async (real, ownFolder) => {
    if (!isBelowFolder(real, await fs.realpath(ownFolder).catch(() => ''))) return false;
    // Its programs can swap a folder there for a link at any moment, and only Linux lets the app notice in time.
    if (process.platform !== 'linux') throw new Error('Use your own tools for the files of this folder.');
    return true;
  };
  /** Where something that is not there would be: the nearest folder that is, with its links followed. */
  const placeOf = async (file) => {
    const real = await fs.realpath(file).catch(() => null);
    const parent = path.dirname(file);
    return real ?? (parent === file ? file : path.join(await placeOf(parent), path.basename(file)));
  };
  /**
   * What each chat wrote, as it left it, and what the user said no to (#168). Its writes go one after another: asked
   * all at once, they would get round the limit, and a no.
   */
  const chatWrites = new WeakMap();
  const MAX_REFUSED = 3;
  /** Whatever changes a file changes one of these. */
  const stampOf = (real) => fs.lstat(real).then(({ dev, ino, size, mtimeMs }) => [dev, ino, size, mtimeMs].join(), (error) => { if (error.code === 'ENOENT') return ''; throw error; });
  /** Writes a file for a chat. One that was there, and that it did not leave like that, is asked about. */
  const writeForChat = async (real, data, { sender, by, chat, isStopped }) => {
    if (!chatWrites.has(chat)) chatWrites.set(chat, { written: new Map(), refused: new Set(), queue: oneByOne() });
    const { written, refused, queue } = chatWrites.get(chat);
    // Where the disk does not tell them apart, "Notes.txt" is "notes.txt".
    const key = process.platform === 'linux' ? real : real.toLowerCase();
    await queue(async () => {
      const assertRuns = () => { if (isStopped()) throw new Error('The conversation was stopped, so the file was not changed.'); };
      assertRuns();
      const before = await stampOf(real);
      if (before && written.get(key) !== before) {
        if (refused.has(key) || refused.size >= MAX_REFUSED) throw new Error('The user said no, so the file was not changed. Do not try again.');
        const [name, whole] = [path.basename(real), real].map((text) => showable(escaped(text), 'so the file was not changed'));
        const yes = await askUser(sender, {
          buttons: ['Keep my file', 'Replace it'],
          title: 'An agent wants to replace a file',
          message: `Replace "${name}"?`,
          detail: `What it has now is lost: the app keeps no copy. The agent did not make this file in this conversation, or it was changed after that.\n\n${whole}\n\nAsked by: ${by}`,
        });
        if (!yes) { refused.add(key); throw new Error('The user said no, so the file was not changed.'); }
        assertRuns();
      }
      // Looked at again before the last step: the user may have saved it while they were asked, or while this was written.
      const assertAsShown = async () => { if (await stampOf(real) !== before) throw new Error('The file changed meanwhile, so it was not replaced. Read it again first.'); };
      await writeInCheckedFolder(real, data, { isNew: !before, assertAsShown });
      written.set(key, await stampOf(real));
    });
  };
  localAgents.setFileRules({
    mayRead: async (file, { ownFolder, ...context }) => {
      if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('A full file path is required.');
      fileAccess.assertKnownComputer(file); // following a path can already contact another computer
      const real = await fs.realpath(file).catch(() => null);
      if (real && await isOfChat(real, ownFolder)) return real;
      fileAccess.assertReadable(file);
      // The same answer outside the folders, whether the file is there or not.
      if (!real && isInRoots(await placeOf(path.resolve(file)))) throw new Error(`There is no such file: ${file}`);
      if (!real) throw new Error(`${file} is outside the folders this server may use.`);
      fileAccess.assertReadable(real);
      if (!isInRoots(real) || !fileAccess.isOpened(file)) await allowAgentFiles([{ path: file, real }], context);
      return real;
    },
    write: async (file, data, { ownFolder, ...context }) => {
      if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('A full file path is required.');
      fileAccess.assertKnownComputer(file);
      const real = await realTargetOf(file).catch(() => null);
      if (real && await isOfChat(real, ownFolder)) { await writeInCheckedFolder(real, data); return; }
      fileAccess.assertWritable(file);
      if (!real) throw new Error(isInRoots(await placeOf(path.resolve(file))) ? `This folder does not exist: ${path.dirname(file)}` : `${file} is outside the folders this server may use.`);
      fileAccess.assertWritable(real);
      if (isFileOfApp(path.basename(file))) throw new Error(`${path.basename(file)} is written by the app. Change the project with its tools (project_…).`);
      const folder = { path: path.dirname(file), real: path.dirname(real) };
      await allowAgentOutput(folder, context);
      await writeForChat(real, data, context);
    },
  });

  // Runway preset voice samples (UI previews, not project media): kept per user, outside projects.
  ipc.handle('voice:sampleCacheDir', async () => {
    try {
      const dir = path.join(dataFolder, 'voice-samples');
      await fs.mkdir(dir, { recursive: true });
      return { ok: true, path: dir };
    } catch (error) {
      return { ok: false, error: messageOfError(error) };
    }
  });

  /**
   * `isOutput`: picked to save files in, so the app remembers it for that. `isLibrary`: the page shows what is in it. Both open the
   * folder, also to agents, and the picker says so. Any other pick is only a place: opening or making the project there opens that one (#257).
   */
  ipc.handle('project:selectFolder', async (event, { isOutput = false, isLibrary = false } = {}) => {
    const isOpening = isOutput || isLibrary;
    const folder = await pick(event.sender, { kind: 'folder', ...(isOpening ? { message: 'Until the app closes, agents can also read the files in this folder, and save new ones in it, without asking.' } : {}) });
    if (!folder) return null;
    fileAccess[isOpening ? 'allowFolder' : 'knowFolder'](folder);
    if (isOutput) await outputFolders.remember(folder).catch(() => undefined);
    return folder;
  });

  /** The folders outside the projects where the app saves without asking (#87). `forget`: the user takes one out. */
  ipc.handle('project:outputFolders', async (_event, { forget } = {}) => {
    if (typeof forget === 'string') outputFolders.forget(forget);
    return outputFolders.list();
  });

  ipc.handle('project:selectFile', async (event) => {
    const file = await pick(event.sender, { kind: 'file', filters: [{ name: 'Project Files', extensions: ['json'] }, { name: 'All Files', extensions: ['*'] }] });
    if (!file) return null;
    fileAccess.knowFolder(path.dirname(file));
    return file;
  });

  // What a file of the project, or one linked from it, really is: the exports for other editors need it (#99).
  const factsOf = async ({ folderPath, path: inside, url } = {}) => {
    try {
      // Without a folder, a path would be looked for next to the app.
      const folder = typeof folderPath === 'string' ? folderPath : '';
      const file = resolveSourcePath(folder, { path: folder && typeof inside === 'string' ? inside : null, url: typeof url === 'string' ? url : null });
      if (!file || !(await fs.stat(file)).isFile()) return { exists: false, duration: null };
      const [facts, mock] = await Promise.all([readMediaFacts(ffmpegBinaryPath, file), isMockFile(file)]);
      return { exists: true, ...facts, ...(mock ? { mock } : {}) };
    } catch {
      return { exists: false, duration: null };
    }
  };
  ipc.handle('project:mediaFacts', async (_event, payload) => factsOf(payload));
  const writeHandoff = createHandoff({ look: factsOf, guard: outputGuard, around });
  const untilHandoffEnds = (sender, payload) => {
    const stop = new AbortController();
    return untilRendererResets(sender, () => stop.abort(), () => writeHandoff(payload, sender, stop.signal));
  };
  ipc.handle('handoff:write', async (event, payload) => untilHandoffEnds(event.sender, payload));

  /** Paid work (#118): written down before it is sent, so that nothing is lost or paid twice after a crash. */
  const paidJobs = createPaidJobs({ dataFolder });
  void paidJobs.clean().catch((error) => console.warn('[paid jobs] the old ones were not cleaned', error));
  /** What each page is sending now. When the page goes away its answers will not come. */
  const sending = new Map();
  const noLongerSending = (sender, jobId) => {
    const page = sending.get(sender);
    if (!page?.jobs.delete(jobId) || page.jobs.size) return;
    page.stop();
    sending.delete(sender);
  };
  const paidJobAnswer = ({ jobId, state, provider, label, kind, task, createdAt, otherFolder }) => JSON.parse(JSON.stringify({ jobId, state, provider, label, kind, task, createdAt, otherFolder }));
  ipc.handle('paidJobs:begin', async (event, payload) => {
    if (event.sender?.isDestroyed?.()) throw new Error('The page was closed. Nothing was sent.');
    const jobId = payload?.jobId;
    // Before it is written: the page can go away meanwhile, and then `lose` waits its turn.
    let page = sending.get(event.sender);
    const isWatched = page?.jobs.has(jobId);
    if (!isWatched) {
      if (!page) {
        const jobs = new Set();
        const stop = whileRendererLives(event.sender, () => {
          sending.delete(event.sender);
          for (const lost of jobs) void paidJobs.lose(lost).catch((error) => console.warn('[paid jobs]', error));
        });
        page = { jobs, stop };
        sending.set(event.sender, page);
      }
      page.jobs.add(jobId);
    }
    try {
      const { isNew, job } = await paidJobs.begin(payload ?? {});
      if (!isNew && !isWatched) noLongerSending(event.sender, jobId);
      return { ...paidJobAnswer(job), isNew };
    } catch (error) {
      if (!isWatched) noLongerSending(event.sender, jobId);
      throw error;
    }
  });
  ipc.handle('paidJobs:accepted', async (event, payload) => { const job = await paidJobs.accepted(payload ?? {}); if (job.state !== 'sending') noLongerSending(event.sender, job.jobId); return paidJobAnswer(job); });
  ipc.handle('paidJobs:settle', async (event, payload) => { const job = await paidJobs.settle(payload ?? {}); noLongerSending(event.sender, job.jobId); return paidJobAnswer(job); });
  ipc.handle('paidJobs:taskEnded', async (event, { taskId, isLeft } = {}) => { for (const jobId of await (isLeft ? paidJobs.taskLeft(taskId) : paidJobs.taskEnded(taskId))) noLongerSending(event.sender, jobId); return { ok: true }; });
  ipc.handle('paidJobs:open', async (_event, { folderPath } = {}) => (folderPath && fileAccess.assertKnownComputer(folderPath), await paidJobs.openOf(typeof folderPath === 'string' ? folderPath : '')).map(paidJobAnswer));
  ipc.handle('paidJobs:checked', async (_event, { jobIds } = {}) => { await paidJobs.checked(Array.isArray(jobIds) ? jobIds : []); return { ok: true }; });

  /** Which of these files came from the mock mode (#124), in the same order. */
  const mockFilesSeen = new Map();
  ipc.handle('project:mockMedia', async (_event, { folderPath, media } = {}) => {
    const folder = typeof folderPath === 'string' ? folderPath : '';
    const found = [];
    for (const entry of Array.isArray(media) ? media.slice(0, 10_000) : []) {
      try {
        const { path: inside, url } = entry;
        const file = resolveSourcePath(folder, { path: folder && typeof inside === 'string' ? inside : null, url: typeof url === 'string' ? url : null });
        const stat = await fs.stat(file);
        const state = `${stat.size} ${stat.mtimeMs}`;
        const seen = mockFilesSeen.get(file);
        const mock = seen?.state === state ? seen.mock : stat.isFile() && await isMockFile(file);
        if (mockFilesSeen.size > 20_000) mockFilesSeen.clear();
        mockFilesSeen.set(file, { state, mock });
        found.push(mock);
      } catch { found.push(false); }
    }
    return found;
  });

  ipc.handle('project:probe', async (event, { folderPath }) => {
    await allowComputers(event, fileAccess.unknownComputerOf(folderPath), { mayAsk: true, what: 'folder' });
    // A folder with only the backup holds a project too (Open recovers it from there).
    fileAccess.assertWritable(projectFilePath(folderPath)); // nor is it said what a private folder has
    // Without following a link with one of these names: on Windows that can contact another computer.
    const exists = await holdsProject(folderPath, [PROJECT_FILE_NAME, PROJECT_FILE_BACKUP_NAME]);
    // #31: a new project or a "Save as" never takes over a folder that already holds something.
    let folderExists = false;
    let empty = true;
    try {
      const entries = await fs.readdir(folderPath);
      folderExists = true;
      empty = entries.length === 0;
    } catch (error) {
      if (!error || error.code !== 'ENOENT') { folderExists = true; empty = false; }
    }
    return { exists, folderExists, empty };
  });

  ipc.handle('project:init', async (event, { folderPath }) => {
    fileAccess.assertWritable(projectFilePath(folderPath));
    const real = await realFolderOf(path.resolve(folderPath));
    // Before any link is followed: a folder from somebody else can have them, without being a project yet.
    for (const folder of ['media', ...PROJECT_FOLDERS]) fileAccess.assertKnownComputer(path.join(folderPath, folder));
    fileAccess.assertKnownComputer(projectBackupFilePath(folderPath));
    await assertMayReplaceProject(folderPath);
    await ownFolders(folderPath);
    if (await realFolderOf(path.resolve(folderPath)) !== real) throw new Error('This folder was changed for another one meanwhile. Choose it again.');
    fileAccess.allowFolder(folderPath, real); // a new project of the user
    if (!fsSync.existsSync(projectFilePath(folderPath))) await saveSeen(event.sender, folderPath, await savesOf(folderPath)); // there may have been another one here
    return { ok: true };
  });

  /** `isFilesOnly`: the project.json that names them comes in another request (#158). */
  const saveProject = (event, { folderPath, project, assets }, mediaTargets, mayWrite, isFilesOnly) => inTurn(folderPath, async () => {
    await assertFolderThere(folderPath);
    const real = await folderToWrite(folderPath);
    await assertNotSavedElsewhere(event.sender, folderPath);
    await assertMediaInside(folderPath, mediaTargets);
    if (isFilesOnly) await assertMayReplaceProject(folderPath);
    else await prepareProjectSave(folderPath, project); // before its files
    await assertFolderThere(folderPath);
    await ownFolders(folderPath);

    if (Array.isArray(assets)) {
      for (const asset of assets) {
        const { target: targetPath, normalized } = resolveProjectTarget(folderPath, asset.relativePath);
        assertOwnName(normalized);
        assertBinaryTarget(normalized); // project.json goes through writeProjectJsonNow
        fileAccess.assertWritable(targetPath);
        // The script is in project.json too: without this copy the project is still whole.
        if (!isMediaPath(normalized) && !(mayWrite.has(path.dirname(targetPath)) && await outputFolders.isAllowedInside(folderPath, path.dirname(targetPath)))) continue;
        await makeFolderOf(folderPath, path.dirname(targetPath));
        // On the disk before the project.json that names it.
        await writeInProject(folderPath, targetPath, typeof asset.data === 'string' ? Buffer.from(asset.data, asset.encoding || 'utf8') : asset.data instanceof Uint8Array ? asset.data : Buffer.from(asset.data));
      }
    }
    if (isFilesOnly) return { ok: true };

    await inCheckedFolder(real, (folder, fsHere) => writeProjectJsonNow(folder, project, fsHere));
    await countSave(event.sender, folderPath);
    await setOpenProject(event.sender, folderPath);
    return { ok: true };
  });
  const save = async (event, payload, isFilesOnly) => {
    const { folderPath, assets } = payload;
    fileAccess.assertWritable(projectFilePath(folderPath)); // before the disk is touched
    await assertFolderThere(folderPath);
    // Its questions come before its turn: the others of this folder would wait for the user too.
    await assertNotSavedElsewhere(event.sender, folderPath); // nothing to ask then
    const targets = Array.isArray(assets) ? assets.map((asset) => resolveProjectTarget(folderPath, asset.relativePath)) : [];
    const mediaTargets = targets.filter(({ normalized }) => isMediaPath(normalized)).map(({ target }) => target);
    await allowMedia(folderPath, mediaTargets, event.sender);
    const mayWrite = new Set();
    for (const folder of new Set(targets.filter(({ normalized }) => !isMediaPath(normalized)).map(({ target }) => path.dirname(target)))) {
      if (await outputFolders.maySaveInside(folderPath, folder, event.sender)) mayWrite.add(folder);
    }
    return saveProject(event, payload, mediaTargets, mayWrite, isFilesOnly);
  };
  ipc.handle('project:save', (event, payload) => save(event, payload, false));
  ipc.handle('project:saveFiles', (event, payload) => save(event, payload, true));

  /** `ask`: the user is opening it. The Library and the update check read projects too, and never ask. */
  ipc.handle('project:load', async (event, { folderPath, ask }) => {
    await allowComputers(event, fileAccess.unknownComputerOf(folderPath), { mayAsk: ask, what: 'project' });
    // The folder that is read is the one that is opened: its name can become a link to another one meanwhile (#272).
    const real = await realFolderOf(path.resolve(folderPath));
    fileAccess.assertReadable(path.join(real, PROJECT_FILE_NAME));
    // Not a project: nothing to look through, and reading it fails below.
    const isProject = await holdsProject(real, [PROJECT_FILE_NAME, PROJECT_FILE_BACKUP_NAME]);
    const links = isProject ? await findLinks(folderPath) : { links: [], incomplete: true };
    await allowComputers(event, computersOf(links.links, fileAccess), { mayAsk: ask, what: 'project' });
    if (isProject && links.incomplete) await allowUncheckedLinks(event, folderPath, { mayAsk: ask });
    const hasLinksOutside = await someLeaves(folderPath, links);
    // Not in the middle of a save or a pull, and with the count of that moment: another window can save during the questions below.
    const { count, opened, taskJournals } = await inTurn(folderPath, async () => ({ count: await savesOf(folderPath), opened: await openProjectFile(real), taskJournals: await readTaskJournals(real) }));
    const { project, recovered } = opened;
    await allowComputers(event, fileAccess.unknownComputers([project, taskJournals]), { mayAsk: ask, what: 'project' });
    if (await realFolderOf(path.resolve(folderPath)) !== real) throw new Error('This folder was changed for another one while it was opened. Open it again.');
    fileAccess.allowFolder(folderPath, real);
    if (ask && hasLinksOutside) await linksOutside(folderPath, links).then((found) => allowLinks(found.filter(({ real }) => isInRoots(real)), event.sender)).catch(() => undefined); // a no: it opens without them
    if (ask) await setOpenProject(event.sender, folderPath);
    // A window that had it goes on with what it had until it says otherwise (project:adoptProject): this opening can still be dropped.
    if (ask && !seenSaves.get(event.sender?.id ?? event.sender)?.has(await canonical(folderPath))) await saveSeen(event.sender, folderPath, count);
    // The questions above come before the first write.
    const unreadableKept = Boolean(recovered && ask && count === await savesOf(folderPath)) && await repairProjectFile(folderPath, opened);

    // As it is on disk: the page turns its paths into addresses, and copes with a damaged one (#80).
    return {
      project,
      taskJournals,
      saveCount: count,
      hasLinksOutside,
      recoveredFromBackup: Boolean(recovered),
      recoveryReason: recovered?.reason,
      unreadableKept,
    };
  });

  ipc.handle('project:adoptProject', async (event, { folderPath, saveCount }) => {
    if (!Number.isInteger(saveCount)) throw new Error('This is not a count of saves.');
    await saveSeen(event.sender, folderPath, saveCount);
  });

  ipc.handle('project:stat', async (_event, { folderPath }) => {
    try {
      const stats = await fs.stat(projectFilePath(folderPath));
      return { exists: true, mtimeMs: stats.mtimeMs, size: stats.size };
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        return { exists: false };
      }
      throw error;
    }
  });

  ipc.handle('project:readProjectFile', async (_event, { folderPath, relativePath }) => {
    const { target: targetPath } = resolveProjectTarget(folderPath, relativePath);
    reading.assertReadable(targetPath);
    return readProjectFile(folderPath, relativePath);
  });

  // The cloud copy (#79).
  ipc.handle('project:fingerprint', async (_event, { folderPath, relativePath }) => {
    reading.assertReadable(resolveProjectTarget(folderPath, relativePath).target);
    return fingerprintProjectFile(folderPath, relativePath);
  });

  ipc.handle('project:clearPull', async (event, { folderPath }) => {
    fileAccess.assertWritable(resolveProjectTarget(folderPath, 'pull.png').target);
    pulls.delete(await pullKey(event.sender, folderPath));
    for (const [key, { usedAt }] of pulls) if (Date.now() - usedAt > PULL_LASTS_MS) pulls.delete(key);
    return clearPulledFiles(folderPath, (name) => [...pulls.values()].some((pull) => pull.name === name));
  });

  ipc.handle('project:stagePull', async (event, { folderPath, relativePath, data }) => {
    const { target } = resolveProjectTarget(folderPath, relativePath);
    fileAccess.assertWritable(target);
    await assertFolderThere(folderPath);
    await allowMedia(folderPath, [target], event.sender); // before the download goes on
    if (!(data instanceof Uint8Array)) throw new Error('A pulled file is written as bytes.');
    await stagePulledFile(folderPath, relativePath, data, await pullOf(event.sender, folderPath));
  });

  ipc.handle('project:applyPull', async (event, { folderPath, relativePaths, stamp, project }) => {
    if (!Array.isArray(relativePaths) || typeof stamp !== 'string' || !/^[\w-]{1,60}$/.test(stamp)) throw new Error('Invalid pull.');
    const pulled = project === undefined ? undefined : parseProjectJson(project, PROJECT_FILE_NAME); // before anything is moved
    fileAccess.assertWritable(projectFilePath(folderPath));
    for (const relativePath of relativePaths) {
      for (const name of [relativePath, `conflicts/assets_${stamp}/${relativePath}`]) fileAccess.assertWritable(resolveProjectTarget(folderPath, name).target);
    }
    await assertFolderThere(folderPath);
    const targets = relativePaths.flatMap((relativePath) => [relativePath, `conflicts/assets_${stamp}/${relativePath}`]).map((name) => resolveProjectTarget(folderPath, name).target);
    await allowMedia(folderPath, targets, event.sender);
    return inTurn(folderPath, async () => {
      await assertFolderThere(folderPath);
      await assertNotSavedElsewhere(event.sender, folderPath);
      await assertMediaInside(folderPath, targets); // a folder may have changed during the question
      await prepareProjectSave(folderPath, pulled); // before its media are replaced
      try {
        const left = await applyPulledFiles(folderPath, relativePaths, stamp, await pullOf(event.sender, folderPath), async () => { if (pulled) await writeProjectJsonNow(folderPath, pulled); });
        await countSave(event.sender, folderPath);
        return left;
      } catch (error) {
        // No window has seen what is there now: each opens it again before it saves.
        if (error.isMixed) saves.set(await canonical(folderPath), await savesOf(folderPath) + 1);
        throw error;
      }
    });
  });

  ipc.handle('project:writeProjectFile', async (event, { folderPath, relativePath, data, encoding, isOutput }) => {
    const { target: targetPath, normalized: normalizedRelativePath } = resolveProjectTarget(folderPath, relativePath);
    fileAccess.assertWritable(targetPath);
    assertOwnName(normalizedRelativePath);
    const resolvedEncoding = encoding || 'utf8';
    if (resolvedEncoding !== 'utf8' && resolvedEncoding !== 'base64') throw new Error(`Unsupported encoding: ${resolvedEncoding}`);
    if (typeof data !== 'string') throw new Error('Project files are written as text or base64.');
    if (resolvedEncoding === 'base64') assertBinaryTarget(normalizedRelativePath);
    if (normalizedRelativePath.toLowerCase() === PROJECT_FILE_NAME && resolvedEncoding === 'utf8') {
      const parsedProject = parseProjectJson(data, PROJECT_FILE_NAME);
      await inTurn(folderPath, async () => {
        const real = await folderToWrite(folderPath);
        await assertNotSavedElsewhere(event.sender, folderPath);
        await inCheckedFolder(real, (folder, fsHere) => writeProjectJsonNow(folder, parsedProject, fsHere));
        await countSave(event.sender, folderPath);
      });
      return { ok: true };
    }
    // Nothing is added to a project of a newer format, except what is exported (#96).
    if (!isOutput) await assertFolderThere(folderPath);
    if (!isOutput && !normalizedRelativePath.startsWith('exports/')) await assertFolderNotNewer(folderPath);
    if (isOutput) await outputFolders.allow(folderPath, event.sender);
    // A media folder linked to another disk is a normal way to work (#20).
    await outputFolders.allowInside(folderPath, path.dirname(targetPath), event.sender);
    if (isOutput) await fs.mkdir(path.dirname(targetPath), { recursive: true });
    else await makeFolderOf(folderPath, path.dirname(targetPath));
    await writeInProject(folderPath, targetPath, typeof data === 'string' ? Buffer.from(data, resolvedEncoding) : data);
    return { ok: true };
  });

  ipc.handle('project:deleteProjectFile', async (event, { folderPath, relativePath }) => {
    const { target: targetPath, normalized } = resolveProjectTarget(folderPath, relativePath);
    fileAccess.assertWritable(targetPath);
    assertOwnName(normalized);
    await assertFolderNotNewer(folderPath); // nor are its files deleted
    await outputFolders.allowInside(folderPath, path.dirname(targetPath), event.sender); // also in a media folder linked to another place (#87)
    try {
      await fs.unlink(targetPath);
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        return { ok: true };
      }
      throw error;
    }
    return { ok: true };
  });

  ipc.handle('project:statPath', async (_event, { folderPath, relativePath }) => {
    const { target: targetPath } = resolveProjectTarget(folderPath, relativePath);
    reading.assertReadable(targetPath);
    try {
      const stats = await fs.stat(targetPath);
      return { exists: true, mtimeMs: stats.mtimeMs, size: stats.size };
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        return { exists: false };
      }
      throw error;
    }
  });

  ipc.handle('project:readFile', async (_event, { filePath }) => {
    reading.assertReadable(filePath);
    const real = await fs.realpath(filePath);
    reading.assertReadable(real);
    const { file } = await openPlainFile(real);
    try { return await file.readFile(); } finally { await file.close(); }
  });

  const stoppingProxies = new Set();
  ipc.handle('project:prepareVideoForEditing', async (event, { filePath, fileName }) => {
    reading.assertReadable(filePath);
    const cacheRoot = path.join(dataFolder, 'media-cache', 'video-proxies');
    const sourcePath = path.resolve(filePath);
    // Nobody waits for it after the page is closed, nor when the app closes.
    const stop = new AbortController();
    stoppingProxies.add(stop);
    const sourceInfo = await untilRendererResets(event.sender, () => stop.abort(), () => prepareVideoProxy({
      sourcePath,
      cacheRoot,
      fileName,
      signal: stop.signal,
    })).finally(() => stoppingProxies.delete(stop));
    const proxyPath = sourceInfo.proxyPath;

    return {
      ok: true,
      sourcePath,
      sourceUrl: pathToFileURL(sourcePath).toString(),
      proxyPath,
      proxyUrl: pathToFileURL(proxyPath).toString(),
      durationSeconds: typeof sourceInfo.durationSeconds === 'number' ? sourceInfo.durationSeconds : null,
    };
  });

  ipc.handle('project:openFolder', async (_event, { folderPath }) => {
    return openFolder(folderPath);
  });

  const filmExports = registerFilmExportIpc(ipc, { dataFolder, assertFolderThere, allowOriginals });
  registerPricePagesIpc(ipc);

  ipc.handle('project:exportStoryboardPdf', async (event, { folderPath, defaultFileName, html }) => {
    try {
      if (!html || typeof html !== 'string') {
        throw new Error('Missing storyboard HTML payload.');
      }

      const safeFileName = String(defaultFileName || 'storyboard.pdf').endsWith('.pdf')
        ? String(defaultFileName || 'storyboard.pdf')
        : `${String(defaultFileName || 'storyboard')}.pdf`;
      const defaultDirectory = folderPath
        ? path.join(folderPath, 'exports')
        : documents;

      if (folderPath) {
        fileAccess.assertWritable(path.join(defaultDirectory, 'storyboard.pdf'));
        await assertFolderThere(folderPath);
        await outputFolders.allowInside(folderPath, defaultDirectory, event.sender);
      }
      await fs.mkdir(defaultDirectory, { recursive: true });

      const file = await pick(event.sender, { kind: 'save', title: 'Export Storyboard PDF', defaultPath: path.join(defaultDirectory, safeFileName), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
      if (!file) return { ok: false, canceled: true };
      fileAccess.assertWritable(file);
      // The folder as it is now: printing takes a while, and whoever shares it could put a link in its place meanwhile.
      const real = await realTargetOf(file);
      fileAccess.assertWritable(real);
      await writeInCheckedFolder(real, await printPdf(html));
      return { ok: true, outputPath: file };
    } catch (error) {
      const reason = messageOfError(error);
      return { ok: false, error: reason };
    }
  });

  /** The folder itself, not a link to it: it is shown, remembered and used. */
  const realFolder = (folder) => fs.realpath(path.resolve(folder)).catch(() => { throw new Error(`This folder does not exist: ${folder}`); });

  // Local coding agents over ACP (see local-agents.js); the editor's tools reach them through studio-mcp-server.js
  localAi.register(ipc, { networkAllowed: (url, sender) => providerMode.staysHere(url) && networkAllowed(url, sender), fileAccess, openFolder, pick, refuse: providerMode.refuse, isInRoots });
  ipc.handle('localAgents:list', async (event) => localAgents.list({ sender: event.sender }));
  // A reload or a closed window cancels the turn it started (review 4, L7).
  ipc.handle('localAgents:prompt', async (event, payload) => untilRendererResets(event.sender, () => localAgents.cancel({ agent: payload && payload.agent }, event.sender), () => { providerMode.refuse('A local agent'); return localAgents.promptFrom(event.sender, payload); }));
  ipc.handle('localAgents:cancel', async (event, payload) => localAgents.cancel(payload, event.sender));
  ipc.handle('localAgents:stop', async (event, payload) => localAgents.stop(payload, event.sender));
  ipc.handle('localAgents:answerPermission', async (event, payload) => localAgents.answerPermission(payload, event.sender));
  ipc.handle('localAgents:openLogin', async (_event, payload) => localAgents.openLogin(payload));
  // Text-only agent turns (AI Writer, text steps) on separate short-lived sessions; see agent-writer.js.
  agentWriter.register(ipc, { refuse: () => providerMode.refuse('A local agent') });
  // External agents (Claude Code, Codex, Claude Desktop, scripts) reach the same tools over MCP / REST.
  agentConnect.register(ipc);

  let comfyProcess = null;
  let comfyLastStart = null;
  let comfyLogs = [];
  const COMFY_LOG_LIMIT = 500;

  const pushComfyLog = (line) => {
    if (!line) return;
    const trimmed = line.toString().trim();
    if (!trimmed) return;
    trimmed.split(/\r?\n/).forEach((entry) => {
      if (!entry) return;
      comfyLogs.push(`${new Date().toISOString()} ${entry}`);
    });
    if (comfyLogs.length > COMFY_LOG_LIMIT) {
      comfyLogs = comfyLogs.slice(comfyLogs.length - COMFY_LOG_LIMIT);
    }
  };

  ipc.handle('comfyui:start', async (event, { command, args, cwd }) => {
    const running = () => (comfyProcess && !comfyProcess.killed ? { ok: true, pid: comfyProcess.pid, running: true } : null);
    if (running()) return running();
    if (!command) {
      return { error: 'Missing ComfyUI command.' };
    }
    try {
      // The line the shell gets, so what is shown is what runs.
      const parts = [command, ...(args || [])];
      if (!parts.every((part) => typeof part === 'string') || (cwd && typeof cwd !== 'string')) throw new Error('The ComfyUI command and folder must be text.');
      const line = parts.join(' ');
      if (cwd) fileAccess.assertKnownComputer(cwd);
      const folder = cwd ? await realFolder(cwd) : '';
      await allowProgram('ComfyUI', [['Command', line], ['Folder', folder || '(none set)']], event.sender);
      if (running()) return running(); // started while the question was open
      comfyProcess = spawn(line, [], {
        cwd: folder || undefined,
        env: programEnv(),
        shell: true,
        windowsHide: true,
      });
      comfyLastStart = { command, args, cwd };
      if (comfyProcess.stdout) {
        comfyProcess.stdout.on('data', (data) => {
          const text = data.toString();
          console.log(`[ComfyUI] ${text}`);
          pushComfyLog(text);
        });
      }
      if (comfyProcess.stderr) {
        comfyProcess.stderr.on('data', (data) => {
          const text = data.toString();
          console.error(`[ComfyUI] ${text}`);
          pushComfyLog(text);
        });
      }
      comfyProcess.on('exit', () => {
        comfyProcess = null;
      });
      return { ok: true, pid: comfyProcess.pid, running: true };
    } catch (e) {
      return { error: e.message };
    }
  });

  ipc.handle('comfyui:stop', async () => {
    if (!comfyProcess || comfyProcess.killed) {
      return { ok: true, running: false };
    }
    try {
      comfyProcess.kill('SIGTERM');
      comfyProcess = null;
      return { ok: true, running: false };
    } catch (e) {
      return { error: e.message };
    }
  });

  ipc.handle('comfyui:status', async () => {
    if (comfyProcess && !comfyProcess.killed) {
      return { running: true, pid: comfyProcess.pid, lastStart: comfyLastStart };
    }
    return { running: false, lastStart: comfyLastStart };
  });

  ipc.handle('comfyui:getLogs', async () => {
    return { lines: comfyLogs };
  });

  ipc.handle('comfyui:clearLogs', async () => {
    comfyLogs = [];
    return { ok: true };
  });

  return {
    fileAccess,
    /** Throws for what may not be read. */
    assertReadable: reading.assertReadable,
    networkAllowed,
    programAllowed,
    paidJobs,
    /** Resolves when the agents have ended: an app that quits does not wait for it. */
    dispose: () => {
      filmExports.stopAll();
      for (const stop of stoppingProxies) stop.abort();
      const stopping = Promise.all([localAgents.dispose(), agentWriter.dispose()]);
      localAi.dispose();
      if (comfyProcess && !comfyProcess.killed) comfyProcess.kill('SIGTERM');
      comfyProcess = null;
      return stopping;
    },
  };
};

module.exports = { createStudioServices };
