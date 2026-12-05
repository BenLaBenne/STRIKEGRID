# STRIKEGRID — Open questions & provisional decisions

Decisions taken where the cahier was ambiguous or where engine constraints
applied. All are reversible and documented per the "maximum autonomy" mandate.

1. **Dev database engine.** The cahier mandates PostgreSQL (production target,
   `DATABASE_URL`). In dev/test without a local Postgres we embed **pg-mem** (a
   pg-compatible in-memory engine) so the entire stack runs with zero setup.
   Consequences handled: no correlated subqueries (rewritten as joins/JS mapping),
   `column - param` arithmetic computed in JS (pg-mem abs-value bug), tx = mutex
   + compensations. Production PostgreSQL uses real transactions — same code paths.

2. **Owner bootstrap password.** Spec 15.1 requires no password in code. Dev-only
   bootstrap `TBGames_Dev!2026` (warned loudly, and refused when
   `NODE_ENV=production`); production must set `OWNER_PASSWORD`.

3. **Rapier usage split.** Spec 16.1 allows Rapier "client-side prediction if
   useful". Implemented: Rapier on BOTH sides — full server-side simulation
   (character controllers, projectiles, grenades, rays) and identical client-side
   prediction world, giving symmetric physics and smooth reconciliation.

4. **Effects broadcast shape.** Server snapshots do not carry effects; combat FX
   are broadcast as a separate `effect:events` message each tick (visual only,
   server decides damage — spec 6.2).

5. **Sudden death implementation.** After 180 s the round continues until
   elimination (banner + no timer), matching "passage en mort subite jusqu'à
   l'élimination".

6. **Forfeit rule (disconnect).** Reconnect window (default 60 s, admin
   setting). At expiry the disconnected player is eliminated in the current
   round; if still absent, subsequent rounds forfeit the same way until the
   match ends (documented rule pending finer tuning).

7. **Rating maths (proposal).** ±25/-18 points, ×1.5 during placement (5
   matches), floor 500, tier thresholds every 200 points. Marked as proposal
   (spec 10.2 "échelle proposée, à confirmer").

8. **Battle pass XP.** Account XP gained from a match doubles as battle-pass XP
   (spec 12.1 allows configurable XP per level; no separate "pass XP" currency).

9. **Chat channels.** Global/clan/PM(friends-only) implemented (spec 13.4). No
   voice chat (per spec).

10. **Spectator filtering.** Positions/scoreboard/timer are public (both
    contestants already receive them); private ammo/reserve and chat are NOT
    relayed; delay enforced server-side (default 10 s, admin setting).

11. **Client static hosting.** `/shared` is served statically to the browser
    because the ES-module client imports the shared contract files
    (configs/constants/validators) — they contain no secrets.

12. **Map editor "test mode".** Structural validation + live 3D preview today;
    in-editor walk-around is the next polish step (task list).

13. **Aim assist (mobile).** Not implemented by default (fair play); the
    touch UI includes a look-zone with sensitivity settings instead.

14. **pg-mem in the sandboxed dev environment.** The sandbox injects a
    non-PostgreSQL `DATABASE_URL` (file:…) — config only accepts postgres://
    URLs and otherwise selects the embedded engine.
