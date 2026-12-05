// STRIKEGRID - shared/validators/map-validator.js
// Map validation rules (spec 7.4). Runs in the admin editor AND on the server
// before publishing: the server is the authority that accepts or rejects.

import { MAP } from '../configs/maps.js';
import { isStr, isObj, isInt, isArr } from './validators.js';

function aabb(o) {
  return {
    minX: o.x - o.sx / 2, maxX: o.x + o.sx / 2,
    minY: o.y - o.sy / 2, maxY: o.y + o.sy / 2,
    minZ: o.z - o.sz / 2, maxZ: o.z + o.sz / 2,
  };
}

function overlap2D(a, b, pad = 0) {
  return a.minX - pad < b.maxX && b.minX - pad < a.maxX - pad * 0 &&
         a.minZ - pad < b.maxZ && b.minZ - pad < a.maxZ;
}

// Grid occupancy flood fill for reachability: cells covered by any solid
// object are blocked; everything else is walkable.
function buildOccupancy(mapData) {
  const { w, h } = mapData.dimensions;
  const occ = Array.from({ length: h }, () => new Array(w).fill(0));
  for (const o of mapData.objects) {
    if (o.solid === false || o.kind === 'decor') continue;
    if (o.kind === 'floor') continue;              // floors never block
    const b = aabb(o);
    if (b.maxY <= 0.4 && o.kind !== 'obstacle') continue; // low props can be stepped on
    for (let gy = 0; gy < h; gy++) {
      for (let gx = 0; gx < w; gx++) {
        // Cells are laid out centred on the arena origin (same frame as
        // worldToCell): cell (gx,gy) covers the world square
        // [(gx-w/2)*CELL, (gx-w/2+1)*CELL] x [(gy-h/2)*CELL, (gy-h/2+1)*CELL].
        const c = {
          minX: (gx - w / 2) * MAP.CELL_SIZE, maxX: (gx - w / 2 + 1) * MAP.CELL_SIZE,
          minZ: (gy - h / 2) * MAP.CELL_SIZE, maxZ: (gy - h / 2 + 1) * MAP.CELL_SIZE,
        };
        // Cell is blocked only if the object covers a meaningful part of it
        // (> 0.5 m on both axes) - ignores cosmetic edge clipping by walls.
        const dx = Math.min(b.maxX, c.maxX) - Math.max(b.minX, c.minX);
        const dz = Math.min(b.maxZ, c.maxZ) - Math.max(b.minZ, c.minZ);
        if (dx > 0.5 && dz > 0.5) occ[gy][gx] = 1;
      }
    }
  }
  return occ;
}

function floodFrom(occ, sx, sy) {
  const h = occ.length, w = occ[0].length;
  const seen = Array.from({ length: h }, () => new Array(w).fill(false));
  const stack = [[sy, sx]];
  if (occ[sy][sx]) return seen;
  seen[sy][sx] = true;
  while (stack.length) {
    const [y, x] = stack.pop();
    for (const [dy, dx] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ny = y + dy, nx = x + dx;
      if (ny < 0 || ny >= h || nx < 0 || nx >= w) continue;
      if (seen[ny][nx] || occ[ny][nx]) continue;
      seen[ny][nx] = true;
      stack.push([ny, nx]);
    }
  }
  return seen;
}

export function validateMap(mapData, opts = {}) {
  const errors = [];
  const warnings = [];
  if (!isObj(mapData)) return { ok: false, errors: ['map data must be an object'], warnings };

  const dims = mapData.dimensions;
  if (!isObj(dims) || !isInt(dims.w, 2, MAP.MAX_DIMENSION) || !isInt(dims.h, 2, MAP.MAX_DIMENSION)) {
    errors.push('invalid dimensions');
    return { ok: false, errors, warnings };
  }
  if (!isStr(mapData.name, 1, 60)) errors.push('map needs a name');
  if (!isArr(mapData.objects, 0, MAP.MAX_OBJECTS)) errors.push('too many objects (limit ' + MAP.MAX_OBJECTS + ')');
  if (errors.length) return { ok: false, errors, warnings };

  // Spawns -------------------------------------------------------------
  const spawns = mapData.spawns || [];
  if (spawns.length < 2) { errors.push('a map needs at least two spawn points'); }
  const solidObjs = mapData.objects.filter((o) => o.solid !== false && o.kind !== 'decor' && o.kind !== 'floor');
  const floors = mapData.objects.filter((o) => o.kind === 'floor');

  const insideObstacle = (p) => {
    const pb = { minX: p.x - 0.35, maxX: p.x + 0.35, minZ: p.z - 0.35, maxZ: p.z + 0.35 };
    for (const o of solidObjs) {
      const b = aabb(o);
      if (b.minY > 1.7) continue;      // above head
      if (b.maxY < 0.05) continue;     // below feet (steps)
      if (overlap2D(b, pb, 0)) return o.id;
    }
    return null;
  };

  for (const s of spawns) {
    const hitId = insideObstacle(s);
    if (hitId) errors.push(`spawn ${s.id} is inside/blocked by object ${hitId}`);
    const onFloor = floors.some((f) => {
      const b = aabb(f);
      return s.x >= b.minX && s.x <= b.maxX && s.z >= b.minZ && s.z <= b.maxZ && Math.abs(s.y - f.y) < 2.5;
    });
    if (!onFloor) errors.push(`spawn ${s.id} has no floor under it`);
  }

  // Spawn fairness --------------------------------------------------------
  if (spawns.length >= 2) {
    const d = Math.hypot(spawns[0].x - spawns[1].x, spawns[0].z - spawns[1].z);
    if (d < 4) errors.push('spawns are too close to each other (min 4 m)');
    if (d > dims.w * MAP.CELL_SIZE * 1.5) warnings.push('spawns very far apart; verify round pacing');
  }

  // Reachability (flood fill) ---------------------------------------------
  const occ = buildOccupancy({ ...mapData, dimensions: dims });
  const toCell = (x, z) => ({
    gx: Math.floor(x / MAP.CELL_SIZE + dims.w / 2),
    gy: Math.floor(z / MAP.CELL_SIZE + dims.h / 2),
  });
  if (spawns.length >= 2) {
    const a = toCell(spawns[0].x, spawns[0].z);
    const b = toCell(spawns[1].x, spawns[1].z);
    if (occ[a.gy]?.[a.gx]) errors.push('spawn 1 sits in a blocked cell');
    else {
      const reach = floodFrom(occ, a.gx, a.gy);
      if (occ[b.gy]?.[b.gx]) errors.push('spawn 2 sits in a blocked cell');
      else if (!reach[b.gy]?.[b.gx]) errors.push('spawn 2 is unreachable from spawn 1: connectivity broken');
    }
    // important zones: pickups must be reachable
    const reach = floodFrom(occ, Math.min(Math.max(toCell(spawns[0].x, spawns[0].z).gx, 0), dims.w - 1), Math.min(Math.max(toCell(spawns[0].x, spawns[0].z).gy, 0), dims.h - 1));
    for (const p of mapData.pickups || []) {
      const c = toCell(p.x, p.z);
      if (!reach[c.gy]?.[c.gx]) errors.push(`pickup ${p.id} is not reachable`);
    }
  }

  // Holes: at least one floor object / the ground plane covers the arena ----
  if (floors.length === 0) errors.push('map has no floor objects');

  // Object sanity -----------------------------------------------------------
  for (const o of mapData.objects) {
    if (!isObj(o) || !isStr(o.kind, 1, 20) || !['floor', 'wall', 'obstacle', 'decor'].includes(o.kind)) {
      errors.push('invalid object entry'); break;
    }
    for (const k of ['x', 'y', 'z', 'sx', 'sy', 'sz']) {
      if (!Number.isFinite(o[k])) { errors.push(`object ${o.id || '?'} has non-finite ${k}`); break; }
    }
    if (o.sx <= 0 || o.sy <= 0 || o.sz <= 0) errors.push(`object ${o.id} has non-positive size`);
  }

  // Mode compatibility ---------------------------------------------------------
  const modes = mapData.compatibleModes || [];
  const wanted = opts.mode || null;
  if (wanted && !modes.includes(wanted)) errors.push(`map is not compatible with mode ${wanted}`);

  return { ok: errors.length === 0, errors, warnings };
}
