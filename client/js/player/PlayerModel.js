// STRIKEGRID - client/js/player/PlayerModel.js
// Procedural low-poly humanoid (spec 5.1: enemies as full 3D models).
// Cosmetics: skin colors only - hitboxes never change (spec 6.8).

import * as THREE from '../../assets/libs/three/three.module.js';

export function buildPlayerModel(skin) {
  const colors = skin?.colors || { body: 0x5d6b74, accent: 0x39424a };
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: colors.body, roughness: 0.8, metalness: 0.08 });
  const accentMat = new THREE.MeshStandardMaterial({ color: colors.accent, roughness: 0.7, metalness: 0.15 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xd8b89a, roughness: 0.85 });
  const visorMat = new THREE.MeshStandardMaterial({ color: 0x10161a, roughness: 0.2, metalness: 0.8 });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.62, 0.3), bodyMat);
  torso.position.y = 1.12;
  g.add(torso);
  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.34, 0.34), accentMat);
  vest.position.y = 1.18;
  g.add(vest);
  const hips = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.28), accentMat);
  hips.position.y = 0.78;
  g.add(hips);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 0.26), headMat);
  head.position.y = 1.6;
  g.add(head);
  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.3), accentMat);
  helmet.position.y = 1.7;
  g.add(helmet);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.02), visorMat);
  visor.position.set(0, 1.62, -0.14);
  g.add(visor);

  const mkLimb = (w, h, x, y) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), bodyMat);
    m.position.set(x, y, 0);
    return m;
  };
  const legL = mkLimb(0.16, 0.72, -0.12, 0.36);
  const legR = mkLimb(0.16, 0.72, 0.12, 0.36);
  g.add(legL, legR);
  const armL = mkLimb(0.13, 0.55, -0.33, 1.12);
  const armR = mkLimb(0.13, 0.55, 0.33, 1.12);
  armL.rotation.x = -0.5;
  armR.rotation.x = -0.5;
  g.add(armL, armR);

  // simple gun held in right arm
  const gun = new THREE.Group();
  const gunBody = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.5), accentMat);
  gunBody.position.z = -0.2;
  gun.add(gunBody);
  gun.position.set(0.22, 1.15, -0.25);
  g.add(gun);

  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
  g.userData.limbs = { legL, legR, armL, armR, torso, head };
  return g;
}

// walk animation (procedural)
export function animatePlayer(model, speed, t) {
  const limbs = model.userData.limbs;
  if (!limbs) return;
  const swing = Math.sin(t * 9) * Math.min(1, speed / 4.5) * 0.55;
  limbs.legL.rotation.x = swing;
  limbs.legR.rotation.x = -swing;
  limbs.armL.rotation.x = -0.5 - swing * 0.5;
  limbs.armR.rotation.x = -0.5 + swing * 0.5;
  if (speed < 0.1) {
    limbs.legL.rotation.x = 0; limbs.legR.rotation.x = 0;
    limbs.armL.rotation.x = -0.5; limbs.armR.rotation.x = -0.5;
  }
}
