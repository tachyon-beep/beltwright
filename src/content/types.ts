/**
 * Beltwright domain vocabulary and content schema.
 *
 * This file is the base layer: `src/content` imports nothing outside itself,
 * `src/sim` imports only `src/content`, and app/renderer code reads these types
 * through `src/sim/index.ts`. Ids are save-facing; keep them stable.
 */

export const RESOURCE_IDS = ['ore', 'ice', 'parts', 'food', 'fuel', 'scrip'] as const;
export type ResourceId = (typeof RESOURCE_IDS)[number];

export const ROLE_IDS = [
  'pilot',
  'engineer',
  'miner',
  'quartermaster',
  'medic',
  'surveyor',
] as const;
export type RoleId = (typeof ROLE_IDS)[number];

export const SITE_KINDS = ['ice-belt', 'ore-shoal', 'trade-station', 'derelict'] as const;
export type SiteKind = (typeof SITE_KINDS)[number];

export const MODULE_IDS = [
  'hab-pod',
  'depot',
  'hydro-farm',
  'fuel-still',
  'ore-smelter',
  'rec-deck',
] as const;
export type ModuleId = (typeof MODULE_IDS)[number];

export const SHIP_IDS = ['sparrow', 'bulwark'] as const;
export type ShipId = (typeof SHIP_IDS)[number];

export const CREW_IDS = [
  'mara-okafor',
  'idris-vale',
  'sunhee-park',
  'tomas-brandt',
  'nia-adeyemi',
  'ovid-sokolov',
] as const;
export type CrewId = (typeof CREW_IDS)[number];

export const SITE_IDS = ['ice-belt', 'ore-shoal', 'trade-station', 'derelict'] as const;
export type SiteId = (typeof SITE_IDS)[number];

export const MISSION_IDS = [
  'ice-run',
  'ice-core',
  'ore-haul',
  'ore-seam',
  'trade-sell',
  'trade-buy',
  'trade-charter',
  'derelict-recovery',
] as const;
export type MissionId = (typeof MISSION_IDS)[number];

export const OBJECTIVE_IDS = [
  'obj-stockpile',
  'obj-foundry',
  'obj-trade-lane',
  'obj-recovery',
] as const;
export type ObjectiveId = (typeof OBJECTIVE_IDS)[number];

export const GRID_WIDTH = 6;
export const GRID_HEIGHT = 4;
export const GRID_CELL_COUNT = GRID_WIDTH * GRID_HEIGHT;

export type ViewMode = 'station' | 'sector';

/** UI labels for the fixed resource set; content owns names, sim owns rules. */
export const RESOURCE_NAMES: Record<ResourceId, string> = {
  ore: 'Ore',
  ice: 'Ice',
  parts: 'Parts',
  food: 'Food',
  fuel: 'Fuel',
  scrip: 'Scrip',
};

/** UI labels for the fixed role set. */
export const ROLE_NAMES: Record<RoleId, string> = {
  pilot: 'Pilot',
  engineer: 'Engineer',
  miner: 'Miner',
  quartermaster: 'Quartermaster',
  medic: 'Medic',
  surveyor: 'Surveyor',
};

export interface ResourceDef {
  id: ResourceId;
  name: string;
}

export interface RoleDef {
  id: RoleId;
  name: string;
}

/** Costs are sparse maps of non-negative integers; scrip is never cargo. */
export type Cost = Partial<Record<ResourceId, number>>;

export interface ModuleDef {
  id: ModuleId;
  name: string;
  cost: Cost;
  inputs?: Cost;
  outputs?: Cost;
  capBonus?: Cost;
  housing?: number;
  desc: string;
}

export interface ShipDef {
  id: ShipId;
  name: string;
  berths: number;
  cargoCap: number;
  travelFactor: number;
}

export interface CrewDef {
  id: CrewId;
  name: string;
  role: RoleId;
  secondary: RoleId;
}

export interface SiteDef {
  id: SiteId;
  name: string;
  kind: SiteKind;
  travelDays: number;
  fuelPerLeg: number;
}

export interface MissionDef {
  id: MissionId;
  siteId: SiteId;
  name: string;
  repeatable: boolean;
  roles: RoleId[];
  workDays: number;
  cost: Cost;
  reward: Cost;
  moraleDelta: number;
}

export interface ObjectiveDef {
  id: ObjectiveId;
  name: string;
  desc: string;
  done: (state: GameState, content: Content) => boolean;
}

export interface MoraleRules {
  start: number;
  fedCap: number;
  recDeckCap: number;
  low: number;
  minDispatch: number;
  fed: number;
  recDeck: number;
  starve: number;
  overcrowd: number;
  lowPenalty: number;
}

export interface Rules {
  foodPerCrew: number;
  habitatSpace: number;
  baseCaps: Record<ResourceId, number>;
  morale: MoraleRules;
}

export interface StartDef {
  resources: Cost;
  modules: { moduleId: ModuleId; cell: number }[];
}

export interface Content {
  modules: Record<ModuleId, ModuleDef>;
  ships: Record<ShipId, ShipDef>;
  crew: Record<CrewId, CrewDef>;
  sites: Record<SiteId, SiteDef>;
  missions: Record<MissionId, MissionDef>;
  objectives: Record<ObjectiveId, ObjectiveDef>;
  rules: Rules;
  start: StartDef;
}

export interface PlacedModule {
  moduleId: ModuleId;
  cell: number;
  builtDay: number;
}

export interface GridState {
  width: 6;
  height: 4;
  cells: (PlacedModule | null)[];
}

export interface StationState {
  resources: Record<ResourceId, number>;
  morale: number;
  grid: GridState;
}

export type ShipPhase = 'outbound' | 'working' | 'returning';

export type ShipState =
  | { status: 'docked' }
  | {
      status: 'away';
      siteId: SiteId;
      missionId: MissionId;
      phase: ShipPhase;
      daysRemaining: number;
      legDays: number;
      workDays: number;
    };

export type CrewState = { status: 'station' } | { status: 'aboard'; shipId: ShipId };

export interface MissionState {
  completions: number;
  completedDay: number | null;
}

export interface ObjectiveState {
  completedDay: number | null;
}

export interface GameState {
  /** "day d" is the day currently being played. */
  day: number;
  status: 'playing' | 'victory';
  station: StationState;
  ships: Record<ShipId, ShipState>;
  crew: Record<CrewId, CrewState>;
  missions: Record<MissionId, MissionState>;
  objectives: Record<ObjectiveId, ObjectiveState>;
}

export type BuildAction = { type: 'build'; moduleId: ModuleId; cell: number };
export type DispatchAction = {
  type: 'dispatch';
  shipId: ShipId;
  siteId: SiteId;
  missionId: MissionId;
  crewIds: CrewId[];
};
export type GameAction = BuildAction | DispatchAction;

export type BuildCommand = Omit<BuildAction, 'type'>;
export type DispatchCommand = Omit<DispatchAction, 'type'>;

export interface Rejection {
  code: RejectCode;
  /** User-facing; UI displays this verbatim. */
  message: string;
}

export type RejectCode =
  | 'game-over'
  | 'ship-unavailable'
  | 'mission-unavailable'
  | 'site-mismatch'
  | 'crew-unavailable'
  | 'roles-unfilled'
  | 'berths-exceeded'
  | 'cargo-exceeded'
  | 'insufficient-resources'
  | 'morale-too-low'
  | 'cell-unavailable';

export type GameEvent =
  | {
      type: 'build';
      day: number;
      moduleId: ModuleId;
      cell: number;
      cost: Cost;
    }
  | {
      type: 'dispatch';
      day: number;
      shipId: ShipId;
      siteId: SiteId;
      missionId: MissionId;
      crewIds: CrewId[];
      fuelCost: number;
      days: number;
    }
  | { type: 'food.shortfall'; day: number; deficit: number }
  | { type: 'production'; day: number; consumed: Cost; gained: Cost; overflow: Cost }
  | {
      type: 'ship.arrived';
      day: number;
      shipId: ShipId;
      siteId: SiteId;
      missionId: MissionId;
      cargo: Cost;
      overflow: Cost;
      moraleDelta: number;
    }
  | { type: 'objective.completed'; day: number; objectiveId: ObjectiveId }
  | { type: 'victory'; day: number };
