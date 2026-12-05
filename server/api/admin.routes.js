// STRIKEGRID - server/api/admin.routes.js
// Full administration API (spec 15). Every route checks a permission on the
// SERVER (spec 15.2); permanent bans additionally require the OWNER role
// (human validation, spec 14.3). All sensitive actions are audit-logged.

import { Router } from 'express';
import { query, tx } from '../db/index.js';
import { requireAuth, requirePermission, logAdminAction } from '../auth/middleware.js';
import { h, sendOk, sendErr, readJson } from './helpers.js';
import { allSettings, saveSetting } from "../core/settings.js";
import { SETTINGS_TYPES } from '../../shared/configs/settings-defaults.js';
import { reload as reloadWeapons, weaponCatalogSnapshot } from '../weapons/RuntimeCatalog.js';
import { listMapsAdmin, listVersions, createMap, saveDraftVersion, publishVersion, unpublishVersion, loadFullMapVersion } from '../maps/MapService.js';
import { activeMatchCount, allMatchesSummary, getMatch } from '../game/MatchManager.js';
import { queueSnapshot } from '../matchmaking/Matchmaker.js';
import { onlineUserIds } from '../game/registry.js';
import { validateWeaponConfig } from '../../shared/configs/weapons.js';
import { onlineUserIds as onlineIds } from '../game/registry.js';

const router = Router();
router.use(requireAuth());

// ------------------------------------------------------------------ dashboard
router.get('/admin/dashboard', requirePermission('players.view'), h(async (req, res) => {
  const users = await query('SELECT COUNT(*) AS c FROM users');
  const online = onlineUserIds().length;
  const matchesToday = await query(`SELECT COUNT(*) AS c FROM matches WHERE created_at > CURRENT_TIMESTAMP - INTERVAL '24 hours'`);
  const openReports = await query(`SELECT COUNT(*) AS c FROM reports WHERE status = 'open'`);
  const activeSanctions = await query(`SELECT COUNT(*) AS c FROM sanctions WHERE status = 'active'`);
  const activeSeason = await query(`SELECT name, number, ends_at FROM seasons WHERE status = 'active' LIMIT 1`);
  const recentAntiCheat = await query('SELECT COUNT(*) AS c FROM anti_cheat_events WHERE created_at > CURRENT_TIMESTAMP - INTERVAL \'24 hours\'');
  sendOk(res, {
    online,
    registered: parseInt(users.rows[0].c, 10),
    activeMatches: activeMatchCount(),
    queue: queueSnapshot().length,
    matchesToday: parseInt(matchesToday.rows[0].c, 10),
    openReports: parseInt(openReports.rows[0].c, 10),
    activeSanctions: parseInt(activeSanctions.rows[0].c, 10),
    antiCheat24h: parseInt(recentAntiCheat.rows[0].c, 10),
    season: activeSeason.rows[0] || null,
  });
}));

// --------------------------------------------------------------------- players
router.get('/admin/players', requirePermission('players.view'), h(async (req, res) => {
  const q = String(req.query.q || '').slice(0, 30).replace(/[^a-zA-Z0-9_\-]/g, '');
  const page = Math.max(0, parseInt(req.query.page || '0', 10) || 0);
  const where = q ? 'WHERE u.username LIKE $1' : '';
  const params = q ? [q + '%', page * 25] : [page * 25];
  const rows = await query(
    `SELECT u.id, u.username, u.role, u.account_status, u.created_at, u.last_login,
       pp.level, pp.credits, pp.competitive_rating, pp.victories, pp.defeats, pp.eliminations, pp.matches_played
     FROM users u LEFT JOIN player_profiles pp ON pp.user_id = u.id
     ${where} ORDER BY u.id LIMIT 25 OFFSET $${params.length}`, params);
  sendOk(res, { players: rows.rows, page });
}));

router.get('/admin/players/:id', requirePermission('players.view'), h(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const u = await query(
    `SELECT u.*, pp.level, pp.xp, pp.credits, pp.competitive_rating, pp.victories, pp.defeats, pp.eliminations, pp.matches_played
     FROM users u LEFT JOIN player_profiles pp ON pp.user_id = u.id WHERE u.id = $1`, [id]);
  if (!u.rows.length) return sendErr(res, 404, 'player not found');
  const sanctions = await query('SELECT type, reason, duration_minutes, expires_at, status, created_at, created_by FROM sanctions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10', [id]);
  const matches = await query(`SELECT m.id, m.mode, m.created_at, mp.result, mp.xp_gained FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.user_id = $1 ORDER BY m.created_at DESC LIMIT 10`, [id]);
  const inventory = await query('SELECT item_code, origin, acquired_at FROM player_inventory WHERE user_id = $1 ORDER BY acquired_at DESC LIMIT 50', [id]);
  sendOk(res, { player: u.rows[0], sanctions: sanctions.rows, matches: matches.rows, inventory: inventory.rows });
}));

// Sanctions (spec 14.3). Permanent ban = owner only (human validation).
router.post('/admin/players/:id/sanction', requirePermission('moderation.warn'), h(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const body = await readJson(req);
  const type = String(body.type || '');
  const reason = String(body.reason || '').slice(0, 300);
  const minutes = parseInt(body.durationMinutes || '0', 10) || 0;
  if (!['warning', 'mute', 'suspension', 'ban'].includes(type)) return sendErr(res, 400, 'bad sanction type');
  if (!reason) return sendErr(res, 400, 'reason required');
  if (type === 'ban' && req.user.role !== 'owner') return sendErr(res, 403, 'permanent bans require OWNER validation');

  const target = await query('SELECT id FROM users WHERE id = $1', [id]);
  if (!target.rows.length) return sendErr(res, 404, 'player not found');
  if (type === 'suspension' && !minutes) return sendErr(res, 400, 'duration required for suspension');
  if (type === 'mute' && !minutes) return sendErr(res, 400, 'duration required for mute');

  const expiresAt = minutes ? new Date(Date.now() + minutes * 60000).toISOString() : null;
  await query(
    'INSERT INTO sanctions (user_id, type, reason, evidence, duration_minutes, expires_at, status, created_by) VALUES ($1,$2,$3,$4,$5,$6,\'active\',$7)',
    [id, type, reason, String(body.evidence || '').slice(0, 2000), minutes, expiresAt, req.user.user_id]);
  if (type === 'mute' && !minutes) { /* permanent mute supported */ }
  if (type === 'suspension') await query('UPDATE users SET account_status = \'suspended\' WHERE id = $1', [id]);
  if (type === 'ban') await query('UPDATE users SET account_status = \'banned\' WHERE id = $1', [id]);
  await logAdminAction(req.user.user_id, 'sanction:' + type, 'user:' + id, reason);
  await query('INSERT INTO moderation_logs (moderator_id, action, target_user, details) VALUES ($1,$2,$3,$4)',
    [req.user.user_id, type, id, reason]);
  sendOk(res, { sanctioned: type, userId: id, expiresAt });
}));

router.post('/admin/players/:id/lift', requirePermission('moderation.suspend'), h(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  await query(`UPDATE sanctions SET status = 'lifted' WHERE user_id = $1 AND status = 'active'`, [id]);
  await query(`UPDATE users SET account_status = 'active' WHERE id = $1 AND account_status != 'banned'`, [id]);
  await logAdminAction(req.user.user_id, 'sanctions_lifted', 'user:' + id, '');
  sendOk(res, { lifted: id });
}));

// Gifts (spec 15.5) - logged, server-validated.
router.post('/admin/players/:id/gift', requirePermission('gifts.grant'), h(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const body = await readJson(req);
  const credits = parseInt(body.credits || '0', 10) || 0;
  const itemCode = String(body.itemCode || '').slice(0, 40);
  if (!credits && !itemCode) return sendErr(res, 400, 'nothing to gift');
  if (itemCode && !/^[a-z0-9_]{2,40}$/.test(itemCode)) return sendErr(res, 400, 'bad item code');
  try {
    const out = await tx(async (t) => {
      if (credits > 0) {
        await t.query('UPDATE player_profiles SET credits = credits + $2 WHERE user_id = $1', [id, credits]);
        await t.query('INSERT INTO transactions (user_id, item_code, price, type) VALUES ($1, NULL, $2, \'gift_credits\')', [id, credits]);
      }
      if (itemCode) {
        const exists = await t.query('SELECT 1 FROM items WHERE code = $1', [itemCode]);
        if (!exists.rows.length) throw { status: 404, error: 'item not found' };
        await t.query('INSERT INTO player_inventory (user_id, item_code, origin) VALUES ($1,$2,\'admin_gift\')', [id, itemCode])
          .catch((e) => { if (!/duplicate|unique/i.test(String(e))) throw e; });
        await t.query('INSERT INTO transactions (user_id, item_code, price, type) VALUES ($1,$2,0,\'gift_item\')', [id, itemCode]);
      }
      return { credits, itemCode };
    });
    await logAdminAction(req.user.user_id, 'gift', 'user:' + id, JSON.stringify(out));
    sendOk(res, out);
  } catch (e) {
    if (e && e.status) return sendErr(res, e.status, e.error);
    sendErr(res, 500, 'gift failed');
  }
}));

// ----------------------------------------------------------------------- clans
router.get('/admin/clans', requirePermission('clans.view'), h(async (req, res) => {
  const list = await query('SELECT * FROM clans ORDER BY rating DESC LIMIT 50');
  const counts = await query('SELECT clan_id, COUNT(*) AS n FROM clan_members GROUP BY clan_id');
  const byClan = new Map(counts.rows.map((r) => [r.clan_id, parseInt(r.n, 10)]));
  sendOk(res, { clans: list.rows.map((c) => ({ ...c, member_count: byClan.get(c.id) || 0 })) });
}));

router.delete('/admin/clans/:id', requirePermission('clans.manage'), h(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  await query('DELETE FROM clan_members WHERE clan_id = $1', [id]);
  await query('DELETE FROM clan_invites WHERE clan_id = $1', [id]);
  await query('DELETE FROM clans WHERE id = $1', [id]);
  await logAdminAction(req.user.user_id, 'clan_disbanded', 'clan:' + id, '');
  sendOk(res, { disbanded: id });
}));

// ------------------------------------------------------------------------ maps
router.get('/admin/maps', requirePermission('maps.view'), h(async (req, res) => {
  sendOk(res, { maps: await listMapsAdmin() });
}));

router.get('/admin/maps/:id/versions', requirePermission('maps.view'), h(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  sendOk(res, { versions: await listVersions(id) });
}));

router.get('/admin/map-versions/:versionId', requirePermission('maps.view'), h(async (req, res) => {
  const full = await loadFullMapVersion(parseInt(req.params.versionId, 10));
  if (!full) return sendErr(res, 404, 'version not found');
  sendOk(res, full);
}));

router.post('/admin/maps', requirePermission('maps.edit'), h(async (req, res) => {
  const body = await readJson(req);
  const name = String(body.name || '').slice(0, 60);
  if (!name) return sendErr(res, 400, 'name required');
  const id = await createMap(req.user.user_id, { name, description: String(body.description || '').slice(0, 300) });
  await logAdminAction(req.user.user_id, 'map_created', 'map:' + id, name);
  sendOk(res, { mapId: id });
}));

// Saving editor data ALWAYS creates a new draft version (spec 7.5).
router.post('/admin/maps/:id/version', requirePermission('maps.edit'), h(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const body = await readJson(req);
  if (!body.mapData || typeof body.mapData !== 'object') return sendErr(res, 400, 'mapData required');
  try {
    const out = await saveDraftVersion(req.user.user_id, id, body.mapData);
    await logAdminAction(req.user.user_id, 'map_draft_saved', 'map:' + id, 'version ' + out.version);
    sendOk(res, out);
  } catch (e) {
    sendErr(res, 500, 'save failed: ' + String(e).slice(0, 120));
  }
}));

router.post('/admin/map-versions/:versionId/publish', requirePermission('maps.edit'), h(async (req, res) => {
  const versionId = parseInt(req.params.versionId, 10);
  const out = await publishVersion(req.user.user_id, versionId);
  if (out.ok) await logAdminAction(req.user.user_id, 'map_published', 'version:' + versionId, JSON.stringify(out.warnings || []));
  sendOk(res, out);
}));

router.post('/admin/map-versions/:versionId/unpublish', requirePermission('maps.edit'), h(async (req, res) => {
  const versionId = parseInt(req.params.versionId, 10);
  await unpublishVersion(versionId);
  await logAdminAction(req.user.user_id, 'map_unpublished', 'version:' + versionId, '');
  sendOk(res, { ok: true });
}));

// --------------------------------------------------------------------- weapons
router.get('/admin/weapons', requirePermission('weapons.view'), h(async (req, res) => {
  sendOk(res, { weapons: weaponCatalogSnapshot() });
}));

router.put('/admin/weapons/:code', requirePermission('weapons.edit'), h(async (req, res) => {
  const code = String(req.params.code || '').slice(0, 20);
  const body = await readJson(req);
  const current = await query('SELECT params FROM weapons WHERE code = $1', [code]);
  if (!current.rows.length) return sendErr(res, 404, 'weapon not found');
  let params = {};
  try { params = JSON.parse(current.rows[0].params); } catch {}
  const patch = body.params || body;
  const next = { ...params };
  for (const k of ['damage', 'rateOfFire', 'magazineSize', 'reloadTime', 'range', 'recoil', 'spread', 'adsSpread',
    'projectileSpeed', 'damageFalloff', 'falloffStart', 'headMultiplier', 'zoom', 'reserveAmmo', 'pellets']) {
    if (patch[k] !== undefined) {
      const v = Number(patch[k]);
      if (!Number.isFinite(v) || v < 0 || v > 1000) return sendErr(res, 400, 'bad value for ' + k);
      next[k] = v;
    }
  }
  const errors = validateWeaponConfig({ id: code, code, name: code, fireType: next.fireType || (params.fireType || 'hitscan'), ...next });
  if (errors.length) return sendErr(res, 400, 'invalid weapon config: ' + errors.join(', '));
  await query('UPDATE weapons SET params = $2, updated_at = CURRENT_TIMESTAMP WHERE code = $1', [code, JSON.stringify(next)]);
  if (patch.enabled !== undefined) await query('UPDATE weapons SET enabled = $2 WHERE code = $1', [code, !!patch.enabled]);
  for (const k of Object.keys(next)) {
    if (params[k] !== next[k]) {
      await query('INSERT INTO weapon_stats (weapon_code, stat, old_value, new_value, changed_by) VALUES ($1,$2,$3,$4,$5)',
        [code, k, String(params[k]), String(next[k]), req.user.user_id]);
    }
  }
  await reloadWeapons();
  await logAdminAction(req.user.user_id, 'weapon_updated', 'weapon:' + code, JSON.stringify(patch).slice(0, 500));
  sendOk(res, { weapon: code, params: next });
}));

// ------------------------------------------------------------------- cosmetics
router.get('/admin/cosmetics', requirePermission('cosmetics.view'), h(async (req, res) => {
  const items = await query('SELECT * FROM items ORDER BY rarity, name');
  sendOk(res, { items: items.rows.map((r) => ({ ...r, data: safeJson(r.data) })) });
}));

router.post('/admin/cosmetics', requirePermission('cosmetics.edit'), h(async (req, res) => {
  const body = await readJson(req);
  const code = String(body.code || '').slice(0, 40);
  const name = String(body.name || '').slice(0, 60);
  const type = String(body.type || '').slice(0, 20);
  const rarity = String(body.rarity || 'common').slice(0, 20);
  const price = parseInt(body.price || '0', 10) || 0;
  if (!/^[a-z0-9_]{2,40}$/.test(code)) return sendErr(res, 400, 'bad code');
  if (!name || !['skin_player', 'skin_weapon', 'emote', 'title'].includes(type)) return sendErr(res, 400, 'bad item');
  if (price < 0 || price > 100000) return sendErr(res, 400, 'bad price');
  try {
    await query('INSERT INTO items (code, name, type, rarity, price, data) VALUES ($1,$2,$3,$4,$5,$6)',
      [code, name, type, rarity, price, JSON.stringify(body.data || {})]);
    if (type.startsWith('skin_')) {
      await query('INSERT INTO skins (item_code, target, params) VALUES ($1,$2,$3)',
        [code, type === 'skin_player' ? 'player' : String((body.data || {}).target || 'scar'), JSON.stringify(body.data || {})]);
    }
  } catch (e) {
    if (/duplicate|unique/i.test(String(e))) return sendErr(res, 409, 'item code already exists');
    throw e;
  }
  await logAdminAction(req.user.user_id, 'cosmetic_created', code, name);
  sendOk(res, { code });
}));

router.put('/admin/cosmetics/:code', requirePermission('cosmetics.edit'), h(async (req, res) => {
  const code = String(req.params.code || '').slice(0, 40);
  const body = await readJson(req);
  if (body.price !== undefined) {
    const price = parseInt(body.price, 10);
    if (!Number.isInteger(price) || price < 0 || price > 100000) return sendErr(res, 400, 'bad price');
    await query('UPDATE items SET price = $2 WHERE code = $1', [code, price]);
  }
  if (body.enabled !== undefined) await query('UPDATE items SET enabled = $2 WHERE code = $1', [code, !!body.enabled]);
  if (body.name) await query('UPDATE items SET name = $2 WHERE code = $1', [code, String(body.name).slice(0, 60)]);
  await logAdminAction(req.user.user_id, 'cosmetic_updated', code, JSON.stringify(body).slice(0, 300));
  sendOk(res, { updated: code });
}));

// ------------------------------------------------------------------------- shop
router.get('/admin/shop', requirePermission('shop.view'), h(async (req, res) => {
  const rotations = await query('SELECT * FROM shop_rotations ORDER BY starts_at DESC LIMIT 20');
  const out = [];
  for (const r of rotations.rows) {
    const items = await query('SELECT si.*, i.name, i.rarity, i.type FROM shop_items si JOIN items i ON i.code = si.item_code WHERE si.rotation_id = $1', [r.id]);
    out.push({ ...r, items: items.rows });
  }
  sendOk(res, { rotations: out });
}));

router.post('/admin/shop/rotation', requirePermission('shop.edit'), h(async (req, res) => {
  const body = await readJson(req);
  const hours = Math.max(1, parseInt(body.hours || '24', 10) || 24);
  const offers = Array.isArray(body.offers) ? body.offers.slice(0, 20) : [];
  const now = new Date();
  const end = new Date(now.getTime() + hours * 3600_000);
  const r = await tx(async (t) => {
    await t.query('UPDATE shop_rotations SET active = false WHERE active = true');
    const rot = await t.query('INSERT INTO shop_rotations (starts_at, ends_at, active, created_by) VALUES ($1,$2,true,$3) RETURNING id',
      [now.toISOString(), end.toISOString(), req.user.user_id]);
    for (const o of offers) {
      const code = String(o.itemCode || '').slice(0, 40);
      const price = parseInt(o.price, 10) || 0;
      const featured = !!o.featured;
      if (!/^[a-z0-9_]{2,40}$/.test(code)) continue;
      const exists = await t.query('SELECT 1 FROM items WHERE code = $1 AND enabled = true', [code]);
      if (!exists.rows.length) continue;
      await t.query('INSERT INTO shop_items (rotation_id, item_code, price, featured) VALUES ($1,$2,$3,$4)',
        [rot.rows[0].id, code, price, featured]);
    }
    return rot.rows[0];
  });
  await logAdminAction(req.user.user_id, 'shop_rotation', 'rotation:' + r.id, offers.length + ' offers');
  sendOk(res, { rotation: r });
}));

// ---------------------------------------------------------------------- seasons
router.get('/admin/seasons', requirePermission('seasons.view'), h(async (req, res) => {
  const seasons = await query('SELECT * FROM seasons ORDER BY number DESC LIMIT 10');
  sendOk(res, { seasons: seasons.rows });
}));

router.post('/admin/seasons', requirePermission('seasons.edit'), h(async (req, res) => {
  const body = await readJson(req);
  const number = parseInt(body.number || '0', 10) || 0;
  const name = String(body.name || '').slice(0, 60) || 'Season ' + number;
  const days = Math.max(1, parseInt(body.days || '90', 10) || 90);
  if (!number) return sendErr(res, 400, 'season number required');
  const now = new Date();
  const end = new Date(now.getTime() + days * 86400_000);
  const s = await query(
    'INSERT INTO seasons (number, name, status, starts_at, ends_at, levels, xp_per_level) VALUES ($1,$2,\'scheduled\',$3,$4,50,1000) RETURNING id',
    [number, name, now.toISOString(), end.toISOString()]);
  // 50 battle-pass reward levels (credits ladder, admin can extend later)
  for (let lvl = 1; lvl <= 50; lvl++) {
    const credits = lvl % 10 === 0 ? 150 : 50;
    await query('INSERT INTO season_rewards (season_id, level, type, credits) VALUES ($1,$2,\'credits\',$3)', [s.rows[0].id, lvl, credits]);
  }
  await logAdminAction(req.user.user_id, 'season_created', 'season:' + number, name);
  sendOk(res, { seasonId: s.rows[0].id });
}));

router.post('/admin/seasons/:id/status', requirePermission('seasons.edit'), h(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const body = await readJson(req);
  const status = String(body.status || '');
  if (!['draft', 'scheduled', 'active', 'ended'].includes(status)) return sendErr(res, 400, 'bad status');
  if (status === 'active') await query('UPDATE seasons SET status = \'ended\' WHERE status = \'active\'');
  await query('UPDATE seasons SET status = $2 WHERE id = $1', [id, status]);
  await logAdminAction(req.user.user_id, 'season_status', 'season:' + id, status);
  sendOk(res, { updated: status });
}));

// ---------------------------------------------------------------------- reports
router.get('/admin/reports', requirePermission('reports.view'), h(async (req, res) => {
  const rows = await query(
    `SELECT r.*, u1.username AS reporter, u2.username AS reported
     FROM reports r
     LEFT JOIN users u1 ON u1.id = r.reporter_id
     LEFT JOIN users u2 ON u2.id = r.reported_id
     ORDER BY (r.status = 'open') DESC, r.created_at DESC LIMIT 50`);
  sendOk(res, { reports: rows.rows });
}));

router.post('/admin/reports/:id/handle', requirePermission('reports.handle'), h(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const body = await readJson(req);
  const resolution = String(body.resolution || 'dismissed').slice(0, 200);
  await query('UPDATE reports SET status = \'resolved\', handled_by = $2, resolution = $3 WHERE id = $1',
    [id, req.user.user_id, resolution]);
  await query('INSERT INTO moderation_logs (moderator_id, action, target_user, details) VALUES ($1,\'report_resolved\',NULL,$2)',
    [req.user.user_id, `report ${id}: ${resolution}`]);
  await logAdminAction(req.user.user_id, 'report_handled', 'report:' + id, resolution);
  sendOk(res, { resolved: id });
}));

// ------------------------------------------------------------------- moderation
router.get('/admin/sanctions', requirePermission('moderation.view_logs'), h(async (req, res) => {
  const rows = await query(
    `SELECT s.*, u.username FROM sanctions s LEFT JOIN users u ON u.id = s.user_id ORDER BY s.created_at DESC LIMIT 50`);
  sendOk(res, { sanctions: rows.rows });
}));

router.get('/admin/anti-cheat', requirePermission('moderation.view_logs'), h(async (req, res) => {
  const rows = await query(
    `SELECT a.*, u.username FROM anti_cheat_events a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.created_at DESC LIMIT 50`);
  sendOk(res, { events: rows.rows });
}));

router.post('/admin/appeals/:sanctionId', requirePermission('moderation.suspend'), h(async (req, res) => {
  const id = parseInt(req.params.sanctionId, 10);
  const body = await readJson(req);
  const decision = String(body.decision || '').slice(0, 20);
  if (!['upheld', 'overturned'].includes(decision)) return sendErr(res, 400, 'bad decision');
  await query('UPDATE sanctions SET appeal_status = $2 WHERE id = $1', [id, decision]);
  if (decision === 'overturned') {
    const s = await query('SELECT user_id FROM sanctions WHERE id = $1', [id]);
    if (s.rows.length) {
      await query('UPDATE sanctions SET status = \'lifted\' WHERE id = $1', [id]);
      await query('UPDATE users SET account_status = \'active\' WHERE id = $1', [s.rows[0].user_id]);
    }
  }
  await logAdminAction(req.user.user_id, 'appeal_' + decision, 'sanction:' + id, '');
  sendOk(res, { decision });
}));

// ------------------------------------------------------------------------- news
router.get('/admin/news', requirePermission('news.view'), h(async (req, res) => {
  const rows = await query('SELECT * FROM news ORDER BY created_at DESC LIMIT 30');
  sendOk(res, { news: rows.rows });
}));

router.post('/admin/news', requirePermission('news.edit'), h(async (req, res) => {
  const body = await readJson(req);
  const title = String(body.title || '').slice(0, 120);
  const text = String(body.body || '').slice(0, 4000);
  if (!title || !text) return sendErr(res, 400, 'title and body required');
  const n = await query('INSERT INTO news (title, body, author_id, published) VALUES ($1,$2,$3,$4) RETURNING id',
    [title, text, req.user.user_id, !!body.publish]);
  await logAdminAction(req.user.user_id, 'news_created', 'news:' + n.rows[0].id, title);
  sendOk(res, { id: n.rows[0].id });
}));

router.put('/admin/news/:id', requirePermission('news.edit'), h(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const body = await readJson(req);
  if (body.published !== undefined) await query('UPDATE news SET published = $2 WHERE id = $1', [id, !!body.published]);
  if (body.title) await query('UPDATE news SET title = $2 WHERE id = $1', [id, String(body.title).slice(0, 120)]);
  if (body.body) await query('UPDATE news SET body = $2 WHERE id = $1', [id, String(body.body).slice(0, 4000)]);
  sendOk(res, { updated: id });
}));

// --------------------------------------------------------------------- settings
router.get('/admin/settings', requirePermission('settings.view'), h(async (req, res) => {
  sendOk(res, { settings: allSettings(), types: SETTINGS_TYPES });
}));

router.put('/admin/settings', requirePermission('settings.edit'), h(async (req, res) => {
  const body = await readJson(req);
  const applied = {};
  for (const [key, raw] of Object.entries(body)) {
    const type = SETTINGS_TYPES[key];
    if (!type) continue;                       // unknown keys are ignored, not stored
    const num = Number(raw);
    if ((type === 'int' || type === 'float')) {
      if (!Number.isFinite(num)) return sendErr(res, 400, 'bad value for ' + key);
      if (type === 'int' && !Number.isInteger(num)) return sendErr(res, 400, 'must be integer: ' + key);
      if (num < 0 || num > 100000) return sendErr(res, 400, 'out of range: ' + key);
      await saveSetting(query, key, num);
      applied[key] = num;
    }
  }
  await logAdminAction(req.user.user_id, 'settings_updated', 'settings', JSON.stringify(applied).slice(0, 500));
  sendOk(res, { applied });
}));

// --------------------------------------------------------- admins & audit logs
router.get('/admin/admins', requireRoleOnly('owner'), h(async (req, res) => {
  const admins = await query(`SELECT id, username, role, account_status, created_at FROM users WHERE role IN ('owner','admin','moderator') ORDER BY role`);
  const perms = await query('SELECT role, permission FROM admin_permissions ORDER BY role');
  sendOk(res, { admins: admins.rows, permissions: perms.rows });
}));

router.put('/admin/admins/:id/role', requireRoleOnly('owner'), h(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const body = await readJson(req);
  const role = String(body.role || '');
  if (!['player', 'moderator', 'admin'].includes(role)) return sendErr(res, 400, 'bad role (owner cannot be reassigned here)');
  const target = await query('SELECT role FROM users WHERE id = $1', [id]);
  if (!target.rows.length) return sendErr(res, 404, 'user not found');
  if (target.rows[0].role === 'owner') return sendErr(res, 403, 'cannot change the owner role');
  await query('UPDATE users SET role = $2 WHERE id = $1', [id, role]);
  await logAdminAction(req.user.user_id, 'role_changed', 'user:' + id, role);
  sendOk(res, { updated: { id, role } });
}));

router.get('/admin/audit-logs', requirePermission('audit.view'), h(async (req, res) => {
  const rows = await query(
    `SELECT l.*, u.username FROM admin_logs l LEFT JOIN users u ON u.id = l.actor_id ORDER BY l.created_at DESC LIMIT 100`);
  sendOk(res, { logs: rows.rows });
}));

router.get('/admin/matches', requirePermission('matches.view'), h(async (req, res) => {
  const live = allMatchesSummary();
  const recent = await query(
    `SELECT m.id, m.mode, m.status, m.created_at, m.finished_at, m.is_bot_match, m.winner_id
     FROM matches m ORDER BY m.created_at DESC LIMIT 25`);
  const winners = recent.rows.filter((r) => r.winner_id).map((r) => r.winner_id);
  const names = winners.length ? (await query('SELECT id, username FROM users WHERE id = ANY($1::int[])', [winners]).catch(async () => {
    // portable fallback (pg-mem lacks ANY arrays): per-id lookup
    const map = {};
    for (const id of winners) {
      const u = await query('SELECT username FROM users WHERE id = $1', [id]);
      if (u.rows[0]) map[id] = u.rows[0].username;
    }
    return { rows: Object.entries(map).map(([id, username]) => ({ id: Number(id), username })) };
  })).rows : [];
  const nameById = new Map(names.map((u) => [u.id, u.username]));
  sendOk(res, { live, recent: recent.rows.map((r) => ({ ...r, winner: nameById.get(r.winner_id) || null })) });
}));

function requireRoleOnly(role) {
  return async (req, res, next) => {
    if (!req.user) return res.status(401).json({ ok: false, error: 'authentication required' });
    if (req.user.role !== role) return res.status(403).json({ ok: false, error: role + ' only' });
    next();
  };
}

function safeJson(s) { try { return JSON.parse(s); } catch { return null; } }
void onlineIds; void getMatch;

export default router;
