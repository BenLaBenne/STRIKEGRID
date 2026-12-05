// STRIKEGRID - tests/multiplayer/test_bot_match.mjs
// Full classic-mode bot match over the real WS protocol: queue -> bot
// fallback after ~10 s -> best-of-three -> progression recorded (spec 23).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootServer, api, WsTestClient } from '../helpers/bootServer.mjs';

function aimAt(me, enemy) {
  const dx = enemy.x - me.x, dy = (enemy.y || 0) + 1.2 - (me.y + 1.55), dz = enemy.z - me.z;
  const distXZ = Math.hypot(dx, dz);
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, distXZ || 1e-6) };
}

test('classic queue falls back to a bot after ~10 s and completes BO3', async () => {
  const srv = await bootServer();
  try {
    const reg = await api(srv.base, 'POST', '/auth/register', { username: 'BotMatch1', password: 'password123' });
    const c = await new WsTestClient(srv.base, reg.data.token).connect();
    await c.waitFor((m) => m.t === 'welcome');

    const t0 = Date.now();
    c.send('match:queue', { join: 1, mode: 'classic' });
    const found = await c.waitFor((m) => m.t === 'match:found', 60000);
    const waited = (Date.now() - t0) / 1000;
    assert.ok(waited >= 9, `bot fallback should take >=10 s (got ${waited.toFixed(1)} s)`);
    assert.ok(waited <= 30, 'fallback should not take too long');

    await c.waitFor((m) => m.t === 'match:started', 20000);
    c.send('match:ready', {});
    await c.waitFor((m) => m.t === 'round:started', 50000);

    // play: aim & advance toward the enemy until the match finishes
    let rounds = 0;
    let finished = null;
    for (let guard = 0; guard < 6000 && !finished; guard++) {
      const st = c.last('player:state');
      if (st && st.d.phase === 'live') {
        const mySlot = st.d.players.find((p) => p.userId === reg.data.user.id)?.slot;
        const me = st.d.players.find((p) => p.slot === mySlot);
        const enemy = st.d.players.find((p) => p.slot !== mySlot);
        if (me && enemy) {
          const aim = aimAt(me, enemy);
          c.send('player:input', { seq: guard, dt: 0.033, moveX: Math.sin(Date.now() / 800) * 0.5, moveY: 0.8, yaw: aim.yaw, pitch: aim.pitch, buttons: 1 });
          c.send('weapon:fire', { yaw: aim.yaw, pitch: aim.pitch });
        }
      }
      const rf = c.last('round:finished');
      if (rf && rf.d.round > rounds) rounds = rf.d.round;
      finished = c.last('match:finished');
      await new Promise((r) => setTimeout(r, 60));
    }
    assert.ok(finished, 'match must finish');
    assert.ok(finished.d.rounds.length >= 2, 'best-of-three needs >= 2 rounds');
    const winnerScores = finished.d.scores;
    assert.ok(Math.max(...winnerScores) === 2, 'BO3 winner has 2 round wins: ' + JSON.stringify(winnerScores));

    // progression recorded server-side (spec 3.3/10)
    await new Promise((r) => setTimeout(r, 800));
    const prof = await api(srv.base, 'GET', '/profile/me', undefined, reg.data.token);
    assert.equal(prof.ok, true);
    assert.equal(prof.data.profile.matches_played, 1);
    assert.ok(prof.data.profile.xp > 0, 'XP granted');
    assert.ok(prof.data.profile.credits >= 500, 'credits granted');
    // bot match: competitive_rating untouched (bots never affect ladder)
    assert.equal(prof.data.profile.competitive_rating, 1000);
    c.close();
  } finally { await srv.stop(); }
}, { timeout: 300000 });
