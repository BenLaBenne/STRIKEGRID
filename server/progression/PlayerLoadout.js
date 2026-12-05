// STRIKEGRID - server/progression/PlayerLoadout.js
// Active loadout lookup (with sane fallbacks) for match creation.

import { query } from '../db/index.js';

export async function getActiveLoadout(userId) {
  const r = await query(
    'SELECT weapon1, weapon2, grenades FROM player_loadouts WHERE user_id = $1 AND active = true LIMIT 1',
    [userId]);
  if (r.rows.length) {
    const row = r.rows[0];
    let grenades = [];
    try { grenades = JSON.parse(row.grenades || '[]'); } catch { grenades = []; }
    return { weapon1: row.weapon1 || 'scar', weapon2: row.weapon2 || null, grenades };
  }
  return { weapon1: 'scar', weapon2: 'smg', grenades: ['smoke'] };
}

export async function getSkinProfile(userId) {
  const r = await query('SELECT active_skin_player, active_skin_weapon FROM player_profiles WHERE user_id = $1', [userId]);
  const row = r.rows[0];
  return { player: row ? row.active_skin_player : null, weapon: row ? row.active_skin_weapon : null };
}
