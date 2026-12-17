import {
  GRID_CELL_COUNT,
  RESOURCE_IDS,
  ROLE_NAMES,
  SHIP_IDS,
  type Content,
  type CrewId,
  type DispatchCommand,
  type GameState,
  type MissionDef,
  type ModuleDef,
  type ModuleId,
  type RejectCode,
  type Rejection,
  type ResourceId,
  type ShipDef,
  type SiteDef,
} from '../content';
import { coverRoles } from '../content/matching';
import {
  cargoRequired,
  costAmounts,
  missionTotalCost,
} from './state';

type ResourceAmounts = Record<ResourceId, number>;

function reject(code: RejectCode, message: string): Rejection {
  return { code, message };
}

function shortageText(needed: ResourceAmounts, have: Record<ResourceId, number>): string | null {
  const parts: string[] = [];
  for (const id of RESOURCE_IDS) {
    const need = needed[id];
    if (need <= 0) continue;
    if (have[id] < need) parts.push(`${id} (need ${need}, have ${have[id]})`);
  }
  return parts.length === 0 ? null : parts.join(', ');
}

/**
 * Build validation order: playing, cell in range and empty, module exists,
 * cost affordable. Module costs are parts-only in the starter content; no
 * adjacency rule applies. Unknown module ids are a programmer error.
 */
export function checkBuild(
  state: GameState,
  content: Content,
  moduleId: ModuleId,
  cell: number,
): Rejection | null {
  if (state.status !== 'playing') return reject('game-over', 'The run is complete.');
  if (!Number.isInteger(cell) || cell < 0 || cell >= GRID_CELL_COUNT) {
    return reject('cell-unavailable', `Choose a pad cell from 0 to ${GRID_CELL_COUNT - 1}.`);
  }
  if (state.station.grid.cells[cell] !== null) {
    return reject('cell-unavailable', 'That pad cell is already occupied.');
  }
  const moduleDef: ModuleDef | undefined = content.modules[moduleId];
  if (moduleDef === undefined) {
    throw new Error(`Unknown module id: ${String(moduleId)}`);
  }
  const shortage = shortageText(costAmounts(moduleDef.cost), state.station.resources);
  if (shortage !== null) {
    return reject(
      'insufficient-resources',
      `Not enough resources to build ${moduleDef.name}: ${shortage}.`,
    );
  }
  return null;
}

/**
 * Dispatch validation order (contract): playing, ship docked, mission known
 * and at this site, one-time mission not completed or in flight, crew distinct
 * and station-side, required roles coverable by distinct selected crew,
 * crew count within berths, cargo within capacity, fuel and cost affordable,
 * morale at or above the dispatch floor.
 */
export function checkDispatch(
  state: GameState,
  content: Content,
  cmd: DispatchCommand,
): Rejection | null {
  if (state.status !== 'playing') return reject('game-over', 'The run is complete.');

  const shipDef: ShipDef | undefined = Object.hasOwn(content.ships, cmd.shipId)
    ? content.ships[cmd.shipId]
    : undefined;
  if (shipDef === undefined) return reject('ship-unavailable', 'That ship is not available.');
  const shipState = Object.hasOwn(state.ships, cmd.shipId) ? state.ships[cmd.shipId] : undefined;
  if (shipState === undefined) return reject('ship-unavailable', 'That ship is not available.');
  if (shipState.status !== 'docked') {
    return reject('ship-unavailable', `${shipDef.name} is away from the station.`);
  }

  const missionDef: MissionDef | undefined = Object.hasOwn(content.missions, cmd.missionId)
    ? content.missions[cmd.missionId]
    : undefined;
  if (missionDef === undefined) return reject('mission-unavailable', 'That mission is not available.');
  if (missionDef.siteId !== cmd.siteId) {
    return reject('site-mismatch', `${missionDef.name} is not offered at that site.`);
  }
  const siteDef: SiteDef | undefined = Object.hasOwn(content.sites, missionDef.siteId)
    ? content.sites[missionDef.siteId]
    : undefined;
  if (siteDef === undefined) {
    return reject('mission-unavailable', `The destination for ${missionDef.name} is not available.`);
  }

  if (!missionDef.repeatable) {
    const missionState = Object.hasOwn(state.missions, cmd.missionId)
      ? state.missions[cmd.missionId]
      : undefined;
    if (
      missionState !== undefined &&
      (missionState.completions > 0 || missionState.completedDay !== null)
    ) {
      return reject('mission-unavailable', `${missionDef.name} has already been completed.`);
    }
    const inFlight = SHIP_IDS.some((shipId) => {
      const other = state.ships[shipId];
      return other.status === 'away' && other.missionId === cmd.missionId;
    });
    if (inFlight) return reject('mission-unavailable', `${missionDef.name} is already underway.`);
  }

  const seenCrew = new Set<CrewId>();
  for (const crewId of cmd.crewIds) {
    if (seenCrew.has(crewId)) {
      return reject('crew-unavailable', 'Select each crew member only once.');
    }
    seenCrew.add(crewId);
    const crewDef = Object.hasOwn(content.crew, crewId) ? content.crew[crewId] : undefined;
    if (crewDef === undefined) return reject('crew-unavailable', 'That crew member is not available.');
    const crewState = Object.hasOwn(state.crew, crewId) ? state.crew[crewId] : undefined;
    if (crewState === undefined) {
      return reject('crew-unavailable', `${crewDef.name} is not available.`);
    }
    if (crewState.status !== 'station') {
      return reject('crew-unavailable', `${crewDef.name} is already away on a ship.`);
    }
  }

  if (coverRoles(missionDef.roles, cmd.crewIds, content.crew) === null) {
    const roleNames = missionDef.roles.map((role) => ROLE_NAMES[role]).join(', ');
    return reject(
      'roles-unfilled',
      `The selected crew cannot fill every required role (needs ${roleNames}).`,
    );
  }

  if (cmd.crewIds.length > shipDef.berths) {
    const berthWord = shipDef.berths === 1 ? 'berth' : 'berths';
    return reject(
      'berths-exceeded',
      `${shipDef.name} has ${shipDef.berths} ${berthWord} but ${cmd.crewIds.length} crew were selected.`,
    );
  }

  const cargo = cargoRequired(missionDef);
  if (cargo > shipDef.cargoCap) {
    return reject(
      'cargo-exceeded',
      `${missionDef.name} needs ${cargo} cargo space but ${shipDef.name} carries ${shipDef.cargoCap}.`,
    );
  }

  const shortage = shortageText(missionTotalCost(missionDef, siteDef), state.station.resources);
  if (shortage !== null) {
    return reject(
      'insufficient-resources',
      `Not enough resources for ${missionDef.name}: ${shortage}.`,
    );
  }

  const minDispatch = content.rules.morale.minDispatch;
  if (state.station.morale < minDispatch) {
    return reject(
      'morale-too-low',
      `Morale is too low to dispatch (need at least ${minDispatch}, have ${state.station.morale}).`,
    );
  }

  return null;
}
