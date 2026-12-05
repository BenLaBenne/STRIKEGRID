// STRIKEGRID - client/js/main.js
// Client entry: auth flow, hub routing, queue handling, match lifecycle.

import { net } from './network/NetClient.js';
import { Game } from './core/Game.js';
import { MenuUI } from './menus/MenuUI.js';
import { audio } from './core/AudioManager.js';

const $ = (id) => document.getElementById(id);
let game = null;
let menu = null;

// ------------------------------------------------------------------ AUTH
function showScreen(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  $(id).classList.add('active');
}

let authMode = 'login';
function initAuth() {
  $('tab-login').onclick = () => setAuthMode('login');
  $('tab-register').onclick = () => setAuthMode('register');
  $('auth-submit').onclick = doAuth;
  $('auth-password').onkeydown = (e) => { if (e.key === 'Enter') doAuth(); };
  $('auth-username').onkeydown = (e) => { if (e.key === 'Enter') $('auth-password').focus(); };
}

function setAuthMode(mode) {
  authMode = mode;
  $('tab-login').classList.toggle('active', mode === 'login');
  $('tab-register').classList.toggle('active', mode === 'register');
  $('auth-submit').textContent = mode === 'login' ? 'ENTER THE GRID' : 'CREATE ACCOUNT';
  $('auth-error').textContent = '';
}

async function doAuth() {
  const username = $('auth-username').value.trim();
  const password = $('auth-password').value;
  $('auth-error').textContent = '';
  const r = authMode === 'login' ? await net.login(username, password) : await net.register(username, password);
  if (!r.ok) {
    $('auth-error').textContent = r.error || 'failed';
    return;
  }
  audio.ui();
  enterHub();
}

// ------------------------------------------------------------------ HUB
async function enterHub() {
  showScreen('screen-menu');
  menu = new MenuUI(net);
  // Bind nav/queue handlers immediately: a slow or blocked WebSocket must
  // never leave the hub unresponsive (nav was dead until connect() settled).
  bindHubEvents();
  await menu.refreshIdentity();
  menu.show('play');
  net.connect().catch(() => {});
}

let hubBound = false;
function bindHubEvents() {
  if (hubBound) { // re-login must not stack duplicate WS listeners
    document.querySelectorAll('.nav-btn').forEach((b) => { b.onclick = () => menu.show(b.dataset.section); });
    return;
  }
  hubBound = true;
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.onclick = () => menu.show(b.dataset.section);
  });
  $('btn-logout').onclick = () => { net.logout(); showScreen('screen-auth'); };
  $('btn-cancel-queue').onclick = () => {
    net.send('match:queue', { join: 0 });
    $('screen-queue').classList.remove('active');
    showScreen('screen-menu');
  };

  // matchmaking / match events over WS
  net.on('match:queued', (d) => { $('queue-status').textContent = `IN QUEUE (${d.mode.toUpperCase()})…`; });
  // A dropped WS removes the server-side queue entry; on reconnect, if the
  // queue screen is still up, transparently re-join the remembered mode so
  // the search never silently stalls (Render free tier recycles connections).
  net.on('welcome', () => {
    if ($('screen-queue').classList.contains('active') && menu?.queueMode && !game?.running) {
      net.send('match:queue', { join: 1, mode: menu.queueMode });
    }
  });
  net.on('match:found', () => { $('screen-queue').classList.remove('active'); });
  net.on('match:failed', () => {
    $('screen-queue').classList.remove('active');
    showScreen('screen-menu');
  });
  net.on('error', (d) => {
    if (d && d.code === 'match_failed') {
      $('screen-queue').classList.remove('active');
      showScreen('screen-menu');
      alert('Match failed: ' + (d.message || ''));
    }
  });
  net.on('match:started', async () => {
    // start the 3D engine on the game screen
    if (!game) {
      game = new Game(net);
      await game.start();
      game.hud.mySlot = null;
    }
    game.needSpawnInit = true;
    $('screen-menu').classList.remove('active');
  });
  net.on('spectator:joined', async () => {
    if (!game) { game = new Game(net); await game.start(); }
    game.spectating = true;
    $('hud-spectator').hidden = false;
  });
  net.on('ui:summary', (d) => showSummary(d));
  net.on('ui:matchEnded', async () => { showScreen('screen-menu'); await menu.refreshIdentity(); });
  net.on('match:finished', () => {});
  net.on('chat:message', (d) => {
    if (game && game.running) return; // in-match chat is minimal for now
    if (menu) menu.appendChat(d.channel === 'pm' ? 'pm' : d.channel, d.fromName, d.text, d.from === net.user?.id);
  });
  net.on('friend:request', (d) => { if (menu) menu.show('social'); });
  net.on('party:invite', (d) => { alert('Party invite from ' + d.from); });
  net.on('presence', (d) => { if (menu && menu.section === 'social') menu.show('social'); });
}

function showSummary(d) {
  showScreen('screen-summary');
  const myUser = net.user?.id;
  const iWon = d.stats.find((s) => s.userId === myUser && (d.winner === s.slot));
  $('summary-title').textContent = iWon ? 'VICTORY' : 'DEFEAT';
  $('summary-title').style.color = iWon ? '#35c26b' : '#e33b3b';
  const my = d.stats.find((s) => s.userId === myUser);
  $('summary-body').innerHTML = `
    <div class="summary-stats">
      <div class="summary-stat"><b>${d.scores[0]}</b><span>ROUNDS BLUE</span></div>
      <div class="summary-stat"><b>${d.scores[1]}</b><span>ROUNDS ORANGE</span></div>
      <div class="summary-stat"><b>${my ? my.kills : 0}</b><span>ELIMINATIONS</span></div>
      <div class="summary-stat"><b>${my ? my.damage : 0}</b><span>DAMAGE</span></div>
    </div>
    ${d.rounds.map((r) => `<div class="round-row"><span>Round ${r.round} ${r.suddenDeath ? '· SUDDEN DEATH' : ''}</span><span>winner slot ${r.winner} (${r.reason})</span></div>`).join('')}
    <div class="dim" style="margin-top:10px">XP and credits are granted by the server and shown in your career profile.</div>`;
  $('btn-rematch').onclick = () => { showScreen('screen-menu'); menu.show('play'); };
  $('btn-to-menu').onclick = async () => { showScreen('screen-menu'); await menu.refreshIdentity(); };
}

// ------------------------------------------------------------------ boot
initAuth();
// Bootstrap the audio context inside real user gestures so autoplay
// policies can never leave it suspended (sounds survive without reload).
audio.attachUnlock();
// auto-login with stored token
(async () => {
  if (net.token) {
    const me = await net.api('GET', '/auth/me').catch(() => null);
    if (me && me.ok) {
      net.user = me.data.user;
      enterHub();
      return;
    }
    net.token = null;
    localStorage.removeItem('sg_token');
  }
  showScreen('screen-auth');
})();
