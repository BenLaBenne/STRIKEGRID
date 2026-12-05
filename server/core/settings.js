// STRIKEGRID - server/core/settings.js
// Runtime settings cache (admin configurable, spec 15.4). Hot-reloaded when
// the admin panel saves settings; gameplay modules read through getSetting().

import { SETTINGS_DEFAULTS } from '../../shared/configs/settings-defaults.js';

let cache = { ...SETTINGS_DEFAULTS };
const listeners = new Set();

export async function loadSettings(query) {
  const res = await query('SELECT key, value FROM settings');
  cache = { ...SETTINGS_DEFAULTS };
  for (const row of res.rows || []) cache[row.key] = parseValue(row.key, row.value);
  return cache;
}

function parseValue(key, raw) {
  const n = Number(raw);
  if (Number.isFinite(n) && raw !== '') return n;
  return raw;
}

export function getSetting(key, fallback) {
  if (cache[key] !== undefined && cache[key] !== null) return cache[key];
  if (SETTINGS_DEFAULTS[key] !== undefined) return SETTINGS_DEFAULTS[key];
  return fallback;
}

export function allSettings() { return { ...cache }; }

export async function saveSetting(query, key, value) {
  await query(
    `INSERT INTO settings (key, value, updated_at) VALUES ($1,$2,CURRENT_TIMESTAMP)
     ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = CURRENT_TIMESTAMP`,
    [key, String(value)]
  );
  cache[key] = parseValue(key, value);
  for (const fn of listeners) { try { fn(key, cache[key]); } catch (e) { console.error('[settings] listener error', e); } }
}

export function onSettingsChanged(fn) { listeners.add(fn); return () => listeners.delete(fn); }
