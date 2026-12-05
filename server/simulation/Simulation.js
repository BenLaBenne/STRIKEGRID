// STRIKEGRID - server/simulation/Simulation.js
// The authoritative combat simulation for one match. The server owns ALL
// results (spec 16.3): clients only send input intents; this module decides
// movement (Rapier), shots, damage, armor, grenades, pickups, eliminations.

import { PhysicsWorld } from './PhysicsWorld.js';
import { MOVEMENT } from '../../shared/configs/movement.js';
import { PLAYER, GAME } from '../../shared/constants/Game.js';
import { GRENADES, GRENADE_LIMITS } from '../../shared/configs/grenades.js';
import { BTN } from '../../shared/schemas/protocol.js';
import { getWeapon } from '../weapons/RuntimeCatalog.js';
import { getSetting } from '../core/settings.js';

const DEG = Math.PI / 180;
const MAX_PITCH = GAME.MAX_PITCH * DEG;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function aimDirection(yaw, pitch) {
  const cp = Math.cos(pitch);
  return { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp };
}

export class Simulation {
  constructor({ mapData, players, seed }) {
    this.mapData = mapData;
    this.seed = seed >>> 0;
    this.rand = mulberry32(this.seed);
    this.time = 0;                       // deterministic sim clock (s)
    this.players = new Map();             // slot -> state
    this.bullets = [];
    this.grenades = [];
    this.zones = [];                      // smoke / fire zones
    this.pickups = (mapData.pickups || []).map((p, i) => ({
      id: p.id || 'p' + i, weaponCode: p.weaponCode,
      x: p.x, y: p.y, z: p.z, readyAt: 0, held: false,
    }));
    this.effects = [];                    // visual events drained each tick
    this.eliminations = [];               // combat log for the match
    for (const spec of players) this.addPlayer(spec);
  }

  async init() {
    this.phys = new PhysicsWorld();
    await this.phys.build(this.mapData.objects || []);
    for (const p of this.players.values()) this.spawnPlayerBody(p);
    return this;
  }

  // ---------------------------------------------------------------- setup
  addPlayer({ slot, userId, name, isBot, loadout, skin }) {
    const weapons = [];
    for (const code of [loadout.weapon1, loadout.weapon2]) {
      const cfg = code ? getWeapon(code) : null;
      if (cfg && cfg.enabled) weapons.push({ code: cfg.code, ammo: cfg.magazineSize, reserve: cfg.reserveAmmo ?? cfg.magazineSize * 3 });
    }
    if (!weapons.length) {
      const cfg = getWeapon('scar');
      weapons.push({ code: cfg.code, ammo: cfg.magazineSize, reserve: cfg.reserveAmmo });
    }
    const grenades = {};
    for (const g of (loadout.grenades || []).slice(0, GRENADE_LIMITS.total)) {
      if (GRENADES[g]) grenades[g] = (grenades[g] || 0) + 1;
    }
    this.players.set(slot, {
      slot, userId, name, isBot, skin,
      pos: { x: 0, y: 0, z: 0 }, vx: 0, vz: 0, vy: 0,
      yaw: 0, pitch: 0, grounded: false, crouching: false,
      health: getSetting('base_health', GAME.BASE_HEALTH),
      armor: getSetting('base_armor', GAME.BASE_ARMOR),
      alive: true,
      weapons, activeSlot: 0,
      cooldownUntil: 0, reloadingUntil: 0, reloadSlot: -1, switchUntil: 0,
      bloom: 1,
      blindUntil: 0,
      grenades,
      input: { seq: 0, moveX: 0, moveY: 0, yaw: 0, pitch: 0, buttons: 0 },
      lastInputSeq: 0,
      kills: 0, damageDealt: 0,
      collider: null,
    });
  }

  spawnPlayerBody(p) {
    const char = this.phys.addPlayerCharacter();
    p.body = char.body;
    p.controller = char.controller;
    p.collider = this.phys.attachPlayerCollider(p.body, PLAYER.HEIGHT, PLAYER.RADIUS);
  }

  // called by Match at each round start (random sides, spec 3.1)
  resetRound(spawns) {
    this.time = 0;
    this.bullets = [];
    this.grenades = [];
    this.zones = [];
    this.effects = [];
    this.rand = mulberry32(this.seed + (this.roundNumber || 0) * 7919);
    for (const p of this.players.values()) {
      const sp = spawns[p.slot] || spawns[0];
      p.pos = { x: sp.x, y: sp.y + 0.02, z: sp.z };
      p.body.setTranslation(sp.x, sp.y + 0.02, sp.z, false);
      p.yaw = sp.yaw || 0; p.pitch = 0;
      p.vx = 0; p.vz = 0; p.vy = 0;
      p.health = getSetting('base_health', GAME.BASE_HEALTH);
      p.armor = getSetting('base_armor', GAME.BASE_ARMOR);   // full armor each round (spec 6.7)
      p.alive = true;
      p.crouching = false;
      p.blindUntil = 0;
      p.cooldownUntil = 0; p.reloadingUntil = 0; p.reloadSlot = -1; p.switchUntil = 0; p.bloom = 1;
      for (const w of p.weapons) {
        const cfg = getWeapon(w.code);
        w.ammo = cfg ? cfg.magazineSize : 30;
        w.reserve = cfg ? (cfg.reserveAmmo ?? 90) : 90;
      }
      if (p.collider) this.phys.removeCollider(p.collider);
      p.collider = this.phys.attachPlayerCollider(p.body, PLAYER.HEIGHT, PLAYER.RADIUS);
      p.input = { seq: 0, moveX: 0, moveY: 0, yaw: p.yaw, pitch: 0, buttons: 0 };
    }
    for (const pk of this.pickups) { pk.readyAt = 0; pk.held = false; }
  }

  // ---------------------------------------------------------------- inputs
  setInput(slot, input) {
    const p = this.players.get(slot);
    if (!p || !input) return;
    p.input = {
      seq: input.seq | 0,
      moveX: clamp(input.moveX || 0, -1, 1),
      moveY: clamp(input.moveY || 0, -1, 1),
      yaw: clampAng(input.yaw || 0),
      pitch: clamp(input.pitch || 0, -MAX_PITCH, MAX_PITCH),
      buttons: (input.buttons || 0) & BUTTON_MASK_SAFE,
    };
    p.lastInputSeq = p.input.seq;
  }

  // ------------------------------------------------------------- weapons
  fire(slot) {
    const p = this.players.get(slot);
    if (!p || !p.alive || this.time < p.cooldownUntil || this.time < p.switchUntil) return;
    if (this.time < p.reloadingUntil) return;
    const w = p.weapons[p.activeSlot];
    if (!w) return;
    const cfg = getWeapon(w.code);
    if (!cfg || !cfg.enabled) return;
    if (w.ammo <= 0) { this.reload(slot); return; }   // auto reload on empty (spec 6.3)

    const eye = this.eyeOf(p);
    const aimY = p.input.yaw, aimP = p.input.pitch;
    const ads = !!(p.input.buttons & BTN.AIM);
    const baseSpread = (ads ? cfg.adsSpread : cfg.spread) * p.bloom;
    const pellets = cfg.pellets || 1;

    for (let i = 0; i < pellets; i++) {
      const dir = jitterDir(aimDirection(aimY, aimP), baseSpread, this.rand);
      if (cfg.fireType === 'projectile') {
        this.spawnBullet(p, eye, dir, cfg);
      } else {
        this.hitscan(p, eye, dir, cfg, w);
      }
    }
    w.ammo--;
    p.cooldownUntil = this.time + 60 / Math.max(1, cfg.rateOfFire);
    p.bloom = Math.min(2.5, p.bloom + cfg.recoil * 0.08);
    p.pitch = clamp(p.pitch + cfg.recoil * 0.0042, -MAX_PITCH, MAX_PITCH);
    this.effects.push({ type: 'shot', slot: p.slot, weapon: w.code, muzzle: eye, ads });
    if (w.ammo <= 0) this.reload(slot);
  }

  hitscan(p, eye, dir, cfg, w) {
    const exclude = p.collider;
    const hit = this.phys.raycast(eye, dir, cfg.range + 1, exclude);
    // Player colliders are resolved ANALYTICALLY (head sphere + body capsule);
    // a Rapier hit on a player capsule must not shadow the hitbox math.
    const wallHit = hit && hit.userData.kind === 'map' ? hit : null;
    const enemy = this.opponentOf(p);
    let endPoint = null;
    let hitPlayer = false;

    if (enemy && enemy.alive) {
      // analytic capsule/head intersection, compared against the wall ray
      const t = this.rayVsPlayer(eye, dir, enemy);
      if (t && (!wallHit || t.toi < wallHit.timeOfImpact)) {
        hitPlayer = true;
        endPoint = t.point;
        const headshot = t.head;
        const dist = t.toi;
        const falloff = dist <= (cfg.falloffStart ?? cfg.range) ? 1
          : Math.max(cfg.damageFalloff ?? 0.5, 1 - (dist - (cfg.falloffStart ?? cfg.range)) / Math.max(1e-6, (cfg.range - (cfg.falloffStart ?? cfg.range))) * (1 - (cfg.damageFalloff ?? 0.5)));
        let dmg = cfg.damage * falloff;
        if (headshot) dmg *= (cfg.headMultiplier ?? GAME.HEAD_MULTIPLIER_DEFAULT);
        this.applyDamage(enemy, p, dmg, w.code, headshot, t.point, 'bullet');
      }
    }
    if (!hitPlayer && wallHit) {
      endPoint = wallHit.point;
      this.effects.push({ type: 'impact', p: wallHit.point, wall: true });
    }
    if (!endPoint) endPoint = { x: eye.x + dir.x * cfg.range, y: eye.y + dir.y * cfg.range, z: eye.z + dir.z * cfg.range };
    this.effects.push({ type: 'tracer', from: eye, to: endPoint });
  }

  rayVsPlayer(origin, dir, target) {
    const headC = { x: target.pos.x, y: target.pos.y + GAME.HITBOX_HEAD_Y, z: target.pos.z };
    const bodyA = { x: target.pos.x, y: target.pos.y + PLAYER.RADIUS, z: target.pos.z };
    const bodyB = { x: target.pos.x, y: target.pos.y + GAME.HITBOX_HEAD_Y - 0.15, z: target.pos.z };
    const th = raySphere(origin, dir, headC, GAME.HITBOX_HEAD_RADIUS);
    const tb = rayCapsule(origin, dir, bodyA, bodyB, GAME.HITBOX_BODY_HALF_W);
    if (th !== null && (tb === null || th <= tb)) return { toi: th, point: pt(origin, dir, th), head: true };
    if (tb !== null) return { toi: tb, point: pt(origin, dir, tb), head: false };
    return null;
  }

  spawnBullet(p, eye, dir, cfg) {
    const speed = cfg.projectileSpeed || 100;
    const body = this.phys.addDynamicBall(eye, 0.04, 2.5, 0.05, 0.05, { x: dir.x * speed, y: dir.y * speed, z: dir.z * speed });
    const id = 'b' + Math.floor(this.rand() * 1e9);
    this.bullets.push({ id, body, owner: p.slot, weaponCode: cfg.code, born: this.time, prev: { ...eye }, dmg: cfg.damage, headMult: cfg.headMultiplier ?? 1.5, speed });
    return id;
  }

  reload(slot) {
    const p = this.players.get(slot);
    if (!p || !p.alive || this.time < p.reloadingUntil) return;
    const w = p.weapons[p.activeSlot];
    if (!w) return;
    const cfg = getWeapon(w.code);
    if (w.ammo >= cfg.magazineSize || w.reserve <= 0) return;
    p.reloadingUntil = this.time + cfg.reloadTime;
    p.reloadSlot = p.activeSlot;
    this.effects.push({ type: 'reloadStart', slot: p.slot, duration: cfg.reloadTime });
  }

  selectWeapon(slot, idx) {
    const p = this.players.get(slot);
    if (!p || !p.alive || (idx !== 0 && idx !== 1)) return;
    if (!p.weapons[idx] || idx === p.activeSlot) return;
    p.activeSlot = idx;
    p.reloadingUntil = 0;
    p.reloadSlot = -1;    // switching cancels the reload
    p.cooldownUntil = Math.max(p.cooldownUntil, this.time);
    p.switchUntil = this.time + 0.35;
    this.effects.push({ type: 'weaponSwitch', slot: p.slot, weapon: p.weapons[idx].code });
  }

  throwGrenade(slot, { type, yaw, pitch, charge }) {
    const p = this.players.get(slot);
    if (!p || !p.alive) return;
    if (!GRENADES[type]) return;
    if ((p.grenades[type] || 0) <= 0) return;
    p.grenades[type]--;
    const eye = this.eyeOf(p);
    const dir = aimDirection(yaw, pitch);
    const spd = GRENADES[type].throwSpeed * (0.55 + 0.45 * clamp(charge || 0.5, 0, 1));
    const body = this.phys.addDynamicBall(eye, 0.09, 2, 0.35, 0.8, { x: dir.x * spd, y: dir.y * spd + 1.5, z: dir.z * spd });
    const id = 'g' + Math.floor(this.rand() * 1e9);
    this.grenades.push({ id, body, type, owner: p.slot, thrown: this.time, fuse: this.time + GRENADES[type].fuseTime });
    this.effects.push({ type: 'grenadeThrown', slot: p.slot, kind: type, from: eye });
  }

  interact(slot) {
    const p = this.players.get(slot);
    if (!p || !p.alive) return;
    for (const pk of this.pickups) {
      if (pk.held || this.time < pk.readyAt) continue;
      const d = Math.hypot(pk.x - p.pos.x, pk.z - p.pos.z);
      if (d < 1.4 && Math.abs(pk.y - (p.pos.y + 1)) < 1.6) { this.takePickup(p, pk); break; }
    }
  }

  takePickup(p, pk) {
    const haveIdx = p.weapons.findIndex((w) => w.code === pk.weaponCode);
    const cfg = getWeapon(pk.weaponCode);
    if (!cfg || !cfg.enabled) return;
    if (haveIdx >= 0) {
      // already carrying: refill its ammo
      p.weapons[haveIdx].ammo = cfg.magazineSize;
      p.weapons[haveIdx].reserve = cfg.reserveAmmo ?? 90;
    } else if (p.weapons.length < 2) {
      p.weapons.push({ code: cfg.code, ammo: cfg.magazineSize, reserve: cfg.reserveAmmo ?? 90 });
      this.effects.push({ type: 'weaponSwitch', slot: p.slot, weapon: cfg.code });
    } else {
      // replace the active weapon (spec 6.4 - weapons can be picked up/replaced)
      p.weapons[p.activeSlot] = { code: cfg.code, ammo: cfg.magazineSize, reserve: cfg.reserveAmmo ?? 90 };
      this.effects.push({ type: 'weaponSwitch', slot: p.slot, weapon: cfg.code });
    }
    p.cooldownUntil = Math.max(p.cooldownUntil, this.time + 0.35);
    pk.held = false; pk.readyAt = this.time + 30;   // respawn after 30 s
    this.effects.push({ type: 'pickup', id: pk.id, weaponCode: cfg.code, slot: p.slot, respawnAt: this.time + 30 });
  }

  // ------------------------------------------------------------- damage
  applyDamage(target, attacker, dmg, weaponCode, headshot, point, source) {
    if (!target.alive || dmg <= 0) return;
    const absorbRatio = getSetting('armor_absorb_ratio', GAME.ARMOR_ABSORB_RATIO);
    const absorbed = Math.min(target.armor, dmg * absorbRatio);
    target.armor -= absorbed;
    const hpDmg = dmg - absorbed;
    target.health -= hpDmg;
    if (attacker) attacker.damageDealt += dmg;
    this.effects.push({ type: 'damage', slot: target.slot, by: attacker ? attacker.slot : -1, dmg: Math.round(dmg * 10) / 10, hpDmg: Math.round(hpDmg * 10) / 10, armorAbsorbed: Math.round(absorbed * 10) / 10, headshot: !!headshot, point, weapon: weaponCode, source });
    if (target.health <= 0) {
      target.health = 0;
      target.alive = false;
      if (attacker) attacker.kills++;
      this.eliminations.push({ tick: Math.round(this.time * GAME.TICK_RATE), victim: target.slot, killer: attacker ? attacker.slot : -1, weapon: weaponCode, headshot: !!headshot, source });
      this.effects.push({ type: 'kill', slot: target.slot, by: attacker ? attacker.slot : -1, weapon: weaponCode, headshot: !!headshot, point });
    }
  }

  // ------------------------------------------------------------- tick
  tick(dt, phase) {
    this.time += dt;
    const live = phase === 'live';
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      this.movePlayer(p, dt, live);
      this.tickWeaponTimers(p);
    }
    // exactly ONE world step per simulation tick: applies kinematic character
    // moves + integrates projectiles / grenades dynamics.
    this.phys.step();
    this.tickBullets(dt);
    this.tickGrenades(dt);
    this.tickZones(dt);
    // bloom decay
    for (const p of this.players.values()) p.bloom = Math.max(1, p.bloom - dt * 1.8);
  }

  movePlayer(p, dt, live) {
    const input = p.input;
    const crouchNow = live && !!(input.buttons & BTN.CROUCH);
    if (crouchNow !== p.crouching) {
      p.crouching = crouchNow;
      const height = p.crouching ? PLAYER.HEIGHT_CROUCHED : PLAYER.HEIGHT;
      this.phys.removeCollider(p.collider);
      p.collider = this.phys.attachPlayerCollider(p.body, height, PLAYER.RADIUS);
    }
    const blind = this.time < p.blindUntil;
    const moveX = blind ? 0 : (live ? input.moveX : 0);
    const moveY = blind ? 0 : (live ? input.moveY : 0);
    const speed = p.crouching ? MOVEMENT.CROUCH_SPEED
      : (live && !!(input.buttons & BTN.RUN) ? MOVEMENT.RUN_SPEED : MOVEMENT.WALK_SPEED)
      * ((live && !!(input.buttons & BTN.AIM)) ? MOVEMENT.ADS_SPEED_FACTOR : 1);
    const f = { x: -Math.sin(p.yaw), z: -Math.cos(p.yaw) };
    const r = { x: Math.cos(p.yaw), z: -Math.sin(p.yaw) };
    const len = Math.hypot(moveX, moveY) || 1;
    const tx = ((f.x * moveY + r.x * moveX) / len) * speed * Math.min(1, len);
    const tz = ((f.z * moveY + r.z * moveX) / len) * speed * Math.min(1, len);
    const accel = p.grounded ? MOVEMENT.ACCEL_GROUND : MOVEMENT.ACCEL_AIR;
    const maxD = accel * dt;
    p.vx += clamp(tx - p.vx, -maxD, maxD);
    p.vz += clamp(tz - p.vz, -maxD, maxD);

    if (p.grounded) {
      p.vy = 0;
      if (live && !!(input.buttons & BTN.JUMP) && !p.crouching) {
        p.vy = MOVEMENT.JUMP_VELOCITY;
        p.grounded = false;
      }
    } else {
      p.vy -= MOVEMENT.GRAVITY * dt;
    }
    const desired = { x: p.vx * dt, y: p.vy * dt, z: p.vz * dt };
    const { next, grounded } = this.phys.moveCharacter(p.controller, p.body, p.collider, desired, p.pos);
    p.pos = next;
    p.grounded = grounded;
    p.yaw = input.yaw;
    p.pitch = input.pitch;
  }

  tickWeaponTimers(p) {
    if (p.reloadSlot >= 0 && this.time >= p.reloadingUntil) {
      const w = p.weapons[p.reloadSlot];
      if (w) {
        const cfg = getWeapon(w.code);
        const need = cfg.magazineSize - w.ammo;
        const take = Math.min(need, w.reserve);
        w.ammo += take; w.reserve -= take;
      }
      p.reloadSlot = -1;
      this.effects.push({ type: 'reloadDone', slot: p.slot });
    }
  }

  tickBullets(dt) {
    const remaining = [];
    for (const b of this.bullets) {
      // positions were integrated by the single world.step() of this tick
      const pos = bodyPos(b.body);
      const seg = { x: pos.x - b.prev.x, y: pos.y - b.prev.y, z: pos.z - b.prev.z };
      const segLen = Math.hypot(seg.x, seg.y, seg.z);
      let consumed = false;
      if (segLen > 1e-6) {
        const dir = { x: seg.x / segLen, y: seg.y / segLen, z: seg.z / segLen };
        // player hit first
        for (const p of this.players.values()) {
          if (!p.alive || p.slot === b.owner) continue;
          const t = this.rayVsPlayer(b.prev, dir, p);
          if (t && t.toi <= segLen) {
            const attacker = this.players.get(b.owner);
            this.applyDamage(p, attacker, b.dmg, b.weaponCode, t.head, t.point, 'bullet');
            this.effects.push({ type: 'tracer', from: b.prev, to: t.point });
            this.effects.push({ type: 'impact', p: t.point, blood: true });
            consumed = true;
            break;
          }
        }
        if (!consumed) {
          const owner = this.players.get(b.owner);
          const wallHitRaw = this.phys.raycast(b.prev, dir, segLen, owner ? owner.collider : undefined);
          // player colliders are resolved analytically; only map geometry stops bullets
          if (wallHitRaw && wallHitRaw.userData.kind === 'map') {
            const wallHit = wallHitRaw;
            this.effects.push({ type: 'impact', p: wallHit.point, wall: true });
            this.effects.push({ type: 'tracer', from: b.prev, to: wallHit.point });
            consumed = true;
          }
        }
      }
      if (!consumed && this.time - b.born < 2.5) remaining.push(b);
      else this.phys.removeBody(b.body);
    }
    this.bullets = remaining;
  }

  tickGrenades(dt) {
    const remaining = [];
    for (const g of this.grenades) {
      if (this.time >= g.fuse) {
        this.detonate(g);
        this.phys.removeBody(g.body);
      } else remaining.push(g);
    }
    this.grenades = remaining;
  }

  detonate(g) {
    const pos = bodyPos(g.body);
    const cfg = GRENADES[g.type];
    const owner = this.players.get(g.owner);
    if (g.type === 'smoke') {
      this.zones.push({ id: 'z' + Math.floor(this.rand() * 1e9), type: 'smoke', x: pos.x, y: pos.y, z: pos.z, radius: cfg.radius, until: this.time + cfg.duration });
      this.effects.push({ type: 'smoke', p: pos, radius: cfg.radius, duration: cfg.duration });
    } else if (g.type === 'fire') {
      this.zones.push({ id: 'z' + Math.floor(this.rand() * 1e9), type: 'fire', x: pos.x, y: pos.y, z: pos.z, radius: cfg.radius, until: this.time + cfg.duration, dps: cfg.damage });
      this.effects.push({ type: 'fire', p: pos, radius: cfg.radius, duration: cfg.duration });
    } else if (g.type === 'flash') {
      this.effects.push({ type: 'flash', p: pos, radius: cfg.radius });
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        const eye = this.eyeOf(p);
        const d = Math.hypot(eye.x - pos.x, eye.y - pos.y, eye.z - pos.z);
        if (d > cfg.radius) continue;
        if (!this.phys.hasLineOfSight(pos, eye)) continue;
        const dirTo = { x: (pos.x - eye.x) / d, y: (pos.y - eye.y) / d, z: (pos.z - eye.z) / d };
        const look = aimDirection(p.yaw, p.pitch);
        const facing = look.x * dirTo.x + look.y * dirTo.y + look.z * dirTo.z;  // +1 = looking straight at the flash
        if (facing < -0.2) continue;          // clearly looking away: little effect
        const strength = (facing + 0.2) / 1.2 * (1 - (d / cfg.radius) * 0.4);
        p.blindUntil = Math.max(p.blindUntil, this.time + cfg.duration * clamp(strength, 0.1, 1));
      }
    } else if (g.type === 'explosive') {
      this.effects.push({ type: 'explosion', p: pos, radius: cfg.radius });
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        const eye = this.eyeOf(p);
        const d = Math.hypot(eye.x - pos.x, eye.y - pos.y, eye.z - pos.z);
        if (d > cfg.radius) continue;
        if (!this.phys.hasLineOfSight(pos, eye)) continue;
        const dmg = cfg.damage * clamp(1 - d / cfg.radius, 0.15, 1);
        this.applyDamage(p, owner, dmg, 'grenade_explosive', false, eye, 'explosion');
      }
    }
  }

  tickZones(dt) {
    this.zones = this.zones.filter((z) => z.until > this.time);
    for (const z of this.zones) {
      if (z.type !== 'fire') continue;
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        const d = Math.hypot(p.pos.x - z.x, p.pos.z - z.z);
        if (d < z.radius) this.applyDamage(p, null, z.dps * dt, 'grenade_fire', false, this.eyeOf(p), 'fire');
      }
    }
  }

  // ---------------------------------------------------------------- vision (bots)
  canSee(a, b) {
    if (!a.alive || !b.alive) return false;
    if (this.time < a.blindUntil) return false;
    const from = this.eyeOf(a);
    const to = this.eyeOf(b);
    const d = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    if (d < 0.001) return true;
    const dir = { x: (to.x - from.x) / d, y: (to.y - from.y) / d, z: (to.z - from.z) / d };
    // smoke blocks vision
    for (const z of this.zones) {
      if (z.type !== 'smoke') continue;
      if (segSphere(from, dir, d, { x: z.x, y: z.y + 0.8, z: z.z }, z.radius)) return false;
    }
    const look = aimDirection(a.yaw, a.pitch);
    const facing = look.x * dir.x + look.y * dir.y + look.z * dir.z;
    if (facing < Math.cos(55 * DEG) && d > 3) return false;   // ~110 deg FOV
    return this.phys.hasLineOfSight(from, to, a.collider);
  }

  // ---------------------------------------------------------------- snapshot
  snapshotFor(slot) {
    const me = this.players.get(slot);
    const players = [...this.players.values()].map((p) => {
      const w = p.weapons[p.activeSlot];
      const pub = {
        slot: p.slot, userId: p.userId, name: p.name, isBot: p.isBot, skin: p.skin,
        x: r3(p.pos.x), y: r3(p.pos.y), z: r3(p.pos.z),
        yaw: r4(p.yaw), pitch: r4(p.pitch),
        alive: p.alive, crouched: p.crouching, blinded: this.time < p.blindUntil,
        weapon: w ? w.code : null, reloading: this.time < p.reloadingUntil,
        kills: p.kills,
      };
      // own player gets private combat state (spec 16.4: no secret info leaks)
      if (me && p.slot === slot) {
        pub.health = Math.round(p.health);
        pub.armor = Math.round(p.armor);
        pub.ammo = w ? w.ammo : 0;
        pub.reserve = w ? w.reserve : 0;
        pub.grenades = { ...p.grenades };
      }
      return pub;
    });
    return {
      t: Math.round(this.time * 1000) / 1000,
      players,
      bullets: this.bullets.map((b) => { const p = bodyPos(b.body); return { id: b.id, x: r3(p.x), y: r3(p.y), z: r3(p.z) }; }),
      grenades: this.grenades.map((g) => { const p = bodyPos(g.body); return { id: g.id, x: r3(p.x), y: r3(p.y), z: r3(p.z), type: g.type }; }),
      zones: this.zones.map((z) => ({ id: z.id, type: z.type, x: r3(z.x), y: r3(z.y), z: r3(z.z), r: z.radius })),
      pickups: this.pickups.map((pk) => ({ id: pk.id, weaponCode: pk.weaponCode, ready: this.time >= pk.readyAt && !pk.held })),
      // effects are broadcast separately (effect:events) by the match loop
    };
  }

  snapshotPublic() {
    // spectator variant: full scoreboard but same visibility as broadcast
    const players = [...this.players.values()].map((p) => {
      const w = p.weapons[p.activeSlot];
      return {
        slot: p.slot, userId: p.userId, name: p.name, isBot: p.isBot, skin: p.skin,
        x: r3(p.pos.x), y: r3(p.pos.y), z: r3(p.pos.z), yaw: r4(p.yaw), pitch: r4(p.pitch),
        alive: p.alive, crouched: p.crouching, weapon: w ? w.code : null, health: Math.round(p.health), armor: Math.round(p.armor), kills: p.kills,
      };
    });
    return {
      t: Math.round(this.time * 1000) / 1000,
      players,
      bullets: this.bullets.map((b) => { const p = bodyPos(b.body); return { id: b.id, x: r3(p.x), y: r3(p.y), z: r3(p.z) }; }),
      grenades: this.grenades.map((g) => { const p = bodyPos(g.body); return { id: g.id, x: r3(p.x), y: r3(p.y), z: r3(p.z), type: g.type }; }),
      zones: this.zones.map((z) => ({ id: z.id, type: z.type, x: r3(z.x), y: r3(z.y), z: r3(z.z), r: z.radius })),
      pickups: this.pickups.map((pk) => ({ id: pk.id, weaponCode: pk.weaponCode, ready: this.time >= pk.readyAt && !pk.held })),
    };
  }

  drainEffects() {
    const out = this.effects;
    this.effects = [];
    return out;
  }

  eyeOf(p) {
    const h = p.crouching ? PLAYER.EYE_HEIGHT_CROUCHED : PLAYER.EYE_HEIGHT;
    return { x: p.pos.x, y: p.pos.y + h, z: p.pos.z };
  }

  opponentOf(p) {
    for (const q of this.players.values()) if (q.slot !== p.slot) return q;
    return null;
  }

  dispose() {
    for (const b of this.bullets) try { this.phys.removeBody(b.body); } catch {}
    for (const g of this.grenades) try { this.phys.removeBody(g.body); } catch {}
    this.bullets = []; this.grenades = []; this.zones = [];
    this.phys?.dispose();
  }
}

// ------------------------------------------------------------------ math
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
const BUTTON_MASK_SAFE = 0xFF;   // all input buttons accepted at sim level
function clampAng(a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; }
function r3(v) { return Math.round(v * 1000) / 1000; }
function r4(v) { return Math.round(v * 10000) / 10000; }
function pt(o, d, t) { return { x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t }; }
function bodyPos(b) { const t = b.translation(); return { x: t.x, y: t.y, z: t.z }; }

function jitterDir(dir, spreadRad, rand) {
  if (spreadRad <= 0) return dir;
  const ang = rand() * Math.PI * 2;
  const r = Math.sqrt(rand()) * spreadRad;
  // perpendicular basis
  let up = Math.abs(dir.y) > 0.99 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
  const rx = up.y * dir.z - up.z * dir.y, ry = up.z * dir.x - up.x * dir.z, rz = up.x * dir.y - up.y * dir.x;
  const rl = Math.hypot(rx, ry, rz) || 1;
  const px = { x: rx / rl, y: ry / rl, z: rz / rl };
  const qx = { x: px.y * dir.z - px.z * dir.y, y: px.z * dir.x - px.x * dir.z, z: px.x * dir.y - px.y * dir.x };
  const ca = Math.cos(ang) * r, sa = Math.sin(ang) * r;
  return {
    x: dir.x + px.x * ca + qx.x * sa,
    y: dir.y + px.y * ca + qx.y * sa,
    z: dir.z + px.z * ca + qx.z * sa,
  };
}

function raySphere(o, d, c, r) {
  const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - cc;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : null;
}

function rayCapsule(o, d, a, b, r) {
  // Vertical-capsule exact ray test: the capsule is the set of points whose
  // horizontal distance to the axis <= r AND y within [a.y, b.y] (cylinder
  // part; end caps covered by the separate head sphere + generous radius).
  const cx = a.x, cz = a.z, y1 = a.y, y2 = b.y;
  const ox = o.x - cx, oz = o.z - cz;
  const dx = d.x, dz = d.z, dy = d.y;
  const A = dx * dx + dz * dz;
  const B = 2 * (ox * dx + oz * dz);
  const C = ox * ox + oz * oz - r * r;

  // horizontal interval [tHa, tHb] where the ray is inside the infinite cylinder
  let hLo = -Infinity, hHi = Infinity, hasHorizontal = false;
  if (A > 1e-9) {
    const disc = B * B - 4 * A * C;
    if (disc < 0) return null;          // never crosses the cylinder
    const sq = Math.sqrt(disc);
    hLo = (-B - sq) / (2 * A);
    hHi = (-B + sq) / (2 * A);
    hasHorizontal = true;
  } else if (C > 0) {
    return null;                        // parallel & outside
  }

  // vertical interval [tVa, tVb] where y(t) in [y1, y2]
  let vLo = -Infinity, vHi = Infinity;
  if (Math.abs(dy) > 1e-9) {
    const t1 = (y1 - o.y) / dy;
    const t2 = (y2 - o.y) / dy;
    vLo = Math.min(t1, t2);
    vHi = Math.max(t1, t2);
  } else if (o.y < y1 || o.y > y2) {
    return null;                        // horizontal ray outside the band
  }

  const enter = Math.max(hLo, vLo);
  const exit = Math.min(hHi, vHi);
  if (enter > exit || exit < 0) return null;
  return Math.max(enter, 0);
}

function segSphere(o, d, len, c, r) {
  const t = raySphere(o, d, c, r);
  return t !== null && t <= len;
}

export { clamp };
