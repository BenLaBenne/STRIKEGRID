// STRIKEGRID - database/migrations/001_init.js
// Initial schema: every table listed in cahier des charges section 18 plus
// runtime tables (settings, anti_cheat_events, news, reward_grants).
// JSON payloads are stored as TEXT (cross-engine compatible: PostgreSQL + pg-mem dev).
// Migrations are versioned (schema_migrations tracks applied numbers).

export const statements = [
  // (schema_migrations is created by the migrate runner itself, before applying)

  // ---- Accounts -----------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'player',
    account_status TEXT NOT NULL DEFAULT 'active',
    platform TEXT NOT NULL DEFAULT 'pc',
    crossplay BOOLEAN NOT NULL DEFAULT true,
    region TEXT NOT NULL DEFAULT 'eu',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_login TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id),
    token_hash TEXT NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS player_profiles (
    user_id INT PRIMARY KEY REFERENCES users(id),
    level INT NOT NULL DEFAULT 1,
    xp INT NOT NULL DEFAULT 0,
    credits INT NOT NULL DEFAULT 500,
    competitive_rating INT NOT NULL DEFAULT 1000,
    placement_played INT NOT NULL DEFAULT 0,
    victories INT NOT NULL DEFAULT 0,
    defeats INT NOT NULL DEFAULT 0,
    eliminations INT NOT NULL DEFAULT 0,
    matches_played INT NOT NULL DEFAULT 0,
    active_skin_player TEXT,
    active_skin_weapon TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,

  // ---- Settings (admin configurable, spec 15.4) -----------------------------
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`,

  // ---- Administration -------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS admin_roles (id SERIAL PRIMARY KEY, name TEXT UNIQUE NOT NULL, description TEXT)`,
  `CREATE TABLE IF NOT EXISTS admin_permissions (id SERIAL PRIMARY KEY, role TEXT NOT NULL, permission TEXT NOT NULL, UNIQUE(role, permission))`,
  `CREATE TABLE IF NOT EXISTS admin_logs (id SERIAL PRIMARY KEY, actor_id INT REFERENCES users(id), action TEXT NOT NULL, target TEXT, details TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`,

  // ---- Weapons (runtime balancing, seeded from shared configs) ---------------
  `CREATE TABLE IF NOT EXISTS weapons (
    code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    fire_mode TEXT NOT NULL,
    fire_type TEXT NOT NULL,
    params TEXT NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT true,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS weapon_stats (
    id SERIAL PRIMARY KEY, weapon_code TEXT REFERENCES weapons(code), stat TEXT,
    old_value TEXT, new_value TEXT, changed_by INT REFERENCES users(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS weapon_unlocks (
    id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id), weapon_code TEXT REFERENCES weapons(code),
    unlocked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, UNIQUE(user_id, weapon_code)
  )`,

  // ---- Maps (spec 7) ----------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS maps (
    id SERIAL PRIMARY KEY, name TEXT UNIQUE NOT NULL, description TEXT,
    thumbnail TEXT, created_by INT REFERENCES users(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS map_versions (
    id SERIAL PRIMARY KEY, map_id INT NOT NULL REFERENCES maps(id), version INT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',
    dimensions TEXT, geometry TEXT, materials TEXT, compatible_modes TEXT, validation TEXT,
    published_by INT REFERENCES users(id), published_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(map_id, version)
  )`,
  `CREATE TABLE IF NOT EXISTS map_spawns (
    id SERIAL PRIMARY KEY, map_version_id INT REFERENCES map_versions(id),
    x DOUBLE PRECISION NOT NULL, y DOUBLE PRECISION NOT NULL, z DOUBLE PRECISION NOT NULL,
    yaw DOUBLE PRECISION NOT NULL DEFAULT 0, side INT NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS map_pickups (
    id SERIAL PRIMARY KEY, map_version_id INT REFERENCES map_versions(id),
    x DOUBLE PRECISION NOT NULL, y DOUBLE PRECISION NOT NULL, z DOUBLE PRECISION NOT NULL,
    weapon_code TEXT REFERENCES weapons(code)
  )`,

  // ---- Matches ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS matches (
    id SERIAL PRIMARY KEY, mode TEXT NOT NULL, map_version_id INT REFERENCES map_versions(id),
    status TEXT NOT NULL DEFAULT 'in_progress', winner_id INT, is_bot_match BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, finished_at TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS match_players (
    id SERIAL PRIMARY KEY, match_id INT REFERENCES matches(id), user_id INT,
    slot INT NOT NULL, is_bot BOOLEAN NOT NULL DEFAULT false, result TEXT,
    xp_gained INT DEFAULT 0, credits_gained INT DEFAULT 0, stats TEXT,
    UNIQUE(match_id, slot)
  )`,
  `CREATE TABLE IF NOT EXISTS rounds (
    id SERIAL PRIMARY KEY, match_id INT REFERENCES matches(id), number INT,
    winner_id INT, end_reason TEXT, duration_s DOUBLE PRECISION, sudden_death BOOLEAN DEFAULT false,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS match_events (
    id SERIAL PRIMARY KEY, round_id INT REFERENCES rounds(id), tick INT, type TEXT, data TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,

  // ---- Progression / seasons / battle pass / missions ----------------------------
  `CREATE TABLE IF NOT EXISTS seasons (
    id SERIAL PRIMARY KEY, number INT, name TEXT, status TEXT NOT NULL DEFAULT 'draft',
    starts_at TIMESTAMP, ends_at TIMESTAMP, levels INT NOT NULL DEFAULT 50,
    xp_per_level INT NOT NULL DEFAULT 1000, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS season_rewards (
    id SERIAL PRIMARY KEY, season_id INT REFERENCES seasons(id), level INT NOT NULL,
    type TEXT NOT NULL, item_code TEXT, credits INT DEFAULT 0, xp INT DEFAULT 0,
    UNIQUE(season_id, level)
  )`,
  `CREATE TABLE IF NOT EXISTS player_seasons (
    id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id), season_id INT REFERENCES seasons(id),
    level INT NOT NULL DEFAULT 0, xp INT NOT NULL DEFAULT 0, claimed TEXT DEFAULT '[]',
    UNIQUE(user_id, season_id)
  )`,
  `CREATE TABLE IF NOT EXISTS player_ranks (
    id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id), season_id INT REFERENCES seasons(id),
    tier TEXT, division INT, rating_points INT NOT NULL DEFAULT 1000,
    best_tier TEXT, best_division INT, UNIQUE(user_id, season_id)
  )`,
  `CREATE TABLE IF NOT EXISTS quests (
    id SERIAL PRIMARY KEY, code TEXT UNIQUE NOT NULL, type TEXT NOT NULL,
    title TEXT NOT NULL, description TEXT, condition_type TEXT NOT NULL, condition_value INT NOT NULL,
    reward_credits INT DEFAULT 0, reward_xp INT DEFAULT 0, reward_item TEXT,
    active BOOLEAN NOT NULL DEFAULT true
  )`,
  `CREATE TABLE IF NOT EXISTS player_quests (
    id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id), quest_id INT REFERENCES quests(id),
    period_key TEXT NOT NULL, progress INT NOT NULL DEFAULT 0,
    completed BOOLEAN NOT NULL DEFAULT false, claimed BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, quest_id, period_key)
  )`,

  // ---- Items / inventory / loadouts ----------------------------------------------
  `CREATE TABLE IF NOT EXISTS items (
    code TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, rarity TEXT NOT NULL,
    price INT NOT NULL DEFAULT 0, data TEXT, enabled BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS skins (item_code TEXT PRIMARY KEY REFERENCES items(code), target TEXT NOT NULL, params TEXT)`,
  `CREATE TABLE IF NOT EXISTS player_inventory (
    id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id), item_code TEXT REFERENCES items(code),
    origin TEXT, acquired_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, item_code)
  )`,
  `CREATE TABLE IF NOT EXISTS player_loadouts (
    id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id), name TEXT NOT NULL,
    weapon1 TEXT, weapon2 TEXT, grenades TEXT DEFAULT '[]',
    active BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, name)
  )`,

  // ---- Shop ------------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS shop_rotations (
    id SERIAL PRIMARY KEY, starts_at TIMESTAMP, ends_at TIMESTAMP,
    active BOOLEAN NOT NULL DEFAULT false, created_by INT REFERENCES users(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS shop_items (
    id SERIAL PRIMARY KEY, rotation_id INT REFERENCES shop_rotations(id), item_code TEXT REFERENCES items(code),
    price INT NOT NULL, featured BOOLEAN NOT NULL DEFAULT false,
    UNIQUE(rotation_id, item_code)
  )`,
  `CREATE TABLE IF NOT EXISTS transactions (
    id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id), item_code TEXT, rotation_id INT,
    price INT NOT NULL, type TEXT NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,

  // ---- Social ------------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS friends (
    user_id INT REFERENCES users(id), friend_id INT REFERENCES users(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id, friend_id)
  )`,
  `CREATE TABLE IF NOT EXISTS friend_requests (
    id SERIAL PRIMARY KEY, from_user INT REFERENCES users(id), to_user INT REFERENCES users(id),
    status TEXT NOT NULL DEFAULT 'pending', created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(from_user, to_user)
  )`,
  `CREATE TABLE IF NOT EXISTS blocks (
    user_id INT REFERENCES users(id), blocked_id INT REFERENCES users(id),
    PRIMARY KEY(user_id, blocked_id)
  )`,
  `CREATE TABLE IF NOT EXISTS clans (
    id SERIAL PRIMARY KEY, name TEXT UNIQUE NOT NULL, tag TEXT UNIQUE NOT NULL,
    emblem TEXT, description TEXT, leader_id INT REFERENCES users(id),
    rating INT NOT NULL DEFAULT 1000, victories INT NOT NULL DEFAULT 0, defeats INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS clan_members (
    clan_id INT REFERENCES clans(id), user_id INT REFERENCES users(id),
    role TEXT NOT NULL DEFAULT 'member', joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(clan_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS clan_invites (
    id SERIAL PRIMARY KEY, clan_id INT REFERENCES clans(id), user_id INT REFERENCES users(id),
    invited_by INT REFERENCES users(id), status TEXT NOT NULL DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS clan_ranks (
    season_id INT NOT NULL, clan_id INT REFERENCES clans(id), points INT NOT NULL DEFAULT 0,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(season_id, clan_id)
  )`,
  `CREATE TABLE IF NOT EXISTS parties (
    id SERIAL PRIMARY KEY, leader_id INT REFERENCES users(id), created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS party_members (
    party_id INT REFERENCES parties(id), user_id INT REFERENCES users(id),
    joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(party_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS messages (
    id SERIAL PRIMARY KEY, channel TEXT NOT NULL, sender_id INT REFERENCES users(id),
    recipient_id INT, clan_id INT, content TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,

  // ---- Moderation -----------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS reports (
    id SERIAL PRIMARY KEY, reporter_id INT REFERENCES users(id), reported_id INT REFERENCES users(id),
    reason TEXT NOT NULL, details TEXT, status TEXT NOT NULL DEFAULT 'open',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, handled_by INT REFERENCES users(id), resolution TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS sanctions (
    id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id), type TEXT NOT NULL, reason TEXT NOT NULL,
    evidence TEXT, duration_minutes INT, expires_at TIMESTAMP, status TEXT NOT NULL DEFAULT 'active',
    created_by INT REFERENCES users(id), created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    appeal_status TEXT NOT NULL DEFAULT 'none'
  )`,
  `CREATE TABLE IF NOT EXISTS moderation_logs (
    id SERIAL PRIMARY KEY, moderator_id INT REFERENCES users(id), action TEXT NOT NULL,
    target_user INT, details TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS anti_cheat_events (
    id SERIAL PRIMARY KEY, user_id INT, type TEXT NOT NULL, details TEXT,
    severity TEXT NOT NULL DEFAULT 'info', created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,

  // ---- News / gifts / idempotent rewards --------------------------------------------------
  `CREATE TABLE IF NOT EXISTS news (
    id SERIAL PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL,
    author_id INT REFERENCES users(id), published BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS reward_grants (
    id SERIAL PRIMARY KEY, user_id INT NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL,
    granted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, UNIQUE(user_id, kind, ref)
  )`,
];

export const version = 1;
