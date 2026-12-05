// STRIKEGRID - server/spectators/SpectatorManager.js
// Spectator streams are DELAYED at the SERVER (spec 8): snapshots enter a
// queue and are only flushed after the configured delay. Follow targeting +
// filtered data (no private ammo/reserve, no chat relay to spectators).

import { getSetting } from '../core/settings.js';

const channels = new Map();   // matchId -> Channel

class Channel {
  constructor() {
    this.sessions = new Set();
    this.buffer = [];         // { at, msg }
  }
}

// The API object a Match talks to (match.spectators).
function channelApi(matchId) {
  return {
    broadcast: (match, msg) => {
      const ch = channels.get(matchId);
      if (!ch) return;
      const payload = msg.t === 'player:state' ? filterForSpectators(msg) : msg;
      ch.buffer.push({ at: Date.now(), msg: payload });
    },
    follow: (session, slot) => {
      const ch = channels.get(matchId);
      if (ch) ch.followSlot = slot;
    },
    remove: () => {
      const ch = channels.get(matchId);
      if (ch) {
        for (const s of ch.sessions) { try { s.spectating = null; } catch {} }
        channels.delete(matchId);
      }
    },
    count: () => {
      const ch = channels.get(matchId);
      return ch ? ch.sessions.size : 0;
    },
  };
}

export function attach(match, session) {
  let ch = channels.get(match.id);
  if (!ch) {
    ch = new Channel();
    channels.set(match.id, ch);
    match.spectators = channelApi(match.id);
  }
  ch.sessions.add(session);
  session.spectating = match.id;
  session.send({ t: 'spectator:joined', d: { matchId: match.id, mode: match.mode, map: match.mapName, scores: match.scores } });
  return true;
}

export function detach(session) {
  const matchId = session.spectating;
  if (!matchId) return;
  const ch = channels.get(matchId);
  if (ch) {
    ch.sessions.delete(session);
    if (!ch.sessions.size) channels.delete(matchId);
  }
  session.spectating = null;
}

function filterForSpectators(msg) {
  const d = msg.d;
  if (d && Array.isArray(d.players)) {
    for (const p of d.players) { delete p.ammo; delete p.reserve; delete p.grenades; }
  }
  return msg;
}

export function spectatorMatchIds() { return [...channels.keys()]; }

// flush loop: releases messages older than the server-side delay
let flushHandle = null;
export function startLoop() {
  if (flushHandle) return;
  flushHandle = setInterval(() => {
    const delayMs = Math.max(0, getSetting('spectator_delay_s', 10)) * 1000;
    const now = Date.now();
    for (const ch of channels.values()) {
      const due = ch.buffer.filter((b) => now - b.at >= delayMs);
      ch.buffer = ch.buffer.filter((b) => now - b.at < delayMs);
      for (const s of ch.sessions) {
        for (const b of due) { try { s.send(b.msg); } catch {} }
      }
    }
  }, 500);
}
export function stopLoop() { if (flushHandle) clearInterval(flushHandle); flushHandle = null; }
