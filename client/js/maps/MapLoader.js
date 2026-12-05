// STRIKEGRID - client/js/maps/MapLoader.js
// Builds the Three.js scene from mapData (same contract as the server).

import * as THREE from '../../assets/libs/three/three.module.js';
import { MAP } from '../../../shared/configs/maps.js';

export function buildMapScene(scene, mapData) {
  const group = new THREE.Group();
  const materials = new Map();
  const getMaterial = (name) => {
    if (materials.has(name)) return materials.get(name);
    const params = mapData.materials?.[name] || MAP.MATERIALS[name] || MAP.MATERIALS.concrete;
    const color = typeof params.color === 'number' ? params.color : parseInt(params.color, 16);
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      roughness: params.roughness ?? 0.85,
      metalness: params.metalness ?? 0.05,
    });
    materials.set(name, mat);
    return mat;
  };

  for (const o of mapData.objects || []) {
    const geo = new THREE.BoxGeometry(o.sx, o.sy, o.sz);
    const mesh = new THREE.Mesh(geo, getMaterial(o.material));
    mesh.position.set(o.x, o.y, o.z);
    mesh.rotation.y = o.rotY || 0;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.objId = o.id;
    group.add(mesh);
    if (o.kind === 'wall' || o.kind === 'obstacle') {
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x0a0e11, transparent: true, opacity: 0.35 }));
      edges.position.copy(mesh.position);
      edges.rotation.copy(mesh.rotation);
      group.add(edges);
    }
  }

  // pickups (weapons on the ground)
  for (const pk of mapData.pickups || []) {
    const holder = new THREE.Group();
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, 0.08, 12), new THREE.MeshStandardMaterial({ color: 0x2d363d, roughness: 0.7 }));
    holder.add(pad);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.6, 8, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xff9d2e, transparent: true, opacity: 0.16, side: THREE.DoubleSide }));
    beam.position.y = 0.9;
    holder.add(beam);
    const weaponMesh = buildWeaponMesh(pk.weaponCode);
    weaponMesh.position.y = 0.75;
    weaponMesh.rotation.y = Math.PI / 4;
    weaponMesh.userData.pickupWeapon = true;
    holder.add(weaponMesh);
    holder.position.set(pk.x, pk.y - 0.55, pk.z);
    holder.userData.pickupId = pk.id;
    holder.userData.pickupWeaponMesh = weaponMesh;
    group.add(holder);
  }

  scene.add(group);
  return { group, pickups: group.children.filter((c) => c.userData.pickupId) };
}

// shared low-poly weapon mesh factory (used by pickups + viewmodel)
export function buildWeaponMesh(code, skinColors) {
  const g = new THREE.Group();
  const c = skinColors || { body: 0x3f464c, accent: 0x22262a };
  const body = new THREE.MeshStandardMaterial({ color: c.body, roughness: 0.55, metalness: 0.45 });
  const accent = new THREE.MeshStandardMaterial({ color: c.accent, roughness: 0.4, metalness: 0.6 });
  const isShotgun = code === 'shotgun';
  const isSniper = code === 'sniper';
  const isSmg = code === 'smg';
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.11, isSniper ? 0.75 : isShotgun ? 0.55 : 0.45), body);
  receiver.position.z = -0.05;
  g.add(receiver);
  const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, isSniper ? 0.6 : 0.3), accent);
  barrel.position.z = isSniper ? -0.7 : -0.45;
  barrel.position.y = 0.02;
  g.add(barrel);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.08), accent);
  grip.position.set(0, -0.12, 0.08);
  g.add(grip);
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.05, isSmg ? 0.28 : 0.16, 0.09), accent);
  mag.position.set(0, -0.12, -0.05);
  g.add(mag);
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.09, isSmg ? 0.12 : 0.22), body);
  stock.position.set(0, -0.01, 0.28);
  g.add(stock);
  if (isSniper) {
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 10), accent);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.1, -0.1);
    g.add(scope);
  }
  if (isShotgun) {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.5, 8), accent);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, -0.045, -0.3);
    g.add(tube);
  }
  g.userData.isWeapon = true;
  return g;
}

export function buildArenaLights(scene) {
  const hemi = new THREE.HemisphereLight(0xcfd6dc, 0x20262b, 0.85);
  scene.add(hemi);
  const dir = new THREE.DirectionalLight(0xffeedd, 1.15);
  dir.position.set(8, 14, 6);
  dir.castShadow = true;
  dir.shadow.mapSize.set(1024, 1024);
  dir.shadow.camera.left = -20; dir.shadow.camera.right = 20;
  dir.shadow.camera.top = 20; dir.shadow.camera.bottom = -20;
  scene.add(dir);
  const fill = new THREE.DirectionalLight(0x9fb8cc, 0.35);
  fill.position.set(-10, 8, -8);
  scene.add(fill);
}
