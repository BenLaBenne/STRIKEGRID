// STRIKEGRID - server/config.js
// Environment-driven configuration. Secrets only ever come from env vars.

import 'dotenv/config';

// Only a real PostgreSQL URL activates the pg driver; anything else
// (including a sandbox-injected `file:` URL) falls back to pg-mem.
const rawDbUrl = process.env.DATABASE_URL || null;
const databaseUrl = rawDbUrl && /^postgres(ql)?:\/\//i.test(rawDbUrl) ? rawDbUrl : null;

export const config = {
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '3000', 10),
  host: process.env.HOST || '0.0.0.0',

  // Database: PostgreSQL in production (Render/Alwaysdata DATABASE_URL).
  // Without DATABASE_URL (local sandbox/tests) we fall back to an embedded
  // pg-mem engine with a pg-compatible Pool so ALL code paths are identical.
  databaseUrl,
  dbMode: databaseUrl ? 'postgres' : 'pg-mem',

  // First boot owner bootstrap (spec 15.1: TB_Games account, no password in code)
  ownerUsername: process.env.OWNER_USERNAME || 'TB_Games',
  ownerPassword: process.env.OWNER_PASSWORD || null,

  sessionSecret: process.env.SESSION_SECRET || 'dev-secret-change-me',
  sessionTtlDays: parseInt(process.env.SESSION_TTL_DAYS || '7', 10),

  // Serve client/ and admin/ as static sites from this Node process.
  // (dev + Render; can be disabled when the client lives on Alwaysdata)
  serveStatic: (process.env.SERVE_STATIC || 'true') !== 'false',

  corsOrigin: process.env.CORS_ORIGIN || '*',
  isProd: (process.env.NODE_ENV || '') === 'production',
};

export default config;
