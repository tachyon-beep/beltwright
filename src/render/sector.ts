/**
 * Sector view: Kestrel Station, the four surrounding voxel set pieces, fixed
 * route dashes, and the two travelling ships. Set pieces are baked at mount;
 * `update` moves ships along the pure route curves, updates selection halos,
 * and rewrites only the small preallocated pulse batches.
 */
import * as THREE from 'three';
import {
  SHIP_IDS,
  SITE_IDS,
  type GameState,
  type ShipId,
  type SiteId,
} from '../sim';
import type { ColorToken } from './palette';
import {
  SHIP_DOCK_YAW,
  SHIP_DOCKS,
  KESTREL_POSITION,
  SITE_LAYOUT,
  routeLanePoint,
  routeLaneTangent,
  routePoint,
  routeStateForShip,
  routeTangent,
} from './route';
import {
  SHIP_VISUALS,
  SITE_VISUALS,
  beamBetween,
  rockField,
  voxel,
  type VoxelSpec,
} from './visuals';
import {
  buildStaticVoxels,
  createDynamicMesh,
  createScratch,
  setVoxelMatrix,
  updatePulseGroups,
  type PulseGroup,
  type RenderMaterials,
  type VoxelScratch,
} from './voxel';

export const KESTREL_LABEL_Y = 4.9;

export interface SectorPickData {
  kind: 'site' | 'ship';
  id: SiteId | ShipId;
}

export interface SectorScene {
  group: THREE.Group;
  ships: Record<ShipId, THREE.Group>;
  pickables: THREE.Object3D[];
  update(
    state: GameState,
    dayFraction: number,
    selectedShipId: ShipId | null,
    selectedSiteId: SiteId | null,
    ambientClock: number,
    reducedMotion: boolean,
  ): void;
}

function kestrelStationVoxels(): VoxelSpec[] {
  const specs: VoxelSpec[] = rockField({
    cx: 0,
    cy: -0.95,
    cz: 0,
    rx: 3.2,
    ry: 1.15,
    rz: 2.9,
    cell: 0.68,
    seed: 31,
    colors: ['rock', 'rockDark', 'rockMid', 'rockLight', 'rockWarm'],
  });

  specs.push(
    // Core tower and mast.
    voxel(0, 0.28, 0, 1.9, 0.62, 1.9, 'steelDark'),
    voxel(0, 0.72, 0, 1.46, 0.66, 1.46, 'hullWhite'),
    voxel(0, 1.14, 0, 1.0, 0.52, 1.0, 'cream'),
    voxel(0, 1.52, 0, 0.66, 0.46, 0.66, 'steel'),
    voxel(0, 1.86, 0, 0.42, 0.34, 0.42, 'creamDim'),
    voxel(0, 2.12, 0, 0.22, 0.2, 0.22, 'steelDark'),
    voxel(0, 2.44, 0, 0.06, 0.5, 0.06, 'steelLight'),
    voxel(0, 2.76, 0, 0.15, 0.16, 0.15, 'amberBright', { glow: true, pulse: 0.1 }),
    // Lit window rows on the camera-facing core faces.
    voxel(-0.38, 0.72, 0.745, 0.18, 0.26, 0.04, 'amberBright', { glow: true }),
    voxel(0, 0.72, 0.745, 0.18, 0.26, 0.04, 'amber', { glow: true }),
    voxel(0.38, 0.72, 0.745, 0.18, 0.26, 0.04, 'amberBright', { glow: true }),
    voxel(-0.26, 1.14, 0.515, 0.14, 0.22, 0.04, 'amber', { glow: true }),
    voxel(0, 1.14, 0.515, 0.14, 0.22, 0.04, 'amberBright', { glow: true }),
    voxel(0.26, 1.14, 0.515, 0.14, 0.22, 0.04, 'amber', { glow: true }),
    voxel(0.745, 0.72, 0, 0.04, 0.26, 0.3, 'cyanBright', { glow: true }),
    voxel(-0.745, 0.72, 0, 0.04, 0.26, 0.3, 'cyanBright', { glow: true }),
    // Spokes and hub ring.
    voxel(1.05, 0.78, 0, 1.0, 0.12, 0.16, 'steel'),
    voxel(-1.05, 0.78, 0, 1.0, 0.12, 0.16, 'steel'),
    voxel(0, 0.78, 1.05, 0.16, 0.12, 1.0, 'steel'),
    voxel(0, 0.78, -1.05, 0.16, 0.12, 1.0, 'steel'),
    voxel(0, 0.78, 0, 1.6, 0.16, 1.6, 'steelDark'),
  );

  // Habitat ring with amber windows around its outer rim.
  const ringSegments = 12;
  for (let k = 0; k < ringSegments; k += 1) {
    const angle = (k / ringSegments) * Math.PI * 2;
    const rx = Math.cos(angle) * 2.15;
    const rz = Math.sin(angle) * 2.15;
    specs.push(
      voxel(rx, 0.78, rz, 0.34, 0.28, 0.94, 'cream', { ry: -angle }),
      voxel(
        Math.cos(angle) * 2.4,
        0.78,
        Math.sin(angle) * 2.4,
        0.07,
        0.12,
        0.46,
        k % 2 === 0 ? 'amberBright' : 'amber',
        { ry: -angle, glow: true },
      ),
    );
    if (k % 3 === 0) {
      specs.push(voxel(rx, 0.58, rz, 0.12, 0.28, 0.12, 'steelDark'));
    }
  }

  // Solar wings.
  specs.push(
    voxel(1.3, 1.12, 0, 0.8, 0.1, 0.16, 'steelDark'),
    voxel(-1.3, 1.12, 0, 0.8, 0.1, 0.16, 'steelDark'),
    voxel(1.76, 1.02, 0, 0.08, 0.3, 0.08, 'steelDark'),
    voxel(-1.76, 1.02, 0, 0.08, 0.3, 0.08, 'steelDark'),
    voxel(2.5, 1.18, 0, 1.4, 0.05, 1.85, 'solar'),
    voxel(-2.5, 1.18, 0, 1.4, 0.05, 1.85, 'solar'),
    voxel(2.5, 1.22, 0, 0.06, 0.03, 1.85, 'solarLight'),
    voxel(-2.5, 1.22, 0, 0.06, 0.03, 1.85, 'solarLight'),
    voxel(2.5, 1.22, 0.45, 1.4, 0.03, 0.05, 'solarLight'),
    voxel(-2.5, 1.22, 0.45, 1.4, 0.03, 0.05, 'solarLight'),
    voxel(2.5, 1.22, -0.45, 1.4, 0.03, 0.05, 'solarLight'),
    voxel(-2.5, 1.22, -0.45, 1.4, 0.03, 0.05, 'solarLight'),
    // Ring beacons.
    voxel(2.15, 1.18, 0, 0.08, 0.38, 0.08, 'steelLight'),
    voxel(2.15, 1.43, 0, 0.11, 0.11, 0.11, 'cyan', { glow: true, pulse: 0.4 }),
    voxel(-2.15, 1.18, 0, 0.08, 0.38, 0.08, 'steelLight'),
    voxel(-2.15, 1.43, 0, 0.11, 0.11, 0.11, 'cyan', { glow: true, pulse: 0.7 }),
  );

  // Docking arms reaching the two ship berths.
  specs.push(
    beamBetween(
      { x: -1.86, y: 0.78, z: 1.07 },
      { x: -3.1, y: 0.78, z: 1.78 },
      0.18,
      0.14,
      'steel',
    ),
    voxel(-3.4, 0.7, 1.95, 0.54, 0.12, 0.54, 'steelDark'),
    voxel(-3.4, 0.86, 1.95, 0.15, 0.15, 0.15, 'amber', { glow: true, pulse: 0.35 }),
    beamBetween(
      { x: 1.77, y: 0.82, z: -1.22 },
      { x: 2.95, y: 0.82, z: -2.03 },
      0.22,
      0.16,
      'steelDark',
    ),
    voxel(3.2, 0.74, -2.2, 0.62, 0.14, 0.62, 'steel'),
    voxel(3.2, 0.93, -2.2, 0.16, 0.16, 0.16, 'amberBright', { glow: true, pulse: 0.65 }),
  );

  return specs;
}

const ROUTE_COLORS: Record<SiteId, ColorToken> = {
  'ice-belt': 'routeIce',
  'ore-shoal': 'routeOre',
  'trade-station': 'routeTrade',
  derelict: 'routeDerelict',
};

function routeDashVoxels(): VoxelSpec[] {
  const specs: VoxelSpec[] = [];
  const dashCount = 16;
  for (const siteId of SITE_IDS) {
    for (let i = 0; i < dashCount; i += 1) {
      const t = 0.07 + (i / (dashCount - 1)) * 0.86;
      const point = routeLanePoint(siteId, t);
      const tangent = routeLaneTangent(siteId, t);
      specs.push(
        voxel(
          point.x,
          point.y,
          point.z,
          0.16,
          0.055,
          0.48,
          ROUTE_COLORS[siteId],
          { ry: Math.atan2(tangent.x, tangent.z), glow: true },
        ),
      );
    }
  }
  return specs;
}

interface Bounds {
  center: [number, number, number];
  size: [number, number, number];
}

function boundsFor(specs: readonly VoxelSpec[]): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const spec of specs) {
    minX = Math.min(minX, spec.x - spec.w / 2);
    maxX = Math.max(maxX, spec.x + spec.w / 2);
    minY = Math.min(minY, spec.y - spec.h / 2);
    maxY = Math.max(maxY, spec.y + spec.h / 2);
    minZ = Math.min(minZ, spec.z - spec.d / 2);
    maxZ = Math.max(maxZ, spec.z + spec.d / 2);
  }
  return {
    center: [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2],
    size: [maxX - minX, maxY - minY, maxZ - minZ],
  };
}

function createPickMesh(
  materials: RenderMaterials,
  specs: readonly VoxelSpec[],
  padding: number,
  pick: SectorPickData,
): THREE.Mesh {
  const bounds = boundsFor(specs);
  const mesh = new THREE.Mesh(materials.box, materials.solid);
  mesh.visible = false;
  mesh.position.set(bounds.center[0], bounds.center[1], bounds.center[2]);
  mesh.scale.set(
    bounds.size[0] + padding,
    bounds.size[1] + padding,
    bounds.size[2] + padding,
  );
  mesh.userData.renderPick = pick;
  return mesh;
}

const HALO_SPECS: VoxelSpec[] = [];
for (let i = 0; i < 18; i += 1) {
  const angle = (i / 18) * Math.PI * 2;
  HALO_SPECS.push(
    voxel(Math.cos(angle), 0, Math.sin(angle), 0.12, 0.05, 0.4, 'selection', {
      ry: -angle,
    }),
  );
}
for (let i = 0; i < 6; i += 1) {
  const angle = (i / 6) * Math.PI * 2 + Math.PI / 12;
  HALO_SPECS.push(
    voxel(Math.cos(angle) * 1.1, 0.03, Math.sin(angle) * 1.1, 0.26, 0.07, 0.26, 'selection', {
      ry: -angle,
    }),
  );
}

function createHalo(materials: RenderMaterials, scratch: VoxelScratch): THREE.Group {
  const group = new THREE.Group();
  const mesh = createDynamicMesh(materials, materials.selection, HALO_SPECS.length, false);
  HALO_SPECS.forEach((spec, index) => {
    setVoxelMatrix(mesh, scratch, index, spec);
  });
  mesh.count = HALO_SPECS.length;
  mesh.instanceMatrix.needsUpdate = true;
  group.add(mesh);
  group.visible = false;
  return group;
}

function shortestAngleDifference(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function lerpAngle(from: number, to: number, t: number): number {
  return from + shortestAngleDifference(from, to) * t;
}

export function createSectorScene(materials: RenderMaterials): SectorScene {
  const group = new THREE.Group();
  group.name = 'sector';
  const pulseGroups: PulseGroup[] = [];
  const pickables: THREE.Object3D[] = [];
  const scratch = createScratch();

  // Kestrel Station at the centre of the sector.
  group.position.set(KESTREL_POSITION.x, KESTREL_POSITION.y, KESTREL_POSITION.z);

  // Site set pieces and their click volumes.
  for (const siteId of SITE_IDS) {
    const layout = SITE_LAYOUT[siteId];
    const siteGroup = new THREE.Group();
    siteGroup.name = `site-${siteId}`;
    siteGroup.position.set(layout.position.x, layout.position.y, layout.position.z);
    const visual = SITE_VISUALS[siteId];
    const batch = buildStaticVoxels(materials, visual.voxels, siteGroup);
    pulseGroups.push(...batch.pulseGroups);
    const pick = createPickMesh(materials, visual.voxels, 1.0, { kind: 'site', id: siteId });
    siteGroup.add(pick);
    pickables.push(pick);
    group.add(siteGroup);
  }

  // Route lanes, drawn as fixed voxel dashes.
  pulseGroups.push(...buildStaticVoxels(materials, routeDashVoxels(), group).pulseGroups);

  // Kestrel Station set piece (non-interactive; site selections cover the four sites).
  const station = new THREE.Group();
  station.name = 'kestrel-station';
  const stationBatch = buildStaticVoxels(materials, kestrelStationVoxels(), station);
  pulseGroups.push(...stationBatch.pulseGroups);
  group.add(station);

  // Ships with their own pulse batches and click volumes.
  const ships = {} as Record<ShipId, THREE.Group>;
  for (const shipId of SHIP_IDS) {
    const shipVisual = SHIP_VISUALS[shipId];
    const shipGroup = new THREE.Group();
    shipGroup.name = `ship-${shipId}`;
    const dock = SHIP_DOCKS[shipId];
    shipGroup.position.set(dock.x, dock.y, dock.z);
    shipGroup.rotation.y = SHIP_DOCK_YAW[shipId];
    const batch = buildStaticVoxels(materials, shipVisual.voxels, shipGroup);
    pulseGroups.push(...batch.pulseGroups);
    const pick = createPickMesh(materials, shipVisual.voxels, 0.9, {
      kind: 'ship',
      id: shipId,
    });
    shipGroup.add(pick);
    pickables.push(pick);
    group.add(shipGroup);
    ships[shipId] = shipGroup;
  }

  // Selection halos for the sector view.
  const siteHalo = createHalo(materials, scratch);
  const shipHalo = createHalo(materials, scratch);
  group.add(siteHalo, shipHalo);

  return {
    group,
    ships,
    pickables,
    update(state, dayFraction, selectedShipId, selectedSiteId, ambientClock, reducedMotion) {
      for (const shipId of SHIP_IDS) {
        const shipGroup = ships[shipId];
        const shipState = state.ships[shipId];
        const route = routeStateForShip(shipState, dayFraction);
        if (route.siteId === null) {
          const dock = SHIP_DOCKS[shipId];
          shipGroup.position.set(dock.x, dock.y, dock.z);
          shipGroup.rotation.set(0, SHIP_DOCK_YAW[shipId], 0);
          continue;
        }
        const position = routePoint(shipId, route.siteId, route.progress);
        const tangent = routeTangent(shipId, route.siteId, route.progress);
        const facing = Math.atan2(tangent.x, tangent.z);
        let yaw: number;
        if (route.phase === 'outbound') {
          yaw = lerpAngle(
            SHIP_DOCK_YAW[shipId],
            facing,
            smoothstep(0, 0.18, route.progress),
          );
        } else if (route.phase === 'working') {
          yaw = facing + Math.PI * route.workProgress;
        } else {
          yaw = lerpAngle(
            SHIP_DOCK_YAW[shipId],
            facing + Math.PI,
            smoothstep(0, 0.18, route.progress),
          );
        }
        const bob =
          reducedMotion || route.phase === 'working'
            ? 0
            : Math.sin((ambientClock * 0.9 + (shipId === 'sparrow' ? 0.1 : 0.55)) * Math.PI * 2) *
              0.07;
        shipGroup.position.set(position.x, position.y + bob, position.z);
        shipGroup.rotation.set(0, yaw, 0);
      }

      if (selectedSiteId !== null) {
        const layout = SITE_LAYOUT[selectedSiteId];
        const scale = layout.radius + 0.25;
        siteHalo.position.set(layout.position.x, layout.position.y + 0.45, layout.position.z);
        siteHalo.scale.set(scale, 1, scale);
        siteHalo.rotation.y = reducedMotion ? 0.3 : ambientClock * 0.35;
        siteHalo.visible = true;
      } else {
        siteHalo.visible = false;
      }

      if (selectedShipId !== null) {
        const shipGroup = ships[selectedShipId];
        shipHalo.position.set(
          shipGroup.position.x,
          shipGroup.position.y - 0.6,
          shipGroup.position.z,
        );
        shipHalo.scale.set(1.35, 1, 1.35);
        shipHalo.rotation.y = reducedMotion ? 0.55 : ambientClock * 0.45;
        shipHalo.visible = true;
      } else {
        shipHalo.visible = false;
      }

      updatePulseGroups(pulseGroups, scratch, ambientClock, reducedMotion);
    },
  };
}
