// The Runway calls the browser build may make, by method. Anything else is refused.
const VOICE_PATH = /^\/voices\/[0-9a-fA-F-]{36}$/;
const ALLOWED = [
  ['POST', /^\/(?:text_to_video|image_to_video|text_to_image|video_to_hdr|text_to_speech)$/],
  ['GET', /^\/tasks\/[a-zA-Z0-9-]+$/],
  ['GET', /^\/voices(?:\?[a-zA-Z0-9=&%._~-]*)?$/],
  ['POST', /^\/voices(?:\/preview)?$/],
  ['GET', VOICE_PATH],
  ['PATCH', VOICE_PATH],
  ['DELETE', VOICE_PATH],
];
const isAllowed = (method, path) => ALLOWED.some(([allowedMethod, pattern]) => allowedMethod === method && pattern.test(path));

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { path, method = 'POST', body } = req.body || {};
  const key = String(req.headers['x-runway-api-key'] || '').trim();
  if (!key) return res.status(401).json({ error: 'Runway API key missing' });
  if (typeof path !== 'string' || typeof method !== 'string' || !isAllowed(method, path)) {
    return res.status(400).json({ error: 'Invalid Runway path or method' });
  }
  try {
    const response = await fetch(`https://api.dev.runwayml.com/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, 'X-Runway-Version': '2024-11-06', 'Content-Type': 'application/json' },
      body: method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify(body || {}),
    });
    const payload = await response.text();
    res.status(response.status).setHeader('Content-Type', response.headers.get('content-type') || 'application/json').send(payload);
  } catch (error) {
    res.status(502).json({ error: error instanceof Error ? error.message : 'Runway request failed' });
  }
};
