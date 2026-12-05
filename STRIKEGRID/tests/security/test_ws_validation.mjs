// STRIKEGRID - tests/security/test_ws_validation.mjs
// WebSocket protocol validation (spec 19.2/16.4): versioned envelope, type
// whitelist, field validation, flood limiting, no-auth rejection.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootServer, api, WsTestClient } from '../helpers/bootServer.mjs';

test('ws: unauthenticated connection is closed', async () => {
  const srv = await bootServer();
  try {
    const url = srv.base.replace('http', 'ws') + '/ws';
    const ws = new WebSocket(url);
    const outcome = await new Promise((res) => {
      // resolve only on CLOSE (the upgrade completes first, then the server
      // closes with 4401 - opening first is expected)
      ws.onclose = (ev) => res({ closed: true, code: ev.code });
      ws.onopen = () => { /* not decisive */ };
      setTimeout(() => res({ closed: false }), 5000);
    });
    assert.equal(outcome.closed, true, 'server must reject unauthenticated ws');
  } finally { await srv.stop(); }
});

test('ws: bad envelope / unknown type / bad fields are ignored as violations', async () => {
  const srv = await bootServer();
  try {
    const reg = await api(srv.base, 'POST', '/auth/register', { username: 'WsTest1', password: 'password123' });
    const c = await new WsTestClient(srv.base, reg.data.token).connect();
    const welcome = await c.waitFor((m) => m.t === 'welcome');
    assert.ok(welcome);

    c.sendRaw('this is not json');                                   // bad JSON
    c.sendRaw(JSON.stringify({ t: 'ping' }));                        // no version
    c.sendRaw(JSON.stringify({ v: 99, t: 'ping' }));                 // wrong version
    c.sendRaw(JSON.stringify({ v: 1, t: 'not:a:type' }));            // unknown type
    c.sendRaw(JSON.stringify({ v: 1, t: 'player:input', d: { seq: 'abc' } }));   // bad field type
    c.send('ping', { time: 1 });                                      // valid: gets pong
    const pong = await c.waitFor((m) => m.t === 'pong', 6000);
    assert.ok(pong, 'valid messages still work after violations');
    c.close();
  } finally { await srv.stop(); }
});

test('ws: flooding is rate limited', async () => {
  const srv = await bootServer();
  try {
    const reg = await api(srv.base, 'POST', '/auth/register', { username: 'WsTest2', password: 'password123' });
    const c = await new WsTestClient(srv.base, reg.data.token).connect();
    await c.waitFor((m) => m.t === 'welcome');
    // blast 200 pings far beyond the per-type limit
    for (let i = 0; i < 200; i++) c.sendRaw(JSON.stringify({ v: 1, t: 'ping', d: { time: i } }));
    await new Promise((r) => setTimeout(r, 1500));
    const pongs = c.messages.filter((m) => m.t === 'pong').length;
    assert.ok(pongs < 200, `expected rate limiting, got ${pongs} pongs`);
    assert.ok(pongs >= 1, 'at least initial pongs go through');
    c.close();
    // anti-cheat signals recorded for the flood
    const owner = await api(srv.base, 'POST', '/auth/login', { username: 'TB_Games', password: 'TestOwner!2026' });
    const signals = await api(srv.base, 'GET', '/admin/anti-cheat', undefined, owner.data.token);
    assert.equal(signals.ok, true);
    assert.ok(signals.data.events.some((e) => e.user_id === reg.data.user.id), 'anti-cheat events recorded');
  } finally { await srv.stop(); }
});

test('ws: chat rate limiting + mute enforcement', async () => {
  const srv = await bootServer();
  try {
    const reg = await api(srv.base, 'POST', '/auth/register', { username: 'WsTest3', password: 'password123' });
    const c = await new WsTestClient(srv.base, reg.data.token).connect();
    await c.waitFor((m) => m.t === 'welcome');
    // first chat accepted
    c.send('chat:send', { channel: 'global', text: 'hello world' });
    const msg1 = await c.waitFor((m) => m.t === 'chat:message', 8000);
    assert.equal(msg1.d.text, 'hello world');
    // immediate second message -> rate limited error
    c.send('chat:send', { channel: 'global', text: 'spam' });
    const err = await c.waitFor((m) => m.t === 'error' && m.d.code === 'chat', 8000);
    assert.ok(err, 'chat rate limit error expected');
    // mute via admin, then chat is blocked even after the interval
    const owner = await api(srv.base, 'POST', '/auth/login', { username: 'TB_Games', password: 'TestOwner!2026' });
    await api(srv.base, 'POST', `/admin/players/${reg.data.user.id}/sanction`, { type: 'mute', reason: 'test mute', durationMinutes: 10 }, owner.data.token);
    await new Promise((r) => setTimeout(r, 2200));
    c.messages.length = 0;   // drop old messages for a clean assertion
    c.send('chat:send', { channel: 'global', text: 'after mute' });
    const err2 = await c.waitFor((m) => m.t === 'error' && m.d.code === 'chat', 8000);
    assert.ok(String(err2.d.message).includes('muted'), 'mute must be enforced');
    c.close();
  } finally { await srv.stop(); }
});
