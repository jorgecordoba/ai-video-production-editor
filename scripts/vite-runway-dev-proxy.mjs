// Serves api/runway/proxy.js (a Vercel function in production) from the Vite dev server,
// so the browser build can reach Runway with `npm run dev`. Requests go straight from this
// local server to api.dev.runwayml.com; the user's key never passes through a third party.

import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const handlerPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'api', 'runway', 'proxy.js');

const readBody = (req) => new Promise((resolve, reject) => {
  let data = '';
  req.setEncoding('utf8');
  req.on('data', (chunk) => { data += chunk; if (data.length > 30 * 1024 * 1024) reject(new Error('Request body too large')); });
  req.on('end', () => resolve(data));
  req.on('error', reject);
});

/** Minimal Vercel-style response helpers (status/json/send/setHeader chaining) over Node's response. */
const vercelResponse = (res) => {
  const out = {
    status(code) { res.statusCode = code; return out; },
    setHeader(name, value) { res.setHeader(name, value); return out; },
    json(value) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(value)); return out; },
    send(value) { res.end(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)); return out; },
  };
  return out;
};

export const runwayDevProxy = () => ({
  name: 'runway-dev-proxy',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/api/runway/proxy', async (req, res) => {
      try {
        const raw = await readBody(req);
        let body = {};
        try { body = raw ? JSON.parse(raw) : {}; } catch { body = {}; }
        // Load fresh each time so edits to the handler apply without restarting Vite.
        delete require.cache[handlerPath];
        const handler = require(handlerPath);
        await handler({ method: req.method, headers: req.headers, body }, vercelResponse(res));
      } catch (error) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : 'Runway dev proxy failed' }));
      }
    });
  },
});
