// STRIKEGRID - client/js/core/Renderer.js
// WebGL renderer factory with quality presets (spec 22: adjustable quality).

import * as THREE from '../../assets/libs/three/three.module.js';

export function createRenderer(canvas) {
  const quality = localStorage.getItem('sg_quality') || 'medium';
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === 'high' });
  renderer.setPixelRatio(quality === 'high' ? Math.min(2, devicePixelRatio) : quality === 'medium' ? 1.25 : 0.8);
  renderer.shadowMap.enabled = quality !== 'low';
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  return renderer;
}
