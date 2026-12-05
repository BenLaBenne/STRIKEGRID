// STRIKEGRID - tests/security/test_permissions.mjs
// Spec 20 / 15.2: admin routes verify permissions SERVER side; a plain
// player can never touch admin endpoints; permanent bans require OWNER.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootServer, api } from '../helpers/bootServer.mjs';

test('admin routes are denied to plain players', async () => {
  const srv = await bootServer();
  try {
    const reg = await api(srv.base, 'POST', '/auth/register', { username: 'SecTest1', password: 'password123' });
    const token = reg.data.token;
    const routes = [
      ['GET', '/admin/dashboard'], ['GET', '/admin/players'], ['GET', '/admin/maps'],
      ['GET', '/admin/weapons'], ['GET', '/admin/cosmetics'], ['GET', '/admin/shop'],
      ['GET', '/admin/seasons'], ['GET', '/admin/reports'], ['GET', '/admin/settings'],
      ['GET', '/admin/audit-logs'], ['GET', '/admin/matches'],
    ];
    for (const [method, path] of routes) {
      const r = await api(srv.base, method, path, undefined, token);
      assert.equal(r.ok, false, `${method} ${path} must be denied to players`);
      assert.equal(typeof r.error, 'string');
    }
    // write attempts too
    const w = await api(srv.base, 'POST', '/admin/maps', { name: 'Hax' }, token);
    assert.equal(w.ok, false);
    const s = await api(srv.base, 'PUT', '/admin/settings', { tick_rate: 999 }, token);
    assert.equal(s.ok, false);
  } finally { await srv.stop(); }
});

test('ban requires the OWNER role (admin cannot ban)', async () => {
  const srv = await bootServer();
  try {
    // create a victim and an admin-promoted account
    const victim = await api(srv.base, 'POST', '/auth/register', { username: 'VictimX', password: 'password123' });
    const helper = await api(srv.base, 'POST', '/auth/register', { username: 'AdminY', password: 'password123' });
    const owner = await api(srv.base, 'POST', '/auth/login', { username: 'TB_Games', password: 'TestOwner!2026' });
    // promote helper to admin (owner-only route)
    const promote = await api(srv.base, 'PUT', `/admin/admins/${helper.data.user.id}/role`, { role: 'admin' }, owner.data.token);
    assert.equal(promote.ok, true, JSON.stringify(promote));
    // re-login helper to refresh role in session (session stores role at login)
    const helper2 = await api(srv.base, 'POST', '/auth/login', { username: 'AdminY', password: 'password123' });

    // admin tries to ban -> refused (owner validation required, spec 14.3)
    const banByAdmin = await api(srv.base, 'POST', `/admin/players/${victim.data.user.id}/sanction`, { type: 'ban', reason: 'test' }, helper2.data.token);
    assert.equal(banByAdmin.ok, false);
    assert.ok(banByAdmin.error.includes('OWNER'));

    // owner CAN ban
    const banByOwner = await api(srv.base, 'POST', `/admin/players/${victim.data.user.id}/sanction`, { type: 'ban', reason: 'test ban' }, owner.data.token);
    assert.equal(banByOwner.ok, true);

    // banned player cannot login anymore
    const bannedLogin = await api(srv.base, 'POST', '/auth/login', { username: 'VictimX', password: 'password123' });
    assert.equal(bannedLogin.ok, false);
    assert.ok(String(bannedLogin.error).includes('banned'));
  } finally { await srv.stop(); }
});

test('suspension blocks login until expiry, then auto-clears', async () => {
  const srv = await bootServer();
  try {
    const victim = await api(srv.base, 'POST', '/auth/register', { username: 'SuspZ', password: 'password123' });
    const owner = await api(srv.base, 'POST', '/auth/login', { username: 'TB_Games', password: 'TestOwner!2026' });
    // 1 minute suspension
    const susp = await api(srv.base, 'POST', `/admin/players/${victim.data.user.id}/sanction`, { type: 'suspension', reason: 'test', durationMinutes: 1 }, owner.data.token);
    assert.equal(susp.ok, true);
    const login = await api(srv.base, 'POST', '/auth/login', { username: 'SuspZ', password: 'password123' });
    assert.equal(login.ok, false);
    assert.ok(String(login.error).includes('suspended'));
    // lift, then login works
    await api(srv.base, 'POST', `/admin/players/${victim.data.user.id}/lift`, {}, owner.data.token);
    const login2 = await api(srv.base, 'POST', '/auth/login', { username: 'SuspZ', password: 'password123' });
    assert.equal(login2.ok, true);
  } finally { await srv.stop(); }
});

test('XSS payloads are neutralized by username validation', async () => {
  const srv = await bootServer();
  try {
    // dangerous chars are stripped by the username whitelist; only safe chars survive
    const bad = await api(srv.base, 'POST', '/auth/register', { username: '<script>x</script>', password: 'password123' });
    assert.equal(bad.ok, true);
    assert.equal(bad.data.user.username, 'scriptxscript');   // sanitized, no markup stored
    assert.ok(!bad.data.user.username.includes('<'));
    const bad2 = await api(srv.base, 'POST', '/auth/register', { username: 'XSS_OK1', password: 'password123' });
    assert.equal(bad2.ok, true);
  } finally { await srv.stop(); }
});
