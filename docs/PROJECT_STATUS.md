# STRIKEGRID — Project status

**Date:** 2026-12-05
**Version:** 0.1.4 (vertical slice + production feedback hotfixes)
**Overall status:** playable end-to-end: auth -> hub -> matchmaking -> 1v1 match (bot
or human) -> best-of-three with sudden death -> progression/credits -> shop ->
admin panel with live map editor. 26 automated tests green. Live-deployment
bug reports (settings crash, admin `$` crash, pointer-lock refusals, pause
screen that never closes, sounds dead until reload, 40 s wait before round 1,
map invisible at round start) fixed and re-verified in a real browser —
see CHANGELOG 0.1.1 – 0.1.4.

## Verified working (executed, not just written)

- Server boots, migrates, seeds (PostgreSQL-ready SQL; pg-mem embedded engine for dev)
- Register/login/logout/sessions (bcrypt hashes, HttpOnly cookies + Bearer tokens)
- WebSocket protocol (versioned envelope, validation, rate limits, reconnect)
- Full classic match vs bot over the real protocol incl. server-side XP/credits award
- Full 1v1 human match (matchmaking pairing, BO3, elimination rounds)
- Bot AI: LOS vision (no wallhack, smoke blocks vision), reaction time, aim error
- Rapier 3D simulation: kinematic character controllers, hitscan + projectile weapons,
  4 grenade types, armor absorption, pickups with respawn
- Client 3D FPS in browser: rendering, prediction + reconciliation, HUD, mobile touch UI;
  working pause menu (hidden-attribute CSS enforced, resume restores control +
  pointer lock); gesture-bootstrapped WebAudio (no autoplay-policy silence);
  zero-noise pointer lock (requests gated on user gesture + visibility/focus, so
  the browser never logs a refusal; click-to-capture overlay + pause-on-lock-loss
  + visibilitychange recapture prompt)
- Admin panel in browser: dashboard, players + sanctions/gifts, maps + 3D editor
  (grid placement, undo/redo, copy/paste, validation, versioning, publish), weapons
  hot-reload, cosmetics, shop rotations, seasons, moderation, news, settings,
  admins/permissions, audit logs
- Shop purchases: atomic, already-owned rejection, insufficient-funds rejection
- Anti-cheat signal logging (protocol violations, flooding) visible in admin

## Known limitations / next steps

- Rapier WASM (~3.4 MB) + three.js (~1.3 MB) vendored locally — fine for dev; consider
  CDN/compression in production hosting
- Parties: server routes + queue integration exist; in-client party UI is minimal
- Spectator client view implemented (delayed stream + follow); list of spectatable
  matches UI is basic
- Client uses procedural low-poly models (no GLTF assets yet — roadmap)
- Reconnection: auto re-attach on WS reconnect implemented; dedicated reconnect UI pending
- Client-side prediction uses local Rapier with server reconciliation (documented approach)
- i18n: interface is English; French copy can be layered in the menus

## External blockers

None for development. Production 24/7 competitiveness depends on hosting resources
(free tiers sleep / have no guarantees — see cahier section 21.3).
