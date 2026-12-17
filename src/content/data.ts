import {
  MISSION_IDS,
  RESOURCE_IDS,
  ROLE_IDS,
  ROLE_NAMES,
  RESOURCE_NAMES,
  type Content,
  type GameState,
  type ModuleId,
  type MissionId,
  type ResourceDef,
  type RoleDef,
  type SiteId,
} from './types';

/**
 * Fixed public vocabulary tables. `RESOURCE_IDS`/`ROLE_IDS` are the canonical
 * iteration orders; these arrays add the display names for the UI.
 */
export const RESOURCES: readonly ResourceDef[] = RESOURCE_IDS.map((id) => ({
  id,
  name: RESOURCE_NAMES[id],
}));

export const ROLES: readonly RoleDef[] = ROLE_IDS.map((id) => ({
  id,
  name: ROLE_NAMES[id],
}));

/** Objectives use settlement-time facts only; they never mutate state. */
function hasModule(state: GameState, moduleId: ModuleId): boolean {
  return state.station.grid.cells.some((cell) => cell !== null && cell.moduleId === moduleId);
}

function missionDone(state: GameState, missionId: MissionId): boolean {
  return state.missions[missionId].completions > 0;
}

function siteCleared(state: GameState, content: Content, siteId: SiteId): boolean {
  return MISSION_IDS.some(
    (missionId) => content.missions[missionId].siteId === siteId && missionDone(state, missionId),
  );
}

/**
 * Starter content. Ids, table shapes, and insertion order are contract;
 * numbers may be tuned for winnability inside WP-1. Tuned from the
 * architecture's starter values:
 * - hydro-farm output 4 -> 6 food (one farm sustains all 6 crew on 1 ice/day)
 * - ice-run reward 8 -> 10 ice (still fits Sparrow's 10 cargo; supports the
 *   30-ice stockpile while the fleet crews ice runs)
 * - start ice 10 -> 24 and start fuel 12 -> 24 (ice buffer for the stockpile
 *   and fuel without depending on a fuel-still, which runs every day once built)
 * `ships` is inserted Sparrow then Bulwark and `objectives` in evaluation order.
 */
export const CONTENT: Content = {
  modules: {
    'hab-pod': {
      id: 'hab-pod',
      name: 'Hab-Pod',
      cost: { parts: 4 },
      housing: 3,
      desc: 'Houses 3 crew.',
    },
    depot: {
      id: 'depot',
      name: 'Depot',
      cost: { parts: 6 },
      capBonus: { ore: 20, ice: 20, parts: 20, food: 20, fuel: 20 },
      desc: 'Adds 20 storage for ore, ice, parts, food, and fuel.',
    },
    'hydro-farm': {
      id: 'hydro-farm',
      name: 'Hydro-Farm',
      cost: { parts: 5 },
      inputs: { ice: 1 },
      outputs: { food: 6 },
      desc: 'Consumes 1 ice to grow 6 food each day.',
    },
    'fuel-still': {
      id: 'fuel-still',
      name: 'Fuel-Still',
      cost: { parts: 5 },
      inputs: { ice: 2 },
      outputs: { fuel: 2 },
      desc: 'Consumes 2 ice to make 2 fuel each day.',
    },
    'ore-smelter': {
      id: 'ore-smelter',
      name: 'Ore-Smelter',
      cost: { parts: 5 },
      inputs: { ore: 2 },
      outputs: { parts: 1 },
      desc: 'Consumes 2 ore to make 1 part each day.',
    },
    'rec-deck': {
      id: 'rec-deck',
      name: 'Rec Deck',
      cost: { parts: 4 },
      desc: 'Adds 1 morale each day while morale is below 80.',
    },
  },
  ships: {
    sparrow: { id: 'sparrow', name: 'Sparrow', berths: 2, cargoCap: 10, travelFactor: 1 },
    bulwark: { id: 'bulwark', name: 'Bulwark', berths: 3, cargoCap: 18, travelFactor: 1.5 },
  },
  crew: {
    'mara-okafor': {
      id: 'mara-okafor',
      name: 'Mara Okafor',
      role: 'pilot',
      secondary: 'quartermaster',
    },
    'idris-vale': {
      id: 'idris-vale',
      name: 'Idris Vale',
      role: 'engineer',
      secondary: 'miner',
    },
    'sunhee-park': {
      id: 'sunhee-park',
      name: 'Sun-Hee Park',
      role: 'miner',
      secondary: 'engineer',
    },
    'tomas-brandt': {
      id: 'tomas-brandt',
      name: 'Tomas Brandt',
      role: 'quartermaster',
      secondary: 'pilot',
    },
    'nia-adeyemi': {
      id: 'nia-adeyemi',
      name: 'Nia Adeyemi',
      role: 'medic',
      secondary: 'surveyor',
    },
    'ovid-sokolov': {
      id: 'ovid-sokolov',
      name: 'Ovid Sokolov',
      role: 'surveyor',
      secondary: 'medic',
    },
  },
  sites: {
    'ice-belt': {
      id: 'ice-belt',
      name: 'Kessler Ice Belt',
      kind: 'ice-belt',
      travelDays: 2,
      fuelPerLeg: 1,
    },
    'ore-shoal': {
      id: 'ore-shoal',
      name: 'Anvil Ore Shoal',
      kind: 'ore-shoal',
      travelDays: 2,
      fuelPerLeg: 1,
    },
    'trade-station': {
      id: 'trade-station',
      name: 'Port Meridian',
      kind: 'trade-station',
      travelDays: 3,
      fuelPerLeg: 2,
    },
    derelict: {
      id: 'derelict',
      name: 'The Drydock Wreck',
      kind: 'derelict',
      travelDays: 4,
      fuelPerLeg: 2,
    },
  },
  missions: {
    'ice-run': {
      id: 'ice-run',
      siteId: 'ice-belt',
      name: 'Kessler Ice Run',
      repeatable: true,
      roles: ['pilot', 'miner'],
      workDays: 1,
      cost: {},
      reward: { ice: 10 },
      moraleDelta: 1,
    },
    'ice-core': {
      id: 'ice-core',
      siteId: 'ice-belt',
      name: 'Deep Ice Core',
      repeatable: false,
      roles: ['pilot', 'miner', 'surveyor'],
      workDays: 2,
      cost: {},
      reward: { ice: 14, scrip: 10 },
      moraleDelta: 3,
    },
    'ore-haul': {
      id: 'ore-haul',
      siteId: 'ore-shoal',
      name: 'Anvil Ore Haul',
      repeatable: true,
      roles: ['pilot', 'miner'],
      workDays: 1,
      cost: {},
      reward: { ore: 10 },
      moraleDelta: 1,
    },
    'ore-seam': {
      id: 'ore-seam',
      siteId: 'ore-shoal',
      name: 'Anvil Seam Survey',
      repeatable: false,
      roles: ['pilot', 'miner', 'engineer'],
      workDays: 2,
      cost: {},
      reward: { ore: 16 },
      moraleDelta: 3,
    },
    'trade-sell': {
      id: 'trade-sell',
      siteId: 'trade-station',
      name: 'Ore Sale at Meridian',
      repeatable: true,
      roles: ['pilot', 'quartermaster'],
      workDays: 1,
      cost: { ore: 6 },
      reward: { scrip: 24 },
      moraleDelta: 0,
    },
    'trade-buy': {
      id: 'trade-buy',
      siteId: 'trade-station',
      name: 'Meridian Resupply',
      repeatable: true,
      roles: ['pilot', 'quartermaster'],
      workDays: 1,
      cost: { scrip: 15 },
      reward: { parts: 4, food: 6 },
      moraleDelta: 0,
    },
    'trade-charter': {
      id: 'trade-charter',
      siteId: 'trade-station',
      name: 'Meridian Charter',
      repeatable: false,
      roles: ['pilot', 'quartermaster'],
      workDays: 2,
      cost: {},
      reward: { scrip: 40 },
      moraleDelta: 3,
    },
    'derelict-recovery': {
      id: 'derelict-recovery',
      siteId: 'derelict',
      name: 'Drydock Recovery',
      repeatable: false,
      roles: ['pilot', 'engineer', 'medic'],
      workDays: 2,
      cost: {},
      reward: { parts: 8, ore: 4, scrip: 30 },
      moraleDelta: 10,
    },
  },
  objectives: {
    'obj-stockpile': {
      id: 'obj-stockpile',
      name: 'Stockpile',
      desc: 'Finish a day with at least 30 ore and 30 ice in storage.',
      done: (state) => state.station.resources.ore >= 30 && state.station.resources.ice >= 30,
    },
    'obj-foundry': {
      id: 'obj-foundry',
      name: 'Foundry',
      desc: 'Have an ore-smelter and a fuel-still on the station grid.',
      done: (state) => hasModule(state, 'ore-smelter') && hasModule(state, 'fuel-still'),
    },
    'obj-trade-lane': {
      id: 'obj-trade-lane',
      name: 'Trade Lane',
      desc: 'Complete a mission at the ice belt, the ore shoal, and Port Meridian.',
      done: (state, content) =>
        siteCleared(state, content, 'ice-belt') &&
        siteCleared(state, content, 'ore-shoal') &&
        siteCleared(state, content, 'trade-station'),
    },
    'obj-recovery': {
      id: 'obj-recovery',
      name: 'Drydock Salvage',
      desc: 'Complete the Drydock Recovery mission and reach morale 70 or higher.',
      done: (state) => missionDone(state, 'derelict-recovery') && state.station.morale >= 70,
    },
  },
  rules: {
    foodPerCrew: 1,
    habitatSpace: 3,
    baseCaps: { ore: 40, ice: 40, parts: 30, food: 40, fuel: 30, scrip: 100 },
    morale: {
      start: 60,
      fedCap: 65,
      recDeckCap: 80,
      low: 25,
      minDispatch: 10,
      fed: 1,
      recDeck: 1,
      starve: 5,
      overcrowd: 3,
      lowPenalty: 1,
    },
  },
  start: {
    resources: { ore: 10, ice: 24, parts: 14, food: 30, fuel: 24, scrip: 20 },
    modules: [
      { moduleId: 'hab-pod', cell: 7 },
      { moduleId: 'hab-pod', cell: 8 },
      { moduleId: 'depot', cell: 9 },
    ],
  },
};
