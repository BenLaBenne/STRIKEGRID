// STRIKEGRID - server/auth/middleware.js
// Auth + permission middleware. Admin routes verify permissions server-side
// on EVERY operation (spec 15.2) - hiding buttons is never the protection.

import { tokenFromReq, verifySessionToken } from './sessions.js';
import { query } from '../db/index.js';

export async function authContext(req) {
  const token = tokenFromReq(req);
  if (!token) return { user: null, token: null };
  const res = await verifySessionToken(token);
  return { ...res, token };
}

export function requireAuth() {
  return async (req, res, next) => {
    const ctx = await authContext(req);
    if (!ctx.user || ctx.blocked) {
      return res.status(ctx.blocked === 'banned' ? 403 : 401).json({ ok: false, error: ctx.blocked ? `account ${ctx.blocked}` : 'authentication required' });
    }
    req.user = ctx.user;
    req.sessionToken = ctx.token;
    next();
  };
}

const ROLE_HIERARCHY = { player: 0, moderator: 1, admin: 2, owner: 3 };

export async function hasPermission(role, permission) {
  if (!role) return false;
  if (role === 'owner') return true;                    // OWNER: full control (spec 15.1)
  const res = await query('SELECT 1 AS ok FROM admin_permissions WHERE role = $1 AND permission = $2', [role, permission]);
  return !!(res.rows && res.rows.length);
}

export function requireRole(minRole) {
  return async (req, res, next) => {
    if (!req.user) return res.status(401).json({ ok: false, error: 'authentication required' });
    const lvl = ROLE_HIERARCHY[req.user.role] ?? -1;
    if (lvl < ROLE_HIERARCHY[minRole]) return res.status(403).json({ ok: false, error: 'insufficient role' });
    next();
  };
}

export function requirePermission(permission) {
  return async (req, res, next) => {
    if (!req.user) return res.status(401).json({ ok: false, error: 'authentication required' });
    const ok = await hasPermission(req.user.role, permission);
    if (!ok) {
      await query('INSERT INTO admin_logs (actor_id, action, target, details) VALUES ($1,$2,$3,$4)',
        [req.user.id, 'permission_denied', permission, `${req.user.username} tried ${req.method} ${req.originalUrl}`]).catch(() => {});
      return res.status(403).json({ ok: false, error: 'missing permission: ' + permission });
    }
    next();
  };
}

export async function logAdminAction(userId, action, target, details) {
  await query('INSERT INTO admin_logs (actor_id, action, target, details) VALUES ($1,$2,$3,$4)',
    [userId, action, target, details]);
}
