// STRIKEGRID - shared/configs/maps.js
// Map format contract (spec 7.6). The grid-to-world conversion is defined here
// so client, server and admin editor agree (spec 7.2).

export const MAP = {
  CELL_SIZE: 2,             // metres per grid cell
  WALL_HEIGHT: 3,           // default wall height
  DEFAULT_DIMENSIONS: { w: 6, h: 8 },
  ALLOWED_DIMENSIONS: [
    { w: 6, h: 8 }, { w: 8, h: 10 }, { w: 10, h: 12 }, { w: 20, h: 20 },
  ],
  MAX_DIMENSION: 20,       // custom sizes allowed under performance limits
  MAX_OBJECTS: 400,
  MAX_PICKUPS: 8,
  MATERIALS: {
    concrete: { color: 0x8a8f94, roughness: 0.9, metalness: 0.05 },
    metal:    { color: 0x5a6268, roughness: 0.35, metalness: 0.85 },
    wood:     { color: 0x7d5a3c, roughness: 0.8, metalness: 0.0 },
    sandbag:  { color: 0x9a8a5f, roughness: 1.0, metalness: 0.0 },
    hazard:   { color: 0xb59a2f, roughness: 0.6, metalness: 0.2 },
  },
};

// Grid cell (gx, gy) -> world centre position in metres.
export function cellToWorld(gx, gy, dims) {
  return {
    x: (gx - dims.w / 2 + 0.5) * MAP.CELL_SIZE,
    z: (gy - dims.h / 2 + 0.5) * MAP.CELL_SIZE,
  };
}

// World position -> nearest grid cell indices.
export function worldToCell(x, z, dims) {
  return {
    gx: Math.floor(x / MAP.CELL_SIZE + dims.w / 2),
    gy: Math.floor(z / MAP.CELL_SIZE + dims.h / 2),
  };
}

// Object kinds the map editor can place.
export const OBJECT_KINDS = ['floor', 'wall', 'obstacle', 'decor'];
