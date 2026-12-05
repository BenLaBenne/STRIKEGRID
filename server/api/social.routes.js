// STRIKEGRID - server/api/social.routes.js
// Friends, blocks, parties, clans, chat history, reports (spec 13, 14).

import { Router } from 'express';
import { query, tx } from '../db/index.js';
import { requireAuth } from '../auth/middleware.js';
import { h, sendOk, sendErr, readJson } from './helpers.js';
import { cleanChatText, isStr, isInt } from '../../shared/validators/validators.js';
import { getSetting } from '../core/settings.js';

const router = Router();
router.use(requireAuth());

// ------------------------------------------------------------------ friends
router.get('/friends', h(async (req, res) => {
  const uid = req.user.user_id;
  const f = await query(
    `SELECT u.id, u.username, u.account_status
     FROM friends fr JOIN users u ON u.id = fr.friend_id WHERE fr.user_id = $1`, [uid]);
  // in-match flag is set by the match manager registry
  const { inMatch, onlineUserIds } = await import('../game/registry.js');
  const online = new Set(onlineUserIds());
  const rows = f.rows.map((r) => ({ ...r, online: online.has(r.id), inMatch: inMatch(r.id) }));
  const reqs = await query(
    `SELECT r.id, r.from_user, u.username, r.created_at FROM friend_requests r JOIN users u ON u.id = r.from_user WHERE r.to_user = $1 AND r.status = 'pending'`, [uid]);
  sendOk(res, { friends: rows, requests: reqs.rows });
}));

router.post('/friends/request', h(async (req, res) => {
  const body = await readJson(req);
  const to = parseInt(body.userId, 10);
  if (!isInt(to)) return sendErr(res, 400, 'bad userId');
  const uid = req.user.user_id;
  if (to === uid) return sendErr(res, 400, 'cannot befriend yourself');
  const target = await query('SELECT id FROM users WHERE id = $1 AND account_status = \'active\'', [to]);
  if (!target.rows.length) return sendErr(res, 404, 'user not found');
  const blocked = await query('SELECT 1 FROM blocks WHERE (user_id = $1 AND blocked_id = $2) OR (user_id = $2 AND blocked_id = $1)', [to, uid]);
  if (blocked.rows.length) return sendErr(res, 403, 'not possible');
  const already = await query('SELECT 1 FROM friends WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)', [uid, to]);
  if (already.rows.length) return sendErr(res, 409, 'already friends');
  try {
    await query('INSERT INTO friend_requests (from_user, to_user) VALUES ($1,$2)', [uid, to]);
  } catch (e) {
    if (/duplicate|unique/i.test(String(e))) return sendErr(res, 409, 'request already sent');
    throw e;
  }
  sendOk(res, { sent: true });
}));

router.post('/friends/request/:id/accept', h(async (req, res) => {
  const rid = parseInt(req.params.id, 10);
  const uid = req.user.user_id;
  const r = await query("SELECT * FROM friend_requests WHERE id = $1 AND to_user = $2 AND status = 'pending'", [rid, uid]);
  if (!r.rows.length) return sendErr(res, 404, 'request not found');
  await tx(async (t) => {
    await t.query("UPDATE friend_requests SET status = 'accepted' WHERE id = $1", [rid]);
    await t.query('INSERT INTO friends (user_id, friend_id) VALUES ($1,$2), ($2,$1)', [r.rows[0].from_user, uid]);
  });
  sendOk(res, { accepted: rid });
}));

router.post('/friends/request/:id/decline', h(async (req, res) => {
  const rid = parseInt(req.params.id, 10);
  const uid = req.user.user_id;
  const r = await query("SELECT 1 FROM friend_requests WHERE id = $1 AND to_user = $2 AND status = 'pending'", [rid, uid]);
  if (!r.rows.length) return sendErr(res, 404, 'request not found');
  await query("UPDATE friend_requests SET status = 'declined' WHERE id = $1", [rid]);
  sendOk(res, { declined: rid });
}));

router.delete('/friends/:userId', h(async (req, res) => {
  const other = parseInt(req.params.userId, 10);
  await query('DELETE FROM friends WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)', [req.user.user_id, other]);
  sendOk(res, { removed: other });
}));

router.post('/friends/block', h(async (req, res) => {
  const body = await readJson(req);
  const other = parseInt(body.userId, 10);
  if (!isInt(other) || other === req.user.user_id) return sendErr(res, 400, 'bad userId');
  try { await query('INSERT INTO blocks (user_id, blocked_id) VALUES ($1,$2)', [req.user.user_id, other]); }
  catch (e) { if (!/duplicate|unique/i.test(String(e))) throw e; }
  await query('DELETE FROM friends WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)', [req.user.user_id, other]);
  sendOk(res, { blocked: other });
}));

// -------------------------------------------------- player search (friends)
router.get('/players/search', h(async (req, res) => {
  const q = String(req.query.q || '').slice(0, 20).replace(/[^a-zA-Z0-9_\-]/g, '');
  if (q.length < 2) return sendOk(res, { players: [] });
  const rows = await query(
    `SELECT id, username FROM users WHERE account_status = 'active' AND username LIKE $1 AND id != $2 ORDER BY username LIMIT 5`,
    [q + '%', req.user.user_id]);
  sendOk(res, { players: rows.rows });
}));

router.get('/players/:id', h(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const u = await query(
    `SELECT u.id, u.username, u.created_at, pp.level, pp.matches_played, pp.victories, pp.defeats, pp.eliminations
     FROM users u JOIN player_profiles pp ON pp.user_id = u.id WHERE u.id = $1`, [id]);
  if (!u.rows.length) return sendErr(res, 404, 'player not found');
  sendOk(res, { player: u.rows[0] });
}));

// ------------------------------------------------------------------ parties
router.post('/party/create', h(async (req, res) => {
  const uid = req.user.user_id;
  const existing = await query('SELECT party_id FROM party_members WHERE user_id = $1', [uid]);
  if (existing.rows.length) return sendErr(res, 409, 'already in a party');
  const p = await query('INSERT INTO parties (leader_id) VALUES ($1) RETURNING id', [uid]);
  await query('INSERT INTO party_members (party_id, user_id) VALUES ($1,$2)', [p.rows[0].id, uid]);
  sendOk(res, { partyId: p.rows[0].id });
}));

router.get('/party', h(async (req, res) => {
  const uid = req.user.user_id;
  const pm = await query('SELECT party_id FROM party_members WHERE user_id = $1', [uid]);
  if (!pm.rows.length) return sendOk(res, { party: null });
  const partyId = pm.rows[0].party_id;
  const members = await query(
    `SELECT u.id, u.username FROM party_members pm JOIN users u ON u.id = pm.user_id WHERE pm.party_id = $1`, [partyId]);
  const party = await query('SELECT id, leader_id, created_at FROM parties WHERE id = $1', [partyId]);
  sendOk(res, { party: party.rows[0], members: members.rows });
}));

router.post('/party/invite', h(async (req, res) => {
  const body = await readJson(req);
  const target = parseInt(body.userId, 10);
  const uid = req.user.user_id;
  if (!isInt(target) || target === uid) return sendErr(res, 400, 'bad userId');
  const pm = await query('SELECT party_id FROM party_members WHERE user_id = $1', [uid]);
  if (!pm.rows.length) return sendErr(res, 404, 'not in a party');
  const partyId = pm.rows[0].party_id;
  const party = await query('SELECT leader_id FROM parties WHERE id = $1', [partyId]);
  if (party.rows[0].leader_id !== uid) return sendErr(res, 403, 'only the leader can invite');
  const inOther = await query('SELECT 1 FROM party_members WHERE user_id = $1', [target]);
  if (inOther.rows.length) return sendErr(res, 409, 'user already in a party');
  const friends = await query('SELECT 1 FROM friends WHERE user_id = $1 AND friend_id = $2', [uid, target]);
  if (!friends.rows.length) return sendErr(res, 403, 'invite friends only');
  const { notifyPartyInvite } = await import('../social/partyBus.js');
  notifyPartyInvite(target, req.user.username, partyId);
  sendOk(res, { invited: target });
}));

router.post('/party/leave', h(async (req, res) => {
  const uid = req.user.user_id;
  const pm = await query('SELECT party_id FROM party_members WHERE user_id = $1', [uid]);
  if (!pm.rows.length) return sendOk(res, { left: false });
  const partyId = pm.rows[0].party_id;
  await query('DELETE FROM party_members WHERE user_id = $1', [uid]);
  const rest = await query('SELECT user_id FROM party_members WHERE party_id = $1', [partyId]);
  if (!rest.rows.length) {
    await query('DELETE FROM parties WHERE id = $1', [partyId]);
  } else {
    const party = await query('SELECT leader_id FROM parties WHERE id = $1', [partyId]);
    if (party.rows[0].leader_id === uid) {
      await query('UPDATE parties SET leader_id = $2 WHERE id = $1', [partyId, rest.rows[0].user_id]);
    }
  }
  sendOk(res, { left: true });
}));

router.post('/party/kick', h(async (req, res) => {
  const body = await readJson(req);
  const target = parseInt(body.userId, 10);
  const uid = req.user.user_id;
  const pm = await query('SELECT party_id FROM party_members WHERE user_id = $1', [uid]);
  if (!pm.rows.length) return sendErr(res, 404, 'not in a party');
  const partyId = pm.rows[0].party_id;
  const party = await query('SELECT leader_id FROM parties WHERE id = $1', [partyId]);
  if (party.rows[0].leader_id !== uid) return sendErr(res, 403, 'only the leader can kick');
  await query('DELETE FROM party_members WHERE party_id = $1 AND user_id = $2', [partyId, target]);
  sendOk(res, { kicked: target });
}));

// -------------------------------------------------------------------- clans
router.get('/clans', h(async (req, res) => {
  const list = await query('SELECT c.id, c.name, c.tag, c.rating, c.victories, c.defeats, c.emblem FROM clans c ORDER BY c.rating DESC LIMIT 50');
  const counts = await query('SELECT clan_id, COUNT(*) AS n FROM clan_members GROUP BY clan_id');
  const byClan = new Map(counts.rows.map((r) => [r.clan_id, parseInt(r.n, 10)]));
  sendOk(res, { clans: list.rows.map((c) => ({ ...c, member_count: byClan.get(c.id) || 0 })) });
}));

router.get('/clans/:id', h(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const c = await query('SELECT * FROM clans WHERE id = $1', [id]);
  if (!c.rows.length) return sendErr(res, 404, 'clan not found');
  const members = await query(
    `SELECT u.id, u.username, cm.role, pp.victories, pp.eliminations
     FROM clan_members cm JOIN users u ON u.id = cm.user_id
     LEFT JOIN player_profiles pp ON pp.user_id = u.id WHERE cm.clan_id = $1`, [id]);
  sendOk(res, { clan: c.rows[0], members: members.rows });
}));

router.post('/clans', h(async (req, res) => {
  const body = await readJson(req);
  const name = String(body.name || '').trim().slice(0, 40);
  const tag = String(body.tag || '').trim().slice(0, 6).toUpperCase();
  if (!isStr(name, 3, 40)) return sendErr(res, 400, 'clan name must be 3-40 chars');
  if (!/^[A-Z0-9]{2,6}$/.test(tag)) return sendErr(res, 400, 'tag must be 2-6 uppercase letters/digits');
  const uid = req.user.user_id;
  const inClan = await query('SELECT 1 FROM clan_members WHERE user_id = $1', [uid]);
  if (inClan.rows.length) return sendErr(res, 409, 'already in a clan');
  const max = getSetting('clan_max_size', 30);
  try {
    const c = await tx(async (t) => {
      const r = await t.query('INSERT INTO clans (name, tag, emblem, description, leader_id) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [name, tag, String(body.emblem || '').slice(0, 200), String(body.description || '').slice(0, 500), uid]);
      await t.query("INSERT INTO clan_members (clan_id, user_id, role) VALUES ($1,$2,'leader')", [r.rows[0].id, uid]);
      return r.rows[0];
    });
    sendOk(res, { clan: c });
  } catch (e) {
    if (/duplicate|unique/i.test(String(e))) return sendErr(res, 409, 'clan name or tag already taken');
    throw e;
  }
  void max;
}));

router.post('/clans/:id/join', h(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const uid = req.user.user_id;
  const c = await query('SELECT id FROM clans WHERE id = $1', [id]);
  if (!c.rows.length) return sendErr(res, 404, 'clan not found');
  const inClan = await query('SELECT 1 FROM clan_members WHERE user_id = $1', [uid]);
  if (inClan.rows.length) return sendErr(res, 409, 'already in a clan');
  const max = getSetting('clan_max_size', 30);
  const count = await query('SELECT COUNT(*) AS c FROM clan_members WHERE clan_id = $1', [id]);
  if (parseInt(count.rows[0].c, 10) >= max) return sendErr(res, 409, 'clan is full');
  try { await query("INSERT INTO clan_invites (clan_id, user_id, invited_by, status) VALUES ($1,$2,$2,'accepted')", [id, uid]); }
  catch (e) { if (!/duplicate|unique/i.test(String(e))) throw e; }
  await query("INSERT INTO clan_members (clan_id, user_id, role) VALUES ($1,$2,'member')", [id, uid]);
  sendOk(res, { joined: id });
}));

router.post('/clans/:id/invite', h(async (req, res) => {
  const body = await readJson(req);
  const target = parseInt(body.userId, 10);
  const id = parseInt(req.params.id, 10);
  const uid = req.user.user_id;
  const me = await query("SELECT role FROM clan_members WHERE clan_id = $1 AND user_id = $2", [id, uid]);
  if (!me.rows.length || !['leader', 'officer'].includes(me.rows[0].role)) return sendErr(res, 403, 'leader/officer only');
  try {
    await query('INSERT INTO clan_invites (clan_id, user_id, invited_by) VALUES ($1,$2,$3)', [id, target, uid]);
  } catch (e) {
    if (/duplicate|unique/i.test(String(e))) return sendErr(res, 409, 'invite already pending');
    throw e;
  }
  sendOk(res, { invited: target });
}));

router.post('/clan-invites/:id/respond', h(async (req, res) => {
  const body = await readJson(req);
  const accept = body.accept === true;
  const id = parseInt(req.params.id, 10);
  const uid = req.user.user_id;
  const inv = await query("SELECT * FROM clan_invites WHERE id = $1 AND user_id = $2 AND status = 'pending'", [id, uid]);
  if (!inv.rows.length) return sendErr(res, 404, 'invite not found');
  if (accept) {
    const inClan = await query('SELECT 1 FROM clan_members WHERE user_id = $1', [uid]);
    if (inClan.rows.length) return sendErr(res, 409, 'already in a clan');
    await query("INSERT INTO clan_members (clan_id, user_id, role) VALUES ($1,$2,'member')", [inv.rows[0].clan_id, uid]);
    await query("UPDATE clan_invites SET status = 'accepted' WHERE id = $1", [id]);
  } else {
    await query("UPDATE clan_invites SET status = 'declined' WHERE id = $1", [id]);
  }
  sendOk(res, { accepted: accept });
}));

router.post('/clans/leave', h(async (req, res) => {
  const uid = req.user.user_id;
  const cm = await query('SELECT clan_id, role FROM clan_members WHERE user_id = $1', [uid]);
  if (!cm.rows.length) return sendErr(res, 404, 'not in a clan');
  const clanId = cm.rows[0].clan_id;
  await query('DELETE FROM clan_members WHERE user_id = $1', [uid]);
  if (cm.rows[0].role === 'leader') {
    const rest = await query('SELECT user_id FROM clan_members WHERE clan_id = $1 LIMIT 1', [clanId]);
    if (rest.rows.length) {
      await query("UPDATE clan_members SET role = 'leader' WHERE clan_id = $1 AND user_id = $2", [clanId, rest.rows[0].user_id]);
    } else {
      await query('DELETE FROM clans WHERE id = $1', [clanId]);
    }
  }
  sendOk(res, { left: clanId });
}));

router.post('/clans/:id/kick', h(async (req, res) => {
  const body = await readJson(req);
  const target = parseInt(body.userId, 10);
  const id = parseInt(req.params.id, 10);
  const uid = req.user.user_id;
  const me = await query('SELECT role FROM clan_members WHERE clan_id = $1 AND user_id = $2', [id, uid]);
  if (!me.rows.length || me.rows[0].role !== 'leader') return sendErr(res, 403, 'leader only');
  await query('DELETE FROM clan_members WHERE clan_id = $1 AND user_id = $2', [id, target]);
  sendOk(res, { kicked: target });
}));

// ---------------------------------------------------------------- chat history
router.get('/chat/:channel', h(async (req, res) => {
  const channel = String(req.params.channel);
  const uid = req.user.user_id;
  let rows = [];
  if (channel === 'global') {
    rows = (await query(`SELECT m.content, m.created_at, u.username FROM messages m JOIN users u ON u.id = m.sender_id
      WHERE m.channel = 'global' ORDER BY m.created_at DESC LIMIT 50`)).rows;
  } else if (channel.startsWith('pm:')) {
    const otherId = parseInt(channel.slice(3), 10);
    if (!isInt(otherId)) return sendErr(res, 400, 'bad channel');
    const areFriends = await query('SELECT 1 FROM friends WHERE user_id = $1 AND friend_id = $2', [uid, otherId]);
    if (!areFriends.rows.length) return sendErr(res, 403, 'friends only');
    rows = (await query(
      `SELECT m.content, m.created_at, u.username FROM messages m JOIN users u ON u.id = m.sender_id
       WHERE (m.channel = 'pm' AND ((m.sender_id = $1 AND m.recipient_id = $2) OR (m.sender_id = $2 AND m.recipient_id = $1)))
       ORDER BY m.created_at DESC LIMIT 50`, [uid, otherId])).rows;
  } else if (channel.startsWith('clan:')) {
    const cm = await query('SELECT clan_id FROM clan_members WHERE user_id = $1', [uid]);
    if (!cm.rows.length) return sendErr(res, 403, 'not in a clan');
    rows = (await query(
      `SELECT m.content, m.created_at, u.username FROM messages m JOIN users u ON u.id = m.sender_id
       WHERE m.channel = 'clan' AND m.clan_id = $1 ORDER BY m.created_at DESC LIMIT 50`, [cm.rows[0].clan_id])).rows;
  } else return sendErr(res, 400, 'bad channel');
  sendOk(res, { messages: rows.reverse() });
}));

// ------------------------------------------------------------------- report
router.post('/reports', h(async (req, res) => {
  const body = await readJson(req);
  const reportedId = parseInt(body.userId, 10);
  const reason = String(body.reason || '').slice(0, 40);
  const details = String(body.details || '').slice(0, 1000);
  if (!isInt(reportedId) || !['cheating', 'toxicity', 'spam', 'harassment', 'other'].includes(reason)) {
    return sendErr(res, 400, 'bad report');
  }
  await query('INSERT INTO reports (reporter_id, reported_id, reason, details) VALUES ($1,$2,$3,$4)',
    [req.user.user_id, reportedId, reason, details]);
  sendOk(res, { reported: true });
}));

export default router;
