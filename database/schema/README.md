# Schema documentation

- Authoritative DDL lives in `database/migrations/001_init.js` (versioned, idempotent).
- The `schema_migrations` table tracks applied versions.
- ER overview (per cahier section 18):
  users -> sessions, player_profiles, player_inventory, player_loadouts,
  weapon_unlocks, friends/friend_requests/blocks, parties/party_members,
  clan_members, sanctions, reports, transactions, player_quests, player_seasons,
  player_ranks
  matches -> match_players, rounds -> match_events
  maps -> map_versions -> map_spawns, map_pickups
  seasons -> season_rewards ; shop_rotations -> shop_items ; items -> skins
  admin_roles/admin_permissions/admin_logs ; settings ; anti_cheat_events ;
  news ; reward_grants
