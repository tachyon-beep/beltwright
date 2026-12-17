import { describe, expect, it } from 'vitest';
import {
  CONTENT,
  MODULE_IDS,
  SHIP_IDS,
  SITE_IDS,
  type ModuleId,
  type ShipId,
  type SiteId,
} from '../sim';
import { RENDER_PALETTE } from './palette';
import {
  CELL_SIZE,
  MODULE_VISUALS,
  SHIP_VISUALS,
  SITE_VISUALS,
  cellAtPoint,
  cellCenter,
  type VoxelSpec,
} from './visuals';

function checkVoxels(voxels: readonly VoxelSpec[]): { solid: number; glow: number } {
  let solid = 0;
  let glow = 0;
  for (const spec of voxels) {
    expect(Number.isFinite(spec.x + spec.y + spec.z)).toBe(true);
    expect(Number.isFinite(spec.w + spec.h + spec.d)).toBe(true);
    expect(spec.w).toBeGreaterThan(0);
    expect(spec.h).toBeGreaterThan(0);
    expect(spec.d).toBeGreaterThan(0);
    expect(spec.color in RENDER_PALETTE).toBe(true);
    if (spec.glow) glow += 1;
    else solid += 1;
  }
  return { solid, glow };
}

describe('visual tables', () => {
  it('cover every module id exactly once and match content names', () => {
    expect(Object.keys(MODULE_VISUALS).sort()).toEqual([...MODULE_IDS].sort());
    for (const id of MODULE_IDS as readonly ModuleId[]) {
      const visual = MODULE_VISUALS[id];
      expect(visual.id).toBe(id);
      expect(visual.label).toBe(CONTENT.modules[id].name);
      expect(visual.accent in RENDER_PALETTE).toBe(true);
      expect(visual.voxels.length).toBeGreaterThan(12);
      const { solid, glow } = checkVoxels(visual.voxels);
      expect(solid).toBeGreaterThan(0);
      expect(glow).toBeGreaterThan(0);
    }
  });

  it('keeps module templates inside one pad cell and above the pad deck', () => {
    const halfCell = CELL_SIZE / 2;
    for (const id of MODULE_IDS as readonly ModuleId[]) {
      for (const spec of MODULE_VISUALS[id].voxels) {
        // Rotated voxels could exceed this; module templates are axis-aligned today.
        expect(spec.rx ?? 0).toBe(0);
        expect(spec.ry ?? 0).toBe(0);
        expect(spec.rz ?? 0).toBe(0);
        expect(Math.abs(spec.x) + spec.w / 2).toBeLessThanOrEqual(halfCell);
        expect(Math.abs(spec.z) + spec.d / 2).toBeLessThanOrEqual(halfCell);
        expect(spec.y - spec.h / 2).toBeGreaterThanOrEqual(-0.0001);
        expect(spec.y + spec.h / 2).toBeLessThanOrEqual(1.6);
      }
    }
  });

  it('covers both ship ids with distinct multi-voxel ships and pulsing engines', () => {
    expect(Object.keys(SHIP_VISUALS).sort()).toEqual([...SHIP_IDS].sort());
    for (const id of SHIP_IDS as readonly ShipId[]) {
      const visual = SHIP_VISUALS[id];
      expect(visual.id).toBe(id);
      expect(visual.label).toBe(CONTENT.ships[id].name);
      expect(visual.labelY).toBeGreaterThan(0.5);
      expect(visual.voxels.length).toBeGreaterThan(15);
      const { solid, glow } = checkVoxels(visual.voxels);
      expect(solid).toBeGreaterThan(5);
      expect(glow).toBeGreaterThan(0);
      expect(visual.voxels.some((spec) => spec.pulse !== undefined)).toBe(true);
    }
    expect(SHIP_VISUALS.sparrow.voxels.length).not.toBe(SHIP_VISUALS.bulwark.voxels.length);
  });

  it('covers all four site set pieces as landmark voxel clusters', () => {
    expect(Object.keys(SITE_VISUALS).sort()).toEqual([...SITE_IDS].sort());
    for (const id of SITE_IDS as readonly SiteId[]) {
      const visual = SITE_VISUALS[id];
      expect(visual.id).toBe(id);
      expect(visual.label).toBe(CONTENT.sites[id].name);
      expect(visual.labelY).toBeGreaterThan(2.5);
      expect(visual.accent in RENDER_PALETTE).toBe(true);
      expect(visual.voxels.length).toBeGreaterThan(40);
      const { solid, glow } = checkVoxels(visual.voxels);
      expect(solid).toBeGreaterThan(20);
      expect(glow).toBeGreaterThan(0);
      expect(visual.voxels.some((spec) => spec.pulse !== undefined)).toBe(true);
    }
  });
});

describe('pad grid mapping', () => {
  it('maps every cell center back to its cell', () => {
    for (let cell = 0; cell < 24; cell += 1) {
      const center = cellCenter(cell);
      expect(cellAtPoint(center.x, center.z)).toBe(cell);
    }
  });

  it('uses x for the column and z for the row with cell = y * 6 + x', () => {
    const cell0 = cellCenter(0);
    const cell5 = cellCenter(5);
    const cell18 = cellCenter(18);
    expect(cell0.x).toBeCloseTo((-2.5) * CELL_SIZE, 10);
    expect(cell0.z).toBeCloseTo((-1.5) * CELL_SIZE, 10);
    expect(cell5.x - cell0.x).toBeCloseTo(5 * CELL_SIZE, 10);
    expect(cell5.z).toBeCloseTo(cell0.z, 10);
    expect(cell18.z - cell0.z).toBeCloseTo(3 * CELL_SIZE, 10);
    expect(cell18.x).toBeCloseTo(cell0.x, 10);
  });

  it('ignores points outside the pad and resolves the outer edge cells', () => {
    const halfW = (6 * CELL_SIZE) / 2;
    const halfH = (4 * CELL_SIZE) / 2;
    expect(cellAtPoint(-halfW - 0.01, 0)).toBeNull();
    expect(cellAtPoint(halfW + 0.01, 0)).toBeNull();
    expect(cellAtPoint(0, -halfH - 0.01)).toBeNull();
    expect(cellAtPoint(0, halfH + 0.01)).toBeNull();
    expect(cellAtPoint(-halfW + 0.001, -halfH + 0.001)).toBe(0);
    expect(cellAtPoint(halfW - 0.001, -halfH + 0.001)).toBe(5);
    expect(cellAtPoint(-halfW + 0.001, halfH - 0.001)).toBe(18);
    expect(cellAtPoint(halfW - 0.001, halfH - 0.001)).toBe(23);
  });
});
