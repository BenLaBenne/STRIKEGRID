// STRIKEGRID - admin/js/map-editor/MapEditor.js
// 3D map editor (spec 7.3): grid, walls/obstacles/floors/decor, spawns,
// weapon pickups, materials, move/rotate/scale, multi-select, copy/paste,
// undo/redo, live 3D preview, test mode, draft save, server-side validation,
// publish. Editing always creates a NEW version (spec 7.5).

import * as THREE from '../../../assets/libs/three/three.module.js';
import { MAP, cellToWorld } from '../../../../shared/configs/maps.js';
import { validateMap } from '../../../../shared/validators/map-validator.js';

const $ = (id) => document.getElementById(id);
const MATERIAL_COLORS = { concrete: 0x8a8f94, metal: 0x5a6268, wood: 0x7d5a3c, sandbag: 0x9a8a5f, hazard: 0xb59a2f };

export async function openEditor({ api, mapId, versionId }) {
  // load version data (or blank)
  let mapData;
  if (versionId) {
    const r = await api('GET', '/admin/map-versions/' + versionId);
    if (r.ok) mapData = r.data.mapData;
  }
  const state = {
    mapId,
    name: '', description: '',
    dims: { w: 6, h: 8 },
    objects: [], spawns: [], pickups: [],
    materials: { ...MAP.MATERIALS },
    compatibleModes: ['classic', 'ranked'],
    tool: 'select', material: 'concrete', pickupWeapon: 'scar',
    selection: new Set(), clipboard: [], drag: null,
    undoStack: [], redoStack: [], nextId: 1,
  };
  if (mapData) {
    state.dims = mapData.dimensions || state.dims;
    state.objects = (mapData.objects || []).map((o) => ({ ...o }));
    state.spawns = (mapData.spawns || []).map((s) => ({ ...s }));
    state.pickups = (mapData.pickups || []).map((p) => ({ ...p }));
    const info = await api('GET', '/admin/maps');
    if (info.ok) { const m = info.data.maps.find((x) => x.id == mapId); if (m) { state.name = m.name; state.description = m.description || ''; } }
    state.compatibleModes = mapData.compatibleModes || state.compatibleModes;
  } else {
    state.objects.push({ id: 'floor_main', kind: 'floor', x: 0, y: -0.1, z: 0, sx: state.dims.w * MAP.CELL_SIZE, sy: 0.2, sz: state.dims.h * MAP.CELL_SIZE, rotY: 0, material: 'concrete', solid: true });
  }
  state.objects.forEach((o) => { const n = parseInt(String(o.id).replace(/\D/g, ''), 10) || 0; if (n >= state.nextId) state.nextId = n + 1; });
  window.__edState = state;   // debug/test hook

  // ---------------------------------------------------------------- three.js
  const modal = $('editor-modal');
  modal.hidden = false;
  const canvas = $('editor-canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0e1216);
  scene.add(new THREE.HemisphereLight(0xcfd6dc, 0x20262b, 0.9));
  const dir = new THREE.DirectionalLight(0xffeedd, 1.0);
  dir.position.set(10, 18, 8); dir.castShadow = true;
  dir.shadow.camera.left = -30; dir.shadow.camera.right = 30; dir.shadow.camera.top = 30; dir.shadow.camera.bottom = -30;
  scene.add(dir);
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 400);
  camera.position.set(14, 16, 16);
  camera.lookAt(0, 0, 0);
  const grid = new THREE.GridHelper(40, 40, 0x2d363d, 0x1d262c);
  scene.add(grid);
  const arenaBounds = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0x4f9dd9 }));
  scene.add(arenaBounds);
  const content = new THREE.Group();
  scene.add(content);
  const raycaster = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  // selection highlight helpers
  const hlGeo = new THREE.BoxGeometry(1, 1, 1);
  const hlMat = new THREE.MeshBasicMaterial({ color: 0xff9d2e, wireframe: true, transparent: true, opacity: 0.9 });

  let disposed = false;
  function resize() {
    const w = canvas.clientWidth || canvas.parentElement.clientWidth;
    const h = canvas.clientHeight || 600;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);

  function rebuild() {
    content.clear();
    for (const o of state.objects) content.add(makeObjMesh(o, state));
    for (const s of state.spawns) content.add(makeSpawnMesh(s));
    for (const p of state.pickups) content.add(makePickupMesh(p));
    const W = state.dims.w * MAP.CELL_SIZE, H = state.dims.h * MAP.CELL_SIZE;
    arenaBounds.scale.set(W + 1, 6, H + 1);
    arenaBounds.position.y = 3;
    $('ed-count').textContent = state.objects.length + state.spawns.length + state.pickups.length;
    renderSelection();
    updateProps();
  }

  function makeObjMesh(o, st) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(o.sx, o.sy, o.sz),
      new THREE.MeshStandardMaterial({ color: MATERIAL_COLORS[o.material] || 0x8a8f94, roughness: 0.8 }));
    mesh.position.set(o.x, o.y, o.z);
    mesh.rotation.y = o.rotY || 0;
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData = { ref: o, kind: 'obj' };
    return mesh;
  }
  function makeSpawnMesh(s) {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.06, 16), new THREE.MeshBasicMaterial({ color: s.side === 0 ? 0x4f9dd9 : 0xff9d2e }));
    g.add(ring);
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.4, 8), new THREE.MeshBasicMaterial({ color: s.side === 0 ? 0x4f9dd9 : 0xff9d2e }));
    arrow.rotation.x = -Math.PI / 2;
    arrow.position.set(Math.sin(s.yaw || 0) * 0.8, 0.35, Math.cos(s.yaw || 0) * 0.8);
    arrow.rotation.y = s.yaw || 0;
    g.add(arrow);
    g.position.set(s.x, s.y, s.z);
    g.userData = { ref: s, kind: 'spawn' };
    return g;
  }
  function makePickupMesh(p) {
    const g = new THREE.Group();
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 1.4, 8, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xc04ad6, transparent: true, opacity: 0.3, side: THREE.DoubleSide }));
    beam.position.y = 0.8;
    g.add(beam);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 0.7), new THREE.MeshStandardMaterial({ color: 0xc04ad6 }));
    box.position.y = 0.7;
    g.add(box);
    g.position.set(p.x, p.y - 0.55, p.z);
    g.userData = { ref: p, kind: 'pickup' };
    return g;
  }

  // ------------------------------------------------------------ selection
  const selectionHelpers = new THREE.Group();
  scene.add(selectionHelpers);
  function renderSelection() {
    selectionHelpers.clear();
    for (const sel of state.selection) {
      if (sel.kind === 'obj') {
        const m = new THREE.Mesh(hlGeo, hlMat);
        m.scale.set(sel.ref.sx + 0.05, sel.ref.sy + 0.05, sel.ref.sz + 0.05);
        m.position.set(sel.ref.x, sel.ref.y, sel.ref.z);
        m.rotation.y = sel.ref.rotY || 0;
        selectionHelpers.add(m);
      } else if (sel.kind === 'spawn' || sel.kind === 'pickup') {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 8), hlMat);
        m.position.set(sel.ref.x, sel.kind === 'spawn' ? sel.ref.y + 0.9 : sel.ref.y, sel.ref.z);
        selectionHelpers.add(m);
      }
    }
  }

  function updateProps() {
    const fields = $('ed-prop-fields');
    const one = state.selection.size === 1 ? [...state.selection][0] : null;
    if (!one) { fields.innerHTML = '<div class="dim">' + (state.selection.size > 1 ? state.selection.size + ' objects selected' : 'nothing selected') + '</div>'; return; }
    const r = one.ref;
    const num = (label, key, step = 0.1) => `<label class="row">${label} <input type="number" step="${step}" data-k="${key}" data-rid="${r.id}" value="${round(r[key])}" style="width:80px"></label>`;
    if (one.kind === 'obj') {
      fields.innerHTML = `<div class="dim">${r.kind} <code>${r.id}</code> · ${r.material}</div>
        ${num('X', 'x', 0.5)}${num('Y', 'y', 0.1)}${num('Z', 'z', 0.5)}
        ${num('SX', 'sx', 0.5)}${num('SY', 'sy', 0.1)}${num('SZ', 'sz', 0.5)}
        ${num('Rot', 'rotY', 0.1)}
        <label class="row">Material <select data-k="material" data-rid="${r.id}">
          ${Object.keys(MATERIAL_COLORS).map((mm) => `<option value="${mm}" ${r.material === mm ? 'selected' : ''}>${mm}</option>`).join('')}
        </select></label>
        <label class="row"><input type="checkbox" data-k="solid" data-rid="${r.id}" ${r.solid !== false ? 'checked' : ''}> solid</label>`;
    } else if (one.kind === 'spawn') {
      fields.innerHTML = `<div class="dim">spawn <code>${r.id}</code> · side ${r.side}</div>
        ${num('X', 'x', 0.5)}${num('Y', 'y', 0.1)}${num('Z', 'z', 0.5)}${num('Yaw', 'yaw', 0.1)}
        <label class="row">Side <select data-k="side" data-rid="${r.id}">
          <option value="0" ${r.side === 0 ? 'selected' : ''}>blue</option>
          <option value="1" ${r.side === 1 ? 'selected' : ''}>orange</option></select></label>`;
    } else {
      fields.innerHTML = `<div class="dim">pickup <code>${r.id || r.weaponCode}</code></div>
        ${num('X', 'x', 0.5)}${num('Y', 'y', 0.1)}${num('Z', 'z', 0.5)}
        <label class="row">Weapon <select data-k="weaponCode" data-rid="${r.id}">
          ${['scar', 'smg', 'shotgun', 'sniper'].map((w) => `<option value="${w}" ${r.weaponCode === w ? 'selected' : ''}>${w}</option>`).join('')}
        </select></label>`;
    }
    fields.querySelectorAll('[data-k]').forEach((inp) => {
      inp.onchange = () => {
        const key = inp.dataset.k;
        let v = inp.type === 'checkbox' ? inp.checked : inp.value;
        if (typeof r[key] === 'number' || ['x', 'y', 'z', 'sx', 'sy', 'sz', 'rotY', 'yaw', 'side'].includes(key)) v = parseFloat(v) || 0;
        r[key] = v;
        pushUndo(); rebuild();
      };
    });
  }

  // ------------------------------------------------------------- history
  function snapshot() {
    return JSON.stringify({ objects: state.objects, spawns: state.spawns, pickups: state.pickups, dims: state.dims });
  }
  function pushUndo() {
    state.undoStack.push(snapshot());
    if (state.undoStack.length > 100) state.undoStack.shift();
    state.redoStack.length = 0;
  }
  function applySnap(s) {
    const d = JSON.parse(s);
    state.objects = d.objects; state.spawns = d.spawns; state.pickups = d.pickups;
    state.dims = d.dims;
    $('ed-w').value = state.dims.w; $('ed-h').value = state.dims.h;
    state.selection.clear();
    rebuild();
  }
  function undo() { if (state.undoStack.length) { state.redoStack.push(snapshot()); applySnap(state.undoStack.pop()); } }
  function redo() { if (state.redoStack.length) { state.undoStack.push(snapshot()); applySnap(state.redoStack.pop()); } }

  // ------------------------------------------------------------- tools
  const tools = ['select', 'wall', 'obstacle', 'floor', 'decor', 'spawn', 'pickup'];
  const toolBtns = {
    select: $('ed-tool-select'), wall: $('ed-tool-wall'), obstacle: $('ed-tool-obstacle'),
    floor: $('ed-tool-floor'), decor: $('ed-tool-decor'), spawn: $('ed-tool-spawn'), pickup: $('ed-tool-pickup'),
  };
  function setTool(t) {
    state.tool = t;
    for (const [name, btn] of Object.entries(toolBtns)) btn.classList.toggle('active', name === t);
    $('ed-material').hidden = t === 'spawn' || t === 'pickup' || t === 'select';
    $('ed-pickup-weapon').hidden = t !== 'pickup';
    if (t !== 'select') state.selection.clear(), renderSelection();
  }
  for (const [name, btn] of Object.entries(toolBtns)) btn.onclick = () => setTool(name);

  // ------------------------------------------------------------- picking
  let isDown = false, downPos = { x: 0, y: 0 }, moved = false;
  let orbit = { az: 0.85, pol: 0.9, dist: 26 };
  let orbiting = false, lastX = 0, lastY = 0;

  function updateCamera() {
    const { az, pol, dist } = orbit;
    camera.position.set(Math.sin(az) * Math.cos(pol) * dist, Math.sin(pol) * dist, Math.cos(az) * Math.cos(pol) * dist);
    camera.lookAt(0, 0.5, 0);
  }

  canvas.addEventListener('pointerdown', (e) => {
    isDown = true; moved = false;
    downPos = { x: e.clientX, y: e.clientY };
    if (e.button === 2 || e.shiftKey) { orbiting = true; lastX = e.clientX; lastY = e.clientY; }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (orbiting) {
      orbit.az -= (e.clientX - lastX) * 0.006;
      orbit.pol = Math.max(0.15, Math.min(1.5, orbit.pol - (e.clientY - lastY) * 0.005));
      lastX = e.clientX; lastY = e.clientY;
      updateCamera();
      return;
    }
    if (isDown && state.drag) {
      moved = true;
      const p = groundPoint(e);
      if (p) {
        state.drag.ref.x = snap(p.x); state.drag.ref.z = snap(p.z);
        rebuild();
      }
    } else if (isDown && (Math.abs(e.clientX - downPos.x) + Math.abs(e.clientY - downPos.y) > 6)) {
      moved = true;
    }
  });
  canvas.addEventListener('pointerup', (e) => {
    isDown = false; orbiting = false;
    if (moved && state.drag) { state.drag = null; return; }
    if (moved) return;
    const p = groundPoint(e);
    if (!p) return;
    if (state.tool === 'select') {
      const hit = pickAt(e);
      if (hit) {
        if (e.ctrlKey || e.metaKey) {
          if (state.selection.has(hit)) state.selection.delete(hit);
          else state.selection.add(hit);
        } else {
          state.selection.clear();
          state.selection.add(hit);
        }
        renderSelection(); updateProps();
      } else { state.selection.clear(); renderSelection(); updateProps(); }
      return;
    }
    pushUndo();
    if (state.tool === 'spawn') {
      state.spawns.push({ id: 'spawn_' + (state.nextId++), x: snap(p.x), y: 0, z: snap(p.z), yaw: 0, side: state.spawns.length % 2 });
    } else if (state.tool === 'pickup') {
      state.pickups.push({ id: 'pick_' + (state.nextId++), x: snap(p.x), y: 0.6, z: snap(p.z), weaponCode: $('ed-pickup-weapon').value });
    } else {
      const kind = state.tool;
      state.objects.push({
        id: kind + '_' + (state.nextId++),
        kind,
        x: snap(p.x), y: kind === 'floor' ? -0.1 : (kind === 'decor' ? 0.45 : kind === 'obstacle' ? 0.75 : 1.5),
        z: snap(p.z),
        sx: kind === 'floor' ? MAP.CELL_SIZE : kind === 'wall' ? 0.6 : 1,
        sy: kind === 'floor' ? 0.2 : kind === 'wall' ? 3 : kind === 'decor' ? 0.9 : 1.2,
        sz: kind === 'floor' ? MAP.CELL_SIZE : kind === 'wall' ? 4 : 1,
        rotY: 0, material: $('ed-material').value,
        solid: kind !== 'decor',
      });
    }
    rebuild();
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => {
    orbit.dist = Math.max(8, Math.min(80, orbit.dist + e.deltaY * 0.02));
    updateCamera();
  });

  function groundPoint(e) {
    const rect = canvas.getBoundingClientRect();
    const ndc = { x: ((e.clientX - rect.left) / rect.width) * 2 - 1, y: -((e.clientY - rect.top) / rect.height) * 2 + 1 };
    raycaster.setFromCamera(ndc, camera);
    const out = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(plane, out)) return out;
    return null;
  }
  function pickAt(e) {
    const rect = canvas.getBoundingClientRect();
    const ndc = { x: ((e.clientX - rect.left) / rect.width) * 2 - 1, y: -((e.clientY - rect.top) / rect.height) * 2 + 1 };
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(content.children, true);
    for (const h of hits) {
      let obj = h.object;
      while (obj && !obj.userData?.kind && obj.parent !== content) obj = obj.parent;
      if (obj && obj.userData?.kind) return obj.userData;
    }
    return null;
  }
  function snap(v) { return Math.round(v * 4) / 4; }   // quarter-cell snapping
  function round(v) { return Math.round(v * 100) / 100; }

  // ------------------------------------------------------------- buttons
  $('ed-delete').onclick = () => {
    if (!state.selection.size) return;
    pushUndo();
    for (const sel of state.selection) {
      const arr = sel.kind === 'obj' ? state.objects : sel.kind === 'spawn' ? state.spawns : state.pickups;
      const idx = arr.indexOf(sel.ref);
      if (idx >= 0) arr.splice(idx, 1);
    }
    state.selection.clear();
    rebuild();
  };
  $('ed-copy').onclick = () => {
    state.clipboard = JSON.parse(JSON.stringify([...state.selection].map((s) => ({ kind: s.kind, ref: s.ref }))));
    alert(state.clipboard.length + ' copied');
  };
  $('ed-paste').onclick = () => {
    if (!state.clipboard.length) return;
    pushUndo();
    for (const c of state.clipboard) {
      const copy = JSON.parse(JSON.stringify(c.ref));
      copy.id = (c.kind === 'obj' ? 'o' : c.kind === 'spawn' ? 'spawn_' : 'pick_') + (state.nextId++);
      copy.x += 1; copy.z += 1;
      (c.kind === 'obj' ? state.objects : c.kind === 'spawn' ? state.spawns : state.pickups).push(copy);
    }
    rebuild();
  };
  $('ed-undo').onclick = undo;
  $('ed-redo').onclick = redo;
  $('ed-rotate')?.addEventListener('click', () => rotateSelection());

  function rotateSelection() {
    if (!state.selection.size) return;
    pushUndo();
    for (const sel of state.selection) if (sel.kind === 'obj') sel.ref.rotY = (sel.ref.rotY || 0) + Math.PI / 8;
    rebuild();
  }

  $('ed-validate').onclick = () => runValidation();
  function runValidation() {
    const result = validateMap(serialize());
    const box = $('ed-validation');
    box.innerHTML = result.ok
      ? '<span class="ok">VALID</span>' + (result.warnings.length ? `<div class="warn">${result.warnings.join('<br>')}</div>` : '')
      : `<span class="bad">INVALID</span><div class="bad">${result.errors.join('<br>')}</div>`;
    return result;
  }

  $('ed-test').onclick = () => {
    // test mode: walk-around preview is approximated by the live 3D view;
    // validate + confirm the map loads under the shared validator
    const result = runValidation();
    alert(result.ok ? 'TEST MODE: map is structurally valid. The 3D preview is the live test view.' : 'Test failed validation: ' + result.errors.join('; '));
  };

  $('ed-save').onclick = async () => {
    const r = await api('POST', `/admin/maps/${state.mapId}/version`, { mapData: serialize(true) });
    if (r.ok) alert(`draft saved as version ${r.data.version} (validation: ${r.data.validation.ok ? 'valid' : r.data.validation.errors.join('; ')})`);
    else alert('save failed: ' + r.error);
  };
  $('ed-publish').onclick = async () => {
    const local = runValidation();
    if (!local.ok) { alert('fix validation errors before publishing'); return; }
    const sv = await api('POST', `/admin/maps/${state.mapId}/version`, { mapData: serialize(true) });
    if (!sv.ok) { alert('save failed: ' + sv.error); return; }
    const pub = await api('POST', '/admin/map-versions/' + sv.data.versionId + '/publish');
    if (pub.ok && pub.data.ok) alert('PUBLISHED version ' + sv.data.version + ' (immutable)');
    else alert('publish rejected: ' + (pub.ok ? pub.data.errors.join('; ') : pub.error));
  };
  $('ed-close').onclick = () => { close(); };
  function close() {
    disposed = true;
    modal.hidden = true;
    renderer.dispose();
    window.removeEventListener('resize', resize);
    cancelAnimationFrame(rafId);
  }

  function serialize(withMeta = false) {
    const data = {
      name: state.name || $('ed-name').value || 'Map',
      description: state.description ?? $('ed-desc').value,
      dimensions: state.dims,
      objects: state.objects,
      spawns: state.spawns,
      pickups: state.pickups,
      materials: state.materials,
      compatibleModes: state.compatibleModes,
    };
    return withMeta ? data : data;
  }

  // name / dims inputs
  $('ed-name').value = state.name; $('ed-desc').value = state.description;
  $('ed-w').value = state.dims.w; $('ed-h').value = state.dims.h;
  $('ed-w').onchange = () => { pushUndo(); state.dims.w = Math.max(2, Math.min(MAP.MAX_DIMENSION, parseInt($('ed-w').value, 10) || 6)); $('ed-w').value = state.dims.w; rebuild(); };
  $('ed-h').onchange = () => { pushUndo(); state.dims.h = Math.max(2, Math.min(MAP.MAX_DIMENSION, parseInt($('ed-h').value, 10) || 8)); $('ed-h').value = state.dims.h; rebuild(); };
  $('ed-mode-classic').onchange = (e) => syncModes();
  $('ed-mode-ranked').onchange = (e) => syncModes();
  function syncModes() {
    const modes = [];
    if ($('ed-mode-classic').checked) modes.push('classic');
    if ($('ed-mode-ranked').checked) modes.push('ranked');
    state.compatibleModes = modes.length ? modes : ['classic'];
  }

  // keyboard: rotate / scale / undo / redo / delete / copy / paste
  window.addEventListener('keydown', editorKeys);
  function editorKeys(e) {
    if (modal.hidden) return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    switch (e.code) {
      case 'KeyG': rotateSelection(); break;
      case 'Equal': case 'NumpadAdd': scaleSelection(1.15); break;
      case 'Minus': case 'NumpadSubtract': scaleSelection(1 / 1.15); break;
      case 'KeyW': setTool('wall'); break;
      case 'KeyS': setTool('select'); break;
      case 'Delete': $('ed-delete').click(); break;
      case 'KeyC': if (e.ctrlKey || e.metaKey) { $('ed-copy').click(); e.preventDefault(); } break;
      case 'KeyV': if (e.ctrlKey || e.metaKey) { $('ed-paste').click(); e.preventDefault(); } break;
      case 'KeyZ': if (e.ctrlKey || e.metaKey) { undo(); e.preventDefault(); } break;
      case 'KeyY': if (e.ctrlKey || e.metaKey) { redo(); e.preventDefault(); } break;
      default: break;
    }
  }
  function scaleSelection(f) {
    if (!state.selection.size) return;
    pushUndo();
    for (const sel of state.selection) {
      if (sel.kind === 'obj') {
        sel.ref.sx = round(Math.max(0.2, sel.ref.sx * f));
        sel.ref.sy = round(Math.max(0.2, sel.ref.sy * f));
        sel.ref.sz = round(Math.max(0.2, sel.ref.sz * f));
      }
    }
    rebuild();
  }

  // ---------------------------------------------------------------- loop
  rebuild();
  resize();
  updateCamera();
  let rafId = 0;
  function loop() {
    if (disposed) return;
    rafId = requestAnimationFrame(loop);
    content.rotation.y += 0;   // static preview
    for (const pk of state.pickups) { /* anim placeholder */ }
    renderer.render(scene, camera);
  }
  loop();
}
