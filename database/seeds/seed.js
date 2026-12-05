// STRIKEGRID - database/seeds/seed.js
// Idempotent seed: settings, weapons, admin roles/permissions, cosmetics,
// shop rotation, starter maps (published), season 1 battle pass, missions,
// and the TB_Games owner bootstrap. Run: npm run seed  (or auto on first boot).

import { WEAPONS } from '../../shared/configs/weapons.js';
import { SETTINGS_DEFAULTS } from '../../shared/configs/settings-defaults.js';
import { cellToWorld, MAP } from '../../shared/configs/maps.js';
import { validateMap } from '../../shared/validators/map-validator.js';

const SEED_VERSION = 1;

// ---------------------------------------------------------------------------
export async function seed(db) {
  const existing = await db.query(`SELECT value FROM settings WHERE key='seed_version'`);
  if (existing.rows && existing.rows.length) {
    console.log('[seed] already seeded (v' + existing.rows[0].value + ')');
    return false;
  }

  await seedSettings(db);
  await seedWeapons(db);
  await seedAdminRoles(db);
  await seedItems(db);
  await seedSeason(db);
  await seedQuests(db);

  const ownerId = await seedOwner(db);
  if (ownerId) {
    await seedMaps(db, ownerId);
    await seedShopRotation(db, ownerId);
  }

  await db.query(`INSERT INTO settings (key, value) VALUES ('seed_version', $1)`, [String(SEED_VERSION)]);
  console.log('[seed] complete');
  return true;
}

// ---------------------------------------------------------------- settings
async function seedSettings(db) {
  for (const [k, v] of Object.entries(SETTINGS_DEFAULTS)) {
    await db.query(`INSERT INTO settings (key, value) VALUES ($1, $2)`, [k, String(v)]);
  }
  console.log('[seed] settings seeded');
}

// ---------------------------------------------------------------- weapons
async function seedWeapons(db) {
  for (const w of WEAPONS) {
    const { id, code, name, category, fireMode, fireType, ...params } = w;
    await db.query(
      `INSERT INTO weapons (code, name, category, fire_mode, fire_type, params, enabled)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [code, name, category, fireMode, fireType, JSON.stringify(params), w.enabled !== false]
    );
  }
  console.log('[seed] weapons seeded:', WEAPONS.map((w) => w.code).join(', '));
}

// ---------------------------------------------------------------- admin
const ADMIN_PERMISSIONS = {
  owner: ['*'],
  admin: ['players.view', 'players.manage', 'maps.view', 'maps.edit', 'weapons.view', 'weapons.edit',
    'cosmetics.view', 'cosmetics.edit', 'shop.view', 'shop.edit', 'seasons.view', 'seasons.edit',
    'news.view', 'news.edit', 'settings.view', 'settings.edit', 'clans.view', 'clans.manage',
    'matches.view', 'gifts.grant', 'audit.view',
    'reports.view', 'reports.handle', 'moderation.mute', 'moderation.suspend',
    'moderation.warn', 'moderation.view_logs'],
  moderator: ['players.view', 'reports.view', 'reports.handle', 'moderation.mute', 'moderation.suspend',
    'moderation.warn', 'moderation.view_logs', 'clans.view'],
};

async function seedAdminRoles(db) {
  await db.query(`INSERT INTO admin_roles (name, description) VALUES ('owner','Full control'), ('admin','Game administration'), ('moderator','Community moderation')`);
  for (const [role, perms] of Object.entries(ADMIN_PERMISSIONS)) {
    for (const p of perms) {
      await db.query(`INSERT INTO admin_permissions (role, permission) VALUES ($1,$2)`, [role, p]);
    }
  }
  console.log('[seed] admin roles & permissions seeded');
}

// ---------------------------------------------------------------- owner
async function seedOwner(db) {
  const bcrypt = (await import('bcryptjs')).default;
  const { config } = await import('../../server/config.js');
  const name = config.ownerUsername || 'TB_Games';
  const dup = await db.query('SELECT id FROM users WHERE username = $1', [name]);
  if (dup.rows && dup.rows.length) return dup.rows[0].id;
  let pw = config.ownerPassword;
  if (!pw) {
    if (config.isProd) {
      console.warn(`[seed] OWNER_PASSWORD not set - owner account "${name}" NOT created (production requires env var)`);
      return null;
    }
    pw = 'TBGames_Dev!2026'; // dev-only bootstrap (documented in OPEN_QUESTIONS.md)
    console.warn(`[seed] DEV bootstrap: owner "${name}" created with DEV password "${pw}" - set OWNER_PASSWORD in production!`);
  }
  const hash = await bcrypt.hash(pw, 10);
  const u = await db.query(
    `INSERT INTO users (username, password_hash, role, account_status) VALUES ($1,$2,'owner','active') RETURNING id`,
    [name, hash]
  );
  const uid = u.rows[0].id;
  await db.query(`INSERT INTO player_profiles (user_id, credits) VALUES ($1, $2)`, [uid, 100000]);
  console.log(`[seed] owner ${name} created (id ${uid})`);
  return uid;
}

// ---------------------------------------------------------------- items
const ITEMS = [
  // player skins (target: player) - purely cosmetic, no hitbox change (spec 6.8)
  { code: 'skin_player_default', name: 'Standard Fatigues', type: 'skin_player', rarity: 'common', price: 0, data: { colors: { body: '#5d6b74', accent: '#39424a' } } },
  { code: 'skin_player_desert', name: 'Desert Operator', type: 'skin_player', rarity: 'rare', price: 800, data: { colors: { body: '#b09a6d', accent: '#7a6a45' } } },
  { code: 'skin_player_arctic', name: 'Arctic Ranger', type: 'skin_player', rarity: 'rare', price: 800, data: { colors: { body: '#c9d3d8', accent: '#8b97a0' } } },
  { code: 'skin_player_nightops', name: 'Night Ops', type: 'skin_player', rarity: 'super', price: 1200, data: { colors: { body: '#2a2f33', accent: '#14171a' } } },
  { code: 'skin_player_crimson', name: 'Crimson Ghost', type: 'skin_player', rarity: 'epic', price: 1600, data: { colors: { body: '#7e2727', accent: '#4a1414' } } },
  { code: 'skin_player_golden', name: 'Golden Sentinel', type: 'skin_player', rarity: 'legendary', price: 3000, data: { colors: { body: '#d4af37', accent: '#8a6d1d' } } },
  // weapon skins (target: scar|smg|shotgun|sniper)
  { code: 'skin_scar_default', name: 'SCAR - Factory', type: 'skin_weapon', rarity: 'common', price: 0, data: { target: 'scar', colors: { body: '#3f464c', accent: '#22262a' } } },
  { code: 'skin_scar_jungle', name: 'SCAR - Jungle', type: 'skin_weapon', rarity: 'rare', price: 600, data: { target: 'scar', colors: { body: '#4a5d3a', accent: '#2c3a22' } } },
  { code: 'skin_scar_digital', name: 'SCAR - Digital Storm', type: 'skin_weapon', rarity: 'super', price: 900, data: { target: 'scar', colors: { body: '#37424e', accent: '#5f7183' } } },
  { code: 'skin_scar_viper', name: 'SCAR - Viper', type: 'skin_weapon', rarity: 'epic', price: 1400, data: { target: 'scar', colors: { body: '#3d7a4f', accent: '#1f4a2c' } } },
  { code: 'skin_sniper_winter', name: 'Sniper - Whiteout', type: 'skin_weapon', rarity: 'rare', price: 600, data: { target: 'sniper', colors: { body: '#d0d8dc', accent: '#9aa5ac' } } },
  { code: 'skin_smg_urban', name: 'SMG - Urban', type: 'skin_weapon', rarity: 'rare', price: 500, data: { target: 'smg', colors: { body: '#555b60', accent: '#2f3338' } } },
  { code: 'skin_shotgun_rust', name: 'Shotgun - Rust', type: 'skin_weapon', rarity: 'super', price: 700, data: { target: 'shotgun', colors: { body: '#6e4a2f', accent: '#432f1d' } } },
  // titles / emotes / profile decorations (spec 11.4)
  { code: 'title_recruit', name: 'Title: Recruit', type: 'title', rarity: 'common', price: 200, data: {} },
  { code: 'title_duelist', name: 'Title: Duelist', type: 'title', rarity: 'rare', price: 600, data: {} },
  { code: 'title_champion', name: 'Title: Champion', type: 'title', rarity: 'legendary', price: 2500, data: {} },
  { code: 'emote_salute', name: 'Emote: Salute', type: 'emote', rarity: 'common', price: 300, data: {} },
  { code: 'emote_taunt', name: 'Emote: Taunt', type: 'rare'.length ? 'emote' : '', rarity: 'epic', price: 900, data: {} },
];

async function seedItems(db) {
  for (const it of ITEMS) {
    await db.query(
      `INSERT INTO items (code, name, type, rarity, price, data) VALUES ($1,$2,$3,$4,$5,$6)`,
      [it.code, it.name, it.type, it.rarity, it.price, JSON.stringify(it.data)]
    );
    if (it.type.startsWith('skin_')) {
      const target = it.type === 'skin_player' ? 'player' : it.data.target;
      await db.query(`INSERT INTO skins (item_code, target, params) VALUES ($1,$2,$3)`, [it.code, target, JSON.stringify(it.data)]);
    }
  }
  console.log(`[seed] ${ITEMS.length} cosmetic items seeded`);
}

// ---------------------------------------------------------------- maps
function gridWalls(dims) {
  // Perimeter walls around the arena.
  const { w, h } = dims;
  const W = w * MAP.CELL_SIZE, H = h * MAP.CELL_SIZE, T = 0.4, HEIGHT = MAP.WALL_HEIGHT;
  const objs = [];
  objs.push({ id: 'wall_n', kind: 'wall', x: 0, y: HEIGHT / 2, z: -H / 2 - T / 2 + 0.01, sx: W + 2 * T, sy: HEIGHT, sz: T, rotY: 0, material: 'concrete', solid: true });
  objs.push({ id: 'wall_s', kind: 'wall', x: 0, y: HEIGHT / 2, z: H / 2 + T / 2 - 0.01, sx: W + 2 * T, sy: HEIGHT, sz: T, rotY: 0, material: 'concrete', solid: true });
  objs.push({ id: 'wall_w', kind: 'wall', x: -W / 2 - T / 2 + 0.01, y: HEIGHT / 2, z: 0, sx: T, sy: HEIGHT, sz: H, rotY: 0, material: 'concrete', solid: true });
  objs.push({ id: 'wall_e', kind: 'wall', x: W / 2 + T / 2 - 0.01, y: HEIGHT / 2, z: 0, sx: T, sy: HEIGHT, sz: H, rotY: 0, material: 'concrete', solid: true });
  return objs;
}

export function makeMapAlpha() {
  const dims = { w: 6, h: 8 };
  const objects = [
    { id: 'floor_main', kind: 'floor', x: 0, y: -0.1, z: 0, sx: 12, sy: 0.2, sz: 16, rotY: 0, material: 'concrete', solid: true },
    ...gridWalls(dims),
    { id: 'block_center', kind: 'obstacle', x: 0, y: 0.75, z: 0, sx: 2.4, sy: 1.5, sz: 2.4, rotY: 0, material: 'metal', solid: true },
    { id: 'wall_left', kind: 'wall', x: -4, y: 1.5, z: -3, sx: 0.6, sy: 3, sz: 4, rotY: 0, material: 'concrete', solid: true },
    { id: 'wall_right', kind: 'wall', x: 4, y: 1.5, z: 3, sx: 0.6, sy: 3, sz: 4, rotY: 0, material: 'concrete', solid: true },
    { id: 'crate_a', kind: 'obstacle', x: -2, y: 0.5, z: 3, sx: 1, sy: 1, sz: 1, rotY: 0.2, material: 'wood', solid: true },
    { id: 'crate_b', kind: 'obstacle', x: 2, y: 0.5, z: -3, sx: 1, sy: 1, sz: 1, rotY: -0.15, material: 'metal', solid: true },
    { id: 'sandbag_n', kind: 'obstacle', x: -3, y: 0.45, z: -5, sx: 1.8, sy: 0.9, sz: 0.8, rotY: 0, material: 'sandbag', solid: true },
    { id: 'sandbag_s', kind: 'obstacle', x: 3, y: 0.45, z: 5, sx: 1.8, sy: 0.9, sz: 0.8, rotY: 0, material: 'sandbag', solid: true },
    { id: 'barrel_a', kind: 'decor', x: -4.5, y: 0.45, z: 1, sx: 0.5, sy: 0.9, sz: 0.5, rotY: 0, material: 'hazard', solid: true },
    { id: 'barrel_b', kind: 'decor', x: 4.5, y: 0.45, z: -1, sx: 0.5, sy: 0.9, sz: 0.5, rotY: 0.3, material: 'hazard', solid: true },
  ];
  const s0 = cellToWorld(0, 0, dims), s1 = cellToWorld(5, 7, dims);
  const faceYaw = (x, z) => Math.atan2(x, z);   // face arena centre (0,0): direction to centre is (-x,-z), yaw = atan2(x,z)
  const spawns = [
    { id: 'spawn_a', x: s0.x, y: 0, z: s0.z, yaw: faceYaw(s0.x, s0.z), side: 0 },
    { id: 'spawn_b', x: s1.x, y: 0, z: s1.z, yaw: faceYaw(s1.x, s1.z), side: 1 },
  ];
  const pickups = [
    { id: 'pick_shotgun', x: -4, y: 0.6, z: 4, weaponCode: 'shotgun' },
    { id: 'pick_sniper', x: 4, y: 0.6, z: -4, weaponCode: 'sniper' },
  ];
  return { name: 'Grid Alpha', description: 'Compact 6x8 training grid - tight duels, centre control.', dimensions: dims, objects, spawns, pickups, materials: MAP.MATERIALS, compatibleModes: ['classic', 'ranked'] };
}

export function makeMapBravo() {
  const dims = { w: 8, h: 10 };
  const objects = [
    { id: 'floor_main', kind: 'floor', x: 0, y: -0.1, z: 0, sx: 16, sy: 0.2, sz: 20, rotY: 0, material: 'concrete', solid: true },
    ...gridWalls(dims),
    { id: 'pillar_nw', kind: 'obstacle', x: -5, y: 1.5, z: -6, sx: 1, sy: 3, sz: 1, rotY: 0, material: 'metal', solid: true },
    { id: 'pillar_ne', kind: 'obstacle', x: 5, y: 1.5, z: -6, sx: 1, sy: 3, sz: 1, rotY: 0, material: 'metal', solid: true },
    { id: 'pillar_sw', kind: 'obstacle', x: -5, y: 1.5, z: 6, sx: 1, sy: 3, sz: 1, rotY: 0, material: 'metal', solid: true },
    { id: 'pillar_se', kind: 'obstacle', x: 5, y: 1.5, z: 6, sx: 1, sy: 3, sz: 1, rotY: 0, material: 'metal', solid: true },
    { id: 'bunker_n', kind: 'wall', x: 0, y: 1.25, z: -4, sx: 6, sy: 2.5, sz: 0.6, rotY: 0, material: 'concrete', solid: true },
    { id: 'bunker_s', kind: 'wall', x: 0, y: 1.25, z: 4, sx: 6, sy: 2.5, sz: 0.6, rotY: 0, material: 'concrete', solid: true },
    { id: 'mid_block', kind: 'obstacle', x: 0, y: 0.75, z: 0, sx: 2, sy: 1.5, sz: 2, rotY: 0.78539, material: 'metal', solid: true },
    { id: 'crate_n', kind: 'obstacle', x: -3, y: 0.5, z: -2, sx: 1, sy: 1, sz: 1, rotY: 0.4, material: 'wood', solid: true },
    { id: 'crate_s', kind: 'obstacle', x: 3, y: 0.5, z: 2, sx: 1, sy: 1, sz: 1, rotY: -0.4, material: 'wood', solid: true },
    { id: 'sandbag_w', kind: 'obstacle', x: -7, y: 0.45, z: 0, sx: 1.6, sy: 0.9, sz: 0.8, rotY: 1.5708, material: 'sandbag', solid: true },
    { id: 'sandbag_e', kind: 'obstacle', x: 7, y: 0.45, z: 0, sx: 1.6, sy: 0.9, sz: 0.8, rotY: 1.5708, material: 'sandbag', solid: true },
  ];
  const s0 = cellToWorld(2, 1, dims), s1 = cellToWorld(5, 8, dims);
  const faceYaw = (x, z) => Math.atan2(x, z);
  const spawns = [
    { id: 'spawn_a', x: s0.x, y: 0, z: s0.z, yaw: faceYaw(s0.x, s0.z), side: 0 },
    { id: 'spawn_b', x: s1.x, y: 0, z: s1.z, yaw: faceYaw(s1.x, s1.z), side: 1 },
  ];
  const pickups = [
    { id: 'pick_smg', x: 0, y: 0.6, z: -6.5, weaponCode: 'smg' },
    { id: 'pick_sniper', x: 0, y: 0.6, z: 6.5, weaponCode: 'sniper' },
    { id: 'pick_shotgun', x: -6, y: 0.6, z: 0, weaponCode: 'shotgun' },
  ];
  return { name: 'Grid Bravo', description: '8x10 bunker arena - long lanes, mid control, sniper duels.', dimensions: dims, objects, spawns, pickups, materials: MAP.MATERIALS, compatibleModes: ['classic', 'ranked'] };
}

async function publishMap(db, ownerId, mapData) {
  const validation = validateMap(mapData);
  if (!validation.ok) throw new Error(`map ${mapData.name} invalid: ` + validation.errors.join('; '));
  const m = await db.query(
    `INSERT INTO maps (name, description, created_by, created_at) VALUES ($1,$2,$3,CURRENT_TIMESTAMP) RETURNING id`,
    [mapData.name, mapData.description, ownerId]
  );
  const mapId = m.rows[0].id;
  const v = await db.query(
    `INSERT INTO map_versions (map_id, version, status, dimensions, geometry, materials, compatible_modes, validation, published_by, published_at, created_at)
     VALUES ($1, 1, 'published', $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) RETURNING id`,
    [mapId, JSON.stringify(mapData.dimensions), JSON.stringify(mapData.objects),
      JSON.stringify(mapData.materials), JSON.stringify(mapData.compatibleModes),
      JSON.stringify(validation), ownerId]
  );
  const versionId = v.rows[0].id;
  for (const s of mapData.spawns) {
    await db.query(`INSERT INTO map_spawns (map_version_id, x, y, z, yaw, side) VALUES ($1,$2,$3,$4,$5,$6)`,
      [versionId, s.x, s.y, s.z, s.yaw, s.side]);
  }
  for (const p of mapData.pickups) {
    await db.query(`INSERT INTO map_pickups (map_version_id, x, y, z, weapon_code) VALUES ($1,$2,$3,$4,$5)`,
      [versionId, p.x, p.y, p.z, p.weaponCode]);
  }
  console.log(`[seed] map published: ${mapData.name} (v1, ${validation.warnings.length} warnings)`);
  return mapId;
}

async function seedMaps(db, ownerId) {
  await publishMap(db, ownerId, makeMapAlpha());
  await publishMap(db, ownerId, makeMapBravo());
}

// ---------------------------------------------------------------- shop
async function seedShopRotation(db, ownerId) {
  const now = new Date();
  const end = new Date(now.getTime() + 24 * 3600 * 1000);
  const r = await db.query(
    `INSERT INTO shop_rotations (starts_at, ends_at, active, created_by) VALUES ($1,$2,true,$3) RETURNING id`,
    [now.toISOString(), end.toISOString(), ownerId]
  );
  const rotationId = r.rows[0].id;
  const offers = [
    { code: 'skin_player_desert', price: 800, featured: true },
    { code: 'skin_scar_viper', price: 1400, featured: true },
    { code: 'skin_player_nightops', price: 1200, featured: false },
    { code: 'skin_sniper_winter', price: 600, featured: false },
    { code: 'skin_shotgun_rust', price: 700, featured: false },
    { code: 'title_duelist', price: 600, featured: false },
  ];
  for (const o of offers) {
    await db.query(`INSERT INTO shop_items (rotation_id, item_code, price, featured) VALUES ($1,$2,$3,$4)`,
      [rotationId, o.code, o.price, o.featured]);
  }
  console.log('[seed] shop rotation seeded with', offers.length, 'offers');
}

// ---------------------------------------------------------------- season
async function seedSeason(db) {
  const now = new Date();
  const end = new Date(now.getTime() + 90 * 24 * 3600 * 1000);
  const s = await db.query(
    `INSERT INTO seasons (number, name, status, starts_at, ends_at, levels, xp_per_level)
     VALUES (1, 'Operation First Light', 'active', $1, $2, 50, 1000) RETURNING id`,
    [now.toISOString(), end.toISOString()]
  );
  const seasonId = s.rows[0].id;
  const rewardItems = {
    5: 'skin_player_desert', 10: 'skin_scar_jungle', 15: 'title_duelist', 20: 'skin_player_arctic',
    25: 'skin_smg_urban', 30: 'emote_salute', 35: 'skin_sniper_winter', 40: 'skin_player_nightops',
    45: 'skin_shotgun_rust', 50: 'skin_player_crimson',
  };
  for (let lvl = 1; lvl <= 50; lvl++) {
    const credits = lvl % 10 === 0 ? 150 : (lvl % 5 === 0 ? 100 : 50);
    const itemCode = rewardItems[lvl] || null;
    await db.query(
      `INSERT INTO season_rewards (season_id, level, type, item_code, credits, xp) VALUES ($1,$2,$3,$4,$5,$6)`,
      [seasonId, lvl, itemCode ? 'item' : 'credits', itemCode, itemCode ? 0 : credits, 0]
    );
  }
  console.log('[seed] season 1 + battle pass (50 levels) seeded');
  return seasonId;
}

// ---------------------------------------------------------------- quests
const QUESTS = [
  { code: 'daily_play1', type: 'daily', title: 'Warming Up', description: 'Complete 1 match', condition_type: 'matches_played', condition_value: 1, reward_credits: 100, reward_xp: 100 },
  { code: 'daily_win1', type: 'daily', title: 'First Blood', description: 'Win 1 match', condition_type: 'victories', condition_value: 1, reward_credits: 150, reward_xp: 150 },
  { code: 'daily_kills5', type: 'daily', title: 'Trigger Discipline', description: 'Score 5 eliminations', condition_type: 'eliminations', condition_value: 5, reward_credits: 120, reward_xp: 120 },
  { code: 'weekly_play10', type: 'weekly', title: 'Grid Regular', description: 'Complete 10 matches', condition_type: 'matches_played', condition_value: 10, reward_credits: 500, reward_xp: 600 },
  { code: 'weekly_win5', type: 'weekly', title: 'Serial Winner', description: 'Win 5 matches', condition_type: 'victories', condition_value: 5, reward_credits: 700, reward_xp: 800 },
  { code: 'weekly_kills20', type: 'weekly', title: 'Dominator', description: 'Score 20 eliminations', condition_type: 'eliminations', condition_value: 20, reward_credits: 600, reward_xp: 700 },
  { code: 'season_play50', type: 'seasonal', title: 'Season Veteran', description: 'Complete 50 matches this season', condition_type: 'matches_played', condition_value: 50, reward_credits: 1500, reward_xp: 2000 },
  { code: 'season_kills100', type: 'seasonal', title: 'Century of Eliminations', description: 'Score 100 eliminations this season', condition_type: 'eliminations', condition_value: 100, reward_credits: 2000, reward_xp: 2500 },
];

async function seedQuests(db) {
  for (const q of QUESTS) {
    await db.query(
      `INSERT INTO quests (code, type, title, description, condition_type, condition_value, reward_credits, reward_xp)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [q.code, q.type, q.title, q.description, q.condition_type, q.condition_value, q.reward_credits, q.reward_xp]
    );
  }
  console.log(`[seed] ${QUESTS.length} quests seeded (daily/weekly/seasonal)`);
}

// Standalone runner (npm run seed / node database/seeds/seed.js)
if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  const { initDb, query } = await import('../../server/db/index.js');
  await initDb();
  await seed({ query });
  process.exit(0);
}
