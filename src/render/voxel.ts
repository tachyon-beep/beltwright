/**
 * Shared voxel plumbing: one BoxGeometry and a handful of materials serve
 * every batch. All GPU objects are created while the renderer mounts;
 * per-frame work only writes instance matrices/colours and counts.
 */
import * as THREE from 'three';
import { RENDER_PALETTE, type ColorToken } from './palette';
import type { VoxelSpec } from './visuals';

export interface RenderMaterials {
  box: THREE.BoxGeometry;
  solid: THREE.MeshStandardMaterial;
  glow: THREE.MeshBasicMaterial;
  ghost: THREE.MeshBasicMaterial;
  selection: THREE.MeshBasicMaterial;
}

export interface VoxelScratch {
  matrix: THREE.Matrix4;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: THREE.Vector3;
  euler: THREE.Euler;
}

export const PALETTE_COLORS = Object.fromEntries(
  Object.entries(RENDER_PALETTE).map(([token, hex]) => [token, new THREE.Color(hex)]),
) as Record<ColorToken, THREE.Color>;

const WHITE = new THREE.Color(0xffffff);

export function createMaterials(): RenderMaterials {
  return {
    box: new THREE.BoxGeometry(1, 1, 1),
    solid: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.84,
      metalness: 0.06,
    }),
    glow: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    ghost: new THREE.MeshBasicMaterial({
      color: RENDER_PALETTE.ghost,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      toneMapped: false,
    }),
    selection: new THREE.MeshBasicMaterial({
      color: RENDER_PALETTE.selection,
      toneMapped: false,
    }),
  };
}

export function disposeMaterials(materials: RenderMaterials): void {
  materials.box.dispose();
  materials.solid.dispose();
  materials.glow.dispose();
  materials.ghost.dispose();
  materials.selection.dispose();
}

export function createScratch(): VoxelScratch {
  return {
    matrix: new THREE.Matrix4(),
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    scale: new THREE.Vector3(),
    euler: new THREE.Euler(),
  };
}

export function setVoxelMatrix(
  mesh: THREE.InstancedMesh,
  scratch: VoxelScratch,
  index: number,
  spec: VoxelSpec,
  offsetX = 0,
  offsetY = 0,
  offsetZ = 0,
  scaleMultiplier = 1,
): void {
  scratch.position.set(spec.x + offsetX, spec.y + offsetY, spec.z + offsetZ);
  scratch.euler.set(spec.rx ?? 0, spec.ry ?? 0, spec.rz ?? 0);
  scratch.quaternion.setFromEuler(scratch.euler);
  scratch.scale.set(
    spec.w * scaleMultiplier,
    spec.h * scaleMultiplier,
    spec.d * scaleMultiplier,
  );
  scratch.matrix.compose(scratch.position, scratch.quaternion, scratch.scale);
  mesh.setMatrixAt(index, scratch.matrix);
}

export function writeVoxel(
  mesh: THREE.InstancedMesh,
  scratch: VoxelScratch,
  index: number,
  spec: VoxelSpec,
  offsetX = 0,
  offsetY = 0,
  offsetZ = 0,
): void {
  setVoxelMatrix(mesh, scratch, index, spec, offsetX, offsetY, offsetZ);
  mesh.setColorAt(index, PALETTE_COLORS[spec.color]);
}

/**
 * A dynamic batch with fixed capacity and preallocated colour storage. The
 * initial `setColorAt` is what allocates `instanceColor`, so it happens here at
 * mount, never in `sync`.
 */
export function createDynamicMesh(
  materials: RenderMaterials,
  material: THREE.Material,
  capacity: number,
  colored: boolean,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(materials.box, material, capacity);
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (colored) mesh.setColorAt(0, WHITE);
  mesh.count = 0;
  return mesh;
}

export interface PulseTarget {
  index: number;
  spec: VoxelSpec;
  /** 0..1 wave phase. */
  pulse: number;
}

export interface PulseGroup {
  mesh: THREE.InstancedMesh;
  targets: PulseTarget[];
}

export interface StaticVoxelBatch {
  solid: THREE.InstancedMesh | null;
  glow: THREE.InstancedMesh | null;
  pulseGroups: PulseGroup[];
}

/** Build the fixed instanced meshes for one static set piece. Mount-time only. */
export function buildStaticVoxels(
  materials: RenderMaterials,
  specs: readonly VoxelSpec[],
  parent: THREE.Object3D,
): StaticVoxelBatch {
  const solidSpecs: VoxelSpec[] = [];
  const glowSpecs: VoxelSpec[] = [];
  for (const spec of specs) {
    if (spec.glow) glowSpecs.push(spec);
    else solidSpecs.push(spec);
  }
  const scratch = createScratch();
  const pulseGroups: PulseGroup[] = [];
  let solid: THREE.InstancedMesh | null = null;
  let glow: THREE.InstancedMesh | null = null;

  if (solidSpecs.length > 0) {
    const mesh = new THREE.InstancedMesh(materials.box, materials.solid, solidSpecs.length);
    mesh.frustumCulled = false;
    const targets: PulseTarget[] = [];
    solidSpecs.forEach((spec, index) => {
      writeVoxel(mesh, scratch, index, spec);
      if (spec.pulse !== undefined) targets.push({ index, spec, pulse: spec.pulse });
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
    parent.add(mesh);
    solid = mesh;
    if (targets.length > 0) pulseGroups.push({ mesh, targets });
  }

  if (glowSpecs.length > 0) {
    const mesh = new THREE.InstancedMesh(materials.box, materials.glow, glowSpecs.length);
    mesh.frustumCulled = false;
    const targets: PulseTarget[] = [];
    glowSpecs.forEach((spec, index) => {
      writeVoxel(mesh, scratch, index, spec);
      if (spec.pulse !== undefined) targets.push({ index, spec, pulse: spec.pulse });
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
    parent.add(mesh);
    glow = mesh;
    if (targets.length > 0) pulseGroups.push({ mesh, targets });
  }

  return { solid, glow, pulseGroups };
}

const PULSE_AMPLITUDE = 0.12;
const PULSE_RATE = 0.6;

/**
 * Slow, smooth breathing on beacons and engine glow. Reduced motion writes the
 * rest pose (scale 1); it never stops `dayFraction`-driven travel.
 */
export function updatePulseGroups(
  groups: readonly PulseGroup[],
  scratch: VoxelScratch,
  ambientClock: number,
  reducedMotion: boolean,
): void {
  for (const group of groups) {
    for (const target of group.targets) {
      const scale = reducedMotion
        ? 1
        : 1 +
          PULSE_AMPLITUDE *
            Math.sin((ambientClock * PULSE_RATE + target.pulse) * Math.PI * 2);
      setVoxelMatrix(group.mesh, scratch, target.index, target.spec, 0, 0, 0, scale);
    }
    group.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Fill a dynamic coloured mesh from a template, starting at `startIndex`. */
export function appendTemplate(
  mesh: THREE.InstancedMesh,
  scratch: VoxelScratch,
  specs: readonly VoxelSpec[],
  startIndex: number,
  offsetX: number,
  offsetY: number,
  offsetZ: number,
): number {
  let index = startIndex;
  for (const spec of specs) {
    writeVoxel(mesh, scratch, index, spec, offsetX, offsetY, offsetZ);
    index += 1;
  }
  return index;
}
