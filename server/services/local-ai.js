const http = require('http');
const https = require('https');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const {
  isAllowedLocalUrl,
  isAllowedDownloadUrl,
  shouldSendHfToken,
  resolveInsideRoot,
  parseNdjsonChunk,
  totalFromHeaders,
  checkUrl,
} = require('./local-ai-utils');
const { replaceLink } = require('./project-paths');
const { realFolderOf } = require('./output-folders');
const { broadcast } = require('./broadcast');

/** Of the server: false for what is outside its folders. */
let isInRoots = (_real) => true;

/**
 * Local AI bridge for the renderer:
 * - requests to local model servers (Ollama, LM Studio, ComfyUI, Draw Things) from the
 *   local server, so servers without CORS headers work;
 * - streamed requests (Ollama model pulls) with progress events;
 * - resumable model downloads from Hugging Face into a models folder (ComfyUI layout).
 */

/** Of an answer, and of a line of one that comes in parts: a text of 512 MB cannot be made, and that would stop the server (#278). */
const MOST_BYTES = 256 * 1024 * 1024;
const MOST_LINE = 16 * 1024 * 1024;
const clientFor = (url) => (url.protocol === 'https:' ? https : http);

const request = ({ url, method = 'GET', headers = {}, body, timeoutMs = 120000 } = {}) => new Promise((resolve) => {
  if (!isAllowedLocalUrl(url)) {
    resolve({ ok: false, status: 0, error: 'Only local or LAN addresses are allowed.' });
    return;
  }
  const target = new URL(url);
  const payload = body === undefined || body === null ? null : (typeof body === 'string' ? body : JSON.stringify(body));
  const req = clientFor(target).request(target, {
    method,
    headers: {
      ...(payload !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
      ...headers,
    },
    timeout: timeoutMs,
  }, (res) => {
    const chunks = [];
    let size = 0;
    res.on('data', (chunk) => {
      size += chunk.length;
      if (size > MOST_BYTES) res.destroy(new Error('The answer of the local program is too large.')); else chunks.push(chunk);
    });
    // Also when it closes in the middle: there is no other event then, and this would wait for ever (#278).
    res.on('error', (error) => resolve({ ok: false, status: 0, error: error.message }));
    res.on('end', () => {
      const status = res.statusCode || 0;
      const contentType = String(res.headers['content-type'] || '');
      const buffer = Buffer.concat(chunks);
      const binary = /^image\/|octet-stream/.test(contentType);
      resolve({
        ok: status >= 200 && status < 300,
        status,
        contentType,
        body: binary ? undefined : buffer.toString('utf8'),
        base64: binary ? buffer.toString('base64') : undefined,
      });
    });
  });
  req.on('timeout', () => req.destroy(new Error(`Request timed out after ${Math.round(timeoutMs / 1000)} s`)));
  req.on('error', (error) => resolve({ ok: false, status: 0, error: error.message }));
  if (payload !== null) req.write(payload);
  req.end();
});

const streams = new Map();

/** POST and forward each NDJSON line as a `localAi:streamEvent` ({ id, data } / { id, done } / { id, error }). */
const stream = ({ id, url, method = 'POST', body } = {}) => new Promise((resolve) => {
  if (!id) {
    resolve({ ok: false, error: 'Missing stream id.' });
    return;
  }
  if (!isAllowedLocalUrl(url)) {
    resolve({ ok: false, error: 'Only local or LAN addresses are allowed.' });
    return;
  }
  const target = new URL(url);
  const payload = body === undefined ? '' : JSON.stringify(body);
  const req = clientFor(target).request(target, {
    method,
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
  }, (res) => {
    res.on('error', (error) => {
      if (!streams.delete(id)) return; // cancelled
      broadcast('localAi:streamEvent', { id, error: error.message });
    });
    if ((res.statusCode || 0) >= 400) {
      let text = '';
      res.on('data', (chunk) => { if (text.length < 100_000) text += chunk; });
      res.on('end', () => {
        streams.delete(id);
        broadcast('localAi:streamEvent', { id, error: text || `HTTP ${res.statusCode}` });
      });
      return;
    }
    let buffer = '';
    res.setEncoding('utf8');
    res.on('data', (chunk) => {
      const parsed = parseNdjsonChunk(buffer + chunk);
      buffer = parsed.rest;
      for (const data of parsed.items) broadcast('localAi:streamEvent', { id, data });
      if (buffer.length > MOST_LINE) res.destroy(new Error('The answer of the local program is too large.'));
    });
    res.on('end', () => {
      streams.delete(id);
      const parsed = parseNdjsonChunk(`${buffer}\n`);
      for (const data of parsed.items) broadcast('localAi:streamEvent', { id, data });
      broadcast('localAi:streamEvent', { id, done: true });
    });
  });
  req.on('error', (error) => {
    streams.delete(id);
    broadcast('localAi:streamEvent', { id, error: error.message });
  });
  streams.set(id, req);
  req.write(payload);
  req.end();
  resolve({ ok: true });
});

const cancelStream = ({ id } = {}) => {
  const req = streams.get(id);
  if (req) {
    req.destroy();
    streams.delete(id);
  }
  return { ok: true };
};

// ---------------------------------------------------------------------------
// Model downloads
// ---------------------------------------------------------------------------

const downloads = new Map();
let fileGuard = null; // file-access.js, set by register

const emitProgress = (payload) => broadcast('localModels:progress', payload);

/** GET following redirects (the hub sends LFS files to a CDN); resolves with the final response. */
const openDownload = (url, headers, token, redirects = 0) => new Promise((resolve, reject) => {
  const target = new URL(url);
  const req = https.get(target, {
    headers: {
      'User-Agent': 'AI-Video-Production-Editor',
      ...headers,
      ...(token && shouldSendHfToken(url) ? { Authorization: `Bearer ${token}` } : {}),
    },
  }, (res) => {
    const status = res.statusCode || 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      if (redirects > 8) {
        reject(new Error('Too many redirects.'));
        return;
      }
      let next;
      try { next = checkUrl(new URL(res.headers.location, target)).href; } catch (error) { reject(error); return; } // public https only, checked before it is contacted
      openDownload(next, headers, token, redirects + 1).then(resolve, reject);
      return;
    }
    resolve({ req, res });
  });
  req.on('error', reject);
});

/**
 * Download one file to <root>/<relativePath>. Writes to "<file>.part" and resumes it on
 * the next try; the file only gets its final name once it is complete.
 */
const download = async (request = {}) => {
  const { id, url, root, relativePath } = request;
  if (!id) return { ok: false, error: 'Missing download id.' };
  if (!isAllowedDownloadUrl(url)) return { ok: false, error: 'Downloads are limited to Hugging Face, ModelScope, Civitai and GitHub over https.' };
  let finalPath;
  try {
    finalPath = await modelFile(root, relativePath);
  } catch (error) {
    return { ok: false, error: error.message };
  }
  // Asked again (the window was loaded again meanwhile): both wait for the one download.
  const running = downloads.get(id);
  if (running) return running.result;
  const state = { cancelled: false, req: null, file: null, result: null };
  downloads.set(id, state);
  state.result = downloadFile(request, finalPath, state).finally(() => { downloads.delete(id); });
  return state.result;
};

const downloadFile = async ({ id, url, token, expectedSize }, finalPath, state) => {
  const partPath = `${finalPath}.part`;
  await fsp.mkdir(path.dirname(finalPath), { recursive: true });
  const existing = await fsp.stat(finalPath).catch(() => null);
  if (existing && (!expectedSize || existing.size === expectedSize)) {
    emitProgress({ id, state: 'done', received: existing.size, total: existing.size, path: finalPath });
    return { ok: true, path: finalPath };
  }

  try {
    await replaceLink(partPath);
    const partial = await fsp.stat(partPath).catch(() => null);
    const have = partial ? partial.size : 0;
    const { req, res } = await openDownload(url, have > 0 ? { Range: `bytes=${have}-` } : {}, token);
    state.req = req;
    if (state.cancelled) { req.destroy(); throw new Error('cancelled'); }
    const status = res.statusCode || 0;
    if (status === 401 || status === 403) {
      res.resume();
      throw new Error(status === 401
        ? 'This model needs a Hugging Face login: accept its license on huggingface.co and add a token in Local AI settings.'
        : 'Access denied by the model hub (gated model or invalid token).');
    }
    if (status !== 200 && status !== 206) {
      res.resume();
      throw new Error(`Download failed: HTTP ${status}`);
    }
    const resuming = status === 206 && have > 0;
    const total = totalFromHeaders(res.headers, resuming ? have : 0) || expectedSize || 0;
    let received = resuming ? have : 0;
    const file = fs.createWriteStream(partPath, { flags: resuming ? 'a' : 'w' });
    state.file = file;
    let lastEmit = 0;
    let lastBytes = received;
    let lastTime = Date.now();
    await new Promise((resolve, reject) => {
      res.on('data', (chunk) => {
        received += chunk.length;
        const now = Date.now();
        if (now - lastEmit > 300) {
          const bytesPerSecond = ((received - lastBytes) * 1000) / Math.max(1, now - lastTime);
          lastBytes = received;
          lastTime = now;
          lastEmit = now;
          emitProgress({ id, state: 'downloading', received, total, bytesPerSecond });
        }
      });
      res.on('error', reject);
      file.on('error', reject);
      file.on('finish', resolve);
      res.pipe(file);
    });
    if (state.cancelled) throw new Error('cancelled');
    if (total && received < total) throw new Error('The connection dropped before the file finished; try again to resume.');
    await fsp.rename(partPath, finalPath);
    emitProgress({ id, state: 'done', received, total: total || received, path: finalPath });
    return { ok: true, path: finalPath };
  } catch (error) {
    const cancelled = state.cancelled || error.message === 'cancelled';
    emitProgress({ id, state: cancelled ? 'cancelled' : 'error', error: cancelled ? undefined : error.message });
    return { ok: false, cancelled, error: cancelled ? undefined : error.message };
  }
};

const cancelDownload = ({ id } = {}) => {
  const state = downloads.get(id);
  if (state) {
    state.cancelled = true;
    if (state.req) state.req.destroy();
    if (state.file) state.file.destroy();
  }
  return { ok: true };
};

/**
 * A file of the models folder. The folder comes from the page, so a settings file (.json, .yaml) must not land in, or be
 * deleted from, a private folder. Weights may: ComfyUI is often under ~/.local/share.
 */
const modelFile = async (root, relativePath) => {
  const target = resolveInsideRoot(root, relativePath);
  fileGuard.assertKnownComputer(target);
  if (/\.(json|ya?ml)$/i.test(target)) fileGuard.assertWritable(target);
  if (!isInRoots(await realFolderOf(target))) throw new Error(`${target} leads outside the folders this server may use.`);
  return target;
};

/** Which of the given files already exist under root (and their sizes). */
const checkFiles = async ({ root, files } = {}) => {
  const result = {};
  for (const relativePath of Array.isArray(files) ? files : []) {
    try {
      const target = await modelFile(root, relativePath);
      const stat = await fsp.stat(target).catch(() => null);
      const part = stat ? null : await fsp.stat(`${target}.part`).catch(() => null);
      result[relativePath] = stat ? { exists: true, size: stat.size } : { exists: false, partialSize: part ? part.size : 0 };
    } catch {
      result[relativePath] = { exists: false };
    }
  }
  return result;
};

const deleteFiles = async ({ root, files } = {}) => {
  for (const relativePath of Array.isArray(files) ? files : []) {
    const target = await modelFile(root, relativePath);
    await fsp.rm(target, { force: true });
    await fsp.rm(`${target}.part`, { force: true });
  }
  return { ok: true };
};

/** `networkAllowed(url, sender)`: asks the user about a computer on the network the first time (consent.js). */
const register = (ipcMain, { networkAllowed, fileAccess, openFolder, pick, refuse = () => undefined, isInRoots: holds = (_real) => true }) => {
  fileGuard = fileAccess;
  isInRoots = holds;
  const ifAllowed = (run) => async (event, payload) => (!isAllowedLocalUrl(payload && payload.url) || await networkAllowed(String(payload && payload.url), event.sender)
    ? run(payload)
    : { ok: false, status: 0, error: 'You did not allow the app to connect to this computer. Restart the app to be asked again.' });
  ipcMain.handle('localAi:request', ifAllowed(request));
  ipcMain.handle('localAi:stream', ifAllowed(stream));
  ipcMain.handle('localAi:cancelStream', (_event, payload) => cancelStream(payload));
  ipcMain.handle('localModels:download', async (_event, payload) => { refuse('Downloading a model'); return download(payload); });
  ipcMain.handle('localModels:cancel', (_event, payload) => cancelDownload(payload));
  ipcMain.handle('localModels:check', (_event, payload) => checkFiles(payload));
  ipcMain.handle('localModels:delete', (_event, payload) => deleteFiles(payload));
  ipcMain.handle('localModels:pickFolder', async (event, { title } = {}) => {
    const folder = await pick(event.sender, { kind: 'folder', title: title || 'Choose the models folder' });
    if (!folder) return { canceled: true };
    fileGuard.allowFolder(folder);
    return { canceled: false, path: folder };
  });
  ipcMain.handle('localModels:openFolder', (_event, payload) => openFolder(payload && payload.path));
};

const dispose = () => {
  for (const req of streams.values()) req.destroy();
  streams.clear();
  for (const id of Array.from(downloads.keys())) cancelDownload({ id });
};

module.exports = { register, dispose };
