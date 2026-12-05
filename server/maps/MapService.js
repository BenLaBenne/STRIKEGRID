// STRIKEGRID - server/maps/MapService.js
// Map loading + admin CRUD. Published versions are immutable: editing a map
// always creates a NEW version (spec 7.5); active matches keep their version.

import { query } from '../db/index.js';
import { validateMap } from '../../shared/validators/map-validator.js';
import { serializeMapVersion, mapObject, mapSpawn, mapPickup } from '../../shared/schemas/map-schema.js';

export async function loadFullMapVersion(versionId) {
  const v = await query('SELECT * FROM map_versions WHERE id = $1', [versionId]);
  if (!v.rows.length) return null;
  const row = v.rows[0];
  const spawns = (await query('SELECT * FROM map_spawns WHERE map_version_id = $1 ORDER BY id', [versionId])).rows;
  const pickups = (await query('SELECT * FROM map_pickups WHERE map_version_id = $1 ORDER BY id', [versionId])).rows;
  return {
    versionId,
    mapId: row.map_id,
    version: row.version,
    status: row.status,
    mapData: {
      dimensions: safeJson(row.dimensions) || { w: 6, h: 8 },
      objects: safeJson(row.geometry) || [],
      materials: safeJson(row.materials) || {},
      compatibleModes: safeJson(row.compatible_modes) || ['classic', 'ranked'],
      spawns: spawns.map((s) => ({ id: 'spawn_' + s.id, x: s.x, y: s.y, z: s.z, yaw: s.yaw, side: s.side })),
      pickups: pickups.map((p) => ({ id: 'pick_' + p.id, x: p.x, y: p.y, z: p.z, weaponCode: p.weapon_code })),
    },
  };
}

export async function randomPublishedMap(mode = 'classic') {
  const maps = await query(
    `SELECT mv.id FROM map_versions mv
     JOIN maps m ON m.id = mv.map_id
     WHERE mv.status = 'published'`, []);
  const candidates = [];
  for (const row of maps.rows) {
    const full = await loadFullMapVersion(row.id);
    if (full && full.mapData.compatibleModes.includes(mode)) candidates.push(full);
  }
  if (!candidates.length) return null;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

export async function listPublishedMaps(mode = null) {
  const res = await query(
    `SELECT mv.id AS version_id, mv.version, mv.dimensions, mv.compatible_modes, m.id AS map_id, m.name, m.description
     FROM map_versions mv JOIN maps m ON m.id = mv.map_id
     WHERE mv.status = 'published' ORDER BY m.name`);
  return res.rows
    .map((r) => ({ ...r, dimensions: safeJson(r.dimensions), compatible_modes: safeJson(r.compatible_modes) }))
    .filter((r) => !mode || (r.compatible_modes || []).includes(mode));
}

// ------------------------------------------------------------------- admin
export async function listMapsAdmin() {
  const maps = await query('SELECT m.id, m.name, m.description, m.created_at FROM maps m ORDER BY m.id');
  const versions = await query('SELECT map_id, version, status FROM map_versions');
  const byMap = new Map();
  for (const v of versions.rows) {
    const entry = byMap.get(v.map_id) || { versions: 0, published_version: null };
    entry.versions += 1;
    if (v.status === 'published') entry.published_version = Math.max(entry.published_version || 0, v.version);
    byMap.set(v.map_id, entry);
  }
  return maps.rows.map((m) => ({
    ...m,
    versions: byMap.get(m.id)?.versions || 0,
    published_version: byMap.get(m.id)?.published_version || null,
  }));
}

export async function listVersions(mapId) {
  const res = await query(
    `SELECT v.id, v.version, v.status, v.published_at, v.created_at, v.published_by, v.validation
     FROM map_versions v WHERE v.map_id = $1 ORDER BY v.version DESC`, [mapId]);
  const publishers = {};
  for (const r of res.rows) {
    if (r.published_by && !publishers[r.published_by]) {
      const u = await query('SELECT username FROM users WHERE id = $1', [r.published_by]);
      publishers[r.published_by] = u.rows[0]?.username || null;
    }
  }
  return res.rows.map((r) => ({
    ...r,
    published_by_name: publishers[r.published_by] || null,
    validation: safeJson(r.validation),
  }));
}

export async function createMap(userId, { name, description }) {
  const m = await query('INSERT INTO maps (name, description, created_by) VALUES ($1,$2,$3) RETURNING id', [name, description, userId]);
  return m.rows[0].id;
}

// Creates a new DRAFT version from editor data (spec 7.5: edits -> new version).
export async function saveDraftVersion(userId, mapId, mapData) {
  const serialized = {
    name: mapData.name || '',
    description: mapData.description || '',
    dimensions: mapData.dimensions,
    objects: (mapData.objects || []).map(mapObject),
    spawns: (mapData.spawns || []).map(mapSpawn),
    pickups: (mapData.pickups || []).map(mapPickup),
    materials: mapData.materials || {},
    compatibleModes: mapData.compatibleModes || ['classic', 'ranked'],
  };
  const validation = validateMap({ ...serialized });
  const max = await query('SELECT MAX(version) AS v FROM map_versions WHERE map_id = $1', [mapId]);
  const nextVersion = ((max.rows[0].v || 0) + 1);
  const v = await query(
    `INSERT INTO map_versions (map_id, version, status, dimensions, geometry, materials, compatible_modes, validation)
     VALUES ($1,$2,'draft',$3,$4,$5,$6,$7) RETURNING id, version`,
    [mapId, nextVersion, JSON.stringify(serialized.dimensions), JSON.stringify(serialized.objects),
      JSON.stringify(serialized.materials), JSON.stringify(serialized.compatibleModes), JSON.stringify(validation)]);
  await writeSpawnsAndPickups(v.rows[0].id, serialized);
  await query('UPDATE maps SET updated_at = CURRENT_TIMESTAMP WHERE id = $1', [mapId]);
  return { versionId: v.rows[0].id, version: nextVersion, validation };
}

// Publishing runs the FULL server-side validation (spec 7.4) and is refused if invalid.
export async function publishVersion(userId, versionId) {
  const full = await loadFullMapVersion(versionId);
  if (!full) throw new Error('version not found');
  const nameRow = await query('SELECT m.name, m.description FROM maps m JOIN map_versions v ON v.map_id = m.id WHERE v.id = $1', [versionId]);
  const validation = validateMap({
    name: nameRow.rows[0] ? nameRow.rows[0].name : 'Map',
    description: nameRow.rows[0] ? nameRow.rows[0].description : '',
    ...full.mapData,
  });
  if (!validation.ok) return { ok: false, errors: validation.errors };
  await query(`UPDATE map_versions SET status = 'published', published_by = $2, published_at = CURRENT_TIMESTAMP, validation = $3 WHERE id = $1`,
    [versionId, userId, JSON.stringify(validation)]);
  return { ok: true, warnings: validation.warnings };
}

export async function unpublishVersion(versionId) {
  await query(`UPDATE map_versions SET status = 'disabled' WHERE id = $1 AND status = 'published'`, [versionId]);
  return { ok: true };
}

async function writeSpawnsAndPickups(versionId, serialized) {
  await query('DELETE FROM map_spawns WHERE map_version_id = $1', [versionId]);
  await query('DELETE FROM map_pickups WHERE map_version_id = $1', [versionId]);
  for (const s of serialized.spawns) {
    await query('INSERT INTO map_spawns (map_version_id, x, y, z, yaw, side) VALUES ($1,$2,$3,$4,$5,$6)',
      [versionId, s.x, s.y, s.z, s.yaw, s.side]);
  }
  for (const p of serialized.pickups) {
    await query('INSERT INTO map_pickups (map_version_id, x, y, z, weapon_code) VALUES ($1,$2,$3,$4,$5)',
      [versionId, p.x, p.y, p.z, p.weaponCode]);
  }
}

function safeJson(s) { try { return JSON.parse(s); } catch { return null; } }

export { serializeMapVersion };
