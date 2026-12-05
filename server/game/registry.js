// STRIKEGRID - server/game/registry.js
// Live session registry (userId -> ws session) + in-match lookup used by
// friends presence, matchmaking and reconnection.

import { query } from '../db/index.js';
import { Bus } from '../core/bus.js';

const sessionsByUser = new Map();  // userId -> ws session object
const matchOfUser = new Map();     // userId -> match id

export function registerSession(userId, session) {
  const old = sessionsByUser.get(userId);
  if (old && old !== session && old.ws && old.ws.readyState === 1) {
    try { old.ws.close(4000, 'replaced by new session'); } catch {}
  }
  sessionsByUser.set(userId, session);
  Bus.emit('presence', { userId, online: true });
}

export function unregisterSession(userId, session) {
  if (sessionsByUser.get(userId) !== session) return;
  sessionsByUser.delete(userId);
  Bus.emit('presence', { userId, online: false });
}

export function getSession(userId) { return sessionsByUser.get(userId) || null; }
export function onlineUserIds() { return [...sessionsByUser.keys()]; }

export function setInMatch(userId, matchId) { matchOfUser.set(userId, matchId); }
export function clearInMatch(userId) { matchOfUser.delete(userId); }
export function inMatch(userId) { return matchOfUser.has(userId); }
export function matchIdOf(userId) { return matchOfUser.get(userId) || null; }

export async function friendsOf(userId) {
  const r = await query('SELECT friend_id FROM friends WHERE user_id = $1', [userId]);
  return r.rows.map((x) => x.friend_id);
}
