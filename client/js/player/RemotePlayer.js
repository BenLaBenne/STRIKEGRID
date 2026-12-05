// STRIKEGRID - client/js/player/RemotePlayer.js
// Enemy representation: full 3D model (spec 5.1) + snapshot interpolation.

import * as THREE from '../../assets/libs/three/three.module.js';
import { buildPlayerModel, animatePlayer } from './PlayerModel.js';

export class RemotePlayer {
  constructor(scene, slot, skin) {
    this.slot = slot;
    this.model = buildPlayerModel(skin);
    this.model.visible = false;
    scene.add(this.model);
    this.prev = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
    this.next = null;
    this.animT = 0;
    this.alive = true;
  }

  onSnapshot(p) {
    this.prev = this.next ? { ...this.next } : { ...p };
    this.next = { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch };
    const wasAlive = this.alive;
    this.alive = p.alive;
    if (wasAlive && !p.alive) this.deathAnim = 1;
    if (!wasAlive && p.alive) this.deathAnim = 0;
    this.name = p.name;
  }

  update(dt, renderTime) {
    if (!this.next) return;
    // interpolate toward the latest snapshot position
    const k = Math.min(1, dt * 14);
    const model = this.model;
    model.position.x += (this.next.x - model.position.x) * k;
    model.position.y += (this.next.y - model.position.y) * k;
    model.position.z += (this.next.z - model.position.z) * k;
    let dyaw = this.next.yaw - model.rotation.y;
    while (dyaw > Math.PI) dyaw -= 2 * Math.PI;
    while (dyaw < -Math.PI) dyaw += 2 * Math.PI;
    model.rotation.y += dyaw * k;
    model.visible = this.alive;
    // animation: speed estimate from movement
    const moved = Math.hypot(this.next.x - this.prev.x, this.next.z - this.prev.z);
    const speed = moved * 30; // approx m/s between snapshots
    this.animT += dt;
    animatePlayer(model, speed, this.animT);
  }

  dispose(scene) { scene.remove(this.model); }
}
