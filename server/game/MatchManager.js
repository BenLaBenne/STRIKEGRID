// STRIKEGRID - server/game/MatchManager.js
// Owns every live match instance and steps them all at the fixed server tick
// (30 Hz). Matchmaking asks for matches here; finished matches are persisted
// through ProgressionService (XP/credits/rating/quests/battle pass).

import { Match } from './Match.js';
import { query } from '../db/index.js';
import { randomPublishedMap } from '../maps/MapService.js';
import { getActiveLoadout } from '../progression/PlayerLoadout.js';
import { Bus } from '../core/bus.js';
import { setInMatch, clearInMatch } from './registry.js';
import { GAME } from '../../shared/constants/Game.js';

const matches = new Map();       // matchId -> Match
let nextMatchId = 1;
let loopHandle = null;
let lastStep = 0;
let acc = 0;

export function activeMatchCount() { return matches.size; }
export function getMatch(id) { return matches.get(id) || null; }
export function matchOfUser(userId) {
  for (const m of matches.values()) if (m.hasUser(userId)) return m;
  return null;
}
export function joinableMatches() {
  return [...matches.values()].map((m) => ({
    id: m.id, mode: m.mode, map: m.mapName, phase: m.phase,
    players: m.players.map((p) => ({ name: p.name, isBot: p.isBot })),
  }));
}

export async function startLoop(tickRate = GAME.TICK_RATE) {
  if (loopHandle) return;
  lastStep = Date.now();
  const dt = 1 / tickRate;
  loopHandle = setInterval(() => {
    const now = Date.now();
    acc += Math.min(0.25, (now - lastStep) / 1000);   // catch up (max 250 ms)
    lastStep = now;
    while (acc >= dt) {
      stepAll(dt, now);
      acc -= dt;
    }
  }, 1000 / tickRate);
}

export function stopLoop() { if (loopHandle) clearInterval(loopHandle); loopHandle = null; }

function stepAll(dt, now) {
  for (const m of matches.values()) {
    try {
      m.tick(dt, now);
      if (m.phase === 'live' || m.phase === 'countdown') {
        m.broadcastState();
        m.sendEffects();
      }
      if (m.phase === 'match_end' && now > m.phaseUntil + 5000) {
        if (!m.disposed) m.dispose();
        matches.delete(m.id);
        for (const p of m.players) if (!p.isBot) clearInMatch(p.userId);
      }
    } catch (e) {
      console.error('[match] tick error', m.id, e);
      m.dispose();
      matches.delete(m.id);
    }
  }
}

// playerSpecs: [{userId, name, session, isBot, partyId}]
export async function createMatch(mode, playerSpecs, forcedMapVersionId = null) {
  const map = forcedMapVersionId ? (await import('../maps/MapService.js')).loadFullMapVersion(forcedMapVersionId) : await randomPublishedMap(mode);
  if (!map) throw new Error('no published map available for mode ' + mode);
  const specs = [];
  for (let i = 0; i < playerSpecs.length; i++) {
    const p = playerSpecs[i];
    const isBot = !!p.isBot;
    const loadout = isBot
      ? { weapon1: 'scar', weapon2: 'smg', grenades: ['smoke'] }
      : await getActiveLoadout(p.userId);
    specs.push({
      slot: i,
      userId: isBot ? null : p.userId,
      name: p.name,
      isBot,
      loadout,
      skin: p.skin || {},
    });
  }
  const match = new Match({
    id: nextMatchId++,
    mode,
    mapData: map.mapData,
    mapVersionId: map.versionId,
    mapName: await mapNameOf(map.versionId),
    playerSpecs: specs,
  });
  await match.init();
  matches.set(match.id, match);
  for (const p of specs) if (!p.isBot) setInMatch(p.userId, match.id);
  for (const p of playerSpecs) {
    if (!p.isBot && p.session) {
      match.attachSession(p.session);
      p.session.send({ t: 'match:found', d: { matchId: match.id, mode, map: match.mapName } });
    }
  }
  Bus.emit('match-created', { match });
  return match;
}

async function mapNameOf(versionId) {
  const r = await query(
    `SELECT m.name FROM maps m JOIN map_versions v ON v.map_id = m.id WHERE v.id = $1`, [versionId]);
  return r.rows[0] ? r.rows[0].name : 'Unknown';
}

export function allMatchesSummary() {
  return [...matches.values()].map((m) => ({
    id: m.id, mode: m.mode, map: m.mapName, phase: m.phase, round: m.roundNumber,
    scores: m.scores, players: m.players.map((p) => ({ name: p.name, isBot: p.isBot, slot: p.slot })),
    spectators: m.spectators ? m.spectators.count(m) : 0,
  }));
}
