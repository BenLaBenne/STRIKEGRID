// STRIKEGRID - tests/helpers/bootServer.mjs
// Boots an isolated server (fresh pg-mem DB, random port) for integration tests.

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

export async function bootServer() {
  const port = 3100 + Math.floor(Math.random() * 500);
  const proc = spawn('node', [path.join(ROOT, 'server/index.js')], {
    env: { ...process.env, PORT: String(port), NODE_ENV: 'test', OWNER_PASSWORD: 'TestOwner!2026', OWNER_USERNAME: 'TB_Games' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  proc.stdout.on('data', (d) => { logs += d; });
  proc.stderr.on('data', (d) => { logs += d; });

  const base = `http://localhost:${port}`;
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(base + '/api/health');
      if (r.ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  return {
    port, base, proc,
    logs: () => logs,
    async stop() {
      proc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 300));
      try { proc.kill('SIGKILL'); } catch {}
    },
  };
}

export async function api(base, method, path, body, token) {
  const res = await fetch(base + '/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return res.json();
}

export class WsTestClient {
  constructor(base, token) {
    this.base = base;
    this.token = token;
    this.messages = [];
    this.waiters = [];
  }
  async connect() {
    const url = this.base.replace('http', 'ws') + '/ws?token=' + this.token;
    this.ws = new WebSocket(url);
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data.toString());
      this.messages.push(m);
      for (let i = this.waiters.length - 1; i >= 0; i--) if (this.waiters[i](m)) { this.waiters.splice(i, 1); }
    };
    await new Promise((res, rej) => {
      this.ws.onopen = () => res();
      this.ws.onerror = () => rej(new Error('ws error'));
      setTimeout(() => rej(new Error('ws timeout')), 8000);
    });
    return this;
  }
  send(t, d) { this.ws.send(JSON.stringify({ v: 1, seq: 1, t, d: d || {} })); }
  sendRaw(str) { this.ws.send(str); }
  last(t) { return [...this.messages].reverse().find((m) => m.t === t) || null; }
  waitFor(pred, ms = 30000) {
    const found = this.messages.find(pred);
    if (found) return Promise.resolve(found);
    return new Promise((res, rej) => {
      const predWrap = (m) => { if (pred(m)) { res(m); return true; } return false; };
      this.waiters.push(predWrap);
      setTimeout(() => rej(new Error('waitFor timeout')), ms);
    });
  }
  close() { try { this.ws.close(); } catch {} }
}
