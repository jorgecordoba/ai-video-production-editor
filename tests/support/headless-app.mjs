/**
 * The app without its page (#112): the real modules of src/, bundled for Node, over a made-up backend that keeps
 * the project files in memory. Nothing is mounted, so a test that passes here proves that the state, the project
 * lifecycle and the agents' tools need no page. One app per process: `node --test` runs each test file in its own.
 */
import taskJournal from '../../server/services/task-journal.js';
import { globSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');

const storage = () => {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, String(value)); }, removeItem: (key) => { values.delete(key); }, clear: () => values.clear(), key: (index) => [...values.keys()][index] ?? null, get length() { return values.size; } };
};

/** `import.meta.glob(pattern, { eager: true })`, which Vite turns into imports, is one import per file here too; `?url` is only a name. */
const vite = {
  name: 'vite',
  setup: ({ onLoad, onResolve }) => {
    onResolve({ filter: /\?(url|raw|worker)$/ }, ({ path }) => ({ path, namespace: 'address' }));
    onLoad({ filter: /./, namespace: 'address' }, ({ path }) => ({ contents: `export default ${JSON.stringify(path)};` }));
    onLoad({ filter: /[\\/]src[\\/]app[\\/]agentTools\.ts$/ }, ({ path }) => ({
      loader: 'ts',
      contents: readFileSync(path, 'utf8').replace(/import\.meta\.glob\('([^']+)', \{ eager: true \}\);/g, (_, pattern) => globSync(pattern, { cwd: dirname(path) }).filter((file) => !file.includes('.test.')).map((file) => `import ${JSON.stringify(file)};`).join('\n')),
    }));
  },
};

/** Files of src/ with other contents: path from src/ → what to do with its text. */
const edited = (edits) => ({
  name: 'edited',
  setup: ({ onLoad }) => onLoad({ filter: /[\\/]src[\\/].*\.ts$/ }, ({ path }) => {
    const name = Object.keys(edits).find((file) => path === join(ROOT, 'src', file));
    return name && { loader: 'ts', contents: edits[name](readFileSync(path, 'utf8')) };
  }),
});

const { joinTaskJournals, writeOver } = taskJournal;

/** `modules`: export name → path from src/. The answer has each module under its name, and what the backend saw. */
export const startHeadlessApp = async (modules, edits = {}) => {
  const disk = new Map();
  /** What is written into a project's folder besides project.json: '<folder>/<path>' → bytes. */
  const files = new Map();
  const asked = [];
  const saves = [];
  const requests = [];
  /** `fetch`: what the network answers (a Response, or JSON). Unset: the request is written down and fails.
   *  `load`: waits before a project is read. `write`: the same for a file written into one. `allowFiles`: the main process's question about files an agent reaches. */
  const answers = { confirm: true, fetch: null, load: null, save: null, write: null, allowFiles: null };
  const realFetch = globalThis.fetch;
  const queued = new Map();
  const notOffered = new Proxy({}, { get: () => async () => ({}) });
  /** One at a time, as the backend does it. */
  let turn = Promise.resolve();
  const changeTasks = (folderPath, next) => (turn = turn.catch(() => undefined).then(async () => {
    await answers.write?.('pending-tasks.json');
    const written = files.get(`${folderPath}/pending-tasks.json`);
    files.set(`${folderPath}/pending-tasks.json`, new Uint8Array(Buffer.from(JSON.stringify(next(written ? JSON.parse(Buffer.from(written).toString()) : null)))));
    return { ok: true };
  }));
  const project = {
    loadProject: async ({ folderPath }) => { await answers.load?.(folderPath); if (!disk.has(folderPath)) throw new Error('There is no project here.'); return { project: structuredClone(disk.get(folderPath)) }; },
    saveProject: async ({ folderPath, project: saved }) => { await answers.save?.(folderPath); disk.set(folderPath, JSON.parse(JSON.stringify(saved))); saves.push(folderPath); return { ok: true }; },
    statProject: async ({ folderPath }) => ({ exists: disk.has(folderPath), mtimeMs: 1, size: 1 }),
    statProjectPath: async ({ folderPath, relativePath }) => ({ exists: !relativePath?.startsWith('media/') || files.has(`${folderPath}/${relativePath}`) }),
    writeProjectFile: async ({ folderPath, relativePath, data, encoding }) => { await answers.write?.(relativePath); files.set(`${folderPath}/${relativePath}`, new Uint8Array(Buffer.from(data, encoding))); return { ok: true }; },
    writeTasks: async ({ folderPath, journal, known, taken }) => changeTasks(folderPath, (written) => writeOver(journal, written, { known, taken })),
    addTasks: async ({ folderPath, journal, base }) => changeTasks(folderPath, (written) => joinTaskJournals(written ?? base, journal)),
    probeFolder: async ({ folderPath }) => ({ exists: disk.has(folderPath), folderExists: true, empty: !disk.has(folderPath) }),
    initFolder: async () => ({ ok: true }),
    readProjectFile: async ({ folderPath, relativePath }) => (relativePath === 'project.json' && disk.has(folderPath) ? new TextEncoder().encode(JSON.stringify(disk.get(folderPath))) : files.get(`${folderPath}/${relativePath}`) ?? null),
  };
  const studioBackend = { project: new Proxy(project, { get: (target, key) => target[key] ?? (async () => ({})) }), media: notOffered, studioTools: { allowFiles: async (names) => answers.allowFiles?.(names) ?? [] } };
  const listeners = { addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => true };
  Object.assign(globalThis, listeners, {
    window: globalThis, localStorage: storage(), sessionStorage: storage(), studioBackend,
    requestAnimationFrame: (run) => setTimeout(() => run(performance.now()), 0), cancelAnimationFrame: clearTimeout,
    confirm: (question) => { asked.push(question); return answers.confirm; }, alert: (text) => { asked.push(text); },
    location: { href: 'file:///app/index.html', protocol: 'file:', search: '', hash: '', origin: 'null', reload: () => {} },
  });
  globalThis.fetch = async (address, options) => {
    const url = String(address?.url ?? address);
    if (/^(data|blob):/.test(url)) return realFetch(address, options);
    if (queued.has(url)) return Response.json(queued.get(url));
    const body = typeof options?.body === 'string' ? options.body : address instanceof Request ? await address.clone().text() : '';
    requests.push({ url, body });
    const answer = await answers.fetch?.(url, body);
    if (answer === undefined || answer === null) throw new Error('There is no network here.');
    if (answer instanceof Response) return answer;
    // fal's queue gives a number first. What a test says is what the job makes.
    if (options?.method === 'POST' && url.startsWith('https://queue.fal.run/') && !answer.request_id) {
      const job = `${url}/requests/job-${queued.size + 1}`;
      queued.set(job, answer);
      return Response.json({ request_id: job.split('/').pop(), status: 'COMPLETED', response_url: job });
    }
    return Response.json(answer);
  };
  globalThis.FileReader = class {
    readAsDataURL(blob) {
      blob.arrayBuffer().then((bytes) => { this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(bytes).toString('base64')}`; this.onload?.({ target: this }); this.onloadend?.({ target: this }); });
    }
  };
  // No document: a part of the app that needs the page fails here instead of passing by chance.

  const folder = mkdtempSync(join(tmpdir(), 'studio-headless-'));
  const outfile = join(folder, 'app.mjs');
  try {
    await build({
      stdin: { contents: Object.entries(modules).map(([name, path]) => `export * as ${name} from './src/${path}';`).join('\n'), resolveDir: ROOT, loader: 'ts' },
      outfile, bundle: true, format: 'esm', platform: 'node', jsx: 'automatic', logLevel: 'error',
      define: { 'import.meta.env': '{"MODE":"test","DEV":false,"PROD":true}' },
      loader: { '.png': 'dataurl', '.jpg': 'dataurl', '.svg': 'dataurl', '.webp': 'dataurl', '.css': 'empty' },
      plugins: [edited(edits), vite],
      banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
    });
    return { ...await import(pathToFileURL(outfile).href), disk, files, saves, asked, answers, requests };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};
