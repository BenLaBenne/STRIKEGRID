// STRIKEGRID - shared/schemas/map-schema.js
// Map data contract (spec 7.6 / 17.2). A map *version* is immutable once
// published; matches keep the exact version they started with.

export function createEmptyMapData(name, dims) {
  return {
    name,
    description: '',
    dimensions: { ...dims },
    objects: [],           // { id, kind, x,y,z, sx,sy,sz, rotY, material, solid }
    spawns: [],            // { id, x, y, z, yaw, side } (side 0/1)
    pickups: [],           // { id, x, y, z, weaponCode }
    materials: {},         // alias -> material params (resolved from MAP.MATERIALS)
    compatibleModes: ['classic', 'ranked'],
  };
}

export function mapObject(o) {
  return {
    id: o.id,
    kind: o.kind,                 // floor | wall | obstacle | decor
    x: +o.x.toFixed(3), y: +o.y.toFixed(3), z: +o.z.toFixed(3),
    sx: +o.sx.toFixed(3), sy: +o.sy.toFixed(3), sz: +o.sz.toFixed(3),
    rotY: +o.rotY.toFixed(4),
    material: o.material || 'concrete',
    solid: o.solid !== false,      // decor is non-solid by default
  };
}

export function mapSpawn(s) {
  return { id: s.id, x: +s.x.toFixed(3), y: +s.y.toFixed(3), z: +s.z.toFixed(3), yaw: +s.yaw.toFixed(2), side: s.side };
}

export function mapPickup(p) {
  return { id: p.id, x: +p.x.toFixed(3), y: +p.y.toFixed(3), z: +p.z.toFixed(3), weaponCode: p.weaponCode };
}

export function serializeMapVersion(mapData) {
  return {
    name: mapData.name,
    description: mapData.description,
    dimensions: mapData.dimensions,
    objects: mapData.objects.map(mapObject),
    spawns: mapData.spawns.map(mapSpawn),
    pickups: mapData.pickups.map(mapPickup),
    compatibleModes: mapData.compatibleModes,
  };
}
