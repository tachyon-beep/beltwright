import {
  CREW_IDS,
  GRID_CELL_COUNT,
  GRID_HEIGHT,
  GRID_WIDTH,
  MISSION_IDS,
  OBJECTIVE_IDS,
  RESOURCE_IDS,
  SHIP_IDS,
  type Content,
  type GameState,
  type MissionId,
  type ModuleId,
  type PlacedModule,
  type ResourceId,
  type ShipId,
  type SiteId,
  type ViewMode,
} from '../content';
import {
  cloneState,
  effectiveCaps,
  missionLegDays,
  shipPhaseForRemaining,
} from './state';

export const SAVE_KIND = 'beltwright-save';
export const SAVE_VERSION = 1;

/**
 * Save schema v1 and migration notes.
 *
 * Envelope: `{ kind: 'beltwright-save', saveVersion: 1, state, ui }`.
 * - `state` is the complete GameState; events/log entries are app memory and
 *   are never stored. `ui` is the UiSnapshot (speed, dayFraction, view,
 *   ship/site selections, onboarding); `paused` is not stored and loading
 *   resumes paused, which the app controller owns.
 * - Determinism: the envelope contains no timestamps, wall-clock data, or RNG
 *   state. Sim state is a pure function of the initial state plus the ordered
 *   command/day-tick sequence, so save -> load -> continue equals an
 *   uninterrupted run. Object construction and table id order are fixed.
 * - Versioning: bump SAVE_VERSION in the same package as any breaking GameState
 *   or UiSnapshot shape change and add a pure migration (or an explicit
 *   refusal) keyed by source version. MIGRATIONS is empty at v1.
 * - Load order: envelope shape (kind, integer saveVersion) -> refuse newer
 *   versions -> migrate missing versions -> full state/UI validation.
 *   Unknown content ids are `save.incompatible-content`, never dropped.
 */

export interface UiSnapshot {
  speed: 1 | 2 | 4;
  dayFraction: number;
  view: ViewMode;
  selectedShipId: ShipId | null;
  selectedSiteId: SiteId | null;
  /** Coach step 0..4; 4 means the four-step onboarding is finished. */
  onboarding: { step: number; skipped: boolean };
}

export interface SaveFileV1 {
  kind: 'beltwright-save';
  saveVersion: 1;
  state: GameState;
  ui: UiSnapshot;
}

export type LoadErrorCode =
  | 'save.malformed'
  | 'save.unsupported-version'
  | 'save.incompatible-content'
  | 'save.invalid';

export interface LoadError {
  code: LoadErrorCode;
  message: string;
}

export type LoadResult = { ok: true; save: SaveFileV1 } | { ok: false; error: LoadError };

/**
 * Migrations are pure old-save -> new-save functions keyed by source version.
 * runMigrations stamps `saveVersion` to the next version after each step.
 * Empty at v1; the first real entry lands with the first breaking state change.
 */
export type MigrationTable = Record<number, (raw: Record<string, unknown>) => Record<string, unknown>>;

export const MIGRATIONS: MigrationTable = {};

const RESOURCE_ID_SET: ReadonlySet<string> = new Set<string>(RESOURCE_IDS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value);
}

function invalid(message: string): LoadError {
  return { code: 'save.invalid', message };
}

function incompatible(message: string): LoadError {
  return { code: 'save.incompatible-content', message };
}

function cloneUi(ui: UiSnapshot): UiSnapshot {
  return {
    speed: ui.speed,
    dayFraction: ui.dayFraction,
    view: ui.view,
    selectedShipId: ui.selectedShipId,
    selectedSiteId: ui.selectedSiteId,
    onboarding: { step: ui.onboarding.step, skipped: ui.onboarding.skipped },
  };
}

/**
 * Build a version-1 save envelope. Determinism notes: saves contain no
 * wall-clock time, timestamps, or RNG state; the same state + ui snapshot
 * always serializes identically (object key order follows construction order).
 */
export function saveGame(state: GameState, ui: UiSnapshot): SaveFileV1 {
  return {
    kind: SAVE_KIND,
    saveVersion: SAVE_VERSION,
    state: cloneState(state),
    ui: cloneUi(ui),
  };
}

/**
 * Chain migrations from the raw save's version up to SAVE_VERSION.
 * Returns the input unchanged when it is not an object, has a non-integer or
 * already-current/future version, or when a needed migration is missing or
 * returns a non-object. Never mutates its input. The optional table is the
 * test seam for synthetic old-version fixtures.
 */
export function runMigrations(raw: unknown, table: MigrationTable = MIGRATIONS): unknown {
  if (!isRecord(raw)) return raw;
  const version = raw.saveVersion;
  if (!isInteger(version) || version >= SAVE_VERSION) return raw;
  let current: Record<string, unknown> = raw;
  for (let from = version; from < SAVE_VERSION; from += 1) {
    const migrate: ((value: Record<string, unknown>) => Record<string, unknown>) | undefined =
      table[from];
    if (migrate === undefined) return raw;
    const migrated = migrate(current);
    if (!isRecord(migrated)) return raw;
    current = { ...migrated, saveVersion: from + 1 };
  }
  return current;
}

function checkState(rawState: unknown, content: Content): LoadError | null {
  if (!isRecord(rawState)) return invalid('Save state is missing or not an object.');
  const day = rawState.day;
  if (!isInteger(day) || day < 1) return invalid('Save day must be an integer of at least 1.');
  const status = rawState.status;
  if (status !== 'playing' && status !== 'victory') {
    return invalid('Save status must be "playing" or "victory".');
  }

  const station = rawState.station;
  if (!isRecord(station)) return invalid('Save station is missing or not an object.');
  const resources = station.resources;
  if (!isRecord(resources)) return invalid('Save resources are missing.');
  for (const key of Object.keys(resources)) {
    if (!RESOURCE_ID_SET.has(key)) return invalid(`Save has an unknown resource "${key}".`);
  }
  const resourceAmounts: Record<ResourceId, number> = {
    ore: 0,
    ice: 0,
    parts: 0,
    food: 0,
    fuel: 0,
    scrip: 0,
  };
  for (const id of RESOURCE_IDS) {
    const value = resources[id];
    if (!isInteger(value) || value < 0) {
      return invalid(`Save resource "${id}" must be a non-negative integer.`);
    }
    resourceAmounts[id] = value;
  }
  const morale = station.morale;
  if (!isInteger(morale) || morale < 0 || morale > 100) {
    return invalid('Save morale must be an integer from 0 to 100.');
  }

  const grid = station.grid;
  if (!isRecord(grid)) return invalid('Save grid is missing or not an object.');
  if (grid.width !== GRID_WIDTH || grid.height !== GRID_HEIGHT) {
    return invalid(`Save grid must be ${GRID_WIDTH}×${GRID_HEIGHT}.`);
  }
  const rawCells = grid.cells;
  if (!Array.isArray(rawCells) || rawCells.length !== GRID_CELL_COUNT) {
    return invalid(`Save grid must contain ${GRID_CELL_COUNT} cells.`);
  }
  const cells: (PlacedModule | null)[] = [];
  for (let cellIndex = 0; cellIndex < GRID_CELL_COUNT; cellIndex += 1) {
    const rawCell: unknown = rawCells[cellIndex];
    if (rawCell === null) {
      cells.push(null);
      continue;
    }
    if (!isRecord(rawCell)) return invalid(`Save grid cell ${cellIndex} is invalid.`);
    const moduleId = rawCell.moduleId;
    if (typeof moduleId !== 'string') {
      return invalid(`Save grid cell ${cellIndex} has no valid module id.`);
    }
    if (!Object.hasOwn(content.modules, moduleId)) {
      return incompatible(`Save uses unknown module "${moduleId}".`);
    }
    if (rawCell.cell !== cellIndex) {
      return invalid(`Save grid cell ${cellIndex} does not match its cell index.`);
    }
    const builtDay = rawCell.builtDay;
    if (!isInteger(builtDay) || builtDay < 1 || builtDay > day) {
      return invalid(`Save grid cell ${cellIndex} has an invalid build day.`);
    }
    cells.push({ moduleId: moduleId as ModuleId, cell: cellIndex, builtDay });
  }
  const caps = effectiveCaps(content, cells);
  for (const id of RESOURCE_IDS) {
    if (resourceAmounts[id] > caps[id]) {
      return invalid(
        `Save resource "${id}" is ${resourceAmounts[id]}, above the cap of ${caps[id]}.`,
      );
    }
  }

  const shipsRaw = rawState.ships;
  if (!isRecord(shipsRaw)) return invalid('Save ships are missing or not an object.');
  for (const key of Object.keys(shipsRaw)) {
    if (!Object.hasOwn(content.ships, key)) return incompatible(`Save uses unknown ship "${key}".`);
  }
  for (const shipId of SHIP_IDS) {
    if (!Object.hasOwn(shipsRaw, shipId)) return incompatible(`Save is missing ship "${shipId}".`);
    const rawShip = shipsRaw[shipId];
    if (!isRecord(rawShip)) return invalid(`Ship "${shipId}" state is invalid.`);
    if (rawShip.status === 'docked') continue;
    if (rawShip.status !== 'away') return invalid(`Ship "${shipId}" has an unknown status.`);
    const siteId = rawShip.siteId;
    if (typeof siteId !== 'string' || !Object.hasOwn(content.sites, siteId)) {
      return incompatible(`Ship "${shipId}" is heading to an unknown site.`);
    }
    const missionId = rawShip.missionId;
    if (typeof missionId !== 'string' || !Object.hasOwn(content.missions, missionId)) {
      return incompatible(`Ship "${shipId}" is on an unknown mission.`);
    }
    const missionDef = content.missions[missionId as MissionId];
    if (missionDef.siteId !== siteId) {
      return invalid(`Ship "${shipId}" is on a mission for another site.`);
    }
    const siteDef = content.sites[siteId as SiteId];
    const shipDef = content.ships[shipId];
    const phase = rawShip.phase;
    if (phase !== 'outbound' && phase !== 'working' && phase !== 'returning') {
      return invalid(`Ship "${shipId}" has an unknown phase.`);
    }
    const expectedLegDays = missionLegDays(shipDef, siteDef);
    if (rawShip.legDays !== expectedLegDays) {
      return invalid(`Ship "${shipId}" has an inconsistent leg length.`);
    }
    if (rawShip.workDays !== missionDef.workDays) {
      return invalid(`Ship "${shipId}" has an inconsistent work length.`);
    }
    const daysRemaining = rawShip.daysRemaining;
    const totalDays = 2 * expectedLegDays + missionDef.workDays;
    if (!isInteger(daysRemaining) || daysRemaining < 1 || daysRemaining > totalDays) {
      return invalid(`Ship "${shipId}" has an invalid remaining-days value.`);
    }
    if (phase !== shipPhaseForRemaining(daysRemaining, expectedLegDays, missionDef.workDays)) {
      return invalid(`Ship "${shipId}" phase does not match its remaining days.`);
    }
  }

  const crewRaw = rawState.crew;
  if (!isRecord(crewRaw)) return invalid('Save crew are missing or not an object.');
  for (const key of Object.keys(crewRaw)) {
    if (!Object.hasOwn(content.crew, key)) return incompatible(`Save uses unknown crew "${key}".`);
  }
  for (const crewId of CREW_IDS) {
    if (!Object.hasOwn(crewRaw, crewId)) return incompatible(`Save is missing crew "${crewId}".`);
    const rawCrew = crewRaw[crewId];
    if (!isRecord(rawCrew)) return invalid(`Crew "${crewId}" state is invalid.`);
    if (rawCrew.status === 'station') continue;
    if (rawCrew.status !== 'aboard') return invalid(`Crew "${crewId}" has an unknown status.`);
    const shipId = rawCrew.shipId;
    if (typeof shipId !== 'string' || !Object.hasOwn(content.ships, shipId)) {
      return incompatible(`Crew "${crewId}" is aboard an unknown ship.`);
    }
    const shipEntry = Object.hasOwn(shipsRaw, shipId) ? shipsRaw[shipId] : undefined;
    if (!isRecord(shipEntry) || shipEntry.status !== 'away') {
      return invalid(`Crew "${crewId}" is aboard a ship that is not away.`);
    }
  }

  const missionsRaw = rawState.missions;
  if (!isRecord(missionsRaw)) return invalid('Save missions are missing or not an object.');
  for (const key of Object.keys(missionsRaw)) {
    if (!Object.hasOwn(content.missions, key)) {
      return incompatible(`Save uses unknown mission "${key}".`);
    }
  }
  for (const missionId of MISSION_IDS) {
    if (!Object.hasOwn(missionsRaw, missionId)) {
      return incompatible(`Save is missing mission "${missionId}".`);
    }
    const rawMission = missionsRaw[missionId];
    if (!isRecord(rawMission)) return invalid(`Mission "${missionId}" state is invalid.`);
    const completions = rawMission.completions;
    if (!isInteger(completions) || completions < 0) {
      return invalid(`Mission "${missionId}" has an invalid completion count.`);
    }
    const completedDay = rawMission.completedDay;
    if (
      completedDay !== null &&
      (!isInteger(completedDay) || completedDay < 1 || completedDay > day)
    ) {
      return invalid(`Mission "${missionId}" has an invalid completion day.`);
    }
    if ((completions === 0) !== (completedDay === null)) {
      return invalid(`Mission "${missionId}" has inconsistent completion data.`);
    }
    if (!content.missions[missionId].repeatable && completions > 1) {
      return invalid(`One-time mission "${missionId}" cannot be completed more than once.`);
    }
  }

  const objectivesRaw = rawState.objectives;
  if (!isRecord(objectivesRaw)) return invalid('Save objectives are missing or not an object.');
  for (const key of Object.keys(objectivesRaw)) {
    if (!Object.hasOwn(content.objectives, key)) {
      return incompatible(`Save uses unknown objective "${key}".`);
    }
  }
  let allObjectivesComplete = true;
  for (const objectiveId of OBJECTIVE_IDS) {
    if (!Object.hasOwn(objectivesRaw, objectiveId)) {
      return incompatible(`Save is missing objective "${objectiveId}".`);
    }
    const rawObjective = objectivesRaw[objectiveId];
    if (!isRecord(rawObjective)) return invalid(`Objective "${objectiveId}" state is invalid.`);
    const completedDay = rawObjective.completedDay;
    if (
      completedDay !== null &&
      (!isInteger(completedDay) || completedDay < 1 || completedDay > day)
    ) {
      return invalid(`Objective "${objectiveId}" has an invalid completion day.`);
    }
    if (completedDay === null) allObjectivesComplete = false;
  }
  if (status === 'victory' && !allObjectivesComplete) {
    return invalid('Save is marked victorious before every objective is complete.');
  }
  if (status === 'playing' && allObjectivesComplete) {
    return invalid('Save has every objective complete but is not marked victorious.');
  }

  // A one-time mission cannot be completed and in flight, nor in flight twice.
  const isAwayOnMission = (shipId: ShipId, missionId: MissionId): boolean => {
    const entry = Object.hasOwn(shipsRaw, shipId) ? shipsRaw[shipId] : undefined;
    return isRecord(entry) && entry.status === 'away' && entry.missionId === missionId;
  };
  for (const shipId of SHIP_IDS) {
    const entry = Object.hasOwn(shipsRaw, shipId) ? shipsRaw[shipId] : undefined;
    if (!isRecord(entry) || entry.status !== 'away') continue;
    const missionIdRaw = entry.missionId;
    if (typeof missionIdRaw !== 'string') continue;
    const missionId = missionIdRaw as MissionId;
    const missionDef = Object.hasOwn(content.missions, missionId)
      ? content.missions[missionId]
      : undefined;
    if (missionDef === undefined || missionDef.repeatable) continue;
    const missionState = Object.hasOwn(missionsRaw, missionId)
      ? missionsRaw[missionId]
      : undefined;
    const alreadyCompleted =
      isRecord(missionState) &&
      (missionState.completedDay !== null ||
        (isInteger(missionState.completions) && missionState.completions > 0));
    if (alreadyCompleted) {
      return invalid(`One-time mission "${missionId}" is both completed and in flight.`);
    }
    let otherShips = 0;
    for (const otherShipId of SHIP_IDS) {
      if (otherShipId !== shipId && isAwayOnMission(otherShipId, missionId)) otherShips += 1;
    }
    if (otherShips > 0) {
      return invalid(`One-time mission "${missionId}" is in flight on more than one ship.`);
    }
  }

  // Every away ship carries at most its berth count of crew.
  for (const shipId of SHIP_IDS) {
    const entry = Object.hasOwn(shipsRaw, shipId) ? shipsRaw[shipId] : undefined;
    if (!isRecord(entry) || entry.status !== 'away') continue;
    let aboard = 0;
    for (const crewId of CREW_IDS) {
      const rawCrew = Object.hasOwn(crewRaw, crewId) ? crewRaw[crewId] : undefined;
      if (isRecord(rawCrew) && rawCrew.status === 'aboard' && rawCrew.shipId === shipId) {
        aboard += 1;
      }
    }
    if (aboard > content.ships[shipId].berths) {
      return invalid(
        `Ship "${shipId}" has ${aboard} crew aboard but only ${content.ships[shipId].berths} berths.`,
      );
    }
  }

  return null;
}

function checkUi(rawUi: unknown, content: Content): LoadError | null {
  if (!isRecord(rawUi)) return invalid('Save UI snapshot is missing or not an object.');
  const speed = rawUi.speed;
  if (speed !== 1 && speed !== 2 && speed !== 4) {
    return invalid('Save speed must be 1, 2, or 4.');
  }
  const dayFraction = rawUi.dayFraction;
  if (
    typeof dayFraction !== 'number' ||
    !Number.isFinite(dayFraction) ||
    dayFraction < 0 ||
    dayFraction >= 1
  ) {
    return invalid('Save dayFraction must be a number from 0 up to, but not including, 1.');
  }
  const view = rawUi.view;
  if (view !== 'station' && view !== 'sector') {
    return invalid('Save view must be "station" or "sector".');
  }
  const selectedShipId = rawUi.selectedShipId;
  if (selectedShipId !== null) {
    if (typeof selectedShipId !== 'string') {
      return invalid('Save selected ship must be a ship id or null.');
    }
    if (!Object.hasOwn(content.ships, selectedShipId)) {
      return incompatible(`Save selects unknown ship "${selectedShipId}".`);
    }
  }
  const selectedSiteId = rawUi.selectedSiteId;
  if (selectedSiteId !== null) {
    if (typeof selectedSiteId !== 'string') {
      return invalid('Save selected site must be a site id or null.');
    }
    if (!Object.hasOwn(content.sites, selectedSiteId)) {
      return incompatible(`Save selects unknown site "${selectedSiteId}".`);
    }
  }
  const onboarding = rawUi.onboarding;
  if (!isRecord(onboarding)) return invalid('Save onboarding state is missing or not an object.');
  const step = onboarding.step;
  if (!isInteger(step) || step < 0 || step > 4) {
    return invalid('Save onboarding step must be an integer from 0 to 4.');
  }
  if (typeof onboarding.skipped !== 'boolean') {
    return invalid('Save onboarding skipped must be a boolean.');
  }
  return null;
}

/**
 * Load order: envelope shape (kind, integer saveVersion) -> refuse newer
 * versions -> migrate missing versions -> full state/UI validation.
 * Unknown content ids are reported as `save.incompatible-content` and are
 * never dropped silently. Loading clears the app's event log, not part of
 * this envelope, and resume behavior (paused) is owned by the app controller.
 */
export function loadGame(raw: unknown, content: Content): LoadResult {
  if (!isRecord(raw)) {
    return { ok: false, error: { code: 'save.malformed', message: 'Save data is not an object.' } };
  }
  if (raw.kind !== SAVE_KIND) {
    return {
      ok: false,
      error: { code: 'save.malformed', message: `Not a Beltwright save (expected kind "${SAVE_KIND}").` },
    };
  }
  const version = raw.saveVersion;
  if (!isInteger(version)) {
    return {
      ok: false,
      error: { code: 'save.malformed', message: 'Save version is missing or not an integer.' },
    };
  }
  if (version > SAVE_VERSION) {
    return {
      ok: false,
      error: {
        code: 'save.unsupported-version',
        message: `Save version ${version} is newer than the supported version ${SAVE_VERSION}.`,
      },
    };
  }

  let candidate: Record<string, unknown> = raw;
  if (version < SAVE_VERSION) {
    const migrated = runMigrations(raw);
    if (!isRecord(migrated) || migrated.saveVersion !== SAVE_VERSION) {
      return {
        ok: false,
        error: {
          code: 'save.unsupported-version',
          message: `Save version ${version} cannot be migrated to version ${SAVE_VERSION}.`,
        },
      };
    }
    if (migrated.kind !== SAVE_KIND) {
      return {
        ok: false,
        error: { code: 'save.malformed', message: 'Migrated save has the wrong kind.' },
      };
    }
    candidate = migrated;
  }

  const stateError = checkState(candidate.state, content);
  if (stateError !== null) return { ok: false, error: stateError };
  const uiError = checkUi(candidate.ui, content);
  if (uiError !== null) return { ok: false, error: uiError };
  return {
    ok: true,
    save: {
      kind: SAVE_KIND,
      saveVersion: SAVE_VERSION,
      state: candidate.state as GameState,
      ui: candidate.ui as UiSnapshot,
    },
  };
}
