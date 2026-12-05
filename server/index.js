// STRIKEGRID - server/index.js
// Entry point: DB init + migrations + seed, settings, weapon catalog, HTTP API,
// static hosting (client + admin), WebSocket gateway, game loops, bus wiring.

import express from 'express';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { config } from './config.js';
import { initDb, query } from './db/index.js';
import { seed } from '../database/seeds/seed.js';
import { loadSettings } from './core/settings.js';
import { loadCatalog } from './weapons/RuntimeCatalog.js';
import { Bus } from './core/bus.js';
import { attachWsGateway } from './network/WsGateway.js';
import { registerSession, unregisterSession, clearInMatch, onlineUserIds, getSession, friendsOf } from './game/registry.js';
import { applyMatchResult } from './progression/ProgressionService.js';
import { notifyPresence } from './social/partyBus.js';
import { startLoop as startMatchLoop } from './game/MatchManager.js';
import { startLoop as startMatchmaking } from './matchmaking/Matchmaker.js';
import { startLoop as startSpectators } from './spectators/SpectatorManager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

async function main() {
  console.log('=== STRIKEGRID server starting ===');
  await initDb();
  await seed({ query });
  await loadSettings(query);
  await loadCatalog();

  // ---------------------------------------------------------------- HTTP app
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // minimal CORS (restrictive origin in production via CORS_ORIGIN)
  app.use((req, res, next) => {
    const origin = config.corsOrigin === '*' ? req.headers.origin || '*' : config.corsOrigin;
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  // global API rate limit
  const apiBuckets = new Map();
  app.use('/api/', (req, res, next) => {
    const key = req.socket.remoteAddress;
    const now = Date.now();
    let b = apiBuckets.get(key);
    if (!b) { b = { tokens: 120, last: now }; apiBuckets.set(key, b); }
    b.tokens = Math.min(120, b.tokens + ((now - b.last) / 1000) * 2);
    b.last = now;
    if (b.tokens < 1) return res.status(429).json({ ok: false, error: 'rate limited' });
    b.tokens -= 1;
    if (apiBuckets.size > 5000) apiBuckets.clear();
    next();
  });

  app.get('/api/health', (req, res) => res.json({ ok: true, name: 'STRIKEGRID', version: '0.1.0', tick: '30Hz' }));

  const { default: authRoutes } = await import('./api/auth.routes.js');
  const { default: profileRoutes } = await import('./api/profile.routes.js');
  const { default: socialRoutes } = await import('./api/social.routes.js');
  const { default: matchmakingRoutes } = await import('./api/matchmaking.routes.js');
  const { default: adminRoutes } = await import('./api/admin.routes.js');
  app.use('/api', authRoutes);
  app.use('/api', profileRoutes);
  app.use('/api', socialRoutes);
  app.use('/api', matchmakingRoutes);
  app.use('/api', adminRoutes);

  // static hosting: client/ and admin/ (dev + Render; Alwaysdata can take over).
  // /shared is intentionally exposed: it holds the client-safe shared contracts
  // (configs/constants/validators) imported by ES modules in the browser.
  if (config.serveStatic) {
    app.use('/shared', express.static(path.join(root, 'shared')));
    app.use(express.static(path.join(root, 'client'), { index: 'index.html' }));
    app.use('/admin', express.static(path.join(root, 'admin'), { index: 'index.html' }));
  }

  // ------------------------------------------------------------ game loops
  const httpServer = createServer(app);
  attachWsGateway(httpServer);
  await startMatchLoop();
  startMatchmaking();
  startSpectators();

  // -------------------------------------------------------------- bus wiring
  Bus.on('match-finished', ({ match, summary }) => {
    applyMatchResult(match, summary)
      .then(() => { for (const p of match.players) { if (!p.isBot) clearInMatch(p.userId); } })
      .catch((e) => console.error('[progression] failed', e));
  });
  Bus.on('chat-broadcast', ({ scope, userIds, message }) => {
    if (scope === 'all') {
      for (const uid of onlineUserIds()) {
        const s = getSession(uid);
        if (s) s.send(message);
      }
    } else if (scope === 'users') {
      for (const uid of userIds || []) {
        const s = getSession(uid);
        if (s) s.send(message);
      }
    }
  });
  Bus.on('presence', async ({ userId, online }) => {
    try {
      const fids = await friendsOf(userId);
      await notifyPresence(userId, online, fids);
    } catch (e) { /* friend lookups can fail at shutdown; ignore */ }
  });

  // ------------------------------------------------------------------ listen
  httpServer.listen(config.port, config.host, () => {
    console.log(`[server] listening on http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`);
    console.log(`[server] client: http://localhost:${config.port}/ | admin: http://localhost:${config.port}/admin`);
    console.log(`[server] mode: ${config.env} | db: ${process.env.DATABASE_URL && /^postgres/i.test(process.env.DATABASE_URL) ? 'postgres' : 'pg-mem (dev)'}`);
  });

  process.on('SIGINT', () => graceful());
  process.on('SIGTERM', () => graceful());
}

async function graceful() {
  console.log('[server] shutting down...');
  try { process.exit(0); } catch {}
}

main().catch((e) => { console.error('FATAL', e); process.exit(1); });
