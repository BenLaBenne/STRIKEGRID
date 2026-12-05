# Changelog

## 0.1.0 — 2026-12-05 — "First Light" vertical slice

### Added
- Project structure per cahier section 17 (client/server/admin/shared/database/tests/docs)
- PostgreSQL schema: 43+ tables (accounts, sessions, profiles, settings, admin
  roles/permissions/logs, weapons+stats+unlocks, maps/versions/spawns/pickups,
  matches/players/rounds/events, seasons/rewards/player-seasons/ranks,
  quests/player-quests, items/skins/inventory/loadouts, shop/transactions,
  social tables, moderation tables, news, reward grants)
- Idempotent migration runner + rich seeds (weapons, cosmetics, shop rotation,
  2 published maps, season 1 battle pass, 8 missions, owner bootstrap)
- Auth: register/login/logout, bcrypt hashes, DB-stored session token hashes,
  HttpOnly cookies + Bearer, rate limits
- HTTP API: profile, inventory/equip, loadouts CRUD, shop + atomic purchases,
  leaderboard, season/battle-pass claim, quests claim, news, maps, players
  search, friends/party/clans/reports, matchmaking status, full admin surface
- Real-time: WebSocket gateway with versioned validated protocol, per-type rate
  limits, global flood control, auto-reconnect, match re-attach, spectator
  channel (server-side delay + payload filtering)
- Game engine: Rapier 3D server simulation (30 Hz): kinematic character
  controllers w/ autostep, hitscan + projectile weapons, 4 grenade types,
  armor absorption, weapon pickups w/ respawn, sudden death, BO3 rounds,
  random side swap, forfeit windows; bot AI with LOS vision + reaction time
- Matchmaking: rating window growth, region/crossplay preferences, party
  avoidance, 10 s classic bot fallback (never in ranked)
- Progression: XP/levels w/ caps, credits, competitive rating + tiers +
  placements, clan stats, quest progress, battle-pass XP, idempotent grants
- Client: Three.js FPS (prediction + reconciliation, viewmodel, remote player
  interpolation, procedural FX/SFX), full HUD, hub menus, mobile touch
  controls, spectator free-cam/follow
- Admin panel: dashboard, players/sanctions/gifts, clans, maps + full 3D map
  editor (placement/transform/multi-select/copy-paste/undo-redo/validation/
  versioning/publish), weapons balancing with hot-reload + audit, cosmetics,
  shop rotations, seasons, reports/moderation/anti-cheat/appeals, news,
  settings hot-reload, admins/permissions, audit logs
- Anti-cheat signal logging; audit logging of sensitive admin actions
- Tests: 26 automated (unit/integration/security/multiplayer) — all passing
- Docs: README, PROJECT_STATUS, TASKS, SPEC_MAPPING, OPEN_QUESTIONS, CHANGELOG

### Fixed (during development, notable)
- Floors had no colliders -> players fell through the world
- `rayCapsule` analytic hitbox math rewritten (interval-based exact test)
- Player capsules shadowing analytic hitboxes (player colliders excluded from
  wall rays; player hits resolved analytically)
- Line-of-sight treated the target's own capsule as an occluder (bots could
  never see)
- Seed spawn yaw formula pointed spawns at corner walls
- Login accepted ANY password (bcrypt promise truthiness) — caught by security tests
- Shop debit corrupted on pg-mem (column - param arithmetic) — JS-computed
- Correlated subqueries unsupported by pg-mem — rewritten as joins
- Effects were drained inside the first player's snapshot (starved others)
