import {
  RESOURCE_IDS,
  type Content,
  type Cost,
  type GameAction,
  type GameEvent,
  type GameState,
  type MissionDef,
  type ModuleDef,
  type Rejection,
  type ResourceId,
  type ShipDef,
  type SiteDef,
} from '../content';
import { checkBuild, checkDispatch } from './rules';
import {
  cloneState,
  costAmounts,
  missionLegDays,
  missionFuelCost,
  missionTotalCost,
  missionTotalDays,
  normalizeCost,
} from './state';

export interface ActionResult {
  state: GameState;
  events: GameEvent[];
  rejection?: Rejection;
}

function assertNever(value: never): never {
  throw new Error(`Unknown game action: ${JSON.stringify(value)}`);
}

function deduct(resources: Record<ResourceId, number>, cost: Cost): void {
  for (const id of RESOURCE_IDS) resources[id] -= cost[id] ?? 0;
}

/**
 * Pure command reducer at tick boundaries. Rejections return the input state
 * reference with no events; accepted actions return a fresh state plus events
 * carrying the current (unsettled) day. No randomness or clock access.
 */
export function applyAction(state: GameState, content: Content, action: GameAction): ActionResult {
  if (action.type === 'build') {
    const rejection = checkBuild(state, content, action.moduleId, action.cell);
    if (rejection !== null) return { state, events: [], rejection };

    const moduleDef: ModuleDef = content.modules[action.moduleId];
    const next = cloneState(state);
    deduct(next.station.resources, moduleDef.cost);
    next.station.grid.cells[action.cell] = {
      moduleId: action.moduleId,
      cell: action.cell,
      builtDay: state.day,
    };
    const event: GameEvent = {
      type: 'build',
      day: state.day,
      moduleId: action.moduleId,
      cell: action.cell,
      cost: normalizeCost(costAmounts(moduleDef.cost)),
    };
    return { state: next, events: [event] };
  }

  if (action.type === 'dispatch') {
    const rejection = checkDispatch(state, content, {
      shipId: action.shipId,
      siteId: action.siteId,
      missionId: action.missionId,
      crewIds: action.crewIds,
    });
    if (rejection !== null) return { state, events: [], rejection };

    const missionDef: MissionDef = content.missions[action.missionId];
    const shipDef: ShipDef = content.ships[action.shipId];
    const siteDef: SiteDef = content.sites[missionDef.siteId];
    const totalDays = missionTotalDays(shipDef, siteDef, missionDef);
    const fuelCost = missionFuelCost(siteDef);
    const totalCost = missionTotalCost(missionDef, siteDef);

    const next = cloneState(state);
    deduct(next.station.resources, totalCost);
    for (const crewId of action.crewIds) {
      next.crew[crewId] = { status: 'aboard', shipId: action.shipId };
    }
    next.ships[action.shipId] = {
      status: 'away',
      siteId: action.siteId,
      missionId: action.missionId,
      phase: 'outbound',
      daysRemaining: totalDays,
      legDays: missionLegDays(shipDef, siteDef),
      workDays: missionDef.workDays,
    };
    const event: GameEvent = {
      type: 'dispatch',
      day: state.day,
      shipId: action.shipId,
      siteId: action.siteId,
      missionId: action.missionId,
      crewIds: [...action.crewIds],
      fuelCost,
      days: totalDays,
    };
    return { state: next, events: [event] };
  }

  return assertNever(action);
}
