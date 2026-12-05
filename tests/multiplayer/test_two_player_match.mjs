// STRIKEGRID - tests/multiplayer/test_two_player_match.mjs
// Two humans matched together: full 1v1 (spec 4.1 matchmaking, 3.1 BO3).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootServer, api, WsTestClient } from '../helpers/bootServer.mjs';

function aimAt(me, enemy) {
  const dx = enemy.x - me.x, dy = (enemy.y || 0) + 1.2 - (me.y + 1.55), dz = enemy.z - me.z;
  const distXZ = Math.hypot(dx, dz);
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, distXZ || 1e-6) };
}

test('two queued humans are paired and play a full 1v1', async () => {
  const srv = await bootServer();
  try {
    const a = await api(srv.base, 'POST', '/auth/register', { username: 'DuelA', password: 'password123' });
    const b = await api(srv.base, 'POST', '/auth/register', { username: 'DuelB', password: 'password123' });
    const ca = await new WsTestClient(srv.base, a.data.token).connect();
    const cb = await new WsTestClient(srv.base, b.data.token).connect();
    await ca.waitFor((m) => m.t === 'welcome');
    await cb.waitFor((m) => m.t === 'welcome');

    ca.send('match:queue', { join: 1, mode: 'classic' });
    cb.send('match:queue', { join: 1, mode: 'classic' });
    const found = await ca.waitFor((m) => m.t === 'match:found', 20000);
    assert.ok(found, 'humans should pair quickly');
    await cb.waitFor((m) => m.t === 'match:found', 20000);

    await ca.waitFor((m) => m.t === 'match:started', 20000);
    ca.send('match:ready', {});
    cb.send('match:ready', {});
    await ca.waitFor((m) => m.t === 'round:started', 30000);

    let rounds = 0;
    let finished = null;
    for (let guard = 0; guard < 6000 && !finished; guard++) {
      for (const [client, reg, aggressive] of [[ca, a, true], [cb, b, false]]) {
        const st = client.last('player:state');
        if (st && st.d.phase === 'live') {
          const mySlot = st.d.players.find((p) => p.userId === reg.data.user.id)?.slot;
          const me = st.d.players.find((p) => p.slot === mySlot);
          const enemy = st.d.players.find((p) => p.slot !== mySlot);
          if (me && enemy) {
            const aim = aimAt(me, enemy);
            client.send('player:input', { seq: guard, dt: 0.033, moveX: aggressive ? Math.sin(Date.now() / 700) * 0.5 : 0, moveY: aggressive ? 0.8 : 0, yaw: aim.yaw, pitch: aim.pitch, buttons: aggressive ? 1 : 0 });
            if (aggressive) client.send('weapon:fire', { yaw: aim.yaw, pitch: aim.pitch });
          }
        }
      }
      const rf = ca.last('round:finished');
      if (rf && rf.d.round > rounds) rounds = rf.d.round;
      finished = ca.last('match:finished');
      await new Promise((r) => setTimeout(r, 60));
    }
    assert.ok(finished, '1v1 match must complete');
    assert.equal(Math.max(...finished.d.scores), 2, 'BO3');
    // both got progression
    await new Promise((r) => setTimeout(r, 800));
    const pa = await api(srv.base, 'GET', '/profile/me', undefined, a.data.token);
    const pb = await api(srv.base, 'GET', '/profile/me', undefined, b.data.token);
    assert.equal(pa.data.profile.matches_played, 1);
    assert.equal(pb.data.profile.matches_played, 1);
    assert.equal(pa.data.profile.victories + pb.data.profile.victories, 1);
    ca.close(); cb.close();
  } finally { await srv.stop(); }
}, { timeout: 300000 });
