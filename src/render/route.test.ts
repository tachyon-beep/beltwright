import { describe, expect, it } from 'vitest';
import {
  SHIP_IDS,
  SITE_IDS,
  type ShipId,
  type ShipPhase,
  type ShipState,
  type SiteId,
} from '../sim';
import {
  SITE_LAYOUT,
  SHIP_DOCKS,
  phaseForRemaining,
  routeControl,
  routeEnd,
  routePoint,
  routeStart,
  routeStateForShip,
  routeTangent,
  shipPosition,
} from './route';

function distance(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function awayState(
  siteId: SiteId,
  phase: ShipPhase,
  legDays: number,
  workDays: number,
  daysRemaining: number,
): ShipState {
  return {
    status: 'away',
    siteId,
    missionId: 'ice-run',
    phase,
    daysRemaining,
    legDays,
    workDays,
  };
}

describe('route helpers', () => {
  it('covers every ship and site with exact endpoints', () => {
    for (const shipId of SHIP_IDS) {
      for (const siteId of SITE_IDS) {
        expect(routePoint(shipId, siteId, 0)).toEqual(routeStart(shipId));
        expect(routePoint(shipId, siteId, 1)).toEqual(routeEnd(shipId, siteId));
        expect(routePoint(shipId, siteId, -1)).toEqual(routeStart(shipId));
        expect(routePoint(shipId, siteId, 2)).toEqual(routeEnd(shipId, siteId));
        const end = routeEnd(shipId, siteId);
        const site = SITE_LAYOUT[siteId].position;
        const planar = Math.hypot(end.x - site.x, end.z - site.z);
        expect(planar).toBeGreaterThan(SITE_LAYOUT[siteId].radius);
        expect(end.y).toBeGreaterThan(0);
      }
    }
    expect(SHIP_DOCKS.sparrow).not.toEqual(SHIP_DOCKS.bulwark);
  });

  it('maps remaining days to phases like the sim tick', () => {
    // Leg 2, work 1: outbound while remaining > 3, working at 3, returning at <= 2.
    expect(phaseForRemaining(6, 2, 1)).toBe('outbound');
    expect(phaseForRemaining(4, 2, 1)).toBe('outbound');
    expect(phaseForRemaining(3, 2, 1)).toBe('working');
    expect(phaseForRemaining(2, 2, 1)).toBe('returning');
    expect(phaseForRemaining(1, 2, 1)).toBe('returning');
    expect(phaseForRemaining(0, 2, 1)).toBe('returning');
    // Leg 6, work 2 (Bulwark to the derelict): outbound > 8, working 7..8, returning <= 6.
    expect(phaseForRemaining(14, 6, 2)).toBe('outbound');
    expect(phaseForRemaining(9, 6, 2)).toBe('outbound');
    expect(phaseForRemaining(8, 6, 2)).toBe('working');
    expect(phaseForRemaining(7, 6, 2)).toBe('working');
    expect(phaseForRemaining(6, 6, 2)).toBe('returning');
  });

  it('keeps docked ships at their berth', () => {
    const docked: ShipState = { status: 'docked' };
    for (const shipId of SHIP_IDS) {
      expect(routeStateForShip(docked, 0.42)).toEqual({
        phase: 'docked',
        siteId: null,
        progress: 0,
        workProgress: 0,
      });
      expect(shipPosition(shipId, docked, 0.42)).toEqual(routeStart(shipId));
    }
  });

  it('produces phase-correct progress for outbound, working, and returning', () => {
    const outbound = routeStateForShip(awayState('ice-belt', 'outbound', 2, 1, 5), 0.5);
    expect(outbound.phase).toBe('outbound');
    expect(outbound.progress).toBeCloseTo(0.25, 10);
    const outboundLate = routeStateForShip(awayState('ice-belt', 'outbound', 2, 1, 4), 0.5);
    expect(outboundLate.progress).toBeCloseTo(0.75, 10);

    const workingStart = routeStateForShip(awayState('ice-belt', 'working', 2, 1, 3), 0);
    expect(workingStart.progress).toBe(1);
    expect(workingStart.workProgress).toBeCloseTo(0, 10);
    const workingMid = routeStateForShip(awayState('ice-belt', 'working', 2, 1, 3), 0.5);
    expect(workingMid.progress).toBe(1);
    expect(workingMid.workProgress).toBeCloseTo(0.5, 10);

    const returningEarly = routeStateForShip(awayState('ice-belt', 'returning', 2, 1, 2), 0.5);
    expect(returningEarly.progress).toBeCloseTo(0.75, 10);
    const returningLate = routeStateForShip(awayState('ice-belt', 'returning', 2, 1, 1), 0.5);
    expect(returningLate.progress).toBeCloseTo(0.25, 10);
    expect(returningLate.workProgress).toBe(1);
  });

  it('moves monotonically and continuously across an entire mission', () => {
    const legDays = 2;
    const workDays = 1;
    const totalDays = 2 * legDays + workDays;
    const fractions = [0, 0.25, 0.5, 0.75, 0.999];
    let previousProgress: number | null = null;
    let previousPhase: string | null = null;
    let lastWorkProgress = 0;
    for (let remaining = totalDays; remaining >= 1; remaining -= 1) {
      const phase = phaseForRemaining(remaining, legDays, workDays);
      const state = awayState('ice-belt', phase, legDays, workDays, remaining);
      for (const fraction of fractions) {
        const dayStart = fraction === fractions[0];
        const routeState = routeStateForShip(state, fraction);
        expect(routeState.siteId).toBe('ice-belt');
        expect(routeState.progress).toBeGreaterThanOrEqual(0);
        expect(routeState.progress).toBeLessThanOrEqual(1);
        if (previousProgress !== null) {
          if (phase === 'outbound') {
            expect(routeState.progress).toBeGreaterThanOrEqual(previousProgress - 1e-9);
          } else if (phase === 'returning') {
            expect(routeState.progress).toBeLessThanOrEqual(previousProgress + 1e-9);
          } else {
            expect(routeState.progress).toBe(1);
          }
          // No teleport at day/phase boundaries; within a day the step is smooth.
          if (dayStart) {
            expect(Math.abs(routeState.progress - previousProgress)).toBeLessThan(0.02);
          } else {
            expect(Math.abs(routeState.progress - previousProgress)).toBeLessThan(0.2);
          }
        }
        if (phase === 'working') {
          expect(routeState.workProgress).toBeGreaterThanOrEqual(lastWorkProgress - 1e-9);
          lastWorkProgress = routeState.workProgress;
        }
        previousProgress = routeState.progress;
        previousPhase = phase;
      }
    }
    expect(previousPhase).toBe('returning');
    // The last fraction before docking sits just off the berth, then docking is progress 0.
    expect(previousProgress).toBeCloseTo(0.0005, 6);
    expect(shipPosition('sparrow', { status: 'docked' }, 0.999)).toEqual(routeStart('sparrow'));
  });

  it('follows the route tangent from berth to site', () => {
    for (const shipId of SHIP_IDS) {
      for (const siteId of SITE_IDS) {
        const start = routeStart(shipId);
        const control = routeControl(siteId);
        const end = routeEnd(shipId, siteId);
        const next = routePoint(shipId, siteId, 0.01);
        const towardStart = {
          x: control.x - start.x,
          y: control.y - start.y,
          z: control.z - start.z,
        };
        const startLength = Math.hypot(towardStart.x, towardStart.y, towardStart.z);
        const step = {
          x: next.x - start.x,
          y: next.y - start.y,
          z: next.z - start.z,
        };
        const stepLength = Math.hypot(step.x, step.y, step.z);
        const dot =
          (step.x * towardStart.x + step.y * towardStart.y + step.z * towardStart.z) /
          (stepLength * startLength);
        expect(dot).toBeGreaterThan(0.99);
        const tangentStart = routeTangent(shipId, siteId, 0);
        expect(tangentStart.x * towardStart.x + tangentStart.y * towardStart.y + tangentStart.z * towardStart.z).toBeGreaterThan(0);
        const tangentEnd = routeTangent(shipId, siteId, 1);
        expect(
          tangentEnd.x * (end.x - control.x) +
            tangentEnd.y * (end.y - control.y) +
            tangentEnd.z * (end.z - control.z),
        ).toBeGreaterThan(0);
      }
    }
  });

  it('has no large jumps along a route', () => {
    for (const shipId of SHIP_IDS) {
      for (const siteId of SITE_IDS) {
        let previous = routePoint(shipId, siteId, 0);
        for (let i = 1; i <= 20; i += 1) {
          const current = routePoint(shipId, siteId, i / 20);
          expect(distance(previous, current)).toBeLessThan(2.2);
          previous = current;
        }
      }
    }
  });

  it('clamps an invalid dayFraction without producing non-finite positions', () => {
    const state = awayState('ore-shoal', 'outbound', 2, 1, 4);
    const before = routeStateForShip(state, Number.NaN);
    expect(before.progress).toBeGreaterThanOrEqual(0);
    const after = routeStateForShip(state, 5);
    expect(after.progress).toBeGreaterThanOrEqual(0);
    expect(after.progress).toBeLessThanOrEqual(1);
    const position = shipPosition('bulwark', state, 0.5);
    expect(Number.isFinite(position.x)).toBe(true);
    expect(Number.isFinite(position.y)).toBe(true);
    expect(Number.isFinite(position.z)).toBe(true);
  });
});

// Keep the ShipId import meaningful if ids are added: every ship must have a dock.
describe('sector layout', () => {
  it('has finite site positions and docks inside the diorama', () => {
    for (const siteId of SITE_IDS) {
      const layout = SITE_LAYOUT[siteId];
      expect(Math.abs(layout.position.x)).toBeLessThan(16);
      expect(Math.abs(layout.position.z)).toBeLessThan(9);
      expect(layout.radius).toBeGreaterThan(0);
      expect(Number.isFinite(layout.lift)).toBe(true);
    }
    for (const shipId of SHIP_IDS as readonly ShipId[]) {
      const dock = SHIP_DOCKS[shipId];
      expect(Number.isFinite(dock.x + dock.y + dock.z)).toBe(true);
    }
  });
});
