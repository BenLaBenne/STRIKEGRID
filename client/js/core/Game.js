// STRIKEGRID - client/js/core/Game.js
// In-match client engine: renderer, scene, prediction loop, netcode handling,
// HUD wiring, spectator camera, pause menu. Client shows effects; the server
// is the single authority (spec 16.3).

import * as THREE from '../../assets/libs/three/three.module.js';
import { buildMapScene, buildArenaLights } from '../maps/MapLoader.js';
import { createRenderer } from './Renderer.js';
import { createCamera } from './Camera.js';
import { createScene } from './SceneManager.js';
import { PlayerController } from '../player/PlayerController.js';
import { RemotePlayer } from '../player/RemotePlayer.js';
import { WeaponView } from '../weapons/WeaponView.js';
import { setClientWeapon } from '../weapons/WeaponDefs.js';
import { Effects } from '../grenades/Effects.js';
import { HUD } from '../hud/HUD.js';
import { audio } from './AudioManager.js';
import { TouchControls } from '../mobile/TouchControls.js';
import { GAME } from '../../../shared/constants/Game.js';
import { BTN } from '../../../shared/schemas/protocol.js';

export class Game {
  constructor(net) {
    this.net = net;
    this.canvas = document.getElementById('game-canvas');
    this.hud = new HUD(net);
    this.running = false;
    this.spectating = false;
    this.specTarget = null;
    this.unbind = [];
    this.pickups = [];
  }

  async start() {
    this.renderer = createRenderer(this.canvas);
    this.scene = createScene();
    this.camera = createCamera();
    this.effects = new Effects(this.scene);
    this.weaponView = new WeaponView(this.camera, this.scene);
    this.controller = new PlayerController({ camera: this.camera, net: this.net });
    this.remotePlayers = new Map();
    this.isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    this.touch = this.isTouch ? new TouchControls(this.controller, this.net) : null;
    document.body.classList.toggle('touch-mode', this.isTouch);
    document.getElementById('touch-ui').hidden = !this.isTouch;

    this.resize();
    window.addEventListener('resize', () => this.resize());

    this.wireNet();
    this.wireUI();
    this.wireLockEvents();
    this.running = true;
    this.clock = performance.now();
    this.lastCountdownSec = -1;
    requestAnimationFrame(() => this.frame());
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
  }

  wireUI() {
    const un = (id, ev, fn) => { const el = document.getElementById(id); if (el) { el.addEventListener(ev, fn); this.unbind.push(() => el.removeEventListener(ev, fn)); } };
    un('btn-resume', 'click', () => this.togglePause());
    un('btn-quit-match', 'click', () => { this.net.send('match:leave', {}); this.end(); });
    un('spec-cycle', 'click', () => this.cycleSpectator());
    un('spec-exit', 'click', () => this.end());
    un('lock-notice', 'click', () => { this.hideLockNotice(); this.requestPointerLock(); });
    // Clicking the game canvas while the pointer is free (overlay hidden,
    // lock lost in an edge case) is a gesture: capture from there too.
    un('game-canvas', 'click', () => { this.hideLockNotice(); this.requestPointerLock(); });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.running && !this.spectating) this.togglePause();
    });
  }

  togglePause() {
    const menu = document.getElementById('pause-menu');
    const wasShown = !menu.hidden; // menu currently open? -> this toggle RESUMES
    menu.hidden = wasShown;       // toggle visibility (CSS makes [hidden] win)
    if (wasShown) {
      // RESUME: the click on the RESUME button (or its keydown) is itself
      // the user gesture the lock gate requires, so this request engages.
      this.hideLockNotice();
      this.controller.active = !this.spectating && this.lastSnapshot?.phase === 'live';
      this.requestPointerLock();
    } else {
      // PAUSE: freeze the player and release the mouse (requesting the
      // lock here would swallow menu clicks behind the locked canvas).
      this.controller.active = false;
      document.exitPointerLock?.();
    }
  }

  // ------------------------------------------------------------ mouse lock
  // Browsers only honour requestPointerLock() when (a) the document is
  // visible AND focused and (b) the call happens inside a genuine user
  // gesture (or the brief "transient activation" window right after one).
  // Calling it from WS handlers (round:live) or after awaits (setupMatch)
  // is refused — and the browser logs EVERY refusal to the console even
  // when our promise handling swallows the error. So we never send a
  // request the browser will reject: we timestamp the last user interaction
  // and only attempt within that window; every other context gets the
  // clickable overlay (its click IS a gesture, so locking from there
  // always works and produces zero console noise).
  requestPointerLock() {
    if (this.isTouch || this.spectating) return false;
    if (document.pointerLockElement === this.canvas) return true; // already captured
    if (!this.lockPreconditionsOk()) { this.showLockNotice(); return false; }
    let p = null;
    try { p = this.canvas.requestPointerLock?.(); } catch { p = null; }
    if (p && typeof p.catch === 'function') {
      p.catch(() => this.showLockNotice());
    } else {
      // Legacy path (e.g. older Firefox): resolved via pointerlockerror; if
      // the lock is still absent shortly after, keep the overlay up so the
      // user can click again.
      setTimeout(() => {
        if (this.running && document.pointerLockElement !== this.canvas) this.showLockNotice();
      }, 300);
    }
    return true;
  }

  // Conditions the browser itself checks before accepting the request.
  // Verifying them ourselves means a refused call (and its console log)
  // can never happen from our code.
  lockPreconditionsOk() {
    if (document.visibilityState !== 'visible') return false; // "document is not visible"
    if (document.hasFocus && !document.hasFocus()) return false; // "document is not focused"
    if (performance.now() - (this.gestureAt ?? -1e9) > 1000) return false; // no live user gesture
    return true;
  }

  showLockNotice() {
    if (this.isTouch || this.spectating) return;
    // While the pause menu is open it owns the screen: its RESUME button
    // re-locks, so the capture overlay must not stack on top of it.
    const pause = document.getElementById('pause-menu');
    if (pause && !pause.hidden) return;
    const n = document.getElementById('lock-notice');
    if (n) n.hidden = false;
  }

  hideLockNotice() {
    const n = document.getElementById('lock-notice');
    if (n) n.hidden = true;
  }

  wireLockEvents() {
    // Timestamp every real user interaction (capture phase, passive): the
    // gesture window below is what makes our requests always browser-valid.
    this.gestureAt = -1e9;
    const mark = () => { this.gestureAt = performance.now(); };
    document.addEventListener('pointerdown', mark, true);
    document.addEventListener('keydown', mark, true);
    this.unbind.push(() => {
      document.removeEventListener('pointerdown', mark, true);
      document.removeEventListener('keydown', mark, true);
    });
    this.onLockChange = () => {
      if (document.pointerLockElement === this.canvas) { this.hideLockNotice(); return; }
      // Lock lost while the round is live and no menu is open (browser ESC
      // releases the lock without delivering keydown): open the pause menu
      // so the player is never stuck without mouse look.
      const pause = document.getElementById('pause-menu');
      if (this.running && !this.spectating && this.controller?.active
          && pause && pause.hidden) {
        pause.hidden = false;
        this.controller.active = false;
        this.hideLockNotice();
      }
    };
    this.onLockError = () => this.showLockNotice();
    this.onVisibility = () => {
      // Tab returned to the foreground mid-match without the mouse captured
      // (e.g. round went live while hidden): offer the click-to-capture
      // overlay instead of firing a request the browser would refuse.
      if (document.visibilityState === 'visible' && this.running && !this.spectating
          && document.pointerLockElement !== this.canvas) this.showLockNotice();
    };
    document.addEventListener('pointerlockchange', this.onLockChange);
    document.addEventListener('pointerlockerror', this.onLockError);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.unbind.push(() => {
      document.removeEventListener('pointerlockchange', this.onLockChange);
      document.removeEventListener('pointerlockerror', this.onLockError);
      document.removeEventListener('visibilitychange', this.onVisibility);
    });
  }

  // ---------------------------------------------------------------- netcode
  wireNet() {
    const net = this.net;
    const on = (t, fn) => this.unbind.push(net.on(t, fn));

    on('match:started', (d) => { this.matchId = d.matchId; this.setupMatch(d); });
    on('match:state', (d) => { this.applyMatchState(d); });
    on('player:joined', (d) => { this.ensureRemote(d); });
    on('player:state', (d) => this.applySnapshot(d));
    on('effect:events', (d) => {
      this.effects.handleEvents(d.events, net);
      for (const e of d.events || []) {
        if (e.type === 'shot') audio.shot(e.weapon, 0);
        if (e.type === 'impact') audio.impact();
        if (e.type === 'damage' && e.by === this.hud.mySlot) this.hud.hit();
        if (e.type === 'reloadStart' && e.slot === this.hud.mySlot) this.weaponView.startReload(e.duration);
        if (e.type === 'explosion') audio.explosion();
        if (e.type === 'kill') {
          const killer = this.playerName(e.by);
          const victim = this.playerName(e.slot);
          this.hud.killFeed(killer, victim, e.weapon, e.headshot);
          if (e.by === this.hud.mySlot) audio.kill();
          else if (e.slot === this.hud.mySlot) audio.hit();
        }
      }
    });
    on('round:started', (d) => {
      this.hud.countdown(null);
      this.hud.banner(`ROUND ${d.round}`);
      audio.roundStart();
      this.controller.active = false;
    });
    on('round:live', () => {
      this.hud.banner('FIGHT');
      // If the pause menu is open when the round goes live, keep the player
      // frozen: RESUME restores control (and the lock) via its own gesture.
      const paused = !document.getElementById('pause-menu')?.hidden;
      this.controller.active = !this.spectating && !paused;
      this.requestPointerLock();
    });
    on('round:finished', (d) => {
      this.hud.banner(d.reason === 'forfeit' || d.reason === 'forfeit-disconnect' ? 'ROUND WON — FORFEIT' : 'ROUND ' + d.round + ' OVER');
      this.controller.active = false;
    });
    on('round:suddenDeath', () => this.hud.banner('SUDDEN DEATH'));
    on('match:finished', (d) => this.onMatchFinished(d));
    on('spectator:joined', (d) => { this.spectating = true; this.specTarget = null; document.getElementById('hud-spectator').hidden = false; });
    on('fx:damage', () => {});
    on('$closed', () => { if (this.running) this.hud.banner('RECONNECTING…'); });
    on('welcome', () => { if (this.running && this.hud.banner) this.hud.banner('RECONNECTED'); });
  }

  playerName(slot) {
    if (slot === this.hud.mySlot) return 'YOU';
    const rp = this.remotePlayers.get(slot);
    return rp ? rp.name || 'ENEMY' : 'ENEMY';
  }

  async setupMatch(d) {
    // Map data now arrives WITH the match:started WS message (server embeds
    // it) — no HTTP round trips, so the arena appears immediately even on
    // slow hosting. HTTP fetch kept as a fallback for robustness.
    let mapData = d.mapData || null;
    if (!mapData) {
      const res = await this.net.api('GET', '/maps?mode=' + (d.mode || 'classic'));
      if (res.ok) {
        const version = res.data.maps.find((m) => m.version_id === d.mapVersionId) || res.data.maps[0];
        if (version) {
          const vres = await this.net.api('GET', '/map-versions/' + version.version_id).catch(() => null);
          if (vres && vres.ok) mapData = vres.data.mapData;
        }
      }
    }
    if (!mapData) mapData = this.fallbackMap();
    this.mapData = mapData;
    const built = buildMapScene(this.scene, mapData);
    this.pickups = built.pickups || [];
    await this.controller.buildPrediction(mapData);
    this.remotePlayers.clear();
    this.hud.reset();
    this.hud.setIdentity(this.mySlot ?? 0, d.mode || 'classic');
    this.weaponView.setWeapon('scar', null);
    document.getElementById('screen-game').classList.add('active');
    this.controller.startInputStream();
    // Arena fully built (scene + prediction): tell the server we are ready.
    // It holds the match in waiting_ready until BOTH players signal (bots
    // auto-ready) — before this was sent, every match idled the full 40 s
    // timeout before round 1. Re-sending on reconnect is harmless.
    this.net.send('match:ready', {});
    // We are inside WS-driven async code (post-await): zero chance the
    // browser accepts a pointer-lock request here. Show the capture
    // overlay directly — its click is a user gesture and always works,
    // and no refused request ever reaches the browser console.
    this.showLockNotice();
  }

  fallbackMap() {
    // offline-safe fallback (shouldn't happen with a live server)
    return {
      dimensions: { w: 6, h: 8 },
      objects: [{ id: 'f', kind: 'floor', x: 0, y: -0.1, z: 0, sx: 12, sy: 0.2, sz: 16, rotY: 0, material: 'concrete', solid: true }],
      spawns: [], pickups: [], materials: {},
    };
  }

  applyMatchState(d) {
    this.applySnapshot(d);
    // find my slot
    for (const p of d.players || []) {
      if (p.slot !== this.mySlot) this.ensureRemote(p);
    }
  }

  ensureRemote(p) {
    if (p.slot === this.hud.mySlot) return;
    if (!this.remotePlayers.has(p.slot)) {
      const rp = new RemotePlayer(this.scene, p.slot, p.skin);
      rp.onSnapshot(p);
      this.remotePlayers.set(p.slot, rp);
    }
  }

  applySnapshot(d) {
    if (!d || !Array.isArray(d.players)) return;
    // identify my slot once (first snapshot)
    if (this.hud.mySlot === null) {
      const mine = d.players.find((p) => p.userId === this.net.user?.id);
      if (mine) this.hud.mySlot = mine.slot;
    }
    const me = d.players.find((p) => p.slot === this.hud.mySlot);
    if (me && !this.spectating) {
      this.controller.reconcile(me);
      setClientWeapon(me.weapon || 'scar');
      if (me.weapon && this.weaponView.currentCode !== me.weapon) this.weaponView.setWeapon(me.weapon, null);
      // predicted spawn initial
      if (this.needSpawnInit && me.alive) {
        this.controller.setPredictedSpawn({ x: me.x, y: me.y, z: me.z, yaw: me.yaw });
        this.needSpawnInit = false;
      }
    }
    for (const p of d.players) {
      if (p.slot === this.hud.mySlot && !this.spectating) continue;
      let rp = this.remotePlayers.get(p.slot);
      if (!rp) { rp = new RemotePlayer(this.scene, p.slot, p.skin); this.remotePlayers.set(p.slot, rp); }
      rp.onSnapshot(p);
    }
    this.lastSnapshot = d;
    this.hud.updateFromSnapshot(d);
    this.effects.updateGrenades(d.grenades);
    // countdown display — only the real pre-round countdown (3 s). The
    // waiting_ready phase used to render its whole 40 s timeout as digits,
    // which read as "a long time before the first round".
    if (d.phase === 'countdown') {
      const sec = Math.ceil(d.countdownLeft ?? 0);
      if (sec !== this.lastCountdownSec) {
        this.lastCountdownSec = sec;
        this.hud.countdown(sec > 0 ? sec : '');
        audio.beep(660, 0.07, 0.18);
      }
    } else if (d.phase === 'live') {
      if (this.lastCountdownSec !== -1) { this.hud.countdown(null); this.lastCountdownSec = -1; this.needSpawnInit = true; }
    } else if (this.lastCountdownSec !== -1) {
      this.hud.countdown(null);
      this.lastCountdownSec = -1;
    }
    // pickups visibility
    for (const holder of this.pickups) {
      const state = (d.pickups || []).find((pk) => pk.id === holder.userData.pickupId);
      holder.userData.pickupWeaponMesh.visible = state ? state.ready : true;
      holder.rotation.y += 0.01;
    }
  }

  onMatchFinished(d) {
    this.controller.active = false;
    this.controller.stopInputStream();
    this.hud.banner('MATCH OVER');
    setTimeout(() => {
      document.getElementById('screen-game').classList.remove('active');
      this.hideLockNotice();
      document.exitPointerLock?.();
      this.net.emit('ui:summary', d);
    }, 1400);
  }

  end() {
    this.running = false;
    this.controller.stopInputStream();
    document.getElementById('screen-game').classList.remove('active');
    document.getElementById('pause-menu').hidden = true;
    this.hideLockNotice();
    document.exitPointerLock?.();
    this.net.emit('ui:matchEnded', {});
  }

  // ------------------------------------------------------------------ render
  frame() {
    if (!this.running) { return; }
    requestAnimationFrame(() => this.frame());
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.clock) / 1000);
    this.clock = now;

    const canMove = this.controller.active && this.lastSnapshot?.phase === 'live';
    const ads = !!(this.controller.buttons & BTN.AIM);
    if (!this.spectating) {
      this.controller.predictStep(dt, canMove);
      this.controller.applyCamera();
      const moving = Math.hypot(this.controller.move.x, this.controller.move.y) > 0.1 && canMove;
      this.weaponView.update(dt, ads, moving, now);
      // ADS zoom (camera fov)
      const cfgZoom = this.currentZoom?.() || 1;
      const targetFov = ads ? 75 / (this.weaponView.currentCode === 'sniper' ? 4 : 1.5) : 75;
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 10);
      this.camera.updateProjectionMatrix();
    } else {
      this.updateSpectatorCamera(dt);
    }

    for (const [, rp] of this.remotePlayers) rp.update(dt, now);
    this.effects.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  // ------------------------------------------------------------ spectator
  cycleSpectator() {
    const players = [...this.remotePlayers.values()];
    if (!players.length) return;
    const idx = players.findIndex((p) => p.slot === this.specTarget);
    const next = players[(idx + 1) % players.length];
    this.specTarget = next.slot;
    document.getElementById('spec-follow').textContent = next.name || 'player ' + next.slot;
  }

  updateSpectatorCamera(dt) {
    if (this.specTarget === null) {
      // free orbit over the arena
      const t = performance.now() / 4000;
      const r = 14;
      this.camera.position.set(Math.cos(t) * r, 12, Math.sin(t) * r);
      this.camera.lookAt(0, 1, 0);
    } else {
      const rp = this.remotePlayers.get(this.specTarget);
      if (rp && rp.next) {
        this.camera.position.set(rp.model.position.x, rp.model.position.y + 1.55, rp.model.position.z);
        this.camera.rotation.set(0, rp.model.rotation.y, 0);
        this.camera.rotation.order = 'YXZ';
      }
    }
    void dt;
  }
}
