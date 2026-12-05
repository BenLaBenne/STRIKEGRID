// STRIKEGRID - server/weapons/RuntimeCatalog.js
// Weapon definitions live in the `weapons` table (admin editable); this cache
// loads them and exposes the runtime config used by the simulation. Hot reload
// on admin save. Adding a weapon = adding a row; no engine changes.

import { query } from '../db/index.js';
import { WEAPONS as DEFAULT_WEAPONS } from '../../shared/configs/weapons.js';

let catalog = new Map();

export async function loadCatalog() {
  const res = await query('SELECT code, name, category, fire_mode, fire_type, params, enabled FROM weapons');
  catalog = new Map();
  if (res.rows.length) {
    for (const row of res.rows) {
      let params = {};
      try { params = JSON.parse(row.params); } catch {}
      catalog.set(row.code, {
        code: row.code, name: row.name, category: row.category,
        fireMode: row.fire_mode, fireType: row.fire_type,
        enabled: !!row.enabled,
        pellets: 1,
        ...params,
      });
    }
  } else {
    // fallback to shared defaults (DB not seeded yet)
    for (const w of DEFAULT_WEAPONS) catalog.set(w.code, { ...w, pellets: w.pellets || 1, enabled: true });
  }
  return catalog;
}

export function getWeapon(code) { return catalog.get(code) || null; }
export function enabledWeapons() { return [...catalog.values()].filter((w) => w.enabled); }
export function allWeapons() { return [...catalog.values()]; }
export function weaponCatalogSnapshot() {
  return [...catalog.entries()].map(([code, w]) => ({ code, name: w.name, category: w.category, fireMode: w.fireMode, fireType: w.fireType, enabled: w.enabled, ...w }));
}

// Called by the admin API after saving weapons.
export async function reload() { await loadCatalog(); }
