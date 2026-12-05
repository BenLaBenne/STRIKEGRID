# Changelog

## 0.1.1 — 2026-12-05 — production feedback hotfix

Bug reports from the live Render deployment (strikegrid.onrender.com), each
root-caused, fixed and re-verified in a real browser against a local boot:

### Fixed
- Hub SETTINGS tab crashed with `TypeError: can't access property "catch",
  render() is undefined` (MenuUI.js:41): `renderSettings` was synchronous so
  the section dispatcher called `.catch` on `undefined`. Now async, plus the
  dispatcher guards unknown sections and wraps renderers in `Promise.resolve`.
- Admin panel sections Cosmetics / Shop / Seasons (and latent News / Settings)
  failed with `Failed: $ is not defined`: those ES modules used `$` defined in
  admin main.js without their own copy (module scopes are isolated). Each
  module now declares its own `const $ = (id) => document.getElementById(id)`.
- Pointer lock (Game.js:85) was requested from non-user-gesture contexts
  (round:live WS event, setupMatch after awaits) so Firefox refused it with
  "document is not focused / not called from a user event handler", and the
  returned promise rejection was unhandled. New mouse-lock layer: promise
  rejection + `pointerlockerror` swallowed, a visible "CLICK TO CAPTURE
  MOUSE" overlay whose click IS a user gesture (always accepted), notice
  auto-hidden on lock, and lock loss mid-round opens the pause menu instead
  of leaving the player without mouse look.
- Hub nav was dead while the first WebSocket handshake was pending
  (bindHubEvents ran only after `await net.connect()`): nav/queue handlers
  now bind immediately; WS connect is fire-and-forget. Re-login no longer
  stacks duplicate WS listeners.
- Queue silently stalled after a dropped WS (server removes the queue entry on
  socket close; client never re-joined): on reconnect, if the queue screen is
  still active the client transparently re-sends the remembered queue mode
  (Render free tier recycles connections regularly).
- WsGateway crashed with `Cannot read properties of null (reading 'blocked')`
  on invalid/expired tokens (line 53 null-deref) leaving the socket in limbo:
  clean `4403 / account invalid` close instead.

### Verified (real browser + protocol probes, not just syntax)
- SETTINGS tab renders the full settings panel, zero console errors
- Admin Cosmetics/Shop/Seasons/News/Settings all render and function
- Bot match flow: queue -> 10 s bot fallback -> game screen; auto-lock
  refused -> overlay -> click -> `pointerLockElement=game-canvas`; lock loss
  -> pause menu; RESUME re-locks
- Invalid-token WS closes 4403 without gateway errors; 26-test suite green
  (security tests re-run after gateway change: 8/8)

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
