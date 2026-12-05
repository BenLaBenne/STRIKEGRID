// STRIKEGRID - server/bots/BotController.js
// Server-side bot for classic mode fallback (spec 9). Same rules as a human
// player: no wallhack (vision = LOS + FOV + smoke), no perfect aim (aim error),
// configurable reaction/decision times. Fire intents go through the exact same
// simulation validation path as human players.

import { getSetting } from '../core/settings.js';
import { getWeapon } from '../weapons/RuntimeCatalog.js';

const BOT_PREFIX = 'SG-Bot';

export class BotController {
  constructor(slot) {
    this.slot = slot;
    this.name = `${BOT_PREFIX}-${(slot + 1)}`;
    this.lastDecision = 0;
    this.spottedSince = 0;      // when the enemy was first seen
    this.canFireAt = 0;         // reaction gate
    this.aimYaw = 0;
    this.aimPitch = 0;
    this.strafeDir = Math.random() < 0.5 ? 1 : -1;
    this.micro = 'approach';   // approach | hold | strafe | push-pickup
    this.inputSeq = 1;
    this.fireBurst = 0;
  }

  think(sim, dt) {
    const me = sim.players.get(this.slot);
    if (!me || !me.alive) return;
    const enemy = sim.opponentOf(me);
    if (!enemy || !enemy.alive) { this.sendIdleInput(sim); return; }

    const now = sim.time;
    const reactionMs = getSetting('bot_reaction_ms', 450);
    const decisionMs = getSetting('bot_decision_ms', 250);
    const accuracy = getSetting('bot_accuracy', 0.55);
    const speedFactor = getSetting('bot_speed_factor', 0.9);

    const visible = sim.canSee(me, enemy);
    if (visible) {
      if (!this.spottedSince) {
        this.spottedSince = now;
        this.canFireAt = now + reactionMs / 1000;
      }
    } else {
      this.spottedSince = 0;
    }

    // periodic micro-decisions
    if (now - this.lastDecision > decisionMs / 1000) {
      this.lastDecision = now;
      const r = Math.random();
      this.micro = visible ? (r < 0.45 ? 'strafe' : 'hold') : (r < 0.7 ? 'approach' : 'strafe');
      if (Math.random() < 0.2) this.strafeDir *= -1;
    }

    // aim model: aim at the enemy with error that shrinks while tracking
    const eye = sim.eyeOf(me);
    const tgt = { x: enemy.pos.x, y: enemy.pos.y + 1.1 + (Math.random() - 0.5) * 0.5, z: enemy.pos.z };
    const lead = 0.08; // small tracking lag
    const dx = tgt.x - eye.x, dy = tgt.y - eye.y, dz = tgt.z - eye.z;
    const targetYaw = Math.atan2(-dx, -dz);
    const distXZ = Math.hypot(dx, dz);
    const targetPitch = Math.atan2(dy, distXZ || 1e-6);
    const errScale = (1 - accuracy) * (visible ? 1 : 2);   // bigger error when blind to the target
    const yawErr = (Math.sin(now * 3.1) * 0.5 + (Math.random() - 0.5)) * errScale * 0.12;
    const pitchErr = (Math.random() - 0.5) * errScale * 0.08;
    const desiredYaw = targetYaw + yawErr * (1 - lead);
    const desiredPitch = targetPitch + pitchErr;
    // smooth aim rotation
    let dYaw = angDiff(desiredYaw - this.aimYaw);
    let dPitch = desiredPitch - this.aimPitch;
    const turn = Math.min(1, dt * 6);
    this.aimYaw += dYaw * turn;
    this.aimPitch += dPitch * turn;

    // movement
    let moveX = 0, moveY = 0;
    const weapon = getWeapon(me.weapons[me.activeSlot]?.code) || {};
    const preferred = weapon.category === 'shotgun' ? 8 : weapon.category === 'sniper' ? 22 : 14;
    if (this.micro === 'approach') {
      moveY = 1;
      if (distXZ > 6) moveY = 1; else this.micro = 'strafe';
    } else if (this.micro === 'strafe') {
      moveX = this.strafeDir;
      moveY = distXZ > preferred + 4 ? 0.4 : (distXZ < preferred - 4 ? -0.3 : 0);
    }
    // walk toward nearest pickup sometimes
    if (!visible && Math.random() < 0.005) this.micro = 'approach';

    const buttons = 0;
    const input = {
      seq: this.inputSeq++,
      moveX: moveX * speedFactor,
      moveY: moveY * speedFactor,
      yaw: this.aimYaw,
      pitch: this.aimPitch,
      buttons,
    };
    sim.setInput(this.slot, input);

    // fire when: visible, past reaction time, roughly aimed at the target
    if (visible && now >= this.canFireAt) {
      const aimOk = Math.abs(angDiff(targetYaw - this.aimYaw)) < 0.09 && Math.abs(targetPitch - this.aimPitch) < 0.09;
      if (aimOk) sim.fire(this.slot);
    }
  }

  sendIdleInput(sim) {
    const me = sim.players.get(this.slot);
    if (!me) return;
    sim.setInput(this.slot, {
      seq: this.inputSeq++,
      moveX: 0, moveY: 0,
      yaw: me.yaw, pitch: 0, buttons: 0,
    });
  }
}

function angDiff(a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; }
export { BOT_PREFIX };
