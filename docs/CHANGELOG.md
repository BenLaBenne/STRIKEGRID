# Changelog

## 0.1.4 — 2026-12-05 — round-start latency / map visibility hotfix

Live report: "long time before the first round and when the round is started
I can't see the map (it's lagging)". Root causes found by reading the ready
protocol and the map-loading path, fix verified in a real browser with
phase-transition timing:

### Fixed
- **40 s dead wait before round 1 (ready protocol never completed):** the
  server holds every match in `waiting_ready` until all players send the
  `match:ready` WS signal (bots auto-ready) — but the browser client never
  sent it, so each match idled the full 40 s timeout before the countdown.
  The client now signals `match:ready` right after the arena is fully built
  (scene + Rapier prediction), so round 1 starts the moment the client can
  actually see the map. Re-sends on reconnect are harmless; the 40 s timeout
  stays as a safety net for crashed/legacy clients.
- **Map invisible at round start (two slow HTTP round trips):** the client
  fetched the map over `GET /api/maps` + `GET /api/map-versions/{id}` after
  `match:started` — on cold free-tier hosting those seconds left the player
  staring at an empty arena (and the mesh build then landed right around
  round live, i.e. "lagging"). The server now embeds the full `mapData` in
  the `match:started` WS payload; the client builds from it directly (HTTP
  fallback kept for robustness).
- **Misleading pre-round countdown:** the HUD rendered the whole 40 s
  `waiting_ready` timeout as giant countdown digits, reading as "a long time
  before the first round". Only the real 3 s pre-round countdown is shown
  now; other phases clear the display.

### Verified (real Chromium via agent-browser, local boot)
- Phase timeline instrumented via HUD MutationObserver: click PLAY →
  bot-fallback match at 10 s (by design, spec 4.1) → client builds arena +
  signals ready in <1 s → ROUND 1 banner at ~11 s → FIGHT at ~14 s
  (was ~53-60 s: 40 s ready timeout + slow HTTP map fetches).
- Arena renders during the countdown phase (screenshot pixel analysis:
  85 distinct colors, luminance variance — not a blank screen) and during
  live play (59% non-dark pixels).
- Browser console and server log clean (no protocol violations from the
  new `match:ready` signal); 26/26 automated tests green.

## 0.1.3 — 2026-12-05 — pause screen / audio hotfix

Live report: "The pause screen does not disappear when I click Resume; I have
to reload the page to be able to listen to the sounds." Two root causes,
both verified in a real browser before and after the fix:

### Fixed
- **Pause screen could never disappear (CSS):** `#pause-menu` and
  `#lock-notice` are styled `display: flex`, and an author rule overrides the
  browser's built-in `[hidden] { display: none }` — so once shown, setting
  `element.hidden = true` changed nothing visually (confirmed live:
  `getComputedStyle(...).display === 'flex'` with `hidden === true`). Added
  `[hidden] { display: none !important; }` to the stylesheet; the attribute
  now always wins. This also protected every other hidden-attributed element
  (touch UI, spectator bar, capture overlay).
- **togglePause() lock logic was inverted:** opening the pause menu
  *requested* the pointer lock (a locked canvas swallows clicks, so the menu
  became unclickable) while RESUME *exited* the lock and never restored
  `controller.active` — the game stayed frozen after resuming. Now: pausing
  freezes the player and releases the mouse; resuming restores control when
  the round is live and re-locks the pointer from the RESUME click itself
  (a user gesture, so the request always engages).
- **Sounds died until page reload (autoplay policy):** the AudioContext was
  created lazily on the first sound, which fires from a WebSocket event
  (round start) — outside any user gesture — so Firefox created it
  suspended and it stayed silent for the whole session. Added
  `audio.attachUnlock()`: capture-phase pointerdown/keydown listeners
  create/resume the context inside real gestures (auto-detaching once
  running), bootstrapped at app start.
- Belt-and-braces: the capture overlay refuses to show while the pause menu
  is open (the menu owns the screen; RESUME re-locks); a round going live
  while paused keeps the player frozen until RESUME; lock-loss pause also
  hides any capture overlay.

### Verified (real Chromium via agent-browser, full match vs bot)
- `hidden` attribute now yields `computed display: none` for both overlays
  (was `flex` before the fix — reproduced the deployed bug exactly).
- Rapid in-match sequence: click capture overlay → locked; ESC → pause menu
  visible + pointer released; real click on RESUME → **menu disappears**
  (`display: none`), **pointer re-locked**, capture overlay hidden,
  **AudioContext `running`** — and a second ESC→RESUME cycle behaves the
  same; timer keeps ticking, console completely empty.
- 26/26 automated tests green after the changes.

## 0.1.2 — 2026-12-05 — zero-noise pointer lock

Follow-up to the 0.1.1 hotfix: the deployed site still showed Firefox console
messages `La demande de verrouillage du pointeur a été refusée…` (at
Game.js:95 and page level). Root cause: 0.1.1 still *attempted* the automatic
`requestPointerLock()` from WS-driven contexts (`round:live`) and post-await
code (`setupMatch`) and merely swallowed the JS rejection — but the browser
itself logs every refused request to the console, even when the promise
rejection is handled.

### Fixed
- `Game.requestPointerLock()` never sends a request the browser would refuse:
  new `lockPreconditionsOk()` gate (document visible + focused + a user
  interaction within the last second, tracked via capture-phase
  pointerdown/keydown timestamps). Outside the gate the clickable "CLICK TO
  CAPTURE MOUSE" overlay is shown instead — no request, no console log.
- `setupMatch` (WS-driven, post-await) now shows the capture overlay directly
  instead of attempting an auto-lock that would be refused.
- `round:live` auto-lock goes through the same gate: during a live gesture it
  locks instantly; otherwise the overlay appears.
- New `visibilitychange` handler: returning to a visible tab mid-match with
  the pointer free (e.g. round went live while the tab was hidden — the
  "le document n'est pas visible" report) offers the capture overlay.
- Canvas click while the pointer is free also captures (belt-and-braces
  gesture path).
- Early return when the pointer is already captured (no redundant requests).
- All lock-event listeners (pointerlockchange/error/visibilitychange, gesture
  trackers) are pushed into the unbind registry.

### Verified (real Chromium via agent-browser against a local boot)
- Full bot-match lifecycle (queue → 10 s fallback → countdown → live rounds →
  summary screen) with a **completely empty console**: no refused-lock
  messages, no page errors.
- Trusted (real input event) click on the capture overlay →
  `document.pointerLockElement === game-canvas`; notice auto-hides.
- Synthetic clicks (no user activation) are correctly declined by the gate
  with no request and no console output.
- 26/26 automated tests still green after the change.
- Note: the Firefox devtools `Erreur dans les liens source : URL
  constructor: is not a valid URL` on `wasm:…WebAssembly.instantiate` is a
  devtools source-map quirk when inspecting the Rapier WASM module — it is
  not raised by game code and needs no code change.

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
