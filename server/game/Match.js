// STRIKEGRID - server/game/Match.js
// One match instance: best-of-three 1v1 (spec 3). Server owns the entire
// state machine: ready check, countdown, 180 s rounds, sudden death,
// random side swap each round, eliminations, disconnection forfeit.

import { Simulation } from '../simulation/Simulation.js';
import { GAME } from '../../shared/constants/Game.js';
import { getSetting } from '../core/settings.js';
import { query } from '../db/index.js';
import { BotController } from '../bots/BotController.js';
import { Bus } from '../core/bus.js';

const ROUND_TIME = () => getSetting('round_time_s', GAME.ROUND_TIME);
const RECONNECT_WINDOW = () => getSetting('reconnect_window_s', GAME.RECONNECT_WINDOW_DEFAULT);

export class Match {
  constructor({ id, mode, mapData, mapVersionId, mapName, playerSpecs, tickRate = GAME.TICK_RATE }) {
    this.id = id;
    this.mode = mode;                       // 'classic' | 'ranked'
    this.mapData = mapData;
    this.mapVersionId = mapVersionId;
    this.mapName = mapName;
    this.tickRate = tickRate;
    this.phase = 'created';                  // created -> waiting_ready -> countdown -> live -> round_end -> match_end
    this.phaseUntil = 0;
    this.roundNumber = 0;
    this.scores = [0, 0];                    // rounds won per slot
    this.roundHistory = [];
    this.roundTimer = 0;
    this.suddenDeath = false;
    this.players = playerSpecs;              // [{slot,userId,name,isBot,loadout,skin,session}]
    this.sessions = new Map();               // slot -> ws session
    this.ready = new Set();
    this.disconnectedSince = new Map();      // slot -> ms
    this.sim = null;
    this.bots = new Map();
    this.finished = false;
    this.finalized = false;
    this.spectators = null;                  // attached by SpectatorManager
    this.dbMatchId = null;
  }

  async init() {
    this.sim = new Simulation({
      mapData: this.mapData,
      players: this.players.map((p) => ({ slot: p.slot, userId: p.userId, name: p.name, isBot: p.isBot, loadout: p.loadout, skin: p.skin })),
      seed: (this.id % 100000) + 1,
    });
    await this.sim.init();
    // DB rows
    const m = await query(
      'INSERT INTO matches (mode, map_version_id, status, is_bot_match) VALUES ($1,$2,\'in_progress\',$3) RETURNING id',
      [this.mode, this.mapVersionId, this.players.some((p) => p.isBot)]
    );
    this.dbMatchId = m.rows[0].id;
    for (const p of this.players) {
      await query('INSERT INTO match_players (match_id, user_id, slot, is_bot) VALUES ($1,$2,$3,$4)',
        [this.dbMatchId, p.isBot ? null : p.userId, p.slot, p.isBot]);
    }
    for (const p of this.players) {
      if (p.isBot) this.bots.set(p.slot, new BotController(p.slot));
    }
    this.phase = 'waiting_ready';
    this.phaseUntil = Date.now() + 40_000;   // auto-ready bots + generous client load time
    for (const p of this.players) if (p.isBot) this.ready.add(p.slot);
    return this;
  }

  // ------------------------------------------------------------- sessions
  attachSession(session) {
    const slot = this.players.find((p) => p.userId === session.userId && !p.isBot)?.slot;
    if (slot === undefined) return false;
    this.sessions.set(slot, session);
    this.disconnectedSince.delete(slot);
    session.match = this;
    session.matchSlot = slot;
    this.sendFullState(session, slot);
    return true;
  }

  detachSession(session) {
    for (const [slot, s] of this.sessions) {
      if (s === session) {
        this.sessions.delete(slot);
        this.disconnectedSince.set(slot, Date.now());
      }
    }
    if (session.match === this) { session.match = null; session.matchSlot = null; }
  }

  hasUser(userId) { return this.players.some((p) => p.userId === userId && !p.isBot); }
  isBotMatch() { return this.players.some((p) => p.isBot); }
  activeHumanCount() { return this.players.filter((p) => !p.isBot && this.sessions.has(p.slot)).length; }

  // ------------------------------------------------------------ messages
  handleMessage(session, msg) {
    if (this.hasUser(session.userId) === false && !this.spectatorSessions?.has(session)) return;
    const slot = session.matchSlot;
    switch (msg.t) {
      case 'match:ready': {
        const spec = this.players.find((p) => p.slot === slot);
        if (spec && !spec.isBot) this.ready.add(slot);
        break;
      }
      case 'player:input': {
        if (this.phase === 'live' || this.phase === 'countdown') this.sim.setInput(slot, msg.d);
        break;
      }
      case 'weapon:fire': { if (this.phase === 'live') this.sim.fire(slot); break; }
      case 'weapon:reload': { if (this.phase === 'live') this.sim.reload(slot); break; }
      case 'weapon:select': { if (this.phase === 'live') this.sim.selectWeapon(slot, (msg.d?.slot | 0) || 0); break; }
      case 'grenade:throw': { if (this.phase === 'live') this.sim.throwGrenade(slot, msg.d || {}); break; }
      case 'player:interact': { if (this.phase === 'live') this.sim.interact(slot); break; }
      case 'match:leave': { this.leaveMatch(session.userId); break; }
      case 'spectator:follow': { if (this.spectators) this.spectators.follow(session, msg.d?.target | 0); break; }
      default: break;
    }
  }

  leaveMatch(userId) {
    const spec = this.players.find((p) => p.userId === userId && !p.isBot);
    if (!spec) return;
    // voluntary leave = immediate forfeit round (and match if opponent needs one more)
    if (this.phase === 'live') {
      this.endRound(1 - spec.slot, 'forfeit');
    } else if (this.phase === 'countdown' || this.phase === 'waiting_ready') {
      // leaving before live: forfeit the whole match
      this.scores[1 - spec.slot] = GAME.ROUNDS_TO_WIN;
      this.endMatch(1 - spec.slot, 'forfeit');
    }
    const s = this.sessions.get(spec.slot);
    if (s) { this.sessions.delete(spec.slot); s.match = null; s.matchSlot = null; }
    this.disconnectedSince.delete(spec.slot);
    this.forfeitedBy = spec.slot;
  }

  // ------------------------------------------------------------------ loop
  tick(dt, now) {
    switch (this.phase) {
      case 'waiting_ready': {
        if (this.ready.size >= this.players.length || now > this.phaseUntil) {
          this.startRound();
        }
        break;
      }
      case 'countdown': {
        if (now >= this.phaseUntil) {
          this.phase = 'live';
          this.roundTimer = ROUND_TIME();
          this.suddenDeath = false;
          this.broadcast({ t: 'round:live', d: { round: this.roundNumber } });
        } else {
          this.sim.tick(dt, 'countdown');
        }
        break;
      }
      case 'live': {
        this.sim.tick(dt, 'live');
        // bots think
        for (const [slot, bot] of this.bots) bot.think(this.sim, dt);
        // elimination?
        for (const p of this.players) {
          const st = this.sim.players.get(p.slot);
          if (st && !st.alive && this.phase === 'live') {
            this.endRound(1 - p.slot, 'elimination');
            return;
          }
        }
        // disconnect forfeit
        for (const [slot, since] of this.disconnectedSince) {
          if (now - since > RECONNECT_WINDOW() * 1000) {
            this.endRound(1 - slot, 'forfeit-disconnect');
            return;
          }
        }
        // round timer -> sudden death (spec 3.1: after 180 s, play until elimination)
        this.roundTimer -= dt;
        if (this.roundTimer <= 0 && !this.suddenDeath) {
          this.suddenDeath = true;
          this.broadcast({ t: 'round:suddenDeath', d: { round: this.roundNumber } });
        }
        break;
      }
      case 'round_end': {
        if (now >= this.phaseUntil) {
          if (this.scores[0] >= GAME.ROUNDS_TO_WIN) this.endMatch(0, 'rounds');
          else if (this.scores[1] >= GAME.ROUNDS_TO_WIN) this.endMatch(1, 'rounds');
          else this.startRound();
        }
        break;
      }
      case 'match_end': break;
      default: break;
    }
  }

  startRound() {
    this.roundNumber += 1;
    this.sim.roundNumber = this.roundNumber;
    // random side swap each round (spec 3.1)
    const spawns = this.mapData.spawns.slice();
    const swap = Math.random() < 0.5;
    const ordered = swap ? [spawns[1], spawns[0]] : [spawns[0], spawns[1]];
    this.sim.resetRound(ordered);
    this.phase = 'countdown';
    this.phaseUntil = Date.now() + GAME.COUNTDOWN_TIME * 1000;
    this.broadcast({ t: 'round:started', d: { round: this.roundNumber, countdown: GAME.COUNTDOWN_TIME, swap, scores: this.scores, map: this.mapName, mode: this.mode } });
  }

  endRound(winnerSlot, reason) {
    if (this.phase !== 'live' && this.phase !== 'countdown') return;
    this.scores[winnerSlot] += 1;
    this.phase = 'round_end';
    this.phaseUntil = Date.now() + 4_000;
    const roundInfo = {
      round: this.roundNumber, winner: winnerSlot, reason, scores: this.scores,
      suddenDeath: this.suddenDeath, eliminations: this.sim.eliminations.slice(),
    };
    this.roundHistory.push(roundInfo);
    this.broadcast({ t: 'round:finished', d: roundInfo });
    // persist the round row (essential events, spec 3.3)
    query('INSERT INTO rounds (match_id, number, winner_id, end_reason, duration_s, sudden_death) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
      [this.dbMatchId, this.roundNumber, this.players[winnerSlot]?.userId ?? null, reason,
       ROUND_TIME() - this.roundTimer, this.suddenDeath])
      .then((r) => {
        const roundId = r.rows && r.rows[0] && r.rows[0].id;
        for (const ev of this.sim.eliminations) {
          query('INSERT INTO match_events (round_id, tick, type, data) VALUES ($1,$2,$3,$4)',
            [roundId, ev.tick, 'elimination', JSON.stringify(ev)]).catch(() => {});
        }
      })
      .catch(() => {});
  }

  endMatch(winnerSlot, reason) {
    if (this.finished) return;
    this.finished = true;
    this.phase = 'match_end';
    this.phaseUntil = Date.now() + 10_000;
    this.winnerSlot = winnerSlot;
    const summary = {
      winner: winnerSlot, reason, scores: this.scores,
      rounds: this.roundHistory,
      stats: this.players.map((p) => {
        const st = this.sim.players.get(p.slot);
        return { slot: p.slot, userId: p.userId, name: p.name, isBot: p.isBot, kills: st ? st.kills : 0, damage: st ? Math.round(st.damageDealt) : 0 };
      }),
      mode: this.mode, map: this.mapName,
    };
    this.broadcast({ t: 'match:finished', d: summary });
    Bus.emit('match-finished', { match: this, summary });
    setTimeout(() => this.disposeIfNoHumans(), this.phaseUntil - Date.now() + 2000);
  }

  // ------------------------------------------------------------------ state
  buildSnapshot(slot) {
    const base = this.sim.snapshotFor(slot);
    return {
      tick: Math.floor(this.sim.time * this.tickRate),
      phase: this.phase, round: this.roundNumber, roundTimeLeft: Math.max(0, Math.round(this.roundTimer * 10) / 10),
      suddenDeath: this.suddenDeath, scores: this.scores,
      mode: this.mode, map: this.mapName, countdownLeft: Math.max(0, (this.phaseUntil - Date.now()) / 1000),
      ...base,
    };
  }

  buildPublicSnapshot() {
    const base = this.sim.snapshotPublic();
    return {
      tick: Math.floor(this.sim.time * this.tickRate),
      phase: this.phase, round: this.roundNumber, roundTimeLeft: Math.max(0, Math.round(this.roundTimer * 10) / 10),
      suddenDeath: this.suddenDeath, scores: this.scores, mode: this.mode, map: this.mapName,
      ...base,
    };
  }

  broadcast(msg) {
    for (const [slot, s] of this.sessions) {
      try { s.send(msg); } catch { this.disconnectedSince.set(slot, this.disconnectedSince.get(slot) || Date.now()); }
    }
    if (this.spectators) this.spectators.broadcast(this, msg);
  }

  broadcastState() {
    for (const [slot, s] of this.sessions) {
      try { s.send({ t: 'player:state', d: this.buildSnapshot(slot) }); } catch { /* handled by close */ }
    }
    if (this.spectators) this.spectators.broadcast(this, { t: 'player:state', d: this.buildPublicSnapshot() });
  }

  sendFullState(session, slot) {
    // mapData is embedded: the client builds the arena from this message
    // directly, avoiding two HTTP round trips that, on free hosting tiers,
    // delayed the map by seconds (arena invisible when the round went live).
    session.send({ t: 'match:started', d: { matchId: this.id, mode: this.mode, map: this.mapName, dimensions: this.mapData.dimensions, mapVersionId: this.mapVersionId, mapData: this.mapData, scores: this.scores, round: this.roundNumber, phase: this.phase } });
    session.send({ t: 'match:state', d: this.buildSnapshot(slot) });
    this.players.filter((p) => p.slot !== slot).forEach((p) => session.send({ t: 'player:joined', d: { slot: p.slot, name: p.name, userId: p.userId, isBot: p.isBot } }));
  }

  sendEffects() {
    const effects = this.sim.drainEffects();
    if (effects.length) this.broadcast({ t: 'effect:events', d: { events: effects } });
  }

  disposeIfNoHumans() {
    const humans = this.activeHumanCount();
    if (humans === 0) this.dispose();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    try { this.sim.dispose(); } catch {}
    if (this.spectators) this.spectators.remove();
    for (const s of this.sessions.values()) { try { s.match = null; s.matchSlot = null; } catch {} }
  }
}
