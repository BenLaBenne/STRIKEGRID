// STRIKEGRID - scripts/e2e_match_test.mjs
// End-to-end: register 2 players -> connect WS -> queue classic -> matched
// against each other -> play rounds -> verify BO3, XP/credits, DB rows.

const BASE = 'http://localhost:3000';

async function api(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}

class WsClient {
  constructor(token) {
    this.messages = [];
    this.waiters = [];
    this.seq = 1;
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://localhost:3000/ws?token=${token}`);
      this.ws = ws;
      ws.onopen = () => resolve(this);
      ws.onerror = (e) => reject(new Error('ws error'));
      ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data.toString());
        this.messages.push(m);
        for (let i = this.waiters.length - 1; i >= 0; i--) {
          if (this.waiters[i].pred(m)) { this.waiters[i].res(m); this.waiters.splice(i, 1); }
        }
      };
      setTimeout(() => reject(new Error('ws connect timeout')), 8000);
    });
  }
  send(t, d) { this.ws.send(JSON.stringify({ v: 1, seq: ++this.seq, t, d })); }
  last(t) {
    for (let i = this.messages.length - 1; i >= 0; i--) if (this.messages[i].t === t) return this.messages[i];
    return null;
  }
  waitFor(pred, timeoutMs = 30000) {
    const found = this.messages.find(pred);
    if (found) return Promise.resolve(found);
    return new Promise((res, rej) => {
      this.waiters.push({ pred, res });
      setTimeout(() => rej(new Error('timeout waiting')), timeoutMs);
    });
  }
}

function aimAt(me, enemy) {
  const dx = enemy.x - me.x, dy = (enemy.y || 0) + 1.2 - (me.y + 1.55), dz = enemy.z - me.z;
  const distXZ = Math.hypot(dx, dz);
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, distXZ || 1e-6) };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('[e2e]', ...a);

const p1reg = await api('POST', '/api/auth/register', { username: 'E2E_Alpha', password: 'password123' });
const p2reg = await api('POST', '/api/auth/register', { username: 'E2E_Beta', password: 'password123' });
if (!p1reg.ok || !p2reg.ok) throw new Error('register failed: ' + JSON.stringify([p1reg, p2reg]));
log('registered both players');

const c1 = await new WsClient(p1reg.data.token);
const c2 = await new WsClient(p2reg.data.token);
log('ws connected & welcomed');

c1.send('match:ready', {});
c2.send('match:ready', {});

// queue both for classic
c1.send('match:queue', { join: 1, mode: 'classic' });
c2.send('match:queue', { join: 1, mode: 'classic' });
const found1 = await c1.waitFor((m) => m.t === 'match:found', 20000);
log('matched! map:', found1.d.map);

await c1.waitFor((m) => m.t === 'match:started', 10000);

// Play loop: alpha aims & fires, beta stands still. Round after round until BO3 done.
let alphaSlot = null;
let finished = null;
let roundsPlayed = 0;

for (let guard = 0; guard < 30000 && !finished; guard++) {
  const st = c1.last('player:state');
  if (st) {
    const d = st.d;
    if (d.phase === 'live') {
      if (alphaSlot === null) {
        alphaSlot = d.players.find((p) => p.userId === p1reg.data.user.id)?.slot;
        log('alpha slot:', alphaSlot, '| round', d.round, '| sudden death:', d.suddenDeath);
      }
      const me = d.players.find((p) => p.slot === alphaSlot);
      const enemy = d.players.find((p) => p.slot !== alphaSlot);
      if (me && enemy) {
        const aim = aimAt(me, enemy);
        c1.send('player:input', { seq: guard, dt: 0.033, moveX: Math.sin(Date.now() / 900) * 0.6, moveY: 0.8, yaw: aim.yaw, pitch: aim.pitch, buttons: 1 });
        c1.send('weapon:fire', { yaw: aim.yaw, pitch: aim.pitch });
        c2.send('player:input', { seq: guard, dt: 0.033, moveX: 0, moveY: 0, yaw: 0, pitch: 0, buttons: 0 });
      }
    }
  }
  const rf = c1.last('round:finished');
  if (rf && rf.d.round > roundsPlayed) {
    roundsPlayed = rf.d.round;
    log(`round ${rf.d.round} finished — winner slot ${rf.d.winner} (${rf.d.reason}), scores ${rf.d.scores.join(':')}`);
    c1.messages.length = 0; c2.messages.length = 0;
  }
  finished = c1.last('match:finished');
  await sleep(60);
}

if (!finished) throw new Error('match never finished');
log('MATCH FINISHED — winner slot', finished.d.winner, 'scores', finished.d.scores.join(':'), 'reason', finished.d.reason);
log('stats:', JSON.stringify(finished.d.stats));
if (finished.d.scores[finished.d.winner] !== 2) throw new Error('BO3 not respected: ' + JSON.stringify(finished.d.scores));
if (roundsPlayed < 2) throw new Error('expected at least 2 rounds, got ' + roundsPlayed);

// verify progression via HTTP
await sleep(800);
const prof1 = await api('GET', '/api/profile/me', null, p1reg.data.token);
const prof2 = await api('GET', '/api/profile/me', null, p2reg.data.token);
log('alpha profile:', JSON.stringify({ xp: prof1.data.profile.xp, credits: prof1.data.profile.credits, matches: prof1.data.profile.matches_played, victories: prof1.data.profile.victories }));
log('beta  profile:', JSON.stringify({ xp: prof2.data.profile.xp, credits: prof2.data.profile.credits, matches: prof2.data.profile.matches_played, defeats: prof2.data.profile.defeats }));
if (prof1.data.profile.matches_played !== 1) throw new Error('progression not applied');
if (prof1.data.profile.xp <= 0) throw new Error('no xp granted');

c1.ws.close(); c2.ws.close();
console.log('E2E MATCH TEST PASSED');
process.exit(0);
