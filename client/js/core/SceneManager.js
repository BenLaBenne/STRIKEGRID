// STRIKEGRID - client/js/core/SceneManager.js
// Scene, atmosphere and lighting setup.

import * as THREE from '../../assets/libs/three/three.module.js';

export function createScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0e1216);
  scene.fog = new THREE.Fog(0x0e1216, 40, 120);
  scene.add(new THREE.HemisphereLight(0xcfd6dc, 0x20262b, 0.9));
  const dir = new THREE.DirectionalLight(0xffeedd, 1.0);
  dir.position.set(10, 18, 8);
  dir.castShadow = true;
  dir.shadow.mapSize.set(1024, 1024);
  dir.shadow.camera.left = -20; dir.shadow.camera.right = 20;
  dir.shadow.camera.top = 20; dir.shadow.camera.bottom = -20;
  scene.add(dir);
  const fill = new THREE.DirectionalLight(0x9fb8cc, 0.35);
  fill.position.set(-10, 8, -8);
  scene.add(fill);
  return scene;
}
