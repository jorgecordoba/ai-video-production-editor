const ALLOWED_PATH = /^\/(?:text_to_video|image_to_video|video_to_hdr|text_to_speech|tasks\/[a-zA-Z0-9-]+|voices(?:\?[a-zA-Z0-9=&%._~-]*)?)$/;
// GET for task status and the voice list; POST for everything else.
const isGetPath = (path) => path.startsWith('/tasks/') || /^\/voices(?:\?|$)/.test(path);

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { path, method = 'POST', body } = req.body || {};
  const key = String(req.headers['x-runway-api-key'] || '').trim();
  if (!key) return res.status(401).json({ error: 'Runway API key missing' });
  if (typeof path !== 'string' || !ALLOWED_PATH.test(path)) return res.status(400).json({ error: 'Invalid Runway path' });
  if (!((isGetPath(path) && method === 'GET') || (!isGetPath(path) && method === 'POST'))) {
    return res.status(400).json({ error: 'Invalid Runway method' });
  }
  try {
    const response = await fetch(`https://api.dev.runwayml.com/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, 'X-Runway-Version': '2024-11-06', 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body || {}),
    });
    const payload = await response.text();
    res.status(response.status).setHeader('Content-Type', response.headers.get('content-type') || 'application/json').send(payload);
  } catch (error) {
    res.status(502).json({ error: error instanceof Error ? error.message : 'Runway request failed' });
  }
};
