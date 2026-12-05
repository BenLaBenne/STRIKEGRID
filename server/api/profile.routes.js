// STRIKEGRID - server/api/profile.routes.js
// Profile, inventory, loadouts, shop, leaderboard, season/battle pass,
// quests, news, published maps list.

import { Router } from 'express';
import { query, tx } from '../db/index.js';
import { requireAuth } from '../auth/middleware.js';
import { h, sendOk, sendErr, readJson } from './helpers.js';
import { isStr, isInt } from '../../shared/validators/validators.js';

const router = Router();
router.use(requireAuth());

// ----------------------------------------------------------------- profile
router.get('/profile/me', h(async (req, res) => {
  const uid = req.user.user_id;
  const p = await query(
    `SELECT level, xp, credits, competitive_rating, placement_played, victories, defeats, eliminations,
            matches_played, active_skin_player, active_skin_weapon
     FROM player_profiles WHERE user_id = $1`, [uid]);
  const season = await query(`SELECT id, number, name, status, starts_at, ends_at, levels, xp_per_level FROM seasons WHERE status = 'active' LIMIT 1`);
  const ps = season.rows[0] ? await query('SELECT level, xp, claimed FROM player_seasons WHERE user_id = $1 AND season_id = $2', [uid, season.rows[0].id]) : null;
  const rank = season.rows[0] ? await query('SELECT tier, division, rating_points FROM player_ranks WHERE user_id = $1 AND season_id = $2', [uid, season.rows[0].id]) : null;
  sendOk(res, {
    user: { id: req.user.user_id, username: req.user.username, role: req.user.role },
    profile: p.rows[0],
    season: season.rows[0] || null,
    seasonProgress: ps && ps.rows[0] || null,
    rank: rank && rank.rows[0] || null,
  });
}));

router.put('/profile/settings', h(async (req, res) => {
  const body = await readJson(req);
  const fields = [];
  const params = [];
  if (typeof body.crossplay === 'boolean') { fields.push('crossplay'); params.push(body.crossplay); }
  if (isStr(body.platform, 2, 10) && ['pc', 'mobile'].includes(body.platform)) { fields.push('platform'); params.push(body.platform); }
  if (isStr(body.region, 2, 8) && /^[a-z]+$/.test(body.region)) { fields.push('region'); params.push(body.region); }
  if (!fields.length) return sendErr(res, 400, 'nothing to update');
  const setSql = fields.map((f, i) => `${f} = $${i + 2}`).join(', ');
  await query(`UPDATE users SET ${setSql} WHERE id = $1`, [req.user.user_id, ...params]);
  sendOk(res, { updated: fields });
}));

// --------------------------------------------------------------- inventory
router.get('/inventory', h(async (req, res) => {
  const inv = await query(
    `SELECT i.code, i.name, i.type, i.rarity, i.price, i.data, pi.acquired_at, pi.origin
     FROM player_inventory pi JOIN items i ON i.code = pi.item_code
     WHERE pi.user_id = $1 ORDER BY pi.acquired_at DESC`, [req.user.user_id]);
  const p = await query('SELECT active_skin_player, active_skin_weapon FROM player_profiles WHERE user_id = $1', [req.user.user_id]);
  sendOk(res, { items: inv.rows, equipped: p.rows[0] });
}));

router.post('/inventory/equip', h(async (req, res) => {
  const body = await readJson(req);
  const code = String(body.itemCode || '');
  if (!/^[a-z0-9_]{2,40}$/.test(code)) return sendErr(res, 400, 'bad item code');
  const owned = await query('SELECT 1 FROM player_inventory WHERE user_id = $1 AND item_code = $2', [req.user.user_id, code]);
  if (!owned.rows.length) return sendErr(res, 403, 'item not owned');
  const it = await query('SELECT type FROM items WHERE code = $1', [code]);
  const type = it.rows[0] && it.rows[0].type;
  const col = type === 'skin_player' ? 'active_skin_player' : type === 'skin_weapon' ? 'active_skin_weapon' : null;
  if (!col) return sendErr(res, 400, 'item is not equippable');
  await query(`UPDATE player_profiles SET ${col} = $2, updated_at = CURRENT_TIMESTAMP WHERE user_id = $1`, [req.user.user_id, code]);
  sendOk(res, { equipped: code });
}));

// ---------------------------------------------------------------- loadouts
router.get('/loadouts', h(async (req, res) => {
  const lo = await query('SELECT id, name, weapon1, weapon2, grenades, active FROM player_loadouts WHERE user_id = $1 ORDER BY id', [req.user.user_id]);
  sendOk(res, { loadouts: lo.rows });
}));

router.post('/loadouts', h(async (req, res) => {
  const body = await readJson(req);
  const name = String(body.name || '').slice(0, 30);
  if (!isStr(name, 1, 30)) return sendErr(res, 400, 'name required');
  const count = await query('SELECT COUNT(*) AS c FROM player_loadouts WHERE user_id = $1', [req.user.user_id]);
  if (parseInt(count.rows[0].c, 10) >= 10) return sendErr(res, 400, 'loadout limit reached (10)');
  const weapons = await validWeapons(body.weapon1, body.weapon2, req.user.user_id);
  if (weapons.error) return sendErr(res, 400, weapons.error);
  const grenades = validGrenades(body.grenades);
  if (grenades.error) return sendErr(res, 400, grenades.error);
  const r = await query(
    `INSERT INTO player_loadouts (user_id, name, weapon1, weapon2, grenades, active) VALUES ($1,$2,$3,$4,$5,false) RETURNING *`,
    [req.user.user_id, name, weapons.w1, weapons.w2, JSON.stringify(grenades.list)]);
  sendOk(res, { loadout: r.rows[0] });
}));

router.put('/loadouts/:id', h(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const own = await query('SELECT id FROM player_loadouts WHERE id = $1 AND user_id = $2', [id, req.user.user_id]);
  if (!own.rows.length) return sendErr(res, 404, 'loadout not found');
  const body = await readJson(req);
  const fields = [];
  const params = [id];
  const bind = (v) => `$${params.push(v)}`;
  if (isStr(body.name, 1, 30)) fields.push(`name = ${bind(String(body.name).slice(0, 30))}`);
  if (body.weapon1 !== undefined || body.weapon2 !== undefined) {
    const weapons = await validWeapons(body.weapon1, body.weapon2, req.user.user_id);
    if (weapons.error) return sendErr(res, 400, weapons.error);
    fields.push(`weapon1 = ${bind(weapons.w1)}`, `weapon2 = ${bind(weapons.w2)}`);
  }
  if (body.grenades !== undefined) {
    const grenades = validGrenades(body.grenades);
    if (grenades.error) return sendErr(res, 400, grenades.error);
    fields.push(`grenades = ${bind(JSON.stringify(grenades.list))}`);
  }
  if (body.active === true) {
    await query('UPDATE player_loadouts SET active = false WHERE user_id = $1', [req.user.user_id]);
    fields.push(`active = true`);
  }
  if (!fields.length) return sendErr(res, 400, 'nothing to update');
  await query(`UPDATE player_loadouts SET ${fields.join(', ')} WHERE id = ${params[0]} AND user_id = ${req.user.user_id}`, params);
  const r = await query('SELECT * FROM player_loadouts WHERE id = $1', [id]);
  sendOk(res, { loadout: r.rows[0] });
}));

router.delete('/loadouts/:id', h(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const own = await query('SELECT active FROM player_loadouts WHERE id = $1 AND user_id = $2', [id, req.user.user_id]);
  if (!own.rows.length) return sendErr(res, 404, 'loadout not found');
  if (own.rows[0].active) return sendErr(res, 400, 'cannot delete the active loadout');
  await query('DELETE FROM player_loadouts WHERE id = $1 AND user_id = $2', [id, req.user.user_id]);
  sendOk(res, { deleted: id });
}));

async function validWeapons(w1, w2, userId) {
  const list = [w1, w2].filter((w) => w !== undefined && w !== null && w !== '');
  for (const w of list) {
    if (!/^[a-z0-9_]{2,20}$/.test(w)) return { error: 'bad weapon code' };
    const r = await query('SELECT enabled FROM weapons WHERE code = $1', [w]);
    if (!r.rows.length || !r.rows[0].enabled) return { error: `weapon ${w} is not available` };
    const unlocked = await query('SELECT 1 FROM weapon_unlocks WHERE user_id = $1 AND weapon_code = $2', [userId, w]);
    if (!unlocked.rows.length) return { error: `weapon ${w} not unlocked` };
  }
  if (list.length === 2 && list[0] === list[1]) return { error: 'loadout weapons must differ' };
  return { w1: list[0] || null, w2: list[1] || null };
}

function validGrenades(g) {
  const allowed = ['smoke', 'flash', 'fire', 'explosive'];
  const list = Array.isArray(g) ? g.map((x) => String(x)).slice(0, 4) : [];
  for (const t of list) if (!allowed.includes(t)) return { error: `bad grenade type ${t}` };
  if (new Set(list).size !== list.length) return { error: 'duplicate grenade type' };
  if (list.length > 2) return { error: 'max 2 grenades carried' };
  return { list };
}

// -------------------------------------------------------------------- shop
router.get('/shop', h(async (req, res) => {
  const rot = await query(`SELECT * FROM shop_rotations WHERE active = true AND starts_at <= CURRENT_TIMESTAMP AND ends_at >= CURRENT_TIMESTAMP ORDER BY starts_at DESC LIMIT 1`);
  if (!rot.rows.length) return sendOk(res, { rotation: null, items: [] });
  const items = await query(
    `SELECT si.id, si.price, si.featured, i.code, i.name, i.type, i.rarity, i.data
     FROM shop_items si JOIN items i ON i.code = si.item_code
     WHERE si.rotation_id = $1 AND i.enabled = true`, [rot.rows[0].id]);
  const owned = await query('SELECT item_code FROM player_inventory WHERE user_id = $1', [req.user.user_id]);
  const ownedSet = new Set(owned.rows.map((r) => r.item_code));
  const itemsOut = items.rows.map((r) => ({ ...r, owned: ownedSet.has(r.code) }));
  const p = await query('SELECT credits FROM player_profiles WHERE user_id = $1', [req.user.user_id]);
  sendOk(res, { rotation: rot.rows[0], items: itemsOut, credits: p.rows[0].credits });
}));

router.post('/shop/purchase', h(async (req, res) => {
  const body = await readJson(req);
  const code = String(body.itemCode || '');
  if (!/^[a-z0-9_]{2,40}$/.test(code)) return sendErr(res, 400, 'bad item code');
  const uid = req.user.user_id;
  try {
    const out = await tx(async (t) => {
      // Server verifies price & availability at purchase time (spec 11.2).
      const offer = await t.query(
        `SELECT si.price, si.id AS shop_item_id, si.rotation_id, i.enabled, i.name
         FROM shop_items si JOIN items i ON i.code = si.item_code
         JOIN shop_rotations sr ON sr.id = si.rotation_id
         WHERE si.item_code = $1 AND sr.active = true AND sr.starts_at <= CURRENT_TIMESTAMP AND sr.ends_at >= CURRENT_TIMESTAMP`,
        [code]);
      if (!offer.rows.length || !offer.rows[0].enabled) throw { status: 404, error: 'item not available in the current rotation' };
      const price = offer.rows[0].price;
      // duplicate ownership guard (spec 11.3) - UNIQUE constraint
      try {
        await t.query('INSERT INTO player_inventory (user_id, item_code, origin) VALUES ($1,$2,\'shop\')', [uid, code]);
      } catch (e) {
        if (/duplicate|unique/i.test(String(e))) throw { status: 409, error: 'item already owned' };
        throw e;
      }
      // atomic debit: read-check-write inside the serialized transaction
      // (JS-computed value avoids engine arithmetic quirks; on real PostgreSQL
      // the tx guarantees atomicity, on pg-mem the tx mutex serializes it)
      const prof = await t.query('SELECT credits FROM player_profiles WHERE user_id = $1', [uid]);
      const creditsNow = parseInt(prof.rows[0].credits, 10);
      if (creditsNow < price) {
        // compensate the insert (needed on engines without full tx rollback)
        await t.query('DELETE FROM player_inventory WHERE user_id = $1 AND item_code = $2 AND origin = \'shop\'', [uid, code]);
        throw { status: 400, error: 'insufficient credits' };
      }
      const upd = await t.query(
        'UPDATE player_profiles SET credits = $3, updated_at = CURRENT_TIMESTAMP WHERE user_id = $1 RETURNING credits',
        [uid, null, creditsNow - price]);
      if (!upd.rows.length) {
        await t.query('DELETE FROM player_inventory WHERE user_id = $1 AND item_code = $2 AND origin = \'shop\'', [uid, code]);
        throw { status: 400, error: 'insufficient credits' };
      }
      await t.query('INSERT INTO transactions (user_id, item_code, rotation_id, price, type) VALUES ($1,$2,$3,$4,\'purchase\')',
        [uid, code, offer.rows[0].rotation_id, price]);
      return { price, credits: upd.rows[0].credits, item: offer.rows[0].name };
    });
    sendOk(res, out);
  } catch (e) {
    if (e && e.status) return sendErr(res, e.status, e.error);
    console.error('[shop] purchase error', e);
    sendErr(res, 500, 'purchase failed');
  }
}));

router.get('/shop/history', h(async (req, res) => {
  const hist = await query('SELECT item_code, price, type, created_at FROM transactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [req.user.user_id]);
  sendOk(res, { history: hist.rows });
}));

// -------------------------------------------------------------- leaderboard
router.get('/leaderboard', h(async (req, res) => {
  const board = await query(
    `SELECT u.username, pp.competitive_rating, pp.victories, pp.defeats, pp.eliminations, pp.matches_played
     FROM player_profiles pp JOIN users u ON u.id = pp.user_id
     JOIN users u2 ON u2.id = pp.user_id AND u2.account_status = 'active'
     ORDER BY pp.competitive_rating DESC LIMIT 50`);
  sendOk(res, { leaderboard: board.rows });
}));

router.get('/leaderboard/clans', h(async (req, res) => {
  const board = await query(`SELECT c.name, c.tag, c.rating, c.victories, c.defeats FROM clans c ORDER BY c.rating DESC LIMIT 50`);
  sendOk(res, { clans: board.rows });
}));

// ------------------------------------------------------------------ season
router.get('/season', h(async (req, res) => {
  const s = await query(`SELECT * FROM seasons WHERE status = 'active' LIMIT 1`);
  if (!s.rows.length) return sendOk(res, { season: null });
  const season = s.rows[0];
  const rewards = await query('SELECT level, type, item_code, credits, xp FROM season_rewards WHERE season_id = $1 ORDER BY level', [season.id]);
  const ps = await query('SELECT level, xp, claimed FROM player_seasons WHERE user_id = $1 AND season_id = $2', [req.user.user_id, season.id]);
  sendOk(res, { season, rewards: rewards.rows, progress: ps.rows[0] || null });
}));

router.post('/season/claim/:level', h(async (req, res) => {
  const level = parseInt(req.params.level, 10);
  if (!isInt(level, 1, 200)) return sendErr(res, 400, 'bad level');
  const uid = req.user.user_id;
  try {
    const out = await tx(async (t) => {
      const s = await t.query(`SELECT id FROM seasons WHERE status = 'active' LIMIT 1`);
      if (!s.rows.length) throw { status: 404, error: 'no active season' };
      const seasonId = s.rows[0].id;
      // create progress row if missing
      await t.query('INSERT INTO player_seasons (user_id, season_id) VALUES ($1,$2)', [uid, seasonId]).catch(() => {});
      const ps = await t.query('SELECT level, claimed FROM player_seasons WHERE user_id = $1 AND season_id = $2', [uid, seasonId]);
      const row = ps.rows[0];
      if (level > row.level) throw { status: 400, error: 'level not reached yet' };
      let claimed = [];
      try { claimed = JSON.parse(row.claimed || '[]'); } catch { claimed = []; }
      if (claimed.includes(level)) throw { status: 409, error: 'reward already claimed' };
      const reward = await t.query('SELECT type, item_code, credits, xp FROM season_rewards WHERE season_id = $1 AND level = $2', [seasonId, level]);
      if (!reward.rows.length) throw { status: 404, error: 'no reward at this level' };
      const rw = reward.rows[0];
      if (rw.type === 'item' && rw.item_code) {
        await t.query('INSERT INTO player_inventory (user_id, item_code, origin) VALUES ($1,$2,\'battlepass\')', [uid, rw.item_code])
          .catch((e) => { if (!/duplicate|unique/i.test(String(e))) throw e; });
      } else if (rw.credits) {
        await t.query('UPDATE player_profiles SET credits = credits + $2 WHERE user_id = $1', [uid, rw.credits]);
      }
      claimed.push(level);
      await t.query('UPDATE player_seasons SET claimed = $3 WHERE user_id = $1 AND season_id = $2', [uid, seasonId, JSON.stringify(claimed)]);
      // idempotency ledger (spec 12.1: granted exactly once)
      await t.query('INSERT INTO reward_grants (user_id, kind, ref) VALUES ($1, \'season_level\', $2)',
        [uid, `${seasonId}:${level}`]).catch(() => {});
      return { level, reward: rw };
    });
    sendOk(res, out);
  } catch (e) {
    if (e && e.status) return sendErr(res, e.status, e.error);
    console.error('[season] claim error', e);
    sendErr(res, 500, 'claim failed');
  }
}));

// ------------------------------------------------------------------ quests
router.get('/quests', h(async (req, res) => {
  const now = new Date();
  const dayKey = now.toISOString().slice(0, 10);
  const weekKey = dayKey.slice(0, 8) + Math.ceil(new Date().getUTCDate() / 7); // simple week bucket
  const q = await query(`SELECT * FROM quests WHERE active = true`);
  const pq = await query(
    `SELECT pq.quest_id, pq.period_key, pq.progress, pq.completed, pq.claimed
     FROM player_quests pq JOIN quests q ON q.id = pq.quest_id
     WHERE pq.user_id = $1 AND q.active = true`, [req.user.user_id]);
  sendOk(res, { quests: q.rows, progress: pq.rows, today: dayKey, week: weekKey });
}));

router.post('/quests/:id/claim', h(async (req, res) => {
  const questId = parseInt(req.params.id, 10);
  const uid = req.user.user_id;
  try {
    const out = await tx(async (t) => {
      const q = await t.query('SELECT * FROM quests WHERE id = $1 AND active = true', [questId]);
      if (!q.rows.length) throw { status: 404, error: 'quest not found' };
      const quest = q.rows[0];
      const now = new Date();
      let periodKey;
      if (quest.type === 'daily') periodKey = 'd' + now.toISOString().slice(0, 10);
      else if (quest.type === 'weekly') periodKey = 'w' + now.toISOString().slice(0, 8) + '-' + Math.ceil(now.getUTCDate() / 7);
      else periodKey = 's' + now.getUTCFullYear();
      const pq = await t.query('SELECT progress, completed, claimed FROM player_quests WHERE user_id = $1 AND quest_id = $2 AND period_key = $3', [uid, questId, periodKey]);
      const row = pq.rows[0];
      if (!row || !row.completed) throw { status: 400, error: 'quest not completed yet' };
      if (row.claimed) throw { status: 409, error: 'reward already claimed' };
      if (quest.reward_credits) await t.query('UPDATE player_profiles SET credits = credits + $2 WHERE user_id = $1', [uid, quest.reward_credits]);
      if (quest.reward_xp) {
        await t.query('UPDATE player_profiles SET xp = xp + $2 WHERE user_id = $1', [uid, quest.reward_xp]);
        await t.query('UPDATE player_profiles SET level = 1 + FLOOR(xp / 1000) WHERE user_id = $1', [uid]);
      }
      if (quest.reward_item) {
        await t.query('INSERT INTO player_inventory (user_id, item_code, origin) VALUES ($1,$2,\'quest\')', [uid, quest.reward_item])
          .catch((e) => { if (!/duplicate|unique/i.test(String(e))) throw e; });
      }
      await t.query('UPDATE player_quests SET claimed = true WHERE user_id = $1 AND quest_id = $2 AND period_key = $3', [uid, questId, periodKey]);
      await t.query('INSERT INTO reward_grants (user_id, kind, ref) VALUES ($1, \'quest\', $2)', [uid, `${questId}:${periodKey}`]).catch(() => {});
      return { questId, credits: quest.reward_credits, xp: quest.reward_xp, item: quest.reward_item };
    });
    sendOk(res, out);
  } catch (e) {
    if (e && e.status) return sendErr(res, e.status, e.error);
    console.error('[quests] claim error', e);
    sendErr(res, 500, 'claim failed');
  }
}));

// -------------------------------------------------------------------- news
router.get('/news', h(async (req, res) => {
  const n = await query('SELECT id, title, body, created_at FROM news WHERE published = true ORDER BY created_at DESC LIMIT 20');
  sendOk(res, { news: n.rows });
}));

// ----------------------------------------------------------- published maps
router.get('/maps', h(async (req, res) => {
  const mode = req.query.mode === 'ranked' ? 'ranked' : 'classic';
  const maps = await query(
    `SELECT m.id, m.name, m.description, mv.id AS version_id, mv.version, mv.dimensions, mv.compatible_modes
     FROM maps m JOIN map_versions mv ON mv.map_id = m.id AND mv.status = 'published'
     ORDER BY m.name`);
  const list = maps.rows.filter((r) => {
    try { return JSON.parse(r.compatible_modes || '[]').includes(mode); } catch { return false; }
  }).map((r) => ({ ...r, dimensions: safeJson(r.dimensions), compatible_modes: safeJson(r.compatible_modes) }));
  sendOk(res, { maps: list });
}));

// ------------------------------------------------- map version data (public)
// Players must load the exact immutable map version their match pinned
// (spec 7.5); this returns the published version's geometry for rendering.
router.get('/map-versions/:versionId', h(async (req, res) => {
  const id = parseInt(req.params.versionId, 10);
  if (!isInt(id)) return sendErr(res, 400, 'bad version id');
  const v = await query('SELECT id, map_id, version, status, dimensions, geometry, materials, compatible_modes FROM map_versions WHERE id = $1', [id]);
  if (!v.rows.length) return sendErr(res, 404, 'version not found');
  const row = v.rows[0];
  if (row.status !== 'published' && row.status !== 'test') return sendErr(res, 403, 'version not playable');
  const spawns = await query('SELECT x, y, z, yaw, side FROM map_spawns WHERE map_version_id = $1 ORDER BY id', [id]);
  const pickups = await query('SELECT x, y, z, weapon_code FROM map_pickups WHERE map_version_id = $1 ORDER BY id', [id]);
  sendOk(res, {
    versionId: id,
    version: row.version,
    mapData: {
      dimensions: JSON.parse(row.dimensions || '{}'),
      objects: JSON.parse(row.geometry || '[]'),
      materials: JSON.parse(row.materials || '{}'),
      compatibleModes: JSON.parse(row.compatible_modes || '[]'),
      spawns: spawns.rows.map((s) => ({ x: s.x, y: s.y, z: s.z, yaw: s.yaw, side: s.side })),
      pickups: pickups.rows.map((p) => ({ x: p.x, y: p.y, z: p.z, weaponCode: p.weapon_code })),
    },
  });
}));

function safeJson(s) { try { return JSON.parse(s); } catch { return null; } }

export default router;
