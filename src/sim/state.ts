import {
  CREW_IDS,
  GRID_CELL_COUNT,
  MISSION_IDS,
  OBJECTIVE_IDS,
  RESOURCE_IDS,
  SHIP_IDS,
  type Content,
  type Cost,
  type CrewId,
  type CrewState,
  type GameState,
  type GridState,
  type MissionDef,
  type ModuleDef,
  type MissionId,
  type MissionState,
  type ObjectiveId,
  type ObjectiveState,
  type PlacedModule,
  type ResourceId,
  type ShipDef,
  type ShipId,
  type ShipPhase,
  type ShipState,
  type SiteDef,
  type SiteId,
} from '../content';

/** Build a record with one entry per id, preserving the given id order. */
function buildRecord<K extends string, V>(keys: readonly K[], make: (key: K) => V): Record<K, V> {
  const result = {} as Record<K, V>;
  for (const key of keys) result[key] = make(key);
  return result;
}

export function zeroResources(): Record<ResourceId, number> {
  return { ore: 0, ice: 0, parts: 0, food: 0, fuel: 0, scrip: 0 };
}

/** Convert a sparse Cost into full resource amounts (missing = 0). */
export function costAmounts(cost: Cost | undefined): Record<ResourceId, number> {
  const amounts = zeroResources();
  if (cost === undefined) return amounts;
  for (const id of RESOURCE_IDS) amounts[id] = cost[id] ?? 0;
  return amounts;
}

/** Canonical Cost for events: positive entries only, in resource order. */
export function normalizeCost(amounts: Record<ResourceId, number>): Cost {
  const cost: Cost = {};
  for (const id of RESOURCE_IDS) {
    if (amounts[id] > 0) cost[id] = amounts[id];
  }
  return cost;
}

export function physicalUnits(cost: Cost): number {
  let total = 0;
  for (const id of RESOURCE_IDS) {
    if (id === 'scrip') continue;
    total += cost[id] ?? 0;
  }
  return total;
}

/** Required cargo space: the larger of dispatch cost and return reward, scrip excluded. */
export function cargoRequired(mission: MissionDef): number {
  return Math.max(physicalUnits(mission.cost), physicalUnits(mission.reward));
}

export function missionLegDays(ship: ShipDef, site: SiteDef): number {
  return Math.max(1, Math.ceil(site.travelDays * ship.travelFactor));
}

export function missionTotalDays(ship: ShipDef, site: SiteDef, mission: MissionDef): number {
  return 2 * missionLegDays(ship, site) + mission.workDays;
}

export function missionFuelCost(site: SiteDef): number {
  return 2 * site.fuelPerLeg;
}

/** Fuel plus mission cost, as full resource amounts. */
export function missionTotalCost(mission: MissionDef, site: SiteDef): Record<ResourceId, number> {
  const total = costAmounts(mission.cost);
  total.fuel += missionFuelCost(site);
  return total;
}

/** Phase implied by the remaining days at the end of a settled tick. */
export function shipPhaseForRemaining(remaining: number, legDays: number, workDays: number): ShipPhase {
  if (remaining <= legDays) return 'returning';
  if (remaining <= legDays + workDays) return 'working';
  return 'outbound';
}

export function effectiveCaps(
  content: Content,
  cells: readonly (PlacedModule | null)[],
): Record<ResourceId, number> {
  const caps: Record<ResourceId, number> = { ...content.rules.baseCaps };
  for (const placed of cells) {
    if (placed === null || placed === undefined) continue;
    const def: ModuleDef | undefined = content.modules[placed.moduleId];
    if (def === undefined || def.capBonus === undefined) continue;
    const bonus = costAmounts(def.capBonus);
    for (const id of RESOURCE_IDS) caps[id] += bonus[id];
  }
  return caps;
}

export function totalHousing(content: Content, cells: readonly (PlacedModule | null)[]): number {
  let total = 0;
  for (const placed of cells) {
    if (placed === null || placed === undefined) continue;
    const def: ModuleDef | undefined = content.modules[placed.moduleId];
    if (def === undefined) continue;
    total += def.housing ?? 0;
  }
  return total;
}

export function hasRecDeck(cells: readonly (PlacedModule | null)[]): boolean {
  return cells.some((placed) => placed !== null && placed !== undefined && placed.moduleId === 'rec-deck');
}

export function crewCount(): number {
  return CREW_IDS.length;
}

/**
 * Fresh initial state. Start modules are recorded as built on day 1.
 * The input content is treated as read-only.
 */
export function createInitialState(content: Content): GameState {
  const resources = zeroResources();
  for (const id of RESOURCE_IDS) resources[id] = content.start.resources[id] ?? 0;

  const cells: (PlacedModule | null)[] = Array.from({ length: GRID_CELL_COUNT }, () => null);
  for (const startModule of content.start.modules) {
    cells[startModule.cell] = {
      moduleId: startModule.moduleId,
      cell: startModule.cell,
      builtDay: 1,
    };
  }
  const grid: GridState = { width: 6, height: 4, cells };

  const ships = buildRecord<ShipId, ShipState>(SHIP_IDS, () => ({ status: 'docked' }));
  const crew = buildRecord<CrewId, CrewState>(CREW_IDS, () => ({ status: 'station' }));
  const missions = buildRecord<MissionId, MissionState>(MISSION_IDS, () => ({
    completions: 0,
    completedDay: null,
  }));
  const objectives = buildRecord<ObjectiveId, ObjectiveState>(OBJECTIVE_IDS, () => ({
    completedDay: null,
  }));

  return {
    day: 1,
    status: 'playing',
    station: {
      resources,
      morale: content.rules.morale.start,
      grid,
    },
    ships,
    crew,
    missions,
    objectives,
  };
}

/** Missions offered at a site, in content/table insertion order. */
export function listMissionsForSite(content: Content, siteId: SiteId): MissionDef[] {
  const missions: MissionDef[] = [];
  for (const missionId of MISSION_IDS) {
    const missionDef = content.missions[missionId];
    if (missionDef.siteId === siteId) missions.push(missionDef);
  }
  return missions;
}

function cloneShipState(ship: ShipState): ShipState {
  return ship.status === 'docked' ? { status: 'docked' } : { ...ship };
}

function cloneCrewState(crew: CrewState): CrewState {
  return crew.status === 'station' ? { status: 'station' } : { ...crew };
}

/** Structural clone so reducers never mutate the input state. */
export function cloneState(state: GameState): GameState {
  return {
    day: state.day,
    status: state.status,
    station: {
      resources: { ...state.station.resources },
      morale: state.station.morale,
      grid: {
        width: state.station.grid.width,
        height: state.station.grid.height,
        cells: state.station.grid.cells.map((placed) =>
          placed === null || placed === undefined ? null : { ...placed },
        ),
      },
    },
    ships: buildRecord<ShipId, ShipState>(SHIP_IDS, (shipId) => cloneShipState(state.ships[shipId])),
    crew: buildRecord<CrewId, CrewState>(CREW_IDS, (crewId) => cloneCrewState(state.crew[crewId])),
    missions: buildRecord<MissionId, MissionState>(MISSION_IDS, (missionId) => ({
      ...state.missions[missionId],
    })),
    objectives: buildRecord<ObjectiveId, ObjectiveState>(OBJECTIVE_IDS, (objectiveId) => ({
      ...state.objectives[objectiveId],
    })),
  };
}
