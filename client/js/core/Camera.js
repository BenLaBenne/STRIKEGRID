// STRIKEGRID - client/js/core/Camera.js
// FPS perspective camera (first person, eye height applied by the controller).

import * as THREE from '../../assets/libs/three/three.module.js';

export function createCamera() {
  const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 300);
  camera.rotation.order = 'YXZ';
  return camera;
}
