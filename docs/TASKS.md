# STRIKEGRID — Tasks

Legend: [x] done & verified by execution · [~] implemented, needs in-game tuning · [ ] todo

## Étape 1 — Fondations
- [x] Repo structure per cahier section 17 (client/server/admin/shared/database/tests/docs)
- [x] Node.js + Express + environment config (.env.example)
- [x] PostgreSQL migrations (45 tables, idempotent, versioned) + pg-mem dev fallback
- [x] Seeds: settings, weapons, admin roles/permissions, items/skins, shop, maps, season, quests, owner
- [x] Register/login/logout + expiring sessions (bcrypt, token hash in DB)
- [x] API validation + rate limits (register/login/API/ws/chat)
- [x] Provisional lobby (full hub actually: play/loadouts/shop/career/social/settings/news)

## Étape 2 — Prototype FPS 3D
- [x] Three.js renderer (quality settings: low/medium/high)
- [x] First-person camera (pitch clamp, sensitivity, invert-Y)
- [x] Movement: walk/run/crouch/jump + Rapier character controllers (client+server)
- [x] Collisions: Rapier fixed colliders from map data, autostep, slopes
- [x] First low-poly maps (Grid Alpha 6x8, Grid Bravo 8x10 published)
- [x] SCAR + SMG/Shotgun/Sniper (hybrid hitscan + projectile)
- [x] Fire/reload (manual + auto on empty), server-validated cadence & ammo
- [x] Health 100 / armor 75 with absorption rule (configurable), no regen
- [x] HUD: health/armor/ammo, BO3 pips, timer, sudden death, killfeed, hitmarker
- [x] Training target equivalent: classic bot opponent
- [x] PC controls (configurable table) + landscape mobile touch controls

## Étape 3 — Multijoueur
- [x] WebSocket gateway, versioned protocol, message validation + rate limits
- [x] Server-authoritative simulation (30 Hz tick, fixed step, catch-up)
- [x] Two-player sync (snapshots @30 Hz, client interpolation, prediction + reconcile)
- [x] Server-side fire/damage/elimination detection (analytic hitboxes + Rapier rays)
- [x] Match loop: BO3, 180 s rounds, sudden death, random side swap
- [x] Reconnection: WS auto-rejoin, match re-attach, disconnect forfeit window
- [x] Classic bot (reaction time, accuracy, no wallhack; never in ranked)
- [x] Matchmaking: queue, rating window, party avoidance, crossplay pref, 10 s bot fallback

## Étape 4 — Cartes
- [x] Map data format (dimensions/objects/materials/spawns/pickups/modes)
- [x] Admin 3D editor: grid, walls/obstacles/floors/decor, spawn/pickup placement,
      materials, move (drag + numeric), rotate, scale, multi-select, copy/paste,
      undo/redo, 3D live preview, test mode, draft save, validation, publish, unpublish
- [x] Server-side validation on publish (spawns, obstacles, reachability flood-fill,
      floors, limits, mode compat)
- [x] Versioning: immutable published versions, new version per edit, history, author
- [x] Match pinning: matches load the exact published version

## Étape 5 — Progression
- [x] Account level + XP (capped per match, anti-farm)
- [x] Competitive rating + tiers (Bronze…Champion, divisions) + placement matches
- [x] Ranked ladder rows per season; bots never affect rating
- [x] Stats: victories/defeats/eliminations/matches + history rows
- [x] Missions: daily/weekly/seasonal with server-side progress + one-time claim
- [x] Battle Pass: free, 50 levels, season rewards, idempotent claim ledger
- [x] Loadouts: 10 per player, validation vs owned/unlocked weapons
- [x] Leaderboard API + client display

## Étape 6 — Économie
- [x] Credits (server-only mutation, starting amount setting)
- [x] Rotating shop with admin control + featured items
- [x] Purchases: atomic, duplicate protection, insufficient-funds rollback, history
- [x] Cosmetics inventory + equip (skins player/weapon; titles/emotes stored)
- [x] Rarity system (presentation only, no P2W)

## Étape 7 — Social
- [x] Friends: requests/accept/decline/remove, presence, block
- [x] Parties: create/invite/leave/kick (leader), simultaneous solo queue, avoidance
- [x] Clans: create/join/invite/leave/kick, roles, stats, rating, leaderboard
- [x] Text chat: global/clan/PM with rate limit, length cap, mute enforcement, blocks
- [x] Spectators: server-side delayed filtered stream, follow switching, free cam
- [ ] In-client party UI polish (server side complete)
- [ ] Spectator browse list UI polish

## Étape 8 — Administration & modération
- [x] Admin panel: dashboard (live stats), players (+sanctions/gifts), clans,
      maps + editor, weapons (hot-reload + audit), cosmetics, shop rotations,
      seasons, reports/sanctions/anti-cheat/appeals, news, settings (hot-reload),
      admins/permissions (owner), audit logs, live matches
- [x] Roles OWNER/ADMIN/MODERATOR with server-side permission checks per route
- [x] Sanctions: warning/mute/suspension (auto-clear on expiry), ban = OWNER only
- [x] Reports queue + resolution; moderation logs; gifts logged
- [x] Anti-cheat signal recording (protocol violations, flooding)

## Étape 9 — Stabilisation
- [x] Automated test suite: 26 tests (unit/integration/security/multiplayer) — all green
- [x] E2E browser session of a full bot match (screenshots captured)
- [x] Performance basics: low-poly procedural assets, quality presets, throttled
      broadcasts, capped WS payloads
- [x] Deployment docs for Render/Alwaysdata free tiers + warnings
- [x] Hotfix 0.1.1 from live Render feedback: hub SETTINGS crash (render()
      undefined), admin Cosmetics/Shop/Seasons/News/Settings `$ is not defined`,
      pointer-lock refusals (click-to-capture overlay + lock-loss pause),
      dead nav during WS handshake, silent queue stall on reconnect, WsGateway
      null-deref on invalid tokens — all fixed and browser-verified
- [x] Hotfix 0.1.2 from live Render feedback: Firefox still logged refused
      pointer-lock requests (browser logs every refusal even when the JS
      rejection is handled) — requests now gated on user gesture +
      visibility/focus so no refusal can ever occur; setupMatch shows the
      capture overlay directly; visibilitychange recapture prompt; verified
      full bot match with a completely empty browser console
- [x] Hotfix 0.1.3 from live Render feedback: pause screen never closed on
      RESUME (CSS display:flex overrode the hidden attribute — [hidden] now
      display:none !important), togglePause lock logic was inverted (resume
      now restores control + re-locks from the click gesture), sounds dead
      until reload (AudioContext created outside gestures stayed suspended —
      now gesture-bootstrapped) — all fixed and verified in a full browser
      match with a clean console
- [x] Hotfix 0.1.4 from live Render feedback: 40 s dead wait before round 1
      (client never sent the match:ready signal the server waits for — now
      sent once the arena is built), map invisible at round start (two slow
      HTTP map fetches replaced by mapData embedded in the match:started WS
      payload, HTTP kept as fallback), waiting_ready no longer rendered as
      giant countdown digits — verified with instrumented phase timeline:
      PLAY -> ROUND 1 at ~11 s -> FIGHT at ~14 s (was ~53-60 s)
- [ ] Load testing at scale (needs real hosting)
- [ ] Public beta deployment

## Next tasks (recommended order)
1. In-client party UI + reconnect UI polish
2. French localization layer for menus
3. Load tests + production Postgres dry-run (DATABASE_URL smoke test)
4. GLTF models & animations upgrade for player/weapon visuals
5. Sound asset pass (procedural SFX exist today)
