/**
 * Station view: a voxel asteroid yard with a readable 6x4 pad, a distinct
 * cluster for every module id, a ghost build preview, and a selected-cell
 * frame. The static environment is baked at mount; `update` only rewrites
 * bounded dynamic instances and never allocates GPU objects.
 */
import * as THREE from 'three';
import {
  GRID_HEIGHT,
  GRID_WIDTH,
  MODULE_IDS,
  type GameState,
  type ModuleId,
} from '../sim';
import type { ColorToken } from './palette';
import {
  CELL_SIZE,
  MODULE_VISUALS,
  PAD_TOP_Y,
  cellCenter,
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
  writeVoxel,
  type PulseGroup,
  type RenderMaterials,
} from './voxel';

const CELL_COUNT = GRID_WIDTH * GRID_HEIGHT;
const HALF_W = (GRID_WIDTH * CELL_SIZE) / 2;
const HALF_H = (GRID_HEIGHT * CELL_SIZE) / 2;

function buildPadEnvironment(): VoxelSpec[] {
  const specs: VoxelSpec[] = [];
  const rockColors: ColorToken[] = ['rock', 'rockDark', 'rockMid', 'rockLight', 'rockWarm'];

  // Asteroid mass under and around the pad.
  specs.push(
    ...rockField({
      cx: 0,
      cy: -1.55,
      cz: 0.2,
      rx: 6.8,
      ry: 1.4,
      rz: 5.1,
      cell: 1.0,
      seed: 11,
      colors: rockColors,
    }),
    ...rockField({
      cx: -7.2,
      cy: -1.2,
      cz: 1.5,
      rx: 1.5,
      ry: 1.0,
      rz: 1.7,
      cell: 0.72,
      seed: 23,
      colors: rockColors,
    }),
    ...rockField({
      cx: 7.0,
      cy: -1.35,
      cz: -1.4,
      rx: 1.6,
      ry: 1.05,
      rz: 1.5,
      cell: 0.72,
      seed: 29,
      colors: rockColors,
    }),
  );

  // Pad slab and the 24 plates.
  specs.push(voxel(0, -0.06, 0, 11.5, 0.24, 7.8, 'padBase'));
  for (let cell = 0; cell < CELL_COUNT; cell += 1) {
    const { x, z } = cellCenter(cell);
    const gx = cell % GRID_WIDTH;
    const gy = Math.floor(cell / GRID_WIDTH);
    specs.push(
      voxel(x, PAD_TOP_Y - 0.04, z, 1.6, 0.08, 1.6, (gx + gy) % 2 === 0 ? 'pad' : 'padAlt'),
      voxel(x, PAD_TOP_Y + 0.006, z, 0.34, 0.012, 0.34, 'padLine'),
    );
  }
  // Raised grid seams.
  for (let i = 1; i < GRID_WIDTH; i += 1) {
    specs.push(voxel((i - GRID_WIDTH / 2) * CELL_SIZE, PAD_TOP_Y + 0.012, 0, 0.035, 0.012, HALF_H * 2, 'padLine'));
  }
  for (let j = 1; j < GRID_HEIGHT; j += 1) {
    specs.push(voxel(0, PAD_TOP_Y + 0.012, (j - GRID_HEIGHT / 2) * CELL_SIZE, HALF_W * 2, 0.012, 0.035, 'padLine'));
  }

  // Hazard border around the pad.
  specs.push(
    voxel(HALF_W + 0.18, 0.09, 0, 0.36, 0.14, HALF_H * 2 + 0.5, 'steelDark'),
    voxel(-HALF_W - 0.18, 0.09, 0, 0.36, 0.14, HALF_H * 2 + 0.5, 'steelDark'),
    voxel(0, 0.09, HALF_H + 0.18, HALF_W * 2 + 0.5, 0.14, 0.36, 'steelDark'),
    voxel(0, 0.09, -HALF_H - 0.18, HALF_W * 2 + 0.5, 0.14, 0.36, 'steelDark'),
  );
  for (let i = 0; i < 11; i += 1) {
    const z = -3.3 + i * 0.66;
    const color: ColorToken = i % 2 === 0 ? 'hazard' : 'hazardDark';
    specs.push(
      voxel(HALF_W + 0.18, 0.17, z, 0.28, 0.025, 0.34, color),
      voxel(-HALF_W - 0.18, 0.17, z, 0.28, 0.025, 0.34, color),
    );
  }
  for (let i = 0; i < 16; i += 1) {
    const x = -4.95 + i * 0.66;
    const color: ColorToken = i % 2 === 0 ? 'hazardDark' : 'hazard';
    specs.push(
      voxel(x, 0.17, HALF_H + 0.18, 0.34, 0.025, 0.28, color),
      voxel(x, 0.17, -HALF_H - 0.18, 0.34, 0.025, 0.28, color),
    );
  }
  specs.push(
    voxel(HALF_W + 0.18, 0.17, HALF_H + 0.18, 0.36, 0.025, 0.36, 'hazard'),
    voxel(-HALF_W - 0.18, 0.17, HALF_H + 0.18, 0.36, 0.025, 0.36, 'hazard'),
    voxel(HALF_W + 0.18, 0.17, -HALF_H - 0.18, 0.36, 0.025, 0.36, 'hazard'),
    voxel(-HALF_W - 0.18, 0.17, -HALF_H - 0.18, 0.36, 0.025, 0.36, 'hazard'),
  );

  // Tall light masts at the back corners.
  for (const x of [-5.32, 5.32]) {
    specs.push(
      voxel(x, 0.2, -3.64, 0.32, 0.24, 0.32, 'steelDark'),
      voxel(x, 1.0, -3.64, 0.16, 1.8, 0.16, 'steel'),
      voxel(x, 1.88, -3.64, 0.46, 0.1, 0.12, 'steelDark'),
      voxel(x, 2.0, -3.64, 0.18, 0.16, 0.18, 'amberBright', { glow: true, pulse: 0.15 }),
    );
  }
  // Low bollards and cyan deck lights at the front corners.
  for (const x of [-5.32, 5.32]) {
    specs.push(
      voxel(x, 0.3, 3.64, 0.24, 0.5, 0.24, 'steelDark'),
      voxel(x, 0.58, 3.64, 0.16, 0.1, 0.16, 'cyan', { glow: true, pulse: 0.5 }),
    );
  }
  // Amber running lights at the side midpoints.
  specs.push(
    voxel(HALF_W + 0.18, 0.27, 0, 0.14, 0.12, 0.14, 'amber', { glow: true, pulse: 0.7 }),
    voxel(-HALF_W - 0.18, 0.27, 0, 0.14, 0.12, 0.14, 'amber', { glow: true, pulse: 0.3 }),
  );

  // Control tower off the back-left corner.
  const tx = -6.78;
  const tz = -2.5;
  specs.push(
    voxel(tx, 0.85, tz, 1.6, 1.7, 1.5, 'steelDark'),
    voxel(tx, 1.84, tz, 1.2, 0.5, 1.2, 'creamDim'),
    voxel(tx, 2.16, tz, 0.92, 0.16, 0.92, 'steelDark'),
    voxel(tx, 2.68, tz, 0.08, 0.9, 0.08, 'steelLight'),
    voxel(tx, 3.18, tz, 0.18, 0.18, 0.18, 'amberBright', { glow: true, pulse: 0.25 }),
  );
  for (const x of [-7.14, -6.78, -6.42]) {
    specs.push(
      voxel(x, 1.18, tz + 0.77, 0.2, 0.34, 0.04, 'amberBright', { glow: true }),
      voxel(x, 1.92, tz + 0.62, 0.16, 0.2, 0.04, 'amber', { glow: true, pulse: 0.6 }),
      voxel(x, 0.52, tz + 0.77, 0.24, 0.2, 0.04, 'amberDim'),
    );
  }
  specs.push(
    voxel(tx + 0.81, 1.18, tz - 0.32, 0.04, 0.34, 0.2, 'amber', { glow: true }),
    voxel(tx + 0.81, 1.18, tz + 0.18, 0.04, 0.34, 0.2, 'cyanBright', { glow: true }),
  );

  // Construction crane off the back-right corner.
  specs.push(
    voxel(6.62, 0.3, -2.42, 0.6, 0.6, 0.6, 'steelDark'),
    voxel(6.62, 1.55, -2.42, 0.28, 2.5, 0.28, 'steel'),
    voxel(5.2, 2.82, -2.42, 2.86, 0.16, 0.22, 'steelDark'),
    voxel(6.2, 2.38, -2.42, 0.05, 0.8, 0.05, 'steelLight'),
    voxel(4.0, 2.18, -2.42, 0.05, 1.1, 0.05, 'steelLight'),
    voxel(4.0, 1.62, -2.42, 0.38, 0.22, 0.38, 'hazard'),
    voxel(6.86, 2.5, -2.42, 0.36, 0.36, 0.36, 'hazardDark'),
    voxel(6.62, 3.05, -2.42, 0.14, 0.14, 0.14, 'amber', { glow: true, pulse: 0.45 }),
  );

  // Fuel and water tanks on the left shoulder.
  specs.push(
    voxel(-6.62, 0.66, 0.25, 1.0, 1.2, 1.0, 'cream'),
    voxel(-6.62, 0.66, 0.25, 1.06, 0.11, 1.06, 'copper'),
    voxel(-6.62, 1.32, 0.25, 0.7, 0.14, 0.7, 'steel'),
    voxel(-6.62, 1.43, 0.25, 0.2, 0.1, 0.2, 'steelLight'),
    voxel(-6.62, 0.56, 1.55, 0.9, 0.9, 0.9, 'creamDim'),
    voxel(-6.62, 0.56, 1.55, 0.96, 0.09, 0.96, 'rust'),
    voxel(-6.62, 1.06, 1.55, 0.6, 0.12, 0.6, 'steel'),
    voxel(-6.62, 1.16, 1.55, 0.18, 0.1, 0.18, 'steelLight'),
    voxel(-6.62, 0.88, 0.9, 0.09, 0.09, 0.36, 'steelLight'),
  );

  // Cargo crates and a work scaffold on the right shoulder.
  specs.push(
    voxel(-6.4, 0.32, 2.92, 0.62, 0.5, 0.62, 'rustDark'),
    voxel(-6.4, 0.36, 2.92, 0.66, 0.07, 0.66, 'hazard'),
    voxel(-6.4, 0.66, 2.92, 0.4, 0.16, 0.4, 'copperDim'),
    voxel(6.7, 0.24, 1.05, 0.54, 0.4, 0.54, 'steelDark'),
    voxel(6.7, 0.28, 1.05, 0.58, 0.06, 0.58, 'hazard'),
    voxel(6.7, 0.55, 1.05, 0.34, 0.22, 0.34, 'creamDim'),
    // Scaffolding: work in progress on the pad's right edge.
    voxel(6.2, 0.85, -0.1, 0.09, 1.6, 0.09, 'steel'),
    voxel(6.8, 0.85, -0.1, 0.09, 1.6, 0.09, 'steel'),
    voxel(6.2, 0.85, 0.7, 0.09, 1.6, 0.09, 'steel'),
    voxel(6.8, 0.85, 0.7, 0.09, 1.6, 0.09, 'steel'),
    voxel(6.5, 1.48, 0.3, 0.78, 0.09, 1.0, 'hazard'),
    voxel(6.5, 1.05, 0.3, 0.78, 0.09, 0.12, 'steelDark'),
  );

  // Pad support struts to the rock below.
  for (const x of [-4.7, 4.7]) {
    for (const z of [-2.9, 2.9]) {
      specs.push(voxel(x, -0.36, z, 0.36, 0.8, 0.36, 'steelDark'));
    }
  }

  return specs;
}

export interface StationScene {
  group: THREE.Group;
  update(
    state: GameState,
    selectedCell: number | null,
    ghostModuleId: ModuleId | null,
    ambientClock: number,
    reducedMotion: boolean,
  ): void;
}

const MODULE_INDEX = new Map<ModuleId, number>(MODULE_IDS.map((id, index) => [id, index]));

export function createStationScene(materials: RenderMaterials): StationScene {
  const group = new THREE.Group();
  group.name = 'station';

  const environment = buildStaticVoxels(materials, buildPadEnvironment(), group);
  const pulseGroups: PulseGroup[] = [...environment.pulseGroups];

  // Fixed capacities for every dynamic station batch.
  let maxSolid = 0;
  let maxGlow = 0;
  let maxGhost = 0;
  for (const id of MODULE_IDS) {
    const visual = MODULE_VISUALS[id];
    let solid = 0;
    let glow = 0;
    for (const spec of visual.voxels) {
      if (spec.glow) glow += 1;
      else solid += 1;
    }
    maxSolid = Math.max(maxSolid, solid);
    maxGlow = Math.max(maxGlow, glow);
    maxGhost = Math.max(maxGhost, visual.voxels.length);
  }

  const moduleSolid = createDynamicMesh(materials, materials.solid, CELL_COUNT * maxSolid, true);
  const moduleGlow = createDynamicMesh(materials, materials.glow, CELL_COUNT * maxGlow, true);
  moduleSolid.name = 'station-modules-solid';
  moduleGlow.name = 'station-modules-glow';
  const ghost = createDynamicMesh(materials, materials.ghost, maxGhost, false);
  ghost.name = 'station-ghost';
  const selection = createDynamicMesh(materials, materials.selection, 12, false);
  selection.name = 'station-selection';
  group.add(moduleSolid, moduleGlow, ghost, selection);

  const scratch = createScratch();
  const cachedModules = new Int8Array(CELL_COUNT).fill(-1);
  let cachedSelected: number | null | undefined;
  let ghostCellIndex = -1;
  let ghostModuleIndex = -1;

  // Selected-cell frame geometry, hovering just above the deck.
  const selectionSpecs: VoxelSpec[] = [
    voxel(0, 0.08, 0.83, 1.72, 0.08, 0.06, 'selection'),
    voxel(0, 0.08, -0.83, 1.72, 0.08, 0.06, 'selection'),
    voxel(0.83, 0.08, 0, 0.06, 0.08, 1.72, 'selection'),
    voxel(-0.83, 0.08, 0, 0.06, 0.08, 1.72, 'selection'),
    voxel(0.83, 0.32, 0.83, 0.09, 0.5, 0.09, 'selection'),
    voxel(-0.83, 0.32, 0.83, 0.09, 0.5, 0.09, 'selection'),
    voxel(0.83, 0.32, -0.83, 0.09, 0.5, 0.09, 'selection'),
    voxel(-0.83, 0.32, -0.83, 0.09, 0.5, 0.09, 'selection'),
    voxel(0.83, 0.62, 0.83, 0.18, 0.12, 0.18, 'selection'),
    voxel(-0.83, 0.62, 0.83, 0.18, 0.12, 0.18, 'selection'),
    voxel(0.83, 0.62, -0.83, 0.18, 0.12, 0.18, 'selection'),
    voxel(-0.83, 0.62, -0.83, 0.18, 0.12, 0.18, 'selection'),
  ];

  function rebuildModules(cells: GameState['station']['grid']['cells']): void {
    let solidCount = 0;
    let glowCount = 0;
    for (let cell = 0; cell < CELL_COUNT; cell += 1) {
      const placed = cells[cell];
      if (!placed) continue;
      const visual = MODULE_VISUALS[placed.moduleId];
      const { x, z } = cellCenter(cell);
      for (const spec of visual.voxels) {
        if (spec.glow) {
          writeVoxel(moduleGlow, scratch, glowCount, spec, x, PAD_TOP_Y, z);
          glowCount += 1;
        } else {
          writeVoxel(moduleSolid, scratch, solidCount, spec, x, PAD_TOP_Y, z);
          solidCount += 1;
        }
      }
    }
    moduleSolid.count = solidCount;
    moduleGlow.count = glowCount;
    moduleSolid.instanceMatrix.needsUpdate = true;
    moduleGlow.instanceMatrix.needsUpdate = true;
    if (moduleSolid.instanceColor !== null) moduleSolid.instanceColor.needsUpdate = true;
    if (moduleGlow.instanceColor !== null) moduleGlow.instanceColor.needsUpdate = true;
  }

  return {
    group,
    update(state, selectedCell, ghostModuleId, ambientClock, reducedMotion) {
      // Module grid diff: 24 cell comparisons, no allocations.
      const cells = state.station.grid.cells;
      let gridChanged = false;
      for (let cell = 0; cell < CELL_COUNT; cell += 1) {
        const placed = cells[cell];
        const index = placed ? (MODULE_INDEX.get(placed.moduleId) ?? -1) : -1;
        if (cachedModules[cell] !== index) {
          cachedModules[cell] = index;
          gridChanged = true;
        }
      }
      if (gridChanged) rebuildModules(cells);

      const validCell =
        selectedCell !== null &&
        Number.isInteger(selectedCell) &&
        selectedCell >= 0 &&
        selectedCell < CELL_COUNT
          ? selectedCell
          : null;
      if (cachedSelected !== selectedCell) {
        cachedSelected = selectedCell;
        if (validCell === null) {
          selection.count = 0;
        } else {
          const { x, z } = cellCenter(validCell);
          selectionSpecs.forEach((spec, index) => {
            setVoxelMatrix(selection, scratch, index, spec, x, PAD_TOP_Y, z);
          });
          selection.count = selectionSpecs.length;
          selection.instanceMatrix.needsUpdate = true;
        }
      }

      // Ghost preview depends on both the module id and the selected cell.
      const nextGhostCell = validCell === null ? -1 : validCell;
      const nextGhostModule =
        ghostModuleId !== null ? (MODULE_INDEX.get(ghostModuleId) ?? -1) : -1;
      if (nextGhostCell !== ghostCellIndex || nextGhostModule !== ghostModuleIndex) {
        ghostCellIndex = nextGhostCell;
        ghostModuleIndex = nextGhostModule;
        if (nextGhostCell === -1 || nextGhostModule === -1) {
          ghost.count = 0;
        } else {
          const moduleId = MODULE_IDS[nextGhostModule];
          const visual = MODULE_VISUALS[moduleId];
          const { x, z } = cellCenter(nextGhostCell);
          let index = 0;
          for (const spec of visual.voxels) {
            setVoxelMatrix(ghost, scratch, index, spec, x, PAD_TOP_Y, z);
            index += 1;
          }
          ghost.count = index;
          ghost.instanceMatrix.needsUpdate = true;
        }
      }

      updatePulseGroups(pulseGroups, scratch, ambientClock, reducedMotion);
    },
  };
}
