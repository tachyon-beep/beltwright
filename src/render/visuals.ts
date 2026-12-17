/**
 * Renderer-local visual definitions. Content owns names, costs, and rules;
 * this module owns the procedural voxel language for modules, sites, and
 * ships. Every id has an explicit visual (the Records below are exhaustive)
 * and a test asserts the table keys match the content ids exactly.
 *
 * Coordinates are renderer units. Module templates sit inside one pad cell,
 * with y = 0 at the pad deck. Site and ship templates are local to their own
 * group. Colours are palette tokens, so the palette stays centralised.
 */
import {
  GRID_HEIGHT,
  GRID_WIDTH,
  MODULE_IDS,
  SHIP_IDS,
  SITE_IDS,
  type ModuleId,
  type ShipId,
  type SiteId,
} from '../sim';
import type { ColorToken } from './palette';

export interface VoxelSpec {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  color: ColorToken;
  /** Lit windows, beacons, and engine glow use the unlit material. */
  glow?: boolean;
  /** 0..1 phase for slow ambient scale pulsing (ignored in reduced motion). */
  pulse?: number;
  rx?: number;
  ry?: number;
  rz?: number;
}

export interface VoxelOptions {
  glow?: boolean;
  pulse?: number;
  rx?: number;
  ry?: number;
  rz?: number;
}

export interface ModuleVisual {
  id: ModuleId;
  label: string;
  accent: ColorToken;
  voxels: VoxelSpec[];
}

export interface ShipVisual {
  id: ShipId;
  label: string;
  accent: ColorToken;
  /** Local height above the ship centre for the HTML label. */
  labelY: number;
  voxels: VoxelSpec[];
}

export interface SiteVisual {
  id: SiteId;
  label: string;
  accent: ColorToken;
  /** Local height above the site anchor for the HTML label. */
  labelY: number;
  voxels: VoxelSpec[];
}

/** One pad cell, in world units. The 6x4 grid is GRID_WIDTH x GRID_HEIGHT cells. */
export const CELL_SIZE = 1.7;
export const PAD_TOP_Y = 0.14;

export function voxel(
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: ColorToken,
  options: VoxelOptions = {},
): VoxelSpec {
  return { x, y, z, w, h, d, color, ...options };
}

/** A beam whose long axis runs from `a` to `b` in the XZ plane. */
export function beamBetween(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
  w: number,
  h: number,
  color: ColorToken,
  options: VoxelOptions = {},
): VoxelSpec {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  return voxel(
    (a.x + b.x) / 2,
    (a.y + b.y) / 2,
    (a.z + b.z) / 2,
    w,
    h,
    Math.hypot(dx, dz),
    color,
    { ...options, ry: Math.atan2(dx, dz) },
  );
}

/** Integer-hash noise; deterministic and platform-stable for fixed inputs. */
export function hash3(x: number, y: number, z: number, seed: number): number {
  let h =
    Math.imul(x | 0, 374761393) ^
    Math.imul(y | 0, 668265263) ^
    Math.imul(z | 0, 2147483647) ^
    Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export interface RockFieldOptions {
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  ry: number;
  rz: number;
  cell: number;
  seed: number;
  colors: readonly ColorToken[];
  /** Skip voxels whose centre would fall below this Y. */
  minY?: number;
}

/**
 * A deterministic chunky voxel ellipsoid. Used only for renderer set pieces
 * (asteroid mass, ore piles, wreck debris); it never touches sim state.
 */
export function rockField(options: RockFieldOptions): VoxelSpec[] {
  const { cx, cy, cz, rx, ry, rz, cell, seed, colors, minY } = options;
  const specs: VoxelSpec[] = [];
  const nx = Math.ceil(rx / cell);
  const ny = Math.ceil(ry / cell);
  const nz = Math.ceil(rz / cell);
  for (let ix = -nx; ix <= nx; ix += 1) {
    for (let iy = -ny; iy <= ny; iy += 1) {
      for (let iz = -nz; iz <= nz; iz += 1) {
        const h1 = hash3(ix, iy, iz, seed);
        const h2 = hash3(ix + 17, iy + 5, iz + 29, seed + 13);
        const h3 = hash3(ix + 41, iy + 23, iz + 3, seed + 47);
        const px = ix * cell + (h2 - 0.5) * cell * 0.3;
        const py = iy * cell + (h3 - 0.5) * cell * 0.3;
        const pz = iz * cell + (h1 - 0.5) * cell * 0.3;
        const distance =
          (px / rx) * (px / rx) + (py / ry) * (py / ry) + (pz / rz) * (pz / rz);
        if (distance > 1 + (h3 - 0.5) * 0.32) continue;
        if (minY !== undefined && cy + py < minY) continue;
        const size = cell * (0.82 + h1 * 0.34);
        const color = colors[Math.floor(h2 * colors.length) % colors.length];
        specs.push({
          x: cx + px,
          y: cy + py,
          z: cz + pz,
          w: size,
          h: size * (0.72 + h3 * 0.36),
          d: size,
          color,
        });
      }
    }
  }
  return specs;
}

/** Rotate a set of local voxels around Y and translate them. */
export function placeVoxels(
  specs: readonly VoxelSpec[],
  dx: number,
  dy: number,
  dz: number,
  ry = 0,
): VoxelSpec[] {
  const cos = Math.cos(ry);
  const sin = Math.sin(ry);
  return specs.map((spec) => ({
    ...spec,
    x: spec.x * cos + spec.z * sin + dx,
    y: spec.y + dy,
    z: -spec.x * sin + spec.z * cos + dz,
    ry: (spec.ry ?? 0) + ry,
  }));
}

export function cellCenter(cell: number): { x: number; z: number } {
  const x = cell % GRID_WIDTH;
  const y = Math.floor(cell / GRID_WIDTH);
  return {
    x: (x - (GRID_WIDTH - 1) / 2) * CELL_SIZE,
    z: (y - (GRID_HEIGHT - 1) / 2) * CELL_SIZE,
  };
}

/** Pad-cell hit test used by the station click handler. Null outside the deck. */
export function cellAtPoint(x: number, z: number): number | null {
  const halfW = (GRID_WIDTH * CELL_SIZE) / 2;
  const halfH = (GRID_HEIGHT * CELL_SIZE) / 2;
  if (x < -halfW || x >= halfW || z < -halfH || z >= halfH) return null;
  const gx = Math.round(x / CELL_SIZE + (GRID_WIDTH - 1) / 2);
  const gy = Math.round(z / CELL_SIZE + (GRID_HEIGHT - 1) / 2);
  if (gx < 0 || gx >= GRID_WIDTH || gy < 0 || gy >= GRID_HEIGHT) return null;
  const cell = gy * GRID_WIDTH + gx;
  return cell === 0 ? 0 : cell;
}

// ---------------------------------------------------------------------------
// Module visuals — one distinct voxel cluster per module id, inside one cell.
// ---------------------------------------------------------------------------

const HAB_POD: VoxelSpec[] = [
  voxel(0, 0.06, 0, 1.28, 0.12, 1.28, 'steelDark'),
  voxel(0, 0.34, 0, 0.92, 0.46, 0.92, 'cream'),
  voxel(0, 0.6, 0, 0.74, 0.08, 0.74, 'creamDim'),
  // Ring band and corner frame.
  voxel(0, 0.54, 0.48, 0.88, 0.06, 0.04, 'steel'),
  voxel(0, 0.54, -0.48, 0.88, 0.06, 0.04, 'steel'),
  voxel(0.48, 0.54, 0, 0.04, 0.06, 0.88, 'steel'),
  voxel(-0.48, 0.54, 0, 0.04, 0.06, 0.88, 'steel'),
  voxel(0.47, 0.34, 0.47, 0.07, 0.46, 0.07, 'steelLight'),
  voxel(-0.47, 0.34, 0.47, 0.07, 0.46, 0.07, 'steelLight'),
  voxel(0.47, 0.34, -0.47, 0.07, 0.46, 0.07, 'steelLight'),
  voxel(-0.47, 0.34, -0.47, 0.07, 0.46, 0.07, 'steelLight'),
  // Warm lit windows on the camera-facing and side faces.
  voxel(-0.28, 0.36, 0.475, 0.16, 0.13, 0.05, 'amberBright', { glow: true }),
  voxel(0, 0.36, 0.475, 0.16, 0.13, 0.05, 'amberBright', { glow: true }),
  voxel(0.28, 0.36, 0.475, 0.16, 0.13, 0.05, 'amberBright', { glow: true }),
  voxel(0.475, 0.36, 0.14, 0.05, 0.13, 0.16, 'amber', { glow: true }),
  voxel(0.475, 0.36, -0.14, 0.05, 0.13, 0.16, 'amber', { glow: true }),
  voxel(-0.475, 0.36, 0, 0.05, 0.13, 0.28, 'amber', { glow: true }),
  // Upper pod, spine, beacon, and landing feet.
  voxel(0, 0.83, 0.05, 0.56, 0.38, 0.56, 'hullWhite'),
  voxel(0, 0.83, 0.34, 0.3, 0.1, 0.04, 'amber', { glow: true }),
  voxel(0, 0.82, -0.32, 0.18, 0.46, 0.18, 'steel'),
  voxel(0, 1.09, -0.32, 0.05, 0.16, 0.05, 'steelLight'),
  voxel(0, 1.19, -0.32, 0.11, 0.1, 0.11, 'amber', { glow: true }),
  voxel(0.52, 0.09, 0.52, 0.14, 0.18, 0.14, 'steelDark'),
  voxel(-0.52, 0.09, 0.52, 0.14, 0.18, 0.14, 'steelDark'),
  voxel(0.52, 0.09, -0.52, 0.14, 0.18, 0.14, 'steelDark'),
  voxel(-0.52, 0.09, -0.52, 0.14, 0.18, 0.14, 'steelDark'),
];

const DEPOT: VoxelSpec[] = [
  voxel(0, 0.06, 0, 1.28, 0.12, 1.28, 'steelDark'),
  // Three storage drums of different heights.
  voxel(-0.3, 0.36, -0.26, 0.46, 0.5, 0.46, 'cream'),
  voxel(-0.3, 0.3, -0.26, 0.49, 0.08, 0.49, 'rust'),
  voxel(-0.3, 0.65, -0.26, 0.36, 0.1, 0.36, 'steel'),
  voxel(-0.3, 0.74, -0.26, 0.16, 0.08, 0.16, 'steelLight'),
  voxel(0.3, 0.32, -0.3, 0.4, 0.42, 0.4, 'copper'),
  voxel(0.3, 0.28, -0.3, 0.43, 0.07, 0.43, 'creamDim'),
  voxel(0.3, 0.58, -0.3, 0.3, 0.1, 0.3, 'steel'),
  voxel(0.3, 0.67, -0.3, 0.12, 0.08, 0.12, 'steelLight'),
  voxel(0.3, 0.74, -0.3, 0.09, 0.09, 0.09, 'amberBright', { glow: true }),
  voxel(-0.36, 0.27, 0.36, 0.38, 0.32, 0.38, 'steel'),
  voxel(-0.36, 0.24, 0.36, 0.41, 0.06, 0.41, 'cyanDim'),
  // Crate stack with hazard bands.
  voxel(0.36, 0.21, 0.38, 0.44, 0.26, 0.42, 'steelDark'),
  voxel(0.36, 0.25, 0.38, 0.46, 0.05, 0.44, 'hazard'),
  voxel(0.36, 0.47, 0.38, 0.38, 0.24, 0.36, 'creamDim'),
  voxel(0.36, 0.51, 0.38, 0.4, 0.05, 0.38, 'rust'),
  voxel(0.36, 0.64, 0.38, 0.24, 0.1, 0.24, 'copperDim'),
  // Pipework.
  voxel(0, 0.52, -0.26, 0.94, 0.05, 0.05, 'steelLight'),
  voxel(0.02, 0.4, 0.05, 0.05, 0.25, 0.05, 'steel'),
  voxel(0.02, 0.28, 0.05, 0.05, 0.05, 0.5, 'steel'),
];

const HYDRO_FARM: VoxelSpec[] = [
  voxel(0, 0.06, 0, 1.28, 0.12, 1.28, 'steelDark'),
  voxel(0, 0.17, 0, 1.16, 0.12, 0.94, 'steel'),
  // Crop rows.
  voxel(-0.32, 0.29, 0, 0.22, 0.14, 0.68, 'green'),
  voxel(0, 0.3, 0, 0.22, 0.16, 0.68, 'crop'),
  voxel(0.32, 0.29, 0, 0.22, 0.14, 0.68, 'greenBright'),
  // Greenhouse frame posts and roof.
  voxel(-0.56, 0.36, 0.42, 0.06, 0.44, 0.06, 'cream'),
  voxel(0.56, 0.36, 0.42, 0.06, 0.44, 0.06, 'cream'),
  voxel(-0.56, 0.36, -0.42, 0.06, 0.44, 0.06, 'cream'),
  voxel(0.56, 0.36, -0.42, 0.06, 0.44, 0.06, 'cream'),
  voxel(0, 0.36, 0.42, 0.06, 0.44, 0.06, 'creamDim'),
  voxel(0, 0.36, -0.42, 0.06, 0.44, 0.06, 'creamDim'),
  voxel(0, 0.58, 0, 1.1, 0.07, 0.82, 'glass'),
  voxel(0, 0.645, 0, 0.8, 0.06, 0.4, 'icePale'),
  voxel(-0.5, 0.58, 0, 0.05, 0.1, 0.86, 'creamDim'),
  voxel(0.5, 0.58, 0, 0.05, 0.1, 0.86, 'creamDim'),
  // Grow-light strips over the rows.
  voxel(-0.24, 0.53, 0, 0.07, 0.04, 0.72, 'cyanBright', { glow: true }),
  voxel(0.24, 0.53, 0, 0.07, 0.04, 0.72, 'cyanBright', { glow: true }),
  // Water tank and front lamp.
  voxel(0.42, 0.4, -0.56, 0.26, 0.5, 0.26, 'iceDeep'),
  voxel(0.42, 0.42, -0.56, 0.3, 0.07, 0.3, 'steelLight'),
  voxel(0.42, 0.67, -0.56, 0.16, 0.06, 0.16, 'steel'),
  voxel(-0.42, 0.55, 0.46, 0.12, 0.1, 0.08, 'amber', { glow: true }),
];

const FUEL_STILL: VoxelSpec[] = [
  voxel(0, 0.06, 0, 1.28, 0.12, 1.28, 'steelDark'),
  // Tall still column.
  voxel(-0.3, 0.36, -0.22, 0.44, 0.56, 0.44, 'copper'),
  voxel(-0.3, 0.4, -0.22, 0.47, 0.06, 0.47, 'rustDark'),
  voxel(-0.3, 0.67, -0.22, 0.36, 0.12, 0.36, 'steel'),
  voxel(-0.3, 0.8, -0.22, 0.28, 0.16, 0.28, 'steel'),
  voxel(-0.3, 0.94, -0.22, 0.22, 0.16, 0.22, 'steelDark'),
  voxel(-0.3, 1.08, -0.22, 0.15, 0.14, 0.15, 'cyan', { glow: true }),
  voxel(-0.3, 1.19, -0.22, 0.08, 0.1, 0.08, 'cyanBright', { glow: true }),
  // Second column with a small flare.
  voxel(0.28, 0.3, -0.14, 0.36, 0.4, 0.36, 'creamDim'),
  voxel(0.28, 0.54, -0.14, 0.28, 0.08, 0.28, 'rust'),
  voxel(0.28, 0.68, -0.14, 0.18, 0.18, 0.18, 'steel'),
  voxel(0.28, 0.8, -0.14, 0.12, 0.1, 0.12, 'cyanBright', { glow: true }),
  // Horizontal storage tank.
  voxel(0.22, 0.26, 0.4, 0.78, 0.32, 0.38, 'cream'),
  voxel(0.05, 0.26, 0.4, 0.07, 0.34, 0.42, 'amberDim'),
  voxel(0.4, 0.26, 0.4, 0.07, 0.34, 0.42, 'amberDim'),
  voxel(0.62, 0.26, 0.4, 0.05, 0.24, 0.26, 'steelDark'),
  // Pipework and base hazard trim.
  voxel(0.02, 0.58, -0.18, 0.06, 0.62, 0.06, 'steelLight'),
  voxel(0, 0.72, -0.14, 0.62, 0.05, 0.05, 'steelLight'),
  voxel(0, 0.13, 0.62, 1.06, 0.05, 0.05, 'hazard'),
  voxel(0.02, 0.17, 0.08, 0.5, 0.07, 0.3, 'steelDark'),
];

const ORE_SMELTER: VoxelSpec[] = [
  voxel(0, 0.06, 0, 1.28, 0.12, 1.28, 'steelDark'),
  // Furnace body and hot mouth.
  voxel(-0.12, 0.42, -0.12, 0.84, 0.62, 0.8, 'rustDark'),
  voxel(-0.12, 0.42, 0.29, 0.68, 0.48, 0.05, 'rust'),
  voxel(-0.12, 0.39, 0.32, 0.4, 0.28, 0.05, 'ember', { glow: true }),
  voxel(-0.12, 0.39, 0.345, 0.24, 0.16, 0.03, 'amberBright', { glow: true }),
  voxel(-0.12, 0.75, -0.12, 0.76, 0.05, 0.72, 'steelDark'),
  // Chimney.
  voxel(0.28, 0.94, -0.32, 0.24, 0.42, 0.24, 'steelDark'),
  voxel(0.28, 1.02, -0.32, 0.28, 0.06, 0.28, 'rust'),
  voxel(0.28, 1.18, -0.32, 0.2, 0.06, 0.2, 'emberBright', { glow: true }),
  voxel(0.28, 1.26, -0.32, 0.13, 0.08, 0.13, 'ember', { glow: true }),
  // Ore hopper with raw ore on top.
  voxel(-0.42, 0.3, 0.42, 0.38, 0.42, 0.38, 'steelDark'),
  voxel(-0.42, 0.52, 0.42, 0.42, 0.06, 0.42, 'rust'),
  voxel(-0.5, 0.61, 0.36, 0.16, 0.14, 0.16, 'copper'),
  voxel(-0.34, 0.6, 0.42, 0.14, 0.12, 0.14, 'copperDim'),
  voxel(-0.44, 0.59, 0.5, 0.12, 0.1, 0.12, 'rust'),
  // Conveyor toward the furnace.
  voxel(-0.1, 0.62, 0.38, 0.5, 0.06, 0.12, 'steel'),
  voxel(-0.2, 0.7, 0.38, 0.06, 0.16, 0.06, 'steelLight'),
  // Output bin of parts.
  voxel(0.42, 0.22, 0.4, 0.34, 0.28, 0.34, 'creamDim'),
  voxel(0.42, 0.4, 0.4, 0.22, 0.08, 0.22, 'steelLight'),
  voxel(0.42, 0.5, 0.4, 0.12, 0.12, 0.12, 'steel'),
  voxel(0.3, 0.6, 0.1, 0.05, 0.3, 0.05, 'steelLight'),
];

const REC_DECK: VoxelSpec[] = [
  voxel(0, 0.06, 0, 1.28, 0.12, 1.28, 'steelDark'),
  voxel(0, 0.16, 0, 1.2, 0.14, 0.96, 'steel'),
  // Back wall with a row of warm lit windows.
  voxel(0, 0.46, -0.3, 1.1, 0.4, 0.18, 'cream'),
  voxel(-0.4, 0.46, -0.2, 0.12, 0.2, 0.04, 'amberBright', { glow: true }),
  voxel(-0.2, 0.46, -0.2, 0.12, 0.2, 0.04, 'amber', { glow: true }),
  voxel(0, 0.46, -0.2, 0.12, 0.2, 0.04, 'amberBright', { glow: true }),
  voxel(0.2, 0.46, -0.2, 0.12, 0.2, 0.04, 'amber', { glow: true }),
  voxel(0.4, 0.46, -0.2, 0.12, 0.2, 0.04, 'amberBright', { glow: true }),
  // Roof, neon strip, and roof garden.
  voxel(0, 0.7, -0.1, 1.18, 0.08, 0.9, 'rustDark'),
  voxel(0, 0.75, 0.37, 0.62, 0.06, 0.05, 'orange', { glow: true }),
  voxel(-0.24, 0.79, -0.12, 0.28, 0.08, 0.4, 'green'),
  voxel(0.26, 0.79, -0.12, 0.28, 0.08, 0.4, 'crop'),
  // Observation dome.
  voxel(0, 0.84, -0.1, 0.3, 0.16, 0.3, 'glass'),
  voxel(0, 0.95, -0.1, 0.18, 0.07, 0.18, 'cyan', { glow: true }),
  // Terrace furniture and planters.
  voxel(-0.3, 0.2, 0.36, 0.2, 0.12, 0.12, 'amberDim'),
  voxel(0.3, 0.2, 0.36, 0.2, 0.12, 0.12, 'amberDim'),
  voxel(-0.5, 0.23, 0.54, 0.12, 0.14, 0.12, 'greenBright'),
  voxel(0.5, 0.23, 0.54, 0.12, 0.14, 0.12, 'green'),
  voxel(-0.58, 0.4, -0.05, 0.06, 0.3, 0.5, 'steelLight'),
  voxel(0.58, 0.4, -0.05, 0.06, 0.3, 0.5, 'steelLight'),
];

export const MODULE_VISUALS: Record<ModuleId, ModuleVisual> = {
  'hab-pod': { id: 'hab-pod', label: 'Hab-Pod', accent: 'amber', voxels: HAB_POD },
  depot: { id: 'depot', label: 'Depot', accent: 'copper', voxels: DEPOT },
  'hydro-farm': {
    id: 'hydro-farm',
    label: 'Hydro-Farm',
    accent: 'cyan',
    voxels: HYDRO_FARM,
  },
  'fuel-still': {
    id: 'fuel-still',
    label: 'Fuel-Still',
    accent: 'cyanBright',
    voxels: FUEL_STILL,
  },
  'ore-smelter': {
    id: 'ore-smelter',
    label: 'Ore-Smelter',
    accent: 'ember',
    voxels: ORE_SMELTER,
  },
  'rec-deck': { id: 'rec-deck', label: 'Rec Deck', accent: 'orange', voxels: REC_DECK },
};

// ---------------------------------------------------------------------------
// Ship visuals — forward is local +Z, engine glow is at local -Z.
// ---------------------------------------------------------------------------

const SPARROW: VoxelSpec[] = [
  // Sleek cream courier hull.
  voxel(0, 0.05, -0.58, 0.68, 0.32, 0.8, 'hullWhite'),
  voxel(0, 0.09, 0.18, 0.88, 0.38, 0.86, 'cream'),
  voxel(0, 0.02, 0.82, 0.5, 0.26, 0.58, 'hullWhite'),
  voxel(0, 0.02, 1.16, 0.24, 0.16, 0.16, 'amber'),
  voxel(0, 0.03, -0.98, 0.5, 0.24, 0.2, 'steelDark'),
  // Cockpit.
  voxel(0, 0.31, 0.34, 0.42, 0.16, 0.46, 'derelictDark'),
  voxel(0, 0.33, 0.47, 0.34, 0.06, 0.16, 'cyanBright', { glow: true }),
  // Swept wings with amber tips.
  voxel(0.62, 0.02, -0.26, 0.7, 0.08, 0.46, 'creamDim'),
  voxel(-0.62, 0.02, -0.26, 0.7, 0.08, 0.46, 'creamDim'),
  voxel(0.95, 0.04, -0.48, 0.1, 0.12, 0.16, 'amberBright', { glow: true }),
  voxel(-0.95, 0.04, -0.48, 0.1, 0.12, 0.16, 'amberBright', { glow: true }),
  // Twin engine pods and pulsing cyan exhausts.
  voxel(0.42, 0.02, -0.98, 0.28, 0.28, 0.56, 'steelDark'),
  voxel(-0.42, 0.02, -0.98, 0.28, 0.28, 0.56, 'steelDark'),
  voxel(0.42, 0.02, -1.3, 0.2, 0.2, 0.12, 'engineCyan', { glow: true, pulse: 0.1 }),
  voxel(-0.42, 0.02, -1.3, 0.2, 0.2, 0.12, 'engineCyan', { glow: true, pulse: 0.6 }),
  // Ventral cargo pod, antenna, and spine light.
  voxel(0, -0.2, -0.08, 0.36, 0.2, 0.68, 'amberDim'),
  voxel(0, 0.36, -0.86, 0.05, 0.3, 0.05, 'steelLight'),
  voxel(0, 0.54, -0.86, 0.08, 0.08, 0.08, 'amberBright', { glow: true }),
  voxel(0.37, 0.1, 0.18, 0.04, 0.2, 0.5, 'rust'),
  voxel(-0.37, 0.1, 0.18, 0.04, 0.2, 0.5, 'rust'),
];

const BULWARK: VoxelSpec[] = [
  // Heavy rust-and-copper hauler spine.
  voxel(0, 0.05, -0.25, 0.9, 0.52, 2.0, 'rustDark'),
  voxel(0, 0.0, 1.08, 0.62, 0.42, 0.62, 'rust'),
  voxel(0, -0.02, 1.46, 0.82, 0.22, 0.18, 'steelDark'),
  // Bridge tower with amber windows and a beacon mast.
  voxel(0, 0.5, 0.5, 0.56, 0.42, 0.62, 'steel'),
  voxel(0, 0.56, 0.82, 0.42, 0.1, 0.05, 'amberBright', { glow: true }),
  voxel(0, 0.86, 0.42, 0.06, 0.34, 0.06, 'steelLight'),
  voxel(0, 1.05, 0.42, 0.1, 0.1, 0.1, 'amber', { glow: true, pulse: 0.4 }),
  // Wide cargo stacks — the Bulwark's silhouette.
  voxel(0.68, 0.05, -0.72, 0.56, 0.62, 0.72, 'copper'),
  voxel(0.68, 0.1, -0.72, 0.6, 0.07, 0.76, 'creamDim'),
  voxel(-0.68, 0.05, -0.72, 0.56, 0.62, 0.72, 'creamDim'),
  voxel(-0.68, 0.1, -0.72, 0.6, 0.07, 0.76, 'rustDark'),
  voxel(0.68, 0.05, 0.12, 0.56, 0.56, 0.62, 'rust'),
  voxel(-0.68, 0.05, 0.12, 0.56, 0.56, 0.62, 'amberDim'),
  voxel(0.68, 0.38, -0.72, 0.48, 0.08, 0.6, 'hazard'),
  voxel(-0.68, 0.38, 0.12, 0.48, 0.08, 0.5, 'hazard'),
  // Small stub wings and utility arms.
  voxel(1.02, 0.02, -0.4, 0.3, 0.08, 0.5, 'steelDark'),
  voxel(-1.02, 0.02, -0.4, 0.3, 0.08, 0.5, 'steelDark'),
  voxel(1.02, 0.04, -0.68, 0.09, 0.12, 0.14, 'engineWarm', { glow: true }),
  voxel(-1.02, 0.04, -0.68, 0.09, 0.12, 0.14, 'engineWarm', { glow: true }),
  // Three chunky engines with blue exhausts.
  voxel(0.5, 0.02, -1.28, 0.34, 0.34, 0.6, 'steelDark'),
  voxel(0, 0.02, -1.32, 0.34, 0.36, 0.6, 'steelDark'),
  voxel(-0.5, 0.02, -1.28, 0.34, 0.34, 0.6, 'steelDark'),
  voxel(0.5, 0.02, -1.62, 0.24, 0.24, 0.12, 'engineCyan', { glow: true, pulse: 0.2 }),
  voxel(0, 0.02, -1.66, 0.24, 0.26, 0.12, 'engineCyan', { glow: true, pulse: 0.7 }),
  voxel(-0.5, 0.02, -1.62, 0.24, 0.24, 0.12, 'engineCyan', { glow: true, pulse: 0.45 }),
  // Underside keel and cargo crane block.
  voxel(0, -0.25, -0.2, 0.5, 0.16, 1.1, 'derelict'),
  voxel(0.42, 0.38, 1.08, 0.24, 0.22, 0.24, 'steelLight'),
];

export const SHIP_VISUALS: Record<ShipId, ShipVisual> = {
  sparrow: { id: 'sparrow', label: 'Sparrow', accent: 'amber', labelY: 1.15, voxels: SPARROW },
  bulwark: { id: 'bulwark', label: 'Bulwark', accent: 'copper', labelY: 1.5, voxels: BULWARK },
};

// ---------------------------------------------------------------------------
// Site set pieces — each is a multi-voxel landmark, not a flat marker.
// ---------------------------------------------------------------------------

function iceBeltVoxels(): VoxelSpec[] {
  const specs: VoxelSpec[] = rockField({
    cx: 0,
    cy: -0.35,
    cz: 0,
    rx: 2.25,
    ry: 0.65,
    rz: 1.95,
    cell: 0.62,
    seed: 51,
    colors: ['rock', 'rockDark', 'rockMid', 'rockLight'],
  });
  const shards: [number, number, number][] = [
    [-1.25, 0.15, 2.1],
    [-0.55, -0.7, 2.9],
    [0.1, 0.35, 1.7],
    [0.78, -0.35, 2.5],
    [1.35, 0.45, 1.9],
    [0.35, 1.05, 2.3],
    [-0.5, 1.15, 1.5],
    [-1.45, 0.95, 1.6],
    [1.05, -1.15, 2.0],
    [-0.15, -1.25, 1.4],
    [1.75, -0.35, 1.25],
    [-1.7, -0.4, 1.3],
  ];
  const bodyColors: ColorToken[] = ['ice', 'icePale', 'cyanDim', 'iceDeep', 'cyan'];
  shards.forEach(([sx, sz, height], index) => {
    let y = 0.34;
    let width = 0.5 + hash3(index, 3, 7, 503) * 0.32;
    let remaining = height;
    let step = 0;
    let leanX = 0;
    let leanZ = 0;
    while (remaining > 0.18) {
      const heightStep = Math.min(remaining, 0.5 + hash3(index, step, 11, 509) * 0.34);
      const color = bodyColors[(index + step) % bodyColors.length];
      specs.push({
        x: sx + leanX,
        y: y + heightStep / 2,
        z: sz + leanZ,
        w: width,
        h: heightStep,
        d: width * (0.82 + hash3(index, step, 23, 521) * 0.3),
        color,
      });
      y += heightStep;
      remaining -= heightStep;
      step += 1;
      width *= 0.76;
      leanX += (hash3(index, step, 31, 523) - 0.5) * 0.14;
      leanZ += (hash3(index, step, 37, 541) - 0.5) * 0.14;
    }
    specs.push({
      x: sx + leanX,
      y: y + 0.06,
      z: sz + leanZ,
      w: Math.max(0.1, width * 0.5),
      h: 0.14,
      d: Math.max(0.1, width * 0.5),
      color: 'cyanBright',
      glow: true,
      pulse: (index % 5) * 0.19,
    });
  });
  // Loose ice rubble around the shard field.
  for (let i = 0; i < 10; i += 1) {
    const angle = (i / 10) * Math.PI * 2 + hash3(i, 2, 5, 557) * 0.5;
    const radius = 2.3 + hash3(i, 4, 9, 563) * 0.7;
    const size = 0.18 + hash3(i, 6, 1, 569) * 0.26;
    specs.push({
      x: Math.cos(angle) * radius,
      y: -0.15 + hash3(i, 8, 3, 571) * 0.9,
      z: Math.sin(angle) * radius,
      w: size,
      h: size * 1.2,
      d: size,
      color: i % 2 === 0 ? 'ice' : 'cyanDim',
    });
  }
  return specs;
}

function oreShoalVoxels(): VoxelSpec[] {
  const specs: VoxelSpec[] = rockField({
    cx: 0,
    cy: -0.3,
    cz: 0,
    rx: 2.4,
    ry: 0.7,
    rz: 2.0,
    cell: 0.66,
    seed: 71,
    colors: ['rock', 'rockDark', 'rockWarm', 'rockMid'],
  });
  specs.push(
    ...rockField({
      cx: -0.95,
      cy: 0.1,
      cz: 0.2,
      rx: 1.1,
      ry: 0.55,
      rz: 0.95,
      cell: 0.52,
      seed: 83,
      colors: ['rust', 'copperDim', 'oreDark', 'rustDark'],
    }),
    ...rockField({
      cx: 0.85,
      cy: 0.12,
      cz: -0.35,
      rx: 1.15,
      ry: 0.6,
      rz: 0.85,
      cell: 0.52,
      seed: 97,
      colors: ['copper', 'copperDim', 'rust', 'oreDark'],
    }),
  );
  // Mining gantry.
  specs.push(
    voxel(-1.15, 0.95, -1.3, 0.18, 1.9, 0.18, 'steelDark'),
    voxel(1.15, 0.95, -1.3, 0.18, 1.9, 0.18, 'steelDark'),
    voxel(0, 1.95, -1.3, 2.5, 0.18, 0.18, 'steel'),
    voxel(0, 2.1, -1.3, 0.14, 0.14, 0.14, 'amber', { glow: true, pulse: 0.15 }),
    voxel(0, 1.3, -1.3, 0.08, 1.15, 0.08, 'steelLight'),
    voxel(0, 0.62, -1.3, 0.36, 0.32, 0.36, 'copper'),
    voxel(0, 0.86, -1.3, 0.24, 0.1, 0.24, 'steelDark'),
    // Ore conveyor and hopper on the right.
    voxel(0.95, 0.5, 0.6, 0.5, 0.12, 1.7, 'steelDark'),
    voxel(0.95, 0.72, 1.1, 0.42, 0.28, 0.42, 'copperDim'),
    voxel(0.95, 0.88, 1.1, 0.24, 0.14, 0.24, 'copper'),
    voxel(0.95, 0.86, 1.32, 0.08, 0.08, 0.08, 'amberBright', { glow: true }),
    // Stacked ore crates at the front left.
    voxel(-0.75, 0.4, 1.35, 0.52, 0.42, 0.52, 'rustDark'),
    voxel(-0.75, 0.44, 1.35, 0.56, 0.07, 0.56, 'hazard'),
    voxel(-0.75, 0.72, 1.35, 0.36, 0.2, 0.36, 'copperDim'),
    voxel(-1.35, 0.24, 0.85, 0.34, 0.26, 0.34, 'oreDark'),
  );
  // Loose ore chunks around the shoal.
  for (let i = 0; i < 9; i += 1) {
    const angle = (i / 9) * Math.PI * 2 + 0.4;
    const radius = 2.35 + hash3(i, 3, 2, 617) * 0.6;
    const size = 0.24 + hash3(i, 5, 7, 619) * 0.28;
    specs.push({
      x: Math.cos(angle) * radius,
      y: -0.05 + hash3(i, 7, 1, 631) * 0.5,
      z: Math.sin(angle) * radius,
      w: size,
      h: size * 0.82,
      d: size,
      color: i % 3 === 0 ? 'copper' : 'rockWarm',
    });
  }
  return specs;
}

function tradeStationVoxels(): VoxelSpec[] {
  const specs: VoxelSpec[] = [
    // Layered blue-white trade habitat.
    voxel(0, 0.02, 0, 2.6, 0.28, 1.8, 'tradeBlueDark'),
    voxel(0, 0.3, 0, 2.9, 0.3, 2.1, 'tradeWhite'),
    voxel(0, 0.16, 0, 3.0, 0.1, 2.2, 'tradeBlue'),
    voxel(0, 0.6, 0, 1.8, 0.34, 1.5, 'tradeWhite'),
    voxel(0, 0.66, 0, 1.86, 0.12, 1.56, 'tradeBlue'),
    voxel(0, 0.94, 0, 1.2, 0.36, 1.0, 'tradeWhite'),
    voxel(0, 1.26, 0, 0.72, 0.32, 0.72, 'tradeBlueLight'),
    voxel(0, 1.52, 0, 0.42, 0.22, 0.42, 'tradeWhite'),
    voxel(0, 1.86, 0, 0.06, 0.46, 0.06, 'steelLight'),
    voxel(0, 2.14, 0, 0.15, 0.15, 0.15, 'cyanBright', { glow: true, pulse: 0.35 }),
    // Lit windows on the hull, tower, and side faces.
    voxel(-1.0, 0.33, 1.06, 0.22, 0.12, 0.04, 'amberBright', { glow: true }),
    voxel(-0.5, 0.33, 1.06, 0.22, 0.12, 0.04, 'tradeBlueLight', { glow: true }),
    voxel(0, 0.33, 1.06, 0.22, 0.12, 0.04, 'amberBright', { glow: true }),
    voxel(0.5, 0.33, 1.06, 0.22, 0.12, 0.04, 'tradeBlueLight', { glow: true }),
    voxel(1.0, 0.33, 1.06, 0.22, 0.12, 0.04, 'amberBright', { glow: true }),
    voxel(1.46, 0.33, 0, 0.04, 0.12, 0.8, 'tradeBlueLight', { glow: true }),
    voxel(-1.46, 0.33, 0, 0.04, 0.12, 0.8, 'tradeBlueLight', { glow: true }),
    voxel(-0.34, 0.66, 0.79, 0.16, 0.12, 0.04, 'cyanBright', { glow: true }),
    voxel(0, 0.66, 0.79, 0.16, 0.12, 0.04, 'amberBright', { glow: true }),
    voxel(0.34, 0.66, 0.79, 0.16, 0.12, 0.04, 'cyanBright', { glow: true }),
    voxel(-0.28, 0.95, 0.53, 0.14, 0.14, 0.04, 'amber', { glow: true }),
    voxel(0, 0.95, 0.53, 0.14, 0.14, 0.04, 'tradeBlueLight', { glow: true }),
    voxel(0.28, 0.95, 0.53, 0.14, 0.14, 0.04, 'amber', { glow: true }),
    // Docking arms with cyan lights.
    voxel(2.0, 0.52, 0, 0.9, 0.12, 0.3, 'tradeBlue'),
    voxel(-2.0, 0.52, 0, 0.9, 0.12, 0.3, 'tradeBlue'),
    voxel(2.45, 0.52, 0, 0.22, 0.32, 0.5, 'tradeWhite'),
    voxel(-2.45, 0.52, 0, 0.22, 0.32, 0.5, 'tradeWhite'),
    voxel(2.58, 0.6, 0, 0.09, 0.12, 0.12, 'cyan', { glow: true }),
    voxel(-2.58, 0.6, 0, 0.09, 0.12, 0.12, 'cyan', { glow: true }),
    // Solar wings behind the tower.
    voxel(1.2, 1.2, -0.78, 0.08, 0.42, 0.08, 'steelLight'),
    voxel(-1.2, 1.2, -0.78, 0.08, 0.42, 0.08, 'steelLight'),
    voxel(1.65, 1.44, -0.78, 1.1, 0.06, 0.66, 'solar'),
    voxel(-1.65, 1.44, -0.78, 1.1, 0.06, 0.66, 'solar'),
    voxel(1.65, 1.48, -0.78, 0.06, 0.03, 0.66, 'solarLight'),
    voxel(-1.65, 1.48, -0.78, 0.06, 0.03, 0.66, 'solarLight'),
    voxel(1.65, 1.48, -0.78, 1.1, 0.03, 0.06, 'solarLight'),
    voxel(-1.65, 1.48, -0.78, 1.1, 0.03, 0.06, 'solarLight'),
    // Cargo staging on the front deck.
    voxel(0.72, 0.62, 1.02, 0.46, 0.42, 0.46, 'amberDim'),
    voxel(0.72, 0.67, 1.02, 0.5, 0.06, 0.5, 'hazard'),
    voxel(0.3, 0.86, 1.0, 0.34, 0.3, 0.34, 'creamDim'),
    voxel(1.18, 0.56, 0.85, 0.32, 0.3, 0.32, 'tradeBlue'),
    // Corner running lights.
    voxel(1.3, 0.49, 0.82, 0.12, 0.1, 0.12, 'cyanBright', { glow: true }),
    voxel(-1.3, 0.49, 0.82, 0.12, 0.1, 0.12, 'cyanBright', { glow: true }),
    voxel(1.3, 0.49, -0.82, 0.12, 0.1, 0.12, 'cyanBright', { glow: true }),
    voxel(-1.3, 0.49, -0.82, 0.12, 0.1, 0.12, 'cyanBright', { glow: true }),
  ];
  return specs;
}

function derelictVoxels(): VoxelSpec[] {
  const aftLocal: VoxelSpec[] = [
    voxel(0, 0.3, 0, 1.8, 0.72, 1.15, 'derelict'),
    voxel(-0.55, 0.3, 0, 0.72, 0.6, 1.25, 'derelictMid'),
    voxel(-0.2, 0.72, 0, 1.55, 0.12, 0.85, 'derelictDark'),
    voxel(0.55, 0.78, 0.28, 0.5, 0.18, 0.42, 'derelictLight'),
    // Exposed ribs.
    voxel(-0.7, 0.82, -0.48, 0.11, 0.5, 0.9, 'derelictLight'),
    voxel(-0.25, 0.82, -0.48, 0.11, 0.62, 0.9, 'derelictMid'),
    voxel(0.2, 0.82, -0.48, 0.11, 0.44, 0.9, 'derelictLight'),
    // Faint dead windows.
    voxel(-0.45, 0.42, 0.6, 0.18, 0.12, 0.04, 'derelictBeaconDim', {
      glow: true,
      pulse: 0.45,
    }),
    voxel(0, 0.42, 0.6, 0.18, 0.12, 0.04, 'derelictMid'),
    voxel(0.45, 0.42, 0.6, 0.18, 0.12, 0.04, 'derelictBeaconDim', {
      glow: true,
      pulse: 0.2,
    }),
    voxel(-0.3, -0.12, 0, 1.25, 0.18, 0.5, 'derelictDark'),
  ];
  const bowLocal: VoxelSpec[] = [
    // Skeletal bow frame with surviving hull plates.
    voxel(0, 0.28, 0, 1.7, 0.16, 0.24, 'derelictLight'),
    voxel(-0.35, 0.52, 0, 0.13, 0.52, 1.0, 'derelictMid'),
    voxel(0.15, 0.52, 0, 0.13, 0.6, 1.0, 'derelictLight'),
    voxel(0.65, 0.5, 0, 0.13, 0.46, 0.9, 'derelictMid'),
    voxel(-0.45, 0.28, 0.46, 0.62, 0.5, 0.08, 'derelict'),
    voxel(0.2, 0.28, -0.46, 0.72, 0.46, 0.08, 'derelictDark'),
    voxel(0.05, 0.7, 0.22, 0.5, 0.14, 0.38, 'derelictDark'),
    voxel(0.95, 0.36, 0, 0.3, 0.42, 0.7, 'derelictMid'),
    voxel(1.1, 0.55, 0.18, 0.26, 0.16, 0.26, 'derelict'),
    voxel(0.5, 0.72, -0.24, 0.2, 0.2, 0.2, 'derelictLight'),
    // Torn end at the break.
    voxel(-0.8, 0.28, 0, 0.22, 0.3, 0.7, 'derelictDark'),
  ];
  const specs: VoxelSpec[] = [];
  // Drifting dark debris around the broken hull.
  specs.push(
    ...rockField({
      cx: 0,
      cy: -0.4,
      cz: 0,
      rx: 2.5,
      ry: 0.5,
      rz: 1.8,
      cell: 0.5,
      seed: 131,
      colors: ['derelictDark', 'derelict', 'derelictMid'],
    }),
  );
  specs.push(...placeVoxels(aftLocal, -1.25, 0.5, 0.15, 0.24));
  specs.push(...placeVoxels(bowLocal, 1.35, 0.55, -0.18, -0.2));
  // Spars and a dead antenna mast rising from the aft section.
  specs.push(
    voxel(-1.35, 1.2, -0.45, 0.08, 0.5, 0.08, 'derelictMid'),
    voxel(-1.35, 1.5, -0.45, 0.14, 0.14, 0.14, 'derelictBeaconDim', {
      glow: true,
      pulse: 0.55,
    }),
    voxel(1.85, 1.2, 0.1, 0.07, 0.55, 0.07, 'derelictLight'),
    voxel(1.85, 1.55, 0.1, 0.14, 0.14, 0.14, 'derelictBeacon', {
      glow: true,
      pulse: 0.3,
    }),
    // A broken solar wing, barely catching the light.
    beamBetween(
      { x: -0.6, y: 0.9, z: -0.4 },
      { x: -1.4, y: 0.9, z: -1.5 },
      0.1,
      0.08,
      'derelictMid',
    ),
    voxel(-1.55, 0.9, -1.65, 0.95, 0.06, 0.62, 'solar', { ry: 0.68 }),
    // Loose plates drifting in the break.
    voxel(0.1, 0.75, 0.1, 0.26, 0.08, 0.5, 'derelict', { ry: 0.5 }),
    voxel(0.05, 0.1, 0.8, 0.34, 0.1, 0.22, 'derelictMid', { ry: -0.4 }),
    voxel(-0.1, 1.05, -0.2, 0.14, 0.14, 0.5, 'derelictLight', { ry: 0.3 }),
    voxel(2.35, 0.3, -0.75, 0.26, 0.26, 0.26, 'derelictMid'),
    voxel(-2.35, 0.2, 0.9, 0.3, 0.2, 0.3, 'derelictDark'),
  );
  return specs;
}

export const SITE_VISUALS: Record<SiteId, SiteVisual> = {
  'ice-belt': {
    id: 'ice-belt',
    label: 'Kessler Ice Belt',
    accent: 'cyan',
    labelY: 4.0,
    voxels: iceBeltVoxels(),
  },
  'ore-shoal': {
    id: 'ore-shoal',
    label: 'Anvil Ore Shoal',
    accent: 'copper',
    labelY: 3.2,
    voxels: oreShoalVoxels(),
  },
  'trade-station': {
    id: 'trade-station',
    label: 'Port Meridian',
    accent: 'tradeBlueLight',
    labelY: 3.0,
    voxels: tradeStationVoxels(),
  },
  derelict: {
    id: 'derelict',
    label: 'The Drydock Wreck',
    accent: 'derelictBeacon',
    labelY: 2.9,
    voxels: derelictVoxels(),
  },
};

/** Content ids are authoritative; these tables must stay exhaustive. */
export const VISUAL_IDS = {
  modules: MODULE_IDS,
  ships: SHIP_IDS,
  sites: SITE_IDS,
} as const;
