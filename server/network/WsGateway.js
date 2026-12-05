// STRIKEGRID - server/network/WsGateway.js
// Versioned WebSocket protocol (spec 16.4 / 19.2). Every inbound message is
// validated: envelope version, type whitelist, field types, size, frequency,
// authentication, match state and permissions. The gateway is the ONLY bridge
// between raw sockets and the game/social modules.

import { WebSocketServer } from 'ws';
import { verifySessionToken, tokenFromReq } from '../auth/sessions.js';
import { C2S } from '../../shared/schemas/protocol.js';
import { RateLimiter } from '../core/ratelimit.js';
import { getSetting } from '../core/settings.js';
import { protocolViolation } from '../moderation/AntiCheat.js';
import { registerSession, unregisterSession, setInMatch, matchIdOf } from '../game/registry.js';
import { matchOfUser } from '../game/MatchManager.js';
import { joinQueue, leaveQueue, inQueue } from '../matchmaking/Matchmaker.js';
import { handleChatSend } from '../social/chat.js';
import { attach as spectateAttach, detach as spectateDetach } from '../spectators/SpectatorManager.js';
import { query } from '../db/index.js';

const globalLimiter = new RateLimiter({ capacity: 60, refillPerSecond: 30, label: 'ws-global' });
const typeLimiters = new Map();

export class ClientSession {
  constructor(ws, user) {
    this.ws = ws;
    this.userId = user.id || user.user_id;
    this.username = user.username;
    this.role = user.role;
    this.match = null;
    this.matchSlot = null;
    this.spectating = null;
    this.alive = true;
    this.lastSeq = 0;
  }
  send(obj) {
    if (this.ws.readyState === 1) {
      try { this.ws.send(JSON.stringify(obj)); } catch { this.alive = false; }
    }
  }
}

export function attachWsGateway(httpServer) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws', maxPayload: 16 * 1024 });

  wss.on('connection', async (ws, req) => {
    let session = null;
    try {
      // auth: token via query (?token=) or cookie header
      const url = new URL(req.url, 'http://localhost');
      const token = url.searchParams.get('token') || tokenFromReq(req);
      if (!token) return ws.close(4401, 'authentication required');
      const ctx = await verifySessionToken(token);
      // ctx may be null (unknown/expired token): guard before reading ctx.blocked
      if (!ctx || ctx.blocked) return ws.close(4403, 'account ' + ((ctx && ctx.blocked) || 'invalid'));
      session = new ClientSession(ws, ctx.user);
      ws.sgSession = session;
      registerSession(session.userId, session);
      session.send({ t: 'welcome', d: { v: 1, userId: session.userId, username: session.username, role: session.role, tick: getSetting('tick_rate', 30) } });

      // auto re-attach to an ongoing match (spec 3.4: reconnection)
      const match = matchOfUser(session.userId);
      if (match) {
        match.attachSession(session);
        setInMatch(session.userId, match.id);
      } else {
        const mid = url.searchParams.get('spectate');
        if (mid) {
          const m = (await import('../game/MatchManager.js')).getMatch(parseInt(mid, 10));
          if (m) spectateAttach(m, session);
          else session.send({ t: 'error', d: { code: 'match_not_found' } });
        }
      }

      ws.on('message', (raw) => {
        onMessage(session, raw).catch((e) => console.error('[ws] message error', e));
      });
      ws.on('close', () => {
        session.alive = false;
        if (session.spectating) spectateDetach(session);
        if (session.match) session.match.detachSession(session);
        leaveQueue(session.userId);
        unregisterSession(session.userId, session);
      });
      ws.on('error', () => {});
    } catch (e) {
      console.error('[ws] connection setup failed', e);
      try { ws.close(1011, 'server error'); } catch {}
    }
  });
  return wss;
}

function limiterFor(type) {
  if (!typeLimiters.has(type)) {
    const spec = C2S[type];
    const rate = spec && spec.rate ? spec.rate : 10;
    typeLimiters.set(type, new RateLimiter({ capacity: Math.max(3, rate), refillPerSecond: rate, label: 'ws-' + type }));
  }
  return typeLimiters.get(type);
}

async function onMessage(session, raw) {
  if (raw.length > getSetting('max_ws_messages_per_s', 40) * 1024) return;
  let msg;
  try { msg = JSON.parse(raw.toString('utf8')); } catch { return protocolViolation(session.userId, 'bad_json'); }
  if (!msg || typeof msg.t !== 'string' || typeof msg.v !== 'number') return protocolViolation(session.userId, 'bad_envelope');
  if (msg.v !== 1) { session.send({ t: 'error', d: { code: 'protocol_version' } }); return; }
  const spec = C2S[msg.t];
  if (!spec) return protocolViolation(session.userId, 'unknown_type:' + msg.t);

  // global + per-type rate limits
  if (!globalLimiter.allow(session.userId + '').ok) { protocolViolation(session.userId, 'flood_global'); return; }
  if (!limiterFor(msg.t).allow(session.userId + '').ok) { protocolViolation(session.userId, 'flood_' + msg.t); return; }

  // field validation
  const d = msg.d || {};
  if (spec.fields) {
    for (const [name, kind] of Object.entries(spec.fields)) {
      if (d[name] === undefined) continue;
      switch (kind) {
        case 'uint': if (!Number.isInteger(d[name]) || d[name] < 0 || d[name] > 1e9) return protocolViolation(session.userId, 'field:' + name); break;
        case 'float': if (!Number.isFinite(d[name])) return protocolViolation(session.userId, 'field:' + name); break;
        case 'string': if (typeof d[name] !== 'string' || d[name].length > 200) return protocolViolation(session.userId, 'field:' + name); break;
        default: break;
      }
    }
  }

  switch (msg.t) {
    case 'ping': session.send({ t: 'pong', d: { time: d.time } }); return;
    case 'chat:send': {
      const r = await handleChatSend(session, msg).catch((e) => ({ error: String(e) }));
      if (r && r.error) session.send({ t: 'error', d: { code: 'chat', message: r.error } });
      return;
    }
    case 'match:queue': {   // join/leave matchmaking over WS
      const mode = d.mode === 'ranked' ? 'ranked' : 'classic';
      if (d.join) {
        const r = await joinQueue(session, { mode });
        session.send({ t: 'match:queued', d: { mode, position: r.position || 0 } });
      } else {
        leaveQueue(session.userId);
        session.send({ t: 'match:unqueued', d: {} });
      }
      return;
    }
    default: break;
  }

  // game messages -> current match (server validates state inside)
  if (session.match) session.match.handleMessage(session, msg);
}

export function broadcastAll(msg) {
  // used by chat-broadcast events; the gateway registers a Bus listener
}
