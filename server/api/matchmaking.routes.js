// STRIKEGRID - server/api/matchmaking.routes.js
// HTTP matchmaking intent (spec 19.1). Actual pairing runs on the live WS
// session: the player must be online (spec 4.1 - automated search).

import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { h, sendOk, sendErr, readJson } from './helpers.js';
import { joinQueue, leaveQueue, inQueue, queueSnapshot } from '../matchmaking/Matchmaker.js';
import { matchOfUser } from '../game/MatchManager.js';
import { getSession, inMatch } from '../game/registry.js';

const router = Router();
router.use(requireAuth());

router.post('/matchmaking/join', h(async (req, res) => {
  const body = await readJson(req);
  const mode = body.mode === 'ranked' ? 'ranked' : 'classic';
  if (inMatch(req.user.user_id)) return sendErr(res, 409, 'already in a match');
  if (!getSession(req.user.user_id)) return sendErr(res, 409, 'websocket session required for matchmaking');
  const r = await joinQueue(getSession(req.user.user_id), { mode });
  if (!r.ok) return sendErr(res, 409, r.error);
  sendOk(res, { queued: true, mode, position: r.position });
}));

router.post('/matchmaking/leave', h(async (req, res) => {
  leaveQueue(req.user.user_id);
  sendOk(res, { left: true });
}));

router.get('/matchmaking/status', h(async (req, res) => {
  const match = matchOfUser(req.user.user_id);
  sendOk(res, {
    queued: inQueue(req.user.user_id),
    inMatch: !!match,
    match: match ? { id: match.id, mode: match.mode, phase: match.phase, round: match.roundNumber, scores: match.scores } : null,
    queueSize: queueSnapshot().length,
  });
}));

router.get('/spectate/matches', h(async (req, res) => {
  const { allMatchesSummary } = await import('../game/MatchManager.js');
  const { spectatorMatchIds } = await import('../spectators/SpectatorManager.js');
  const all = allMatchesSummary().filter((m) => spectatorMatchIds().includes(m.id) || true);
  sendOk(res, { matches: all });
}));

export default router;
