// STRIKEGRID - shared/constants/Game.js
// Core game constants. Values marked PROPOSAL come from the cahier des charges
// (section 26) and are to be validated by in-game testing; they are all
// overridable at runtime through the admin `settings` table.

export const GAME = {
  // Network / simulation -------------------------------------------------
  TICK_RATE: 30,             // server tick (Hz) - proposal 30Hz (spec 16.4)
  TICK_DT: 1 / 30,           // fixed simulation step (s)
  SNAPSHOT_RATE: 30,         // state broadcast rate (Hz)
  PROTOCOL_VERSION: 1,       // versioned WebSocket protocol (spec 16.4)
  RECONNECT_WINDOW_DEFAULT: 60,   // seconds a disconnected player can rejoin (admin setting)
  MAX_WS_MESSAGE_SIZE: 8 * 1024, // hard cap on any WS frame we accept

  // Match structure (spec 3) ----------------------------------------------
  ROUNDS_TO_WIN: 2,          // best of three
  MAX_ROUNDS: 3,
  ROUND_TIME: 180,           // seconds per round
  SUDDEN_DEATH_AFTER: 180,   // at expiry, sudden death until elimination
  COUNTDOWN_TIME: 3,         // pre-round countdown
  SIDE_RANDOM_PER_ROUND: true,

  // Health / armor (spec 6.7) ---------------------------------------------
  BASE_HEALTH: 100,          // proposal
  BASE_ARMOR: 75,            // proposal
  ARMOR_ABSORB_RATIO: 0.75,  // fraction of incoming damage absorbed by armor first (configurable)
  NO_REGEN: true,            // no automatic health regeneration
  FULL_ARMOR_EACH_ROUND: true,

  // Equipment ---------------------------------------------------------------
  MAX_PRIMARY_WEAPONS: 2,     // two primary weapons carried (spec 6.4)
  LOADOUT_SLOTS: 10,           // saved loadouts per player (spec 6.4)
  GRENADE_TYPES: ['smoke', 'flash', 'fire', 'explosive'],
  GRENADES_PER_TYPE: 1,       // possession limit (configurable)
  GRENADES_TOTAL: 2,

  // XP (spec 10) ------------------------------------------------------------
  XP_PER_LEVEL: 1000,         // account level curve
  XP_PARTICIPATION: 50,
  XP_VICTORY: 100,
  XP_ROUND_WIN: 25,
  XP_ELIMINATION: 30,
  XP_CAP_PER_MATCH: 500,      // anti-farming cap (spec 10.1)
  CREDITS_VICTORY: 25,
  CREDITS_PARTICIPATION: 10,
  CREDITS_ELIMINATION: 5,

  // Ranks (spec 10.2) -------------------------------------------------------
  PLACEMENT_MATCHES: 5,

  // Matchmaking (spec 4.1) --------------------------------------------------
  BOT_FALLBACK_AFTER_S: 10,   // classic mode only
  RATING_WINDOW_START: 100,
  RATING_WINDOW_MAX: 600,
  RATING_WINDOW_GROWTH: 40,   // window widens by this every second of search

  // Spectators (spec 8) -----------------------------------------------------
  SPECTATOR_DELAY_DEFAULT: 10, // seconds, enforced server side

  // Combat ------------------------------------------------------------------
  HEAD_MULTIPLIER_DEFAULT: 1.8,
  HITBOX_HEAD_RADIUS: 0.22,
  HITBOX_HEAD_Y: 1.62,        // relative to feet
  HITBOX_BODY_HALF_W: 0.32,
  HITBOX_BODY_HALF_H: 0.75,   // body box from feet to shoulders
};

export const PLAYER = {
  // Capsule-ish collider (metres)
  RADIUS: 0.35,
  HEIGHT: 1.7,
  HEIGHT_CROUCHED: 1.2,
  EYE_HEIGHT: 1.55,
  EYE_HEIGHT_CROUCHED: 1.05,
};

export const ACCOUNT_STATUS = ['active', 'suspended', 'banned'];
export const ROLES = ['player', 'moderator', 'admin', 'owner'];

export const RANK_TIERS = [
  { name: 'Bronze',     min: 0,    divisions: 3 },
  { name: 'Silver',     min: 1000, divisions: 3 },
  { name: 'Gold',        min: 1200, divisions: 3 },
  { name: 'Platinum',   min: 1400, divisions: 3 },
  { name: 'Diamond',    min: 1600, divisions: 3 },
  { name: 'Elite',      min: 1800, divisions: 3 },
  { name: 'Champion',   min: 2000, divisions: 1 }, // no divisions for Champion
];
export const RATING_START = 1000;
export const RATING_WIN_BASE = 25;
export const RATING_LOSS_BASE = 18;

export const RARITIES = [
  { key: 'common',   label: 'Common',       color: '#9aa5ad', order: 1 },
  { key: 'rare',     label: 'Rare',         color: '#4f9dd9', order: 2 },
  { key: 'super',    label: 'Super Rare',   color: '#8a5cf2', order: 3 },
  { key: 'epic',     label: 'Epic',         color: '#c04ad6', order: 4 },
  { key: 'mythic',   label: 'Mythic',       color: '#e6a519', order: 5 },
  { key: 'legendary',label: 'Legendary',     color: '#e33b3b', order: 6 },
];

export const MATCH_MODES = ['classic', 'ranked'];
export const MAP_STATUS = ['draft', 'test', 'published', 'disabled', 'archived'];
export const SEASON_STATUS = ['draft', 'scheduled', 'active', 'ended'];
export const SANCTION_TYPES = ['warning', 'mute', 'suspension', 'ban'];
