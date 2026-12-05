// STRIKEGRID - server/simulation/PhysicsWorld.js
// Rapier wrapper: static map colliders, kinematic character controllers with
// autostep/snap-to-ground, dynamic bodies for projectiles & grenades, raycasts.

import { RAPIER, rapierReady } from './rapier.js';
import { MOVEMENT } from '../../shared/configs/movement.js';

const DEG = Math.PI / 180;

export class PhysicsWorld {
  constructor() { this.world = null; this.userData = new Map(); /* colliderHandle -> data */ }

  async build(mapObjects) {
    await rapierReady();
    this.world = new RAPIER.World({ x: 0, y: -MOVEMENT.GRAVITY, z: 0 });
    for (const o of mapObjects) {
      if (o.solid === false || o.kind === 'decor') continue;   // decor is visual-only; floors/walls/obstacles collide
      const quat = rotYQuaternion(o.rotY || 0);
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(o.x, o.y, o.z).setRotation(quat)
      );
      const col = this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(o.sx / 2, o.sy / 2, o.sz / 2), body
      );
      this.userData.set(col.handle, { kind: 'map', id: o.id });
    }
    // one step so the broadphase is ready before the first query
    this.world.step();
    return this;
  }

  // ---- characters ---------------------------------------------------------
  addPlayerCharacter() {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    const controller = this.world.createCharacterController(0.02);
    controller.setUp({ x: 0, y: 1, z: 0 });
    controller.enableAutostep(0.5, 0.2, true);
    controller.enableSnapToGround(0.3);
    controller.setMaxSlopeClimbAngle(50 * DEG);
    controller.setMinSlopeSlideAngle(30 * DEG);
    controller.setApplyImpulsesToDynamicBodies(false);
    return { body, controller };
  }

  attachPlayerCollider(body, totalHeight, radius) {
    const halfHeight = Math.max(0, (totalHeight - 2 * radius) / 2);
    const centerY = halfHeight + radius;
    const col = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(halfHeight, radius).setTranslation(0, centerY, 0), body
    );
    this.userData.set(col.handle, { kind: 'player' });
    return col;
  }

  removeCollider(col) {
    this.userData.delete(col.handle);
    this.world.removeCollider(col, false);
  }

  moveCharacter(controller, body, collider, desired, currentPos) {
    controller.computeColliderMovement(collider, desired);
    const mv = controller.computedMovement();
    const next = { x: currentPos.x + mv.x, y: currentPos.y + mv.y, z: currentPos.z + mv.z };
    body.setNextKinematicTranslation(next);
    return { next, grounded: controller.computedGrounded() };
  }

  // ---- dynamics (projectiles / grenades) -----------------------------------
  addDynamicBall(pos, radius, density, restitution, friction, velocity) {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setCcdEnabled(true)
        .setLinearDamping(0.01)
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.ball(radius).setDensity(density).setRestitution(restitution).setFriction(friction), body
    );
    body.setLinvel(velocity);
    return body;
  }

  removeBody(body) { this.world.removeRigidBody(body); }

  step() { this.world.step(); }

  // ---- queries ---------------------------------------------------------------
  // Returns { hitUserData, timeOfImpact, point } | null. excludeCollider optional.
  raycast(origin, dir, maxToi, excludeCollider) {
    const ray = new RAPIER.Ray(origin, dir);
    const hit = this.world.castRay(ray, maxToi, true, undefined, undefined, excludeCollider || undefined, undefined, undefined);
    if (!hit) return null;
    const ud = this.userData.get(hit.collider.handle) || { kind: 'unknown' };
    return {
      userData: ud,
      collider: hit.collider,
      timeOfImpact: hit.timeOfImpact,
      point: { x: origin.x + dir.x * hit.timeOfImpact, y: origin.y + dir.y * hit.timeOfImpact, z: origin.z + dir.z * hit.timeOfImpact },
    };
  }

  // Line of sight between two points (optionally excluding one collider).
  // Hitting a PLAYER collider means the ray REACHED that player - a player
  // body is not an occluder. Only map geometry blocks vision.
  hasLineOfSight(from, to, excludeCollider) {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1e-6) return true;
    const dir = { x: dx / dist, y: dy / dist, z: dz / dist };
    const hit = this.raycast(from, dir, dist, excludeCollider);
    if (!hit) return true;
    if (hit.userData.kind === 'player') return true;   // reached the target
    return hit.timeOfImpact >= dist - 0.08;
  }

  dispose() {
    // Rapier worlds are GC'd; drop references.
    this.userData.clear();
    this.world = null;
  }
}

export function rotYQuaternion(angle) {
  const half = angle / 2;
  return { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) };
}
