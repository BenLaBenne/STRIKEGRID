// STRIKEGRID - client/js/player/PlayerController.js
// Local player: input capture (PC + touch), client-side movement PREDICTION
// with Rapier (same constants as the server), input streaming at 30 Hz, and
// gentle reconciliation toward the authoritative server state (spec 16.4).

import * as THREE from '../../assets/libs/three/three.module.js';
import RAPIER from '../../assets/libs/rapier/rapier.es.js';
import { MOVEMENT } from '../../../shared/configs/movement.js';
import { PLAYER, GAME } from '../../../shared/constants/Game.js';
import { BTN } from '../../../shared/schemas/protocol.js';
import { getWeaponConfig } from '../weapons/WeaponDefs.js';

const DEFAULT_KEYS = {
  forward: ['KeyW', 'KeyZ'], back: ['KeyS'], left: ['KeyA', 'KeyQ'], right: ['KeyD'],
  jump: ['Space'], crouch: ['ControlLeft'], run: ['ShiftLeft'], reload: ['KeyR'],
  interact: ['KeyE'], weapon1: ['Digit1'], weapon2: ['Digit2'], menu: ['Escape'],
  grenade: ['KeyG'],
};

export class PlayerController {
  constructor({ camera, net }) {
    this.camera = camera;
    this.net = net;
    this.keys = { ...DEFAULT_KEYS, ...(JSON.parse(localStorage.getItem('sg_keys') || '{}')) };
    this.settings = {
      sensitivity: parseFloat(localStorage.getItem('sg_sens') || '1.0'),
      invertY: localStorage.getItem('sg_inverty') === '1',
      adsSens: 0.6,
    };
    this.yaw = 0;
    this.pitch = 0;
    this.move = { x: 0, y: 0 };
    this.buttons = 0;
    this.seq = 1;
    this.active = false;         // capturing input?
    this.firing = false;
    this.lastFireSent = 0;
    this.lastGrenadeSent = 0;
    this.grenadeType = 'smoke';

    // prediction state
    this.predWorld = null;
    this.predBody = null;
    this.predCollider = null;
    this.predController = null;
    this.predPos = { x: 0, y: 0, z: 0 };
    this.vx = 0; this.vz = 0; this.vy = 0;
    this.grounded = false;
    this.crouching = false;
    this.predTime = 0;

    this.bindEvents();
    this.inputTimer = null;
  }

  bindEvents() {
    document.addEventListener('keydown', (e) => {
      if (!this.active) return;
      if (e.code === 'Escape') return; // menu handled by Game
      this.onKey(e.code, true);
      if (['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyZ', 'Digit1', 'Digit2'].includes(e.code)) e.preventDefault();
    });
    document.addEventListener('keyup', (e) => { if (this.active) this.onKey(e.code, false); });
    document.addEventListener('mousemove', (e) => {
      if (!this.active || document.pointerLockElement == null) return;
      const factor = this.settings.sensitivity * 0.0022;
      this.yaw -= e.movementX * factor;
      this.pitch -= e.movementY * factor * (this.settings.invertY ? -1 : 1);
      const lim = GAME.MAX_PITCH * Math.PI / 180;
      this.pitch = Math.max(-lim, Math.min(lim, this.pitch));
    });
    document.addEventListener('mousedown', (e) => {
      if (!this.active) return;
      if (e.button === 0) this.firing = true;
      if (e.button === 2) this.buttons |= BTN.AIM;
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.firing = false;
      if (e.button === 2) this.buttons &= ~BTN.AIM;
    });
    document.addEventListener('contextmenu', (e) => { if (this.active) e.preventDefault(); });
  }

  onKey(code, down) {
    const k = this.keys;
    let bit = 0;
    if (k.forward.includes(code)) this.move.y = down ? 1 : (this.move.y === 1 ? 0 : this.move.y);
    if (k.back.includes(code)) this.move.y = down ? -1 : (this.move.y === -1 ? 0 : this.move.y);
    if (k.left.includes(code)) this.move.x = down ? -1 : (this.move.x === -1 ? 0 : this.move.x);
    if (k.right.includes(code)) this.move.x = down ? 1 : (this.move.x === 1 ? 0 : this.move.x);
    if (k.jump.includes(code)) bit = BTN.JUMP;
    if (k.crouch.includes(code)) bit = BTN.CROUCH;
    if (k.run.includes(code)) bit = BTN.RUN;
    if (k.interact.includes(code)) bit = BTN.INTERACT;
    if (bit) { if (down) this.buttons |= bit; else this.buttons &= ~bit; }
    if (down) {
      if (k.reload.includes(code)) this.net.send('weapon:reload', {});
      if (k.weapon1.includes(code)) this.net.send('weapon:select', { slot: 0 });
      if (k.weapon2.includes(code)) this.net.send('weapon:select', { slot: 1 });
      if (k.grenade.includes(code)) this.throwGrenade();
    }
  }

  throwGrenade() {
    const now = performance.now();
    if (now - this.lastGrenadeSent < 800) return;
    this.lastGrenadeSent = now;
    this.net.send('grenade:throw', { type: this.grenadeType, yaw: this.yaw, pitch: this.pitch, charge: 0.75 });
  }

  // -------------------------------------------------------------- prediction
  async buildPrediction(mapData) {
    await RAPIER.init();
    if (this.predWorld) { this.predWorld.free && this.predWorld.free(); }
    this.predWorld = new RAPIER.World({ x: 0, y: -MOVEMENT.GRAVITY, z: 0 });
    for (const o of mapData.objects || []) {
      if (o.solid === false || o.kind === 'decor') continue;
      const quat = { x: 0, y: Math.sin((o.rotY || 0) / 2), z: 0, w: Math.cos((o.rotY || 0) / 2) };
      const body = this.predWorld.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(o.x, o.y, o.z).setRotation(quat));
      this.predWorld.createCollider(RAPIER.ColliderDesc.cuboid(o.sx / 2, o.sy / 2, o.sz / 2), body);
    }
    this.predWorld.step();
    this.predBody = this.predWorld.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.predController = this.predWorld.createCharacterController(0.02);
    this.predController.setUp({ x: 0, y: 1, z: 0 });
    this.predController.enableAutostep(0.5, 0.2, true);
    this.predController.enableSnapToGround(0.3);
    this.predController.setApplyImpulsesToDynamicBodies(false);
    this.predCollider = this.predWorld.createCollider(
      RAPIER.ColliderDesc.capsule((PLAYER.HEIGHT - 2 * PLAYER.RADIUS) / 2, PLAYER.RADIUS)
        .setTranslation(0, (PLAYER.HEIGHT - 2 * PLAYER.RADIUS) / 2 + PLAYER.RADIUS, 0), this.predBody);
  }

  setPredictedSpawn(sp) {
    this.predPos = { x: sp.x, y: sp.y + 0.02, z: sp.z };
    this.vx = this.vz = this.vy = 0;
    this.yaw = sp.yaw || 0;
    this.pitch = 0;
    if (this.predBody) this.predBody.setTranslation(sp.x, sp.y + 0.02, sp.z, false);
  }

  // one simulation step of local prediction (called each render frame)
  predictStep(dt, canMove) {
    if (!this.predWorld || !canMove) return;
    // normalize dt into fixed-ish slices
    const steps = Math.max(1, Math.min(4, Math.round(dt / (1 / 60))));
    const sdt = dt / steps;
    for (let i = 0; i < steps; i++) {
      const ads = !!(this.buttons & BTN.AIM);
      const crouchNow = !!(this.buttons & BTN.CROUCH);
      if (crouchNow !== this.crouching) {
        this.crouching = crouchNow;
        const h = crouchNow ? PLAYER.HEIGHT_CROUCHED : PLAYER.HEIGHT;
        this.predWorld.removeCollider(this.predCollider, false);
        this.predCollider = this.predWorld.createCollider(
          RAPIER.ColliderDesc.capsule((h - 2 * PLAYER.RADIUS) / 2, PLAYER.RADIUS)
            .setTranslation(0, (h - 2 * PLAYER.RADIUS) / 2 + PLAYER.RADIUS, 0), this.predBody);
      }
      const speed = crouchNow ? MOVEMENT.CROUCH_SPEED
        : ((this.buttons & BTN.RUN) ? MOVEMENT.RUN_SPEED : MOVEMENT.WALK_SPEED) * (ads ? MOVEMENT.ADS_SPEED_FACTOR : 1);
      const f = { x: -Math.sin(this.yaw), z: -Math.cos(this.yaw) };
      const r = { x: Math.cos(this.yaw), z: -Math.sin(this.yaw) };
      const len = Math.hypot(this.move.x, this.move.y) || 1;
      const tx = ((f.x * this.move.y + r.x * this.move.x) / len) * speed * Math.min(1, len);
      const tz = ((f.z * this.move.y + r.z * this.move.x) / len) * speed * Math.min(1, len);
      const accel = this.grounded ? MOVEMENT.ACCEL_GROUND : MOVEMENT.ACCEL_AIR;
      const maxD = accel * sdt;
      this.vx += Math.max(-maxD, Math.min(maxD, tx - this.vx));
      this.vz += Math.max(-maxD, Math.min(maxD, tz - this.vz));
      if (this.grounded) {
        this.vy = 0;
        if (this.buttons & BTN.JUMP && !this.crouching) { this.vy = MOVEMENT.JUMP_VELOCITY; this.grounded = false; }
      } else {
        this.vy -= MOVEMENT.GRAVITY * sdt;
      }
      const desired = { x: this.vx * sdt, y: this.vy * sdt, z: this.vz * sdt };
      this.predController.computeColliderMovement(this.predCollider, desired);
      const mv = this.predController.computedMovement();
      this.predPos = { x: this.predPos.x + mv.x, y: this.predPos.y + mv.y, z: this.predPos.z + mv.z };
      this.predBody.setNextKinematicTranslation(this.predPos);
      this.grounded = this.predController.computedGrounded();
      this.predWorld.step();
      this.predTime += sdt;
    }
  }

  // reconcile toward authoritative server position (smooth, spec 16.4)
  reconcile(serverPos) {
    if (!serverPos) return;
    const dx = serverPos.x - this.predPos.x;
    const dy = serverPos.y - this.predPos.y;
    const dz = serverPos.z - this.predPos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 0.6) {
      this.predPos = { x: serverPos.x, y: serverPos.y, z: serverPos.z };
      this.vx = this.vz = this.vy = 0;
      if (this.predBody) this.predBody.setTranslation(serverPos.x, serverPos.y, serverPos.z, false);
    } else {
      const k = 0.18;
      this.predPos.x += dx * k; this.predPos.y += dy * k; this.predPos.z += dz * k;
    }
  }

  // -------------------------------------------------------------- streaming
  startInputStream() {
    if (this.inputTimer) return;
    this.inputTimer = setInterval(() => {
      if (!this.active) return;
      const buttons = this.buttons | (this.firing ? BTN.FIRE : 0);
      this.net.send('player:input', {
        seq: ++this.seq, dt: 1 / GAME.TICK_RATE,
        moveX: this.move.x, moveY: this.move.y,
        yaw: this.yaw, pitch: this.pitch, buttons,
      });
      // fire intents at the weapon's own cadence (server still validates)
      if (this.firing) {
        const cfg = getWeaponConfig();
        const interval = cfg ? 60 / cfg.rateOfFire : 0.1;
        const now = performance.now();
        if (now - this.lastFireSent >= interval * 1000 * 0.95) {
          this.lastFireSent = now;
          this.net.send('weapon:fire', { yaw: this.yaw, pitch: this.pitch });
        }
      }
    }, 1000 / GAME.TICK_RATE);
  }

  stopInputStream() { if (this.inputTimer) { clearInterval(this.inputTimer); this.inputTimer = null; } }

  applyCamera(eyeLerp = 1) {
    const h = this.crouching ? PLAYER.EYE_HEIGHT_CROUCHED : PLAYER.EYE_HEIGHT;
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    const targetEye = this.predPos.y + h;
    this._eyeY = this._eyeY === undefined ? targetEye : this._eyeY + (targetEye - this._eyeY) * eyeLerp;
    this.camera.position.set(this.predPos.x, this._eyeY, this.predPos.z);
  }

  eyePos() {
    const h = this.crouching ? PLAYER.EYE_HEIGHT_CROUCHED : PLAYER.EYE_HEIGHT;
    return new THREE.Vector3(this.predPos.x, this.predPos.y + h, this.predPos.z);
  }

  aimDir() {
    const cp = Math.cos(this.pitch);
    return new THREE.Vector3(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }
}
