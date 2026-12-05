// STRIKEGRID - server/api/helpers.js

export function sendOk(res, data) { res.json({ ok: true, data }); }
export function sendErr(res, status, error) { res.status(status).json({ ok: false, error }); }

const MAX_BODY = 64 * 1024;
export function readJson(req) {
  // express.json() middleware already parsed the body when present
  if (req.body !== undefined && req.body !== null) return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('invalid JSON')); }
    });
    req.on('error', reject);
  });
}

// wrap async handlers so rejections become 500s instead of hanging sockets
export function h(fn) {
  return (req, res) => {
    fn(req, res).catch((e) => {
      console.error('[api]', req.method, req.originalUrl, e);
      sendErr(res, 500, 'internal error');
    });
  };
}

// Escape any text destined for HTML surfaces (defense in depth vs stored XSS)
import { escapeHtml } from '../../shared/validators/validators.js';
export { escapeHtml };
