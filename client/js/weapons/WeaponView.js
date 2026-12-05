// STRIKEGRID - client/js/weapons/WeaponView.js
// First-person viewmodel: procedural weapon + muzzle flash + recoil/sway +
// reload animation. Cosmetic skins recolor it (spec 6.8: cosmetics only).

import * as THREE from '../../assets/libs/three/three.module.js';
import { buildWeaponMesh } from '../maps/MapLoader.js';

export class WeaponView {
  constructor(camera, scene) {
    this.camera = camera;
    this.scene = scene;
    this.holder = new THREE.Group();
    this.holder.renderOrder = 999;
    scene.add(this.holder);
    this.weapon = null;
    this.recoil = 0;
    this.swayT = 0;
    this.reloadT = 0;
    this.muzzle = new THREE.PointLight(0xffc788, 0, 6);
    this.holder.add(this.muzzle);
    this.flash = new THREE.Mesh(
      new THREE.SphereGeometry(0.06, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0 })
    );
    this.holder.add(this.flash);
    this.lastSkin = null;
    this.adsBlend = 0;   // 0 hip, 1 ads
  }

  setWeapon(code, skinColors) {
    if (this.weapon) this.holder.remove(this.weapon);
    this.weapon = buildWeaponMesh(code, skinColors);
    // viewmodel faces -Z (camera forward)
    this.weapon.rotation.y = Math.PI;
    this.holder.add(this.weapon);
    this.currentCode = code;
  }

  kick() { this.recoil = 1; this.muzzle.intensity = 2.2; this.flash.material.opacity = 0.9; }
  startReload(dur) { this.reloadT = Math.max(this.reloadT, 0.001); this.reloadDur = dur; }

  update(dt, ads, moving, time) {
    this.adsBlend += ((ads ? 1 : 0) - this.adsBlend) * Math.min(1, dt * 10);
    this.recoil = Math.max(0, this.recoil - dt * 8);
    this.muzzle.intensity = Math.max(0, this.muzzle.intensity - dt * 18);
    this.flash.material.opacity = Math.max(0, this.flash.material.opacity - dt * 10);
    this.swayT += dt * (moving ? 7 : 1.6);

    const hip = { x: 0.22, y: -0.2, z: -0.38 };
    const adsPos = { x: 0, y: -0.115, z: -0.24 };
    const bob = moving ? Math.sin(this.swayT) * 0.012 : Math.sin(this.swayT) * 0.003;
    const bobY = moving ? Math.abs(Math.cos(this.swayT)) * 0.012 : 0;
    let reloadDip = 0;
    if (this.reloadT > 0) {
      this.reloadT += dt;
      const p = Math.min(1, this.reloadT / (this.reloadDur || 2.2));
      reloadDip = Math.sin(p * Math.PI) * 0.22;
      if (p >= 1) this.reloadT = 0;
    }
    this.holder.position.set(
      hip.x + (adsPos.x - hip.x) * this.adsBlend + bob,
      hip.y + (adsPos.y - hip.y) * this.adsBlend - bobY - this.recoil * 0.03 - reloadDip,
      hip.z + (adsPos.z - hip.z) * this.adsBlend + this.recoil * 0.06
    );
    this.holder.rotation.set(
      -this.recoil * 0.09 + (this.reloadT > 0 ? Math.sin((this.reloadT / (this.reloadDur || 2.2)) * Math.PI) * 0.7 : 0),
      (1 - this.adsBlend) * 0.04,
      (1 - this.adsBlend) * Math.sin(this.swayT * 0.5) * 0.015
    );
    // muzzle flash + light sit at the barrel tip
    const tip = this.weapon ? new THREE.Vector3(-0.0, 0.02, -0.45 * (this.currentCode === 'sniper' ? 1.4 : 1)) : null;
    if (tip) {
      this.muzzle.position.copy(tip);
      this.flash.position.copy(tip);
    }
    this.holder.visible = true;
  }

  // viewmodel FOV differs per ADS state
  applyToCamera(camera) {
    void camera;
  }
}
