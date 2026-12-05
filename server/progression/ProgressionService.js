// STRIKEGRID - server/progression/ProgressionService.js
// End-of-match awards (spec 10/12): XP, credits, competitive rating/rank,
// quest progress, battle pass progression, clan stats. Everything is
// calculated SERVER side only (spec 16.3); bot matches never touch rating.

import { query, tx } from '../db/index.js';
import { GAME, RATING_START, RATING_WIN_BASE, RATING_LOSS_BASE, RANK_TIERS } from '../../shared/constants/Game.js';
import { getSkinProfile } from './PlayerLoadout.js';

export async function applyMatchResult(match, summary) {
  for (const p of match.players) {
    if (p.isBot) continue;
    const st = summary.stats.find((s) => s.slot === p.slot);
    const won = summary.winner === p.slot;
    await awardPlayer(p, { won, kills: st ? st.kills : 0, mode: match.mode, botMatch: match.isBotMatch(), matchId: match.dbMatchId });
  }
}

async function awardPlayer(p, { won, kills, mode, botMatch, matchId }) {
  const xp = Math.min(GAME.XP_CAP_PER_MATCH,
    GAME.XP_PARTICIPATION + (won ? GAME.XP_VICTORY : 0) + kills * GAME.XP_ELIMINATION);
  const credits = GAME.CREDITS_PARTICIPATION + (won ? GAME.CREDITS_VICTORY : 0) + kills * GAME.CREDITS_ELIMINATION;
  const eliminations = kills;
  const result = won ? 'victory' : 'defeat';
  const isRankedHuman = mode === 'ranked' && !botMatch;

  const out = await tx(async (t) => {
    const prof = await t.query(
      `SELECT xp, level, credits, victories, defeats, eliminations, matches_played,
              placement_played, competitive_rating FROM player_profiles WHERE user_id = $1`, [p.userId]);
    const row = prof.rows[0];
    if (!row) throw new Error('profile missing');
    const newXp = row.xp + xp;
    const newLevel = 1 + Math.floor(newXp / GAME.XP_PER_LEVEL);
    const newCredits = row.credits + credits;
    const newRating = isRankedHuman
      ? Math.max(500, row.competitive_rating + (won ? RATING_WIN_BASE : -RATING_LOSS_BASE) * (row.placement_played < GAME.PLACEMENT_MATCHES ? 1.5 : 1))
      : row.competitive_rating;
    await t.query(
      `UPDATE player_profiles SET
         xp = $2, level = $3, credits = $4,
         victories = victories + $5, defeats = defeats + $6,
         eliminations = eliminations + $7, matches_played = matches_played + 1,
         placement_played = placement_played + $8,
         competitive_rating = $9, updated_at = CURRENT_TIMESTAMP
       WHERE user_id = $1`,
      [p.userId, newXp, newLevel, newCredits, won ? 1 : 0, won ? 0 : 1, eliminations,
        isRankedHuman ? 1 : 0, Math.round(newRating)]
    );
    return { xp, credits, ratingDelta: isRankedHuman ? Math.round(newRating) - row.competitive_rating : null, newLevel, newCredits };
  });

  // match_players row: result + gained rewards (also serves as the reward journal)
  await query(
    `UPDATE match_players SET result = $3, xp_gained = $4, credits_gained = $5, stats = $6
     WHERE match_id = $1 AND user_id = $2`,
    [matchId, p.userId, result, out.xp, out.credits, JSON.stringify({ kills: eliminations, won })]
  ).catch(() => {});
  await query('UPDATE matches SET status = \'finished\', finished_at = CURRENT_TIMESTAMP WHERE id = $1',
    [matchId]).catch(() => {});

  if (isRankedHuman) await updateSeasonRank(p.userId);
  await updateQuestProgress(p.userId, { matchesPlayed: 1, won, eliminations });
  await updateBattlePass(p.userId, out.xp);
  await updateClanStats(p.userId, won);
  return out;
}

export function tierOf(rating) {
  let tier = RANK_TIERS[0];
  for (const t of RANK_TIERS) if (rating >= t.min) tier = t;
  const divisions = Math.max(1, tier.divisions);
  const span = 200;   // rating per division band (propositional, spec 10.2)
  const division = Math.min(divisions, 1 + Math.floor((rating - tier.min) / span));
  return { tier: tier.name, division };
}

async function updateSeasonRank(userId) {
  const season = await query(`SELECT id FROM seasons WHERE status = 'active' LIMIT 1`);
  if (!season.rows.length) return;
  const seasonId = season.rows[0].id;
  const prof = await query('SELECT competitive_rating FROM player_profiles WHERE user_id = $1', [userId]);
  const rating = parseInt(prof.rows[0].competitive_rating, 10);
  const { tier, division } = tierOf(rating);
  const existing = await query('SELECT id, best_tier FROM player_ranks WHERE user_id = $1 AND season_id = $2', [userId, seasonId]);
  if (!existing.rows.length) {
    await query('INSERT INTO player_ranks (user_id, season_id, tier, division, rating_points, best_tier, best_division) VALUES ($1,$2,$3,$4,$5,$3,$4)',
      [userId, seasonId, tier, division, rating]).catch(() => {});
  } else {
    const order = RANK_TIERS.map((t) => t.name);
    const best = existing.rows[0].best_tier;
    const isBest = !best || order.indexOf(tier) > order.indexOf(best);
    await query('UPDATE player_ranks SET tier = $3, division = $4, rating_points = $5, best_tier = $6, best_division = $7 WHERE user_id = $1 AND season_id = $2',
      [userId, seasonId, tier, division, rating, isBest ? tier : best, isBest ? division : existing.rows[0].best_division]).catch(() => {});
  }
}

function periodKeys() {
  const now = new Date();
  const dayKey = 'd' + now.toISOString().slice(0, 10);
  const weekKey = 'w' + now.toISOString().slice(0, 8) + '-' + Math.ceil(now.getUTCDate() / 7);
  const seasonKey = 's' + now.getUTCFullYear();
  return { dayKey, weekKey, seasonKey };
}

async function updateQuestProgress(userId, { matchesPlayed, won, eliminations }) {
  const { dayKey, weekKey, seasonKey } = periodKeys();
  const keys = { daily: dayKey, weekly: weekKey, seasonal: seasonKey };
  const quests = await query('SELECT id, type, condition_type, condition_value FROM quests WHERE active = true');
  for (const q of quests.rows) {
    const field = { matches_played: matchesPlayed, victories: won ? 1 : 0, eliminations }[q.condition_type];
    if (field === undefined) continue;
    const periodKey = keys[q.type];
    if (!periodKey) continue;
    await query(
      `INSERT INTO player_quests (user_id, quest_id, period_key, progress)
       VALUES ($1,$2,$3,$4)`,
      [userId, q.id, periodKey, field]
    ).catch(async (e) => {
      if (!/duplicate|unique/i.test(String(e))) throw e;
      await query(
        `UPDATE player_quests SET progress = progress + $4,
          completed = (progress + $4 >= $5)
         WHERE user_id = $1 AND quest_id = $2 AND period_key = $3`,
        [userId, q.id, periodKey, field, q.condition_value]);
    });
  }
}

async function updateBattlePass(userId, xpGained) {
  const season = await query(`SELECT id, levels, xp_per_level FROM seasons WHERE status = 'active' LIMIT 1`);
  if (!season.rows.length) return;
  const s = season.rows[0];
  const created = await query(
    'INSERT INTO player_seasons (user_id, season_id, level, xp) VALUES ($1,$2,0,$3)',
    [userId, s.id, xpGained]).catch(() => null);
  if (!created) {
    // read-compute-write (portable arithmetic; atomic under the pg-mem tx mutex)
    const cur = await query('SELECT level, xp FROM player_seasons WHERE user_id = $1 AND season_id = $2', [userId, s.id]);
    if (cur.rows.length) {
      const newXp = cur.rows[0].xp + xpGained;
      const newLevel = Math.min(s.levels, Math.floor(newXp / s.xp_per_level));
      await query('UPDATE player_seasons SET xp = $3, level = $4 WHERE user_id = $1 AND season_id = $2',
        [userId, s.id, newXp, newLevel]);
    }
  }
}

async function updateClanStats(userId, won) {
  const cm = await query('SELECT clan_id FROM clan_members WHERE user_id = $1', [userId]);
  if (!cm.rows.length) return;
  const clanId = cm.rows[0].clan_id;
  await query(
    `UPDATE clans SET victories = victories + $2, defeats = defeats + $3,
       rating = MAX(0, rating + CASE WHEN $2 = 1 THEN 5 ELSE -3 END)
     WHERE id = $1`,
    [clanId, won ? 1 : 0, won ? 0 : 1]);
}

export { getSkinProfile };
