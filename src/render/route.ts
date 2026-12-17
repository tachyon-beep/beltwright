/**
 * Pure sector navigation maths. No Three.js and no DOM: the sector scene
 * turns these positions into transforms, and the Vitest suite covers
 * endpoints, phase mapping, continuity, and docking without a browser.
 *
 * Ship progress is measured along a quadratic route from the ship's berth at
 * Kestrel Station (0) to its approach point at the site (1). The ship's
 * remaining mission time is `daysRemaining - dayFraction`, so motion within a
 * day comes only from the snapshot's dayFraction; the sim's tick still owns
 * the phase change.
 */
import type { ShipId, ShipPhase, ShipState, SiteId } from '../sim';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SectorSiteLayout {
  position: Vec3;
  /** Approximate set-piece radius; ships stop just outside it. */
  radius: number;
  /** Route bow away from the straight line, signed in the local lateral axis. */
  bow: number;
  /** Control-point lift above the route midpoint. */
  lift: number;
}

export const KESTREL_POSITION: Vec3 = { x: 0, y: 0, z: 0 };

/** Fixed, readable diorama layout; distances echo the site travel times. */
export const SITE_LAYOUT: Record<SiteId, SectorSiteLayout> = {
  'ice-belt': {
    position: { x: -10.8, y: 0, z: -3.8 },
    radius: 2.8,
    bow: -2.2,
    lift: 2.5,
  },
  'ore-shoal': {
    position: { x: 10.4, y: 0, z: -4.2 },
    radius: 2.8,
    bow: 2.0,
    lift: 2.7,
  },
  'trade-station': {
    position: { x: 10.0, y: 0, z: 4.4 },
    radius: 2.7,
    bow: 2.4,
    lift: 2.3,
  },
  derelict: {
    position: { x: -10.4, y: 0, z: 4.8 },
    radius: 3.0,
    bow: -2.2,
    lift: 2.9,
  },
};

/** Berths at Kestrel Station; docked ships rest here. */
export const SHIP_DOCKS: Record<ShipId, Vec3> = {
  sparrow: { x: -3.4, y: 0.78, z: 1.95 },
  bulwark: { x: 3.2, y: 0.92, z: -2.2 },
};

export const SHIP_DOCK_YAW: Record<ShipId, number> = {
  sparrow: 0.55,
  bulwark: -0.7,
};

const SHIP_SIDE: Record<ShipId, number> = { sparrow: 0.85, bulwark: -0.85 };
const SHIP_APPROACH_Y = 1.05;
const LANE_START_RADIUS = 2.2;
const LANE_END_MARGIN = 0.8;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function siteDirection(siteId: SiteId): { x: number; z: number } {
  const { x, z } = SITE_LAYOUT[siteId].position;
  const length = Math.hypot(x, z) || 1;
  return { x: x / length, z: z / length };
}

function sitePerpendicular(siteId: SiteId): { x: number; z: number } {
  const dir = siteDirection(siteId);
  return { x: -dir.z, z: dir.x };
}

function quadratic(
  a: Vec3,
  control: Vec3,
  b: Vec3,
  t: number,
): Vec3 {
  const u = 1 - t;
  return {
    x: u * u * a.x + 2 * u * t * control.x + t * t * b.x,
    y: u * u * a.y + 2 * u * t * control.y + t * t * b.y,
    z: u * u * a.z + 2 * u * t * control.z + t * t * b.z,
  };
}

function quadraticTangent(a: Vec3, control: Vec3, b: Vec3, t: number): Vec3 {
  const u = 1 - t;
  const x = 2 * u * (control.x - a.x) + 2 * t * (b.x - control.x);
  const y = 2 * u * (control.y - a.y) + 2 * t * (b.y - control.y);
  const z = 2 * u * (control.z - a.z) + 2 * t * (b.z - control.z);
  const length = Math.hypot(x, y, z) || 1;
  return { x: x / length, y: y / length, z: z / length };
}

/** Shared control point for every route to a site. */
export function routeControl(siteId: SiteId): Vec3 {
  const layout = SITE_LAYOUT[siteId];
  const dir = siteDirection(siteId);
  const perp = sitePerpendicular(siteId);
  const laneStart = { x: dir.x * LANE_START_RADIUS, y: 0.9, z: dir.z * LANE_START_RADIUS };
  const laneEnd = {
    x: layout.position.x - dir.x * (layout.radius + LANE_END_MARGIN),
    y: 1.0,
    z: layout.position.z - dir.z * (layout.radius + LANE_END_MARGIN),
  };
  return {
    x: (laneStart.x + laneEnd.x) / 2 + perp.x * layout.bow,
    y: (laneStart.y + laneEnd.y) / 2 + layout.lift,
    z: (laneStart.z + laneEnd.z) / 2 + perp.z * layout.bow,
  };
}

export function routeStart(shipId: ShipId): Vec3 {
  return { ...SHIP_DOCKS[shipId] };
}

/** Site-side approach point for a ship, offset laterally so two ships can share a site. */
export function routeEnd(shipId: ShipId, siteId: SiteId): Vec3 {
  const layout = SITE_LAYOUT[siteId];
  const dir = siteDirection(siteId);
  const perp = sitePerpendicular(siteId);
  const side = SHIP_SIDE[shipId];
  return {
    x:
      layout.position.x -
      dir.x * (layout.radius + 1.1) +
      perp.x * side,
    y: SHIP_APPROACH_Y,
    z:
      layout.position.z -
      dir.z * (layout.radius + 1.1) +
      perp.z * side,
  };
}

/** Position along a ship's route; progress 0 = berth, 1 = site approach. */
export function routePoint(shipId: ShipId, siteId: SiteId, progress: number): Vec3 {
  return quadratic(
    routeStart(shipId),
    routeControl(siteId),
    routeEnd(shipId, siteId),
    clamp01(progress),
  );
}

/** Unit tangent in the direction of increasing progress. */
export function routeTangent(shipId: ShipId, siteId: SiteId, progress: number): Vec3 {
  return quadraticTangent(
    routeStart(shipId),
    routeControl(siteId),
    routeEnd(shipId, siteId),
    clamp01(progress),
  );
}

/** Lane point used only to draw the fixed route dashes between landmarks. */
export function routeLanePoint(siteId: SiteId, progress: number): Vec3 {
  const layout = SITE_LAYOUT[siteId];
  const dir = siteDirection(siteId);
  const a = { x: dir.x * LANE_START_RADIUS, y: 0.9, z: dir.z * LANE_START_RADIUS };
  const b = {
    x: layout.position.x - dir.x * (layout.radius + LANE_END_MARGIN),
    y: 1.0,
    z: layout.position.z - dir.z * (layout.radius + LANE_END_MARGIN),
  };
  return quadratic(a, routeControl(siteId), b, clamp01(progress));
}

export function routeLaneTangent(siteId: SiteId, progress: number): Vec3 {
  const layout = SITE_LAYOUT[siteId];
  const dir = siteDirection(siteId);
  const a = { x: dir.x * LANE_START_RADIUS, y: 0.9, z: dir.z * LANE_START_RADIUS };
  const b = {
    x: layout.position.x - dir.x * (layout.radius + LANE_END_MARGIN),
    y: 1.0,
    z: layout.position.z - dir.z * (layout.radius + LANE_END_MARGIN),
  };
  return quadraticTangent(a, routeControl(siteId), b, clamp01(progress));
}

/** Mirrors the sim tick's phase rule without importing sim logic (renderer boundary). */
export function phaseForRemaining(
  daysRemaining: number,
  legDays: number,
  workDays: number,
): ShipPhase {
  if (daysRemaining <= legDays) return 'returning';
  if (daysRemaining <= legDays + workDays) return 'working';
  return 'outbound';
}

export interface ShipRouteState {
  phase: 'docked' | ShipPhase;
  siteId: SiteId | null;
  /** 0 at the berth, 1 at the site approach. */
  progress: number;
  /** 0..1 progress through the working phase (1 outside working). */
  workProgress: number;
}

export function routeStateForShip(ship: ShipState, dayFraction: number): ShipRouteState {
  if (ship.status === 'docked') {
    return { phase: 'docked', siteId: null, progress: 0, workProgress: 0 };
  }
  const fraction = clamp01(dayFraction);
  const remaining = Math.max(0, ship.daysRemaining - fraction);
  const legDays = Math.max(1, ship.legDays);
  const workDays = Math.max(0, ship.workDays);
  const totalDays = 2 * legDays + workDays;
  if (ship.phase === 'outbound') {
    return {
      phase: 'outbound',
      siteId: ship.siteId,
      progress: clamp01((totalDays - remaining) / legDays),
      workProgress: 0,
    };
  }
  if (ship.phase === 'working') {
    return {
      phase: 'working',
      siteId: ship.siteId,
      progress: 1,
      workProgress: workDays > 0 ? clamp01((legDays + workDays - remaining) / workDays) : 1,
    };
  }
  return {
    phase: 'returning',
    siteId: ship.siteId,
    progress: clamp01(remaining / legDays),
    workProgress: 1,
  };
}

/** Convenience for the sector scene and tests: current world position of a ship. */
export function shipPosition(shipId: ShipId, ship: ShipState, dayFraction: number): Vec3 {
  const state = routeStateForShip(ship, dayFraction);
  if (state.siteId === null) return routeStart(shipId);
  return routePoint(shipId, state.siteId, state.progress);
}
