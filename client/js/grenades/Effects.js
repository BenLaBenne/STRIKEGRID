// STRIKEGRID - client/js/grenades/Effects.js
// Visual-only combat effects driven by server 'effect:events' batches.
// These are cosmetic; the server decides everything (spec 6.2).

import * as THREE from '../../assets/libs/three/three.module.js';

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.tracers = [];
    this.impacts = [];
    this.smokes = [];
    this.fires = [];
    this.flashes = [];
    this.grenades = new Map();
  }

  handleEvents(events, net) {
    for (const e of events || []) {
      switch (e.type) {
        case 'tracer': this.tracer(e.from, e.to); break;
        case 'impact': this.impact(e.p); break;
        case 'shot': /* handled by weapon view + audio */ break;
        case 'damage': if (net) net.emit('fx:damage', e); break;
        case 'kill': if (net) net.emit('fx:kill', e); break;
        case 'smoke': this.smoke(e.p, e.radius, e.duration); break;
        case 'fire': this.fireZone(e.p, e.radius, e.duration); break;
        case 'flash': this.flashBurst(e.p, e.radius); break;
        case 'explosion': this.explosion(e.p, e.radius); break;
        case 'grenadeThrown': this.spawnGrenadeMesh(e); break;
        case 'pickup': break;
        case 'reloadStart': if (net) net.emit('fx:reload', e); break;
        default: break;
      }
    }
  }

  tracer(from, to) {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(from.x, from.y, from.z),
      new THREE.Vector3(to.x, to.y, to.z),
    ]);
    const mat = new THREE.LineBasicMaterial({ color: 0xffe6b0, transparent: true, opacity: 0.9 });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.tracers.push({ obj: line, life: 0.09 });
  }

  impact(p) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.07, 5, 5),
      new THREE.MeshBasicMaterial({ color: 0xcccccc, transparent: true, opacity: 0.85 }));
    mesh.position.set(p.x, p.y, p.z);
    this.scene.add(mesh);
    this.impacts.push({ obj: mesh, life: 0.35 });
  }

  smoke(p, radius, duration) {
    const group = new THREE.Group();
    for (let i = 0; i < 14; i++) {
      const s = radius * (0.5 + Math.random() * 0.5);
      const puff = new THREE.Mesh(
        new THREE.SphereGeometry(s, 7, 7),
        new THREE.MeshBasicMaterial({ color: 0x9aa5ad, transparent: true, opacity: 0.62, depthWrite: false })
      );
      puff.position.set(
        p.x + (Math.random() - 0.5) * radius * 1.3,
        p.y + Math.random() * radius * 0.8,
        p.z + (Math.random() - 0.5) * radius * 1.3);
      group.add(puff);
    }
    this.scene.add(group);
    this.smokes.push({ obj: group, life: duration || 12, total: duration || 12 });
  }

  fireZone(p, radius, duration) {
    const group = new THREE.Group();
    for (let i = 0; i < 10; i++) {
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.25 + Math.random() * 0.2, 0.9 + Math.random(), 6),
        new THREE.MeshBasicMaterial({ color: i % 2 ? 0xff7b2e : 0xffc23e, transparent: true, opacity: 0.75, depthWrite: false })
      );
      flame.position.set(p.x + (Math.random() - 0.5) * radius * 1.6, 0.45 + Math.random() * 0.4, p.z + (Math.random() - 0.5) * radius * 1.6);
      group.add(flame);
    }
    this.scene.add(group);
    this.fires.push({ obj: group, life: duration || 6, total: duration || 6 });
  }

  flashBurst(p, radius) {
    const light = new THREE.PointLight(0xffffff, 8, radius * 3);
    light.position.set(p.x, p.y, p.z);
    this.scene.add(light);
    this.flashes.push({ obj: light, life: 0.5 });
  }

  explosion(p, radius) {
    const flash = new THREE.PointLight(0xffa040, 12, radius * 4);
    flash.position.set(p.x, p.y, p.z);
    this.scene.add(flash);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.5, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xffb050, transparent: true, opacity: 0.7 }));
    ball.position.set(p.x, p.y, p.z);
    this.scene.add(ball);
    this.impacts.push({ obj: ball, life: 0.4, grow: radius });
    this.flashes.push({ obj: flash, life: 0.4 });
  }

  spawnGrenadeMesh(e) {
    // actual position comes from snapshots; this is the throw FX
    void e;
  }

  updateGrenades(list) {
    for (const g of list || []) {
      if (!this.grenades.has(g.id)) {
        const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8),
          new THREE.MeshStandardMaterial({ color: g.type === 'flash' ? 0xd8e0e6 : g.type === 'fire' ? 0xb5501e : g.type === 'smoke' ? 0x7c8b96 : 0x2e2e2e, roughness: 0.6, metalness: 0.4 }));
        this.scene.add(mesh);
        this.grenades.set(g.id, mesh);
      }
      const mesh = this.grenades.get(g.id);
      mesh.position.set(g.x, g.y, g.z);
    }
    for (const [id, mesh] of this.grenades) {
      if (!list || !list.some((g) => g.id === id)) {
        this.scene.remove(mesh);
        this.grenades.delete(id);
      }
    }
  }

  update(dt) {
    const decay = (arr, fn) => {
      for (let i = arr.length - 1; i >= 0; i--) {
        const t = arr[i];
        t.life -= dt;
        fn(t);
        if (t.life <= 0) { this.scene.remove(t.obj); arr.splice(i, 1); }
      }
    };
    decay(this.tracers, (t) => { t.obj.material.opacity = t.life * 10; });
    decay(this.impacts, (t) => {
      t.obj.material.opacity = Math.max(0, t.life * 2.5);
      if (t.grow) t.obj.scale.multiplyScalar(1 + dt * 4);
    });
    decay(this.flashes, (t) => { t.obj.intensity = Math.max(0, t.life * 16); });
    decay(this.smokes, (t) => {
      const p = t.life / t.total;
      t.obj.children.forEach((c) => { c.material.opacity = 0.62 * Math.min(1, p * 3); });
    });
    decay(this.fires, (t) => {
      const p = t.life / t.total;
      t.obj.children.forEach((c, i) => { c.material.opacity = 0.75 * Math.min(1, p * 2) * (0.7 + 0.3 * Math.sin(performance.now() / 90 + i)); });
    });
  }

  clear() {
    for (const arr of [this.tracers, this.impacts, this.flashes, this.smokes, this.fires]) {
      for (const t of arr) this.scene.remove(t.obj);
      arr.length = 0;
    }
    for (const [, mesh] of this.grenades) this.scene.remove(mesh);
    this.grenades.clear();
  }
}
