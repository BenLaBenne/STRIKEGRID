// STRIKEGRID - server/matchmaking/Matchmaker.js
// Automated opponent search (spec 4): mode/level/region/latency aware when
// available, cross-play preference respected, party members not matched
// against each other, bot fallback after 10 s in classic mode (NEVER ranked).

import { query } from '../db/index.js';
import { createMatch } from '../game/MatchManager.js';
import { getSession } from '../game/registry.js';
import { getSetting } from '../core/settings.js';
import { GAME } from '../../shared/constants/Game.js';

const queue = new Map();   // userId -> entry
let loopHandle = null;
let botCounter = 0;

export function queueSnapshot() {
  return [...queue.values()].map((e) => ({ userId: e.userId, mode: e.mode, joinedAt: e.joinedAt, partyId: e.partyId }));
}

export async function joinQueue(session, { mode = 'classic' }) {
  if (!['classic', 'ranked'].includes(mode)) return { ok: false, error: 'unknown mode' };
  if (queue.has(session.userId)) return { ok: false, error: 'already queued' };
  const rating = await ratingOf(session.userId);
  const userInfo = await query('SELECT platform, crossplay, region FROM users WHERE id = $1', [session.userId]);
  const u = userInfo.rows[0] || {};
  const partyId = await partyIdOf(session.userId);
  const entry = {
    userId: session.userId,
    name: session.username,
    session,
    mode,
    rating,
    platform: u.platform || 'pc',
    crossplay: u.crossplay !== false,
    region: u.region || 'eu',
    partyId: partyId || null,
    joinedAt: Date.now(),
  };
  queue.set(session.userId, entry);
  return { ok: true, position: queue.size };
}

export function leaveQueue(userId) {
  const had = queue.delete(userId);
  return { ok: true, left: had };
}

export function inQueue(userId) { return queue.has(userId); }

export async function startLoop() {
  if (loopHandle) return;
  loopHandle = setInterval(() => {
    matchTick().catch((e) => console.error('[matchmaking]', e));
  }, 1000);
}

export function stopLoop() { if (loopHandle) clearInterval(loopHandle); loopHandle = null; }

async function matchTick() {
  const now = Date.now();
  // 1) try to pair humans
  const entries = [...queue.values()].sort((a, b) => a.joinedAt - b.joinedAt);
  for (let i = 0; i < entries.length; i++) {
    const a = entries[i];
    if (!queue.has(a.userId)) continue;   // matched earlier this pass
    for (let j = i + 1; j < entries.length; j++) {
      const b = entries[j];
      if (!queue.has(b.userId)) continue;
      if (a.mode !== b.mode) continue;
      // cross-play preference (spec 4.4)
      if (!a.crossplay && !b.crossplay && a.platform !== b.platform) continue;
      // never match two members of the same party (spec 4.1/4.3)
      if (a.partyId && b.partyId && a.partyId === b.partyId) continue;
      // rating window widens with search time
      const window = Math.min(GAME.RATING_WINDOW_MAX, GAME.RATING_WINDOW_START +
        Math.floor((now - Math.min(a.joinedAt, b.joinedAt)) / 1000) * GAME.RATING_WINDOW_GROWTH);
      if (Math.abs(a.rating - b.rating) > window) continue;
      // region preference: same region first, widen after 20 s
      if (a.region !== b.region && now - Math.min(a.joinedAt, b.joinedAt) < 20_000) continue;
      // both must still be online
      if (!getSession(a.userId) || !getSession(b.userId)) continue;
      await pairMatch(a, b);
      break;
    }
  }
  // 2) bot fallback - classic mode ONLY (spec 4.1: no bots in ranked)
  const botAfter = getSetting('bot_fallback_after_s', GAME.BOT_FALLBACK_AFTER_S) * 1000;
  for (const e of [...queue.values()]) {
    if (e.mode !== 'classic') continue;
    if (now - e.joinedAt < botAfter) continue;
    if (!getSession(e.userId)) { queue.delete(e.userId); continue; }
    await botMatch(e);
  }
}

async function pairMatch(a, b) {
  queue.delete(a.userId); queue.delete(b.userId);
  try {
    await createMatch(a.mode, [
      { userId: a.userId, name: a.name, session: a.session, partyId: a.partyId },
      { userId: b.userId, name: b.name, session: b.session, partyId: b.partyId },
    ]);
  } catch (e) {
    console.error('[matchmaking] createMatch failed', e);
    for (const x of [a, b]) {
      const s = getSession(x.userId);
      if (s) s.send({ t: 'error', d: { code: 'match_failed', message: 'match creation failed' } });
      queue.set(x.userId, x);
    }
  }
}

async function botMatch(e) {
  queue.delete(e.userId);
  botCounter += 1;
  try {
    await createMatch(e.mode, [
      { userId: e.userId, name: e.name, session: e.session, partyId: e.partyId },
      { userId: null, name: 'SG-Bot-' + (botCounter % 100), isBot: true },
    ]);
  } catch (err) {
    console.error('[matchmaking] bot match failed', err);
    const s = getSession(e.userId);
    if (s) s.send({ t: 'error', d: { code: 'match_failed', message: 'bot match failed' } });
    queue.set(e.userId, e);
  }
}

async function ratingOf(userId) {
  const r = await query('SELECT competitive_rating FROM player_profiles WHERE user_id = $1', [userId]);
  return r.rows[0] ? parseInt(r.rows[0].competitive_rating, 10) : 1000;
}

async function partyIdOf(userId) {
  const r = await query('SELECT party_id FROM party_members WHERE user_id = $1', [userId]);
  return r.rows[0] ? r.rows[0].party_id : null;
}
