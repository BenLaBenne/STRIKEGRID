// STRIKEGRID - shared/configs/settings-defaults.js
// Admin-configurable runtime settings (spec 15.4). Stored in the `settings`
// table, cached by the server at boot and hot-reloadable through the admin API.

export const SETTINGS_DEFAULTS = {
  // Match / network
  reconnect_window_s: 60,          // spec 15.4: reconnection duration
  spectator_delay_s: 10,           // spec 15.4: spectator delay (server-side)
  tick_rate: 30,

  // Social
  clan_max_size: 30,               // spec 15.4: max clan size
  chat_min_interval_ms: 1000,       // anti-spam: min delay between messages
  chat_max_length: 300,
  chat_mute_default_minutes: 30,

  // Gameplay
  base_health: 100,
  base_armor: 75,
  armor_absorb_ratio: 0.75,
  round_time_s: 180,

  // Matchmaking
  bot_fallback_after_s: 10,        // spec 4.1: bot substitution delay (classic only)
  bot_reaction_ms: 450,            // bot reaction time (spec 9: configurable)
  bot_accuracy: 0.55,               // 0..1, aim model error
  bot_decision_ms: 250,
  bot_speed_factor: 0.9,

  // Economy
  starting_credits: 500,
  shop_rotation_hours: 24,

  // Security
  max_login_attempts_per_15min: 8,
  max_ws_messages_per_s: 40,
};

export const SETTINGS_TYPES = {
  reconnect_window_s: 'int',
  spectator_delay_s: 'int',
  tick_rate: 'int',
  clan_max_size: 'int',
  chat_min_interval_ms: 'int',
  chat_max_length: 'int',
  chat_mute_default_minutes: 'int',
  base_health: 'int',
  base_armor: 'int',
  armor_absorb_ratio: 'float',
  round_time_s: 'int',
  bot_fallback_after_s: 'int',
  bot_reaction_ms: 'int',
  bot_accuracy: 'float',
  bot_decision_ms: 'int',
  bot_speed_factor: 'float',
  starting_credits: 'int',
  shop_rotation_hours: 'int',
  max_login_attempts_per_15min: 'int',
  max_ws_messages_per_s: 'int',
};
