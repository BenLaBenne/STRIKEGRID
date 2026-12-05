// STRIKEGRID - server/api/auth.routes.js
// Register / login / logout / session info (spec 19.1, 20).

import { Router } from 'express';
import { query } from '../db/index.js';
import { hashPassword, verifyPassword, createSession, destroySession, tokenFromReq } from '../auth/sessions.js';
import { cleanUsername, cleanPassword } from '../../shared/validators/validators.js';
import { h, sendOk, sendErr, readJson } from './helpers.js';
import { RateLimiter, ipOf } from '../core/ratelimit.js';
import { getSetting } from '../core/settings.js';

const registerLimiter = new RateLimiter({ capacity: 3, refillPerSecond: 1 / 300, label: 'register' }); // 3 per 5 min
const loginLimiter = new RateLimiter({ capacity: 8, refillPerSecond: 8 / 900, label: 'login' });        // 8 per 15 min

const router = Router();

router.post('/auth/register', h(async (req, res) => {
  if (!registerLimiter.allow(ipOf(req)).ok) return sendErr(res, 429, 'too many registrations, retry later');
  const body = await readJson(req);
  const username = cleanUsername(body.username || '');
  const password = cleanPassword(body.password || '');
  if (!username) return sendErr(res, 400, 'username must be 3-20 chars (letters, digits, _ -)');
  if (!password) return sendErr(res, 400, 'password must be 8-100 characters');
  const dup = await query('SELECT id FROM users WHERE lower(username) = lower($1)', [username]);
  if (dup.rows && dup.rows.length) return sendErr(res, 409, 'username already taken');

  const hash = await hashPassword(password);
  const u = await query('INSERT INTO users (username, password_hash, role, account_status) VALUES ($1,$2,\'player\',\'active\') RETURNING id, username, role', [username, hash]);
  const userId = u.rows[0].id;
  await query('INSERT INTO player_profiles (user_id, credits) VALUES ($1, $2)', [userId, getSetting('starting_credits', 500)]);
  // default loadout slot + default skins owned
  await query('INSERT INTO player_inventory (user_id, item_code, origin) VALUES ($1, \'skin_player_default\', \'default\'), ($1, \'skin_scar_default\', \'default\' )', [userId]);
  await query(`INSERT INTO player_loadouts (user_id, name, weapon1, weapon2, grenades, active) VALUES ($1, 'Default', 'scar', 'smg', '["smoke","flash"]', true)`, [userId]);
  await query('INSERT INTO weapon_unlocks (user_id, weapon_code) VALUES ($1,\'scar\'), ($1,\'smg\'), ($1,\'shotgun\'), ($1,\'sniper\')', [userId]);

  const session = await createSession(userId);
  setSessionCookie(res, session.token);
  sendOk(res, { user: u.rows[0], token: session.token, expiresAt: session.expires });
}));

router.post('/auth/login', h(async (req, res) => {
  if (!loginLimiter.allow(ipOf(req)).ok) return sendErr(res, 429, 'too many attempts, retry later');
  const body = await readJson(req);
  const username = String(body.username || '').slice(0, 40);
  const password = String(body.password || '').slice(0, 120);
  const u = await query('SELECT id, username, role, account_status, password_hash FROM users WHERE lower(username) = lower($1)', [username]);
  const row = u.rows && u.rows[0];
  const passwordOk = row ? await verifyPassword(password, row.password_hash) : false;
  if (!row || !passwordOk) return sendErr(res, 401, 'invalid credentials');
  if (row.account_status === 'banned') return sendErr(res, 403, 'account banned');
  if (row.account_status === 'suspended') {
    const s = await query('SELECT expires_at FROM sanctions WHERE user_id = $1 AND type = \'suspension\' AND status = \'active\' ORDER BY created_at DESC LIMIT 1', [row.id]);
    const until = s.rows && s.rows[0] && new Date(s.rows[0].expires_at);
    if (until && until.getTime() > Date.now()) return sendErr(res, 403, `account suspended until ${until.toISOString()}`);
    if (until) await query("UPDATE users SET account_status = 'active' WHERE id = $1", [row.id]);
  }
  await query('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = $1', [row.id]);
  const session = await createSession(row.id);
  setSessionCookie(res, session.token);
  sendOk(res, { user: { id: row.id, username: row.username, role: row.role }, token: session.token, expiresAt: session.expires });
}));

router.post('/auth/logout', h(async (req, res) => {
  const token = tokenFromReq(req);
  if (token) await destroySession(token);
  clearSessionCookie(res);
  sendOk(res, { loggedOut: true });
}));

router.get('/auth/me', h(async (req, res) => {
  const token = tokenFromReq(req);
  if (!token) return sendErr(res, 401, 'authentication required');
  const { verifySessionToken } = await import('../auth/sessions.js');
  const ctx = await verifySessionToken(token);
  if (!ctx || ctx.blocked) return sendErr(res, 401, ctx && ctx.blocked ? `account ${ctx.blocked}` : 'invalid session');
  const p = await query('SELECT level, xp, credits, competitive_rating, victories, defeats, eliminations, matches_played FROM player_profiles WHERE user_id = $1', [ctx.user.user_id]);
  sendOk(res, { user: ctx.user, profile: p.rows[0] || null, token });
}));

function setSessionCookie(res, token) {
  res.setHeader('Set-Cookie', `sg_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${7 * 86400}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
}
function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', 'sg_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
}

export default router;
