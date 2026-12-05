// STRIKEGRID - tests/integration/test_auth_profile.mjs
// Register/login/logout/me, session validation, duplicate username rejection.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootServer, api } from '../helpers/bootServer.mjs';

test('auth: register -> me -> logout -> session invalid', async () => {
  const srv = await bootServer();
  try {
    const reg = await api(srv.base, 'POST', '/auth/register', { username: 'AuthTest1', password: 'password123' });
    assert.equal(reg.ok, true, JSON.stringify(reg));
    const token = reg.data.token;

    const me = await api(srv.base, 'GET', '/auth/me', undefined, token);
    assert.equal(me.ok, true);
    assert.equal(me.data.user.username, 'AuthTest1');

    const profile = await api(srv.base, 'GET', '/profile/me', undefined, token);
    assert.equal(profile.ok, true);
    assert.equal(profile.data.profile.credits, 500);   // starting credits
    assert.equal(profile.data.profile.level, 1);

    const out = await api(srv.base, 'POST', '/auth/logout', {}, token);
    assert.equal(out.ok, true);
    const me2 = await api(srv.base, 'GET', '/auth/me', undefined, token);
    assert.equal(me2.ok, false);   // session destroyed
  } finally { await srv.stop(); }
});

test('auth: duplicate username rejected; bad password rejected', async () => {
  const srv = await bootServer();
  try {
    await api(srv.base, 'POST', '/auth/register', { username: 'AuthTest2', password: 'password123' });
    const dup = await api(srv.base, 'POST', '/auth/register', { username: 'authtest2', password: 'password123' });
    assert.equal(dup.ok, false);

    const short = await api(srv.base, 'POST', '/auth/register', { username: 'AuthTest3', password: 'short' });
    assert.equal(short.ok, false);

    const badLogin = await api(srv.base, 'POST', '/auth/login', { username: 'AuthTest2', password: 'wrongpassword' });
    assert.equal(badLogin.ok, false);

    const goodLogin = await api(srv.base, 'POST', '/auth/login', { username: 'AuthTest2', password: 'password123' });
    assert.equal(goodLogin.ok, true);
  } finally { await srv.stop(); }
});

test('auth: invalid token gets 401 on protected routes', async () => {
  const srv = await bootServer();
  try {
    const r = await api(srv.base, 'GET', '/profile/me', undefined, 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef');
    assert.equal(r.ok, false);
    const r2 = await api(srv.base, 'GET', '/profile/me');
    assert.equal(r2.ok, false);
  } finally { await srv.stop(); }
});
