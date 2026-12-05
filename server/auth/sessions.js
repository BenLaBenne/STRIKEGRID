// STRIKEGRID - server/auth/sessions.js
// Password hashing (bcrypt, spec 20) + expiring sessions stored in DB.
// Auth token: random hex, only its sha256 is persisted. Delivered via
// HttpOnly cookie AND Bearer header (WS + cross-origin static hosting).

import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { query } from '../db/index.js';
import { config } from '../config.js';

export function hashPassword(pw) {
  return bcrypt.hash(pw, 10);
}
export function verifyPassword(pw, hash) {
  return bcrypt.compare(pw, hash);
}

export function sha256(s) { return createHash('sha256').update(String(s)).digest('hex'); }

export async function createSession(userId) {
  const token = randomBytes(32).toString('hex');
  const id = randomBytes(16).toString('hex');
  const expires = new Date(Date.now() + config.sessionTtlDays * 86400_000);
  await query(
    'INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES ($1,$2,$3,$4)',
    [id, userId, sha256(token), expires.toISOString()]
  );
  return { token, id, expires };
}

export async function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  const res = await query(
    `SELECT s.id AS session_id, s.expires_at, u.id AS user_id, u.username, u.role, u.account_status
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1`,
    [sha256(token)]
  );
  const row = res.rows && res.rows[0];
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await query('DELETE FROM sessions WHERE id = $1', [row.session_id]);
    return null;
  }
  if (row.account_status === 'banned') return { blocked: 'banned', user: row };
  if (row.account_status === 'suspended') return { blocked: 'suspended', user: row };
  return { user: row };
}

export async function destroySession(token) {
  if (!token) return;
  await query('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]);
}

export function tokenFromReq(req) {
  const h = req.headers.authorization || '';
  if (/^Bearer /i.test(h)) return h.slice(7).trim();
  const cookie = req.headers.cookie || '';
  const m = cookie.match(/sg_session=([0-9a-f]+)/i);
  return m ? m[1] : null;
}

// Sliding renewal: touch sessions used in the last hour once per 10 minutes.
let lastTouch = 0;
export async function touchSession(sessionId) {
  const now = Date.now();
  if (now - lastTouch < 600_000) return;
  lastTouch = now;
  const horizon = new Date(now + 2 * 86400_000).toISOString();
  const renewed = new Date(now + config.sessionTtlDays * 86400_000).toISOString();
  await query(
    'UPDATE sessions SET expires_at = $2 WHERE id = $1 AND expires_at < $3',
    [sessionId, renewed, horizon]
  ).catch(() => {});
}
