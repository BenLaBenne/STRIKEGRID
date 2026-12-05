# STRIKEGRID — Specification mapping (cahier des charges -> implementation)

Cahier reference: `STRIKEGRID_Cahier_des_charges_complet_BETA.txt`.
Legend: ✓ implemented & executed · △ implemented, tuning pending (values are proposals per section 26)

| Cahier § | Requirement | Implementation | Status |
| --- | --- | --- | --- |
| 1 | 1v1 FPS, PC+mobile, landscape | client/ + responsive + touch UI | ✓ |
| 2.1 | PC controls incl. ZQSD/WASD, configurable | `PlayerController` key table (`localStorage`) | ✓ |
| 2.2 | Mobile joystick/look/buttons/safe areas | `mobile/TouchControls.js` + `mobile.css` (env safe areas, portrait warning) | ✓ |
| 2.2 | Aim assist limited | not implemented (fair-play default; documented) | △ |
| 3.1 | BO3, 180 s, sudden death, no respawn, random sides, server result | `server/game/Match.js` | ✓ |
| 3.2 | Round flow (reserve version, ready check, countdown) | Match phases + `loadFullMapVersion` pinning | ✓ |
| 3.3 | End of match: stats/XP/rating/lobby | `ProgressionService` + summary screen | ✓ |
| 3.4 | Reconnection window, forfeit | settings `reconnect_window_s`, Match forfeit logic, WS auto-rejoin | ✓ |
| 3.5 | Server-side combat authority | whole `simulation/Simulation.js` | ✓ |
| 4.1 | Matchmaking w/ mode/level/region/latency + 10 s bot fallback | `Matchmaker.js` (rating window growth, region pref, crossplay) | ✓ |
| 4.1 | No bots in ranked | mode check in fallback loop | ✓ |
| 4.3 | Party simultaneous search + avoidance | partyId in queue entries | ✓ |
| 4.4 | Cross-play preference | users.crossplay honoured in pairing | ✓ |
| 5.1 | Local arms/weapon view + full 3D enemies | `WeaponView` + `PlayerModel` | ✓ |
| 5.2 | Animations (walk/idle/etc.) | procedural walk anim; full set pending GLTF | △ |
| 5.3 | Physics/collisions server-validated | Rapier KCC server-side, inputs only | ✓ |
| 6.1 | 4 weapons, admin parameters | `weapons` table + admin editor + hot reload | ✓ |
| 6.2 | Hybrid hitscan/projectile | `fireType` per weapon (sniper = projectile) | ✓ |
| 6.3 | Reload manual/auto, server-managed | Simulation reload timers, auto on empty | ✓ |
| 6.4 | 2 primaries, pickups, 10 loadouts | slots, map pickups w/ respawn, loadouts API | ✓ |
| 6.5 | 6 rarities, no P2W | items.rarity, cosmetics only | ✓ |
| 6.6 | 4 grenades, configurable + server validated | `grenades.js` config + Simulation zones | ✓ |
| 6.7 | 100 HP / 75 armor, absorb rule, no regen, full armor each round | Simulation + settings | ✓ |
| 6.8 | Skins cosmetic-only, hitbox parity | single hitbox set for all skins | ✓ |
| 7.1-7.5 | Admin maps: editor functions, validation, versions | `admin/js/map-editor` + `MapService` (immutable published versions) | ✓ |
| 7.6 | Map data fields | `shared/schemas/map-schema.js` + DB tables | ✓ |
| 8 | Spectators: delay server-side, follow, free cam, filtered | `SpectatorManager` (delayed queue, filtered payloads) | ✓ |
| 9 | Bots: no wallhack, configurable, same rules | `BotController` (LOS via server rays, smoke blocks vision) | ✓ |
| 10.1 | Account level/XP, caps | `ProgressionService.awardPlayer` | ✓ |
| 10.2 | Ranks Bronze→Champion + divisions, placement | `tierOf` + `player_ranks` | ✓ |
| 10.3 | Stats from server events | match_players/rounds/match_events tables | ✓ |
| 11.1-11.4 | Credits, shop rotation, no dupes, atomic, inventory | shop routes (UNIQUE + tx + compensations) | ✓ |
| 12.1 | Battle pass 50 levels, one-time rewards | seasons/season_rewards/reward_grants | ✓ |
| 12.2 | Missions daily/weekly/seasonal | quests/player_quests + progress on match end | ✓ |
| 13 | Friends, parties, clans, chat text, limits, blocks | social routes + chat service + registry presence | ✓ |
| 14.1-14.4 | Anti-cheat signals, proportional measures, human ban validation, journal | `AntiCheat` + admin sanctions (ban=owner) + logs | ✓ |
| 15.1-15.5 | Roles/permissions, panel sections, configurable settings, news/gifts | admin routes + panel + settings hot-reload | ✓ |
| 16.1-16.5 | Tech stack incl. Rapier, monolith modulaire, authority, versioned WS 30 Hz | as built | ✓ |
| 17 | Reference structure | followed (client/server/admin/shared/database/tests/docs) | ✓ |
| 18 | Data model tables | all 43 tables + additions (settings, anti_cheat_events, news, reward_grants) | ✓ |
| 19.1-19.2 | HTTP routes + WS messages | implemented (envelope v/seq/t/d validation) | ✓ |
| 20 | Security: bcrypt, sessions, rate limits, param SQL, validation, CORS, secrets | implemented & security-tested | ✓ |
| 21 | Hosting: Render + Alwaysdata free, warnings | README deployment + docs | ✓ |
| 22 | Performance: low-poly, quality presets | procedural assets + quality selector | ✓ |
| 23 | Acceptance tests | 26 automated tests incl. security & multiplayer scenarios | ✓ |
| 25 | Milestone 0.1 scope | exceeded (full vertical slice) | ✓ |
| 26 | Tuning values in configs | settings table + weapons table (proposals marked) | ✓ |
| 27 | Non-negotiables 1-13 | enforced (see README list) | ✓ |

Contradictions / provisional resolutions: see `OPEN_QUESTIONS.md`.
