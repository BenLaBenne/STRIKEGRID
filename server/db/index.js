// STRIKEGRID - server/db/index.js
// Database access layer.
//  - DATABASE_URL set  -> real PostgreSQL (production: Render / Alwaysdata)
//  - otherwise         -> embedded pg-mem (pg-compatible Pool) for dev/tests
// Migrations from database/migrations/*.js run automatically and idempotently.

import { readdir } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { config } from '../config.js';

let pool = null;
let engine = null;

export async function initDb() {
  if (pool) return pool;
  if (config.databaseUrl) {
    const { Pool } = await import('pg');
    engine = 'postgres';
    pool = new Pool({ connectionString: config.databaseUrl, max: 10, idleTimeoutMillis: 30000 });
    console.log('[db] PostgreSQL pool created');
  } else {
    const pgMem = await import('pg-mem');
    const db = pgMem.newDb();
    engine = 'pg-mem';
    const Pg = db.adapters.createPg();
    pool = new Pg.Pool();
    console.log('[db] pg-mem embedded engine (dev/test mode)');
  }
  await migrate(pool);
  return pool;
}

export function getPool() {
  if (!pool) throw new Error('DB not initialised');
  return pool;
}

export async function query(sql, params = []) {
  const res = await pool.query(sql, params);
  return res;
}

// Serialized/transactional wrapper. Real transactions on PostgreSQL;
// an async mutex + compensating updates on pg-mem (which has limited tx support).
let txQueue = Promise.resolve();
export async function tx(fn) {
  if (engine === 'postgres') {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const out = await fn({
        query: (sql, p) => client.query(sql, p),
      });
      await client.query('COMMIT');
      return out;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }
  // pg-mem: serialize through a promise queue; single-statement atomicity +
  // compensations inside fn keep purchases/rewards safe.
  const run = txQueue.then(async () => fn({ query }));
  txQueue = run.then(() => {}, () => {});
  return run;
}

export function getEngine() { return engine; }

// ---------------------------------------------------------------- helpers
export function sha256(s) { return createHash('sha256').update(String(s)).digest('hex'); }
export function uuid() { return randomUUID(); }

// Run all migrations in order, tracked in schema_migrations (idempotent).
async function migrate(p) {
  await p.query(`CREATE TABLE IF NOT EXISTS schema_migrations (version INT PRIMARY KEY, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`);
  const dir = new URL('../../database/migrations/', import.meta.url).pathname;
  const files = (await readdir(dir)).filter((f) => /^\d+_.*\.js$/.test(f)).sort();
  for (const f of files) {
    const mod = await import(`../../database/migrations/${f}`);
    const version = mod.version;
    const res = await p.query('SELECT version FROM schema_migrations WHERE version = $1', [version]);
    if (res.rows && res.rows.length) continue;
    for (const stmt of mod.statements) {
      try {
        await p.query(stmt);
      } catch (e) {
        // Idempotent guards: tolerate "already exists" on re-runs.
        if (!/already exists|duplicate key/i.test(String(e))) throw e;
      }
    }
    await p.query('INSERT INTO schema_migrations (version) VALUES ($1)', [version]);
    console.log(`[db] migration ${f} applied`);
  }
}
