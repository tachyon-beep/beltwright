import { describe, expect, it } from 'vitest';
import {
  CONTENT,
  advanceDay,
  applyAction,
  checkBuild,
  checkDispatch,
  createInitialState,
  effectiveCaps,
  listMissionsForSite,
  type Content,
  type CrewId,
  type GameEvent,
  type GameState,
  type MissionId,
  type ModuleId,
  type RejectCode,
  type ShipId,
  type SiteId,
} from './index';

const MARA: CrewId = 'mara-okafor';
const IDRIS: CrewId = 'idris-vale';
const SUNHEE: CrewId = 'sunhee-park';
const TOMAS: CrewId = 'tomas-brandt';
const NIA: CrewId = 'nia-adeyemi';
const OVID: CrewId = 'ovid-sokolov';

function fresh(): GameState {
  return createInitialState(CONTENT);
}

function cloneState(state: GameState): GameState {
  return JSON.parse(JSON.stringify(state)) as GameState;
}

function dispatch(
  state: GameState,
  content: Content,
  shipId: ShipId,
  siteId: SiteId,
  missionId: MissionId,
  crewIds: CrewId[],
): GameState {
  const result = applyAction(state, content, { type: 'dispatch', shipId, siteId, missionId, crewIds });
  expect(result.rejection).toBeUndefined();
  expect(result.events).toHaveLength(1);
  expect(result.events[0].type).toBe('dispatch');
  return result.state;
}

function build(state: GameState, content: Content, moduleId: ModuleId, cell: number): GameState {
  const result = applyAction(state, content, { type: 'build', moduleId, cell });
  expect(result.rejection).toBeUndefined();
  expect(result.events).toHaveLength(1);
  expect(result.events[0].type).toBe('build');
  return result.state;
}

function tickDays(state: GameState, days: number, content: Content = CONTENT): GameState {
  let current = state;
  for (let index = 0; index < days; index += 1) current = advanceDay(current, content).state;
  return current;
}

interface DayEvents {
  day: number;
  events: GameEvent[];
}

function runVictoryScript(content: Content): { state: GameState; days: DayEvents[] } {
  let state = createInitialState(content);
  const days: DayEvents[] = [];
  for (let day = 1; day <= 30; day += 1) {
    if (day === 1) {
      state = build(state, content, 'hydro-farm', 0);
      state = dispatch(state, content, 'bulwark', 'derelict', 'derelict-recovery', [TOMAS, SUNHEE, NIA]);
      state = dispatch(state, content, 'sparrow', 'ice-belt', 'ice-run', [MARA, IDRIS]);
    } else if (day === 6 || day === 11) {
      state = dispatch(state, content, 'sparrow', 'ice-belt', 'ice-run', [MARA, IDRIS]);
    } else if (day === 16) {
      state = dispatch(state, content, 'sparrow', 'ore-shoal', 'ore-haul', [MARA, IDRIS]);
      state = dispatch(state, content, 'bulwark', 'ore-shoal', 'ore-haul', [TOMAS, SUNHEE]);
    } else if (day === 23) {
      state = dispatch(state, content, 'sparrow', 'trade-station', 'trade-buy', [MARA, TOMAS]);
    } else if (day === 30) {
      state = build(state, content, 'ore-smelter', 1);
      state = build(state, content, 'fuel-still', 2);
    }
    const result = advanceDay(state, content);
    state = result.state;
    days.push({ day, events: result.events });
  }
  return { state, days };
}

describe('initial state and content queries', () => {
  it('creates the documented day-1 state', () => {
    const state = fresh();
    expect(state.day).toBe(1);
    expect(state.status).toBe('playing');
    expect(state.station.resources).toEqual({
      ore: 10,
      ice: 24,
      parts: 14,
      food: 30,
      fuel: 24,
      scrip: 20,
    });
    expect(state.station.morale).toBe(60);
    expect(state.station.grid.width).toBe(6);
    expect(state.station.grid.height).toBe(4);
    expect(state.station.grid.cells).toHaveLength(24);
    expect(state.station.grid.cells[7]).toEqual({ moduleId: 'hab-pod', cell: 7, builtDay: 1 });
    expect(state.station.grid.cells[8]).toEqual({ moduleId: 'hab-pod', cell: 8, builtDay: 1 });
    expect(state.station.grid.cells[9]).toEqual({ moduleId: 'depot', cell: 9, builtDay: 1 });
    expect(state.station.grid.cells.filter((cell) => cell !== null)).toHaveLength(3);
    expect(state.ships).toEqual({
      sparrow: { status: 'docked' },
      bulwark: { status: 'docked' },
    });
    expect(Object.values(state.crew).every((crew) => crew.status === 'station')).toBe(true);
    expect(Object.keys(state.crew)).toHaveLength(6);
    expect(Object.values(state.missions).every((mission) => mission.completions === 0 && mission.completedDay === null)).toBe(true);
    expect(Object.values(state.objectives).every((objective) => objective.completedDay === null)).toBe(true);
    expect(state.station.resources).not.toBe(CONTENT.start.resources);
  });

  it('returns independent fresh states and does not alias content', () => {
    const first = fresh();
    const second = fresh();
    first.station.resources.ore = 999;
    first.crew[MARA] = { status: 'station' };
    expect(second.station.resources.ore).toBe(10);
    expect(CONTENT.start.resources.ore).toBe(10);
    expect(Object.values(first.missions).map((m) => m.completions)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('adds depot cap bonuses to base caps', () => {
    expect(effectiveCaps(CONTENT, fresh().station.grid.cells)).toEqual({
      ore: 60,
      ice: 60,
      parts: 50,
      food: 60,
      fuel: 50,
      scrip: 100,
    });
    const extraDepot = fresh();
    extraDepot.station.grid.cells[0] = { moduleId: 'depot', cell: 0, builtDay: 2 };
    expect(effectiveCaps(CONTENT, extraDepot.station.grid.cells)).toEqual({
      ore: 80,
      ice: 80,
      parts: 70,
      food: 80,
      fuel: 70,
      scrip: 100,
    });
    const emptyCells = fresh().station.grid.cells.map(() => null);
    expect(effectiveCaps(CONTENT, emptyCells)).toEqual(CONTENT.rules.baseCaps);
  });

  it('lists missions for a site in content order', () => {
    expect(listMissionsForSite(CONTENT, 'ice-belt').map((mission) => mission.id)).toEqual([
      'ice-run',
      'ice-core',
    ]);
    expect(listMissionsForSite(CONTENT, 'trade-station').map((mission) => mission.id)).toEqual([
      'trade-sell',
      'trade-buy',
      'trade-charter',
    ]);
    expect(listMissionsForSite(CONTENT, 'derelict').map((mission) => mission.id)).toEqual([
      'derelict-recovery',
    ]);
  });
});

describe('checkBuild and build actions', () => {
  it('accepts a valid build and emits the build event', () => {
    const start = fresh();
    const before = JSON.stringify(start);
    expect(checkBuild(start, CONTENT, 'hydro-farm', 0)).toBeNull();
    const result = applyAction(start, CONTENT, { type: 'build', moduleId: 'hydro-farm', cell: 0 });
    expect(result.rejection).toBeUndefined();
    expect(result.events).toEqual([
      { type: 'build', day: 1, moduleId: 'hydro-farm', cell: 0, cost: { parts: 5 } },
    ]);
    expect(result.state.station.resources.parts).toBe(9);
    expect(result.state.station.grid.cells[0]).toEqual({ moduleId: 'hydro-farm', cell: 0, builtDay: 1 });
    expect(JSON.stringify(start)).toBe(before);
    expect(result.state).not.toBe(start);
  });

  it('rejects bad cells and unaffordable builds', () => {
    const state = fresh();
    expect(checkBuild(state, CONTENT, 'hydro-farm', 7)?.code).toBe('cell-unavailable');
    expect(checkBuild(state, CONTENT, 'hydro-farm', 24)?.code).toBe('cell-unavailable');
    expect(checkBuild(state, CONTENT, 'hydro-farm', -1)?.code).toBe('cell-unavailable');
    expect(checkBuild(state, CONTENT, 'hydro-farm', 1.5)?.code).toBe('cell-unavailable');

    const poor = fresh();
    poor.station.resources.parts = 4;
    const rejection = checkBuild(poor, CONTENT, 'hydro-farm', 0);
    expect(rejection).toMatchObject({ code: 'insufficient-resources' });
    expect(rejection?.message).toContain('parts (need 5, have 4)');
    const result = applyAction(poor, CONTENT, { type: 'build', moduleId: 'hydro-farm', cell: 0 });
    expect(result.state).toBe(poor);
    expect(result.events).toEqual([]);
    expect(result.rejection?.code).toBe('insufficient-resources');
  });

  it('rejects building after victory', () => {
    const state = fresh();
    state.status = 'victory';
    const rejection = checkBuild(state, CONTENT, 'hydro-farm', 0);
    expect(rejection?.code).toBe('game-over');
    expect(rejection?.message).toBe('The run is complete.');
  });

  it('throws for an unknown module id (programmer error)', () => {
    const state = fresh();
    expect(() => checkBuild(state, CONTENT, 'reactor' as ModuleId, 0)).toThrow(/Unknown module id/);
  });
});

describe('dispatch validation', () => {
  it('accepts a valid dispatch and records every effect', () => {
    const start = fresh();
    const before = JSON.stringify(start);
    const crew = [MARA, IDRIS];
    expect(
      checkDispatch(start, CONTENT, { shipId: 'sparrow', siteId: 'ice-belt', missionId: 'ice-run', crewIds: crew }),
    ).toBeNull();
    const result = applyAction(start, CONTENT, {
      type: 'dispatch',
      shipId: 'sparrow',
      siteId: 'ice-belt',
      missionId: 'ice-run',
      crewIds: crew,
    });
    expect(result.rejection).toBeUndefined();
    expect(result.events).toEqual([
      {
        type: 'dispatch',
        day: 1,
        shipId: 'sparrow',
        siteId: 'ice-belt',
        missionId: 'ice-run',
        crewIds: [MARA, IDRIS],
        fuelCost: 2,
        days: 5,
      },
    ]);
    expect(result.state.ships.sparrow).toEqual({
      status: 'away',
      siteId: 'ice-belt',
      missionId: 'ice-run',
      phase: 'outbound',
      daysRemaining: 5,
      legDays: 2,
      workDays: 1,
    });
    expect(result.state.crew[MARA]).toEqual({ status: 'aboard', shipId: 'sparrow' });
    expect(result.state.crew[IDRIS]).toEqual({ status: 'aboard', shipId: 'sparrow' });
    expect(result.state.crew[SUNHEE]).toEqual({ status: 'station' });
    expect(result.state.station.resources.fuel).toBe(22);
    expect(result.state.station.resources.ice).toBe(24);
    expect(JSON.stringify(start)).toBe(before);
  });

  it('deducts mission cost plus fuel for a paid mission', () => {
    const state = fresh();
    const result = applyAction(state, CONTENT, {
      type: 'dispatch',
      shipId: 'sparrow',
      siteId: 'trade-station',
      missionId: 'trade-buy',
      crewIds: [MARA, TOMAS],
    });
    expect(result.rejection).toBeUndefined();
    expect(result.state.station.resources.scrip).toBe(5);
    expect(result.state.station.resources.fuel).toBe(20);
    expect(result.events[0]).toMatchObject({ fuelCost: 4, days: 7 });
  });

  it('rejects game-over and unavailable ships', () => {
    const over = fresh();
    over.status = 'victory';
    const dispatchOver = checkDispatch(over, CONTENT, {
      shipId: 'sparrow',
      siteId: 'ice-belt',
      missionId: 'ice-run',
      crewIds: [MARA, IDRIS],
    });
    expect(dispatchOver?.code).toBe('game-over');
    expect(dispatchOver?.message).toBe('The run is complete.');

    const away = dispatch(fresh(), CONTENT, 'sparrow', 'ice-belt', 'ice-run', [MARA, IDRIS]);
    expect(
      checkDispatch(away, CONTENT, { shipId: 'sparrow', siteId: 'ice-belt', missionId: 'ice-run', crewIds: [SUNHEE, OVID] })?.code,
    ).toBe('ship-unavailable');
    expect(
      checkDispatch(fresh(), CONTENT, { shipId: 'frigate' as ShipId, siteId: 'ice-belt', missionId: 'ice-run', crewIds: [MARA, IDRIS] })?.code,
    ).toBe('ship-unavailable');
  });

  it('rejects unknown missions and wrong sites', () => {
    const state = fresh();
    expect(
      checkDispatch(state, CONTENT, { shipId: 'sparrow', siteId: 'ice-belt', missionId: 'moon-run' as MissionId, crewIds: [MARA, IDRIS] })?.code,
    ).toBe('mission-unavailable');
    expect(
      checkDispatch(state, CONTENT, { shipId: 'sparrow', siteId: 'trade-station', missionId: 'ice-run', crewIds: [MARA, IDRIS] })?.code,
    ).toBe('site-mismatch');
  });

  it('locks one-time missions while in flight and after completion', () => {
    const inFlight = dispatch(fresh(), CONTENT, 'bulwark', 'ice-belt', 'ice-core', [TOMAS, SUNHEE, OVID]);
    expect(
      checkDispatch(inFlight, CONTENT, { shipId: 'sparrow', siteId: 'ice-belt', missionId: 'ice-core', crewIds: [MARA, IDRIS, NIA] })?.code,
    ).toBe('mission-unavailable');
    const locked = checkDispatch(inFlight, CONTENT, { shipId: 'sparrow', siteId: 'ice-belt', missionId: 'ice-core', crewIds: [] });
    expect(locked?.code).toBe('mission-unavailable');
    expect(locked?.message).toContain('underway');

    const completed = tickDays(inFlight, 8);
    expect(completed.day).toBe(9);
    expect(completed.missions['ice-core']).toEqual({ completions: 1, completedDay: 8 });
    expect(completed.ships.bulwark).toEqual({ status: 'docked' });
    const again = checkDispatch(completed, CONTENT, {
      shipId: 'bulwark',
      siteId: 'ice-belt',
      missionId: 'ice-core',
      crewIds: [TOMAS, SUNHEE, OVID],
    });
    expect(again?.code).toBe('mission-unavailable');
    expect(again?.message).toContain('already been completed');
  });

  it('allows repeatable missions to run concurrently and repeat', () => {
    const both = dispatch(fresh(), CONTENT, 'sparrow', 'ice-belt', 'ice-run', [MARA, IDRIS]);
    const bothAway = dispatch(both, CONTENT, 'bulwark', 'ice-belt', 'ice-run', [TOMAS, SUNHEE]);
    expect(bothAway.ships.sparrow.status).toBe('away');
    expect(bothAway.ships.bulwark.status).toBe('away');
    const afterFive = tickDays(bothAway, 5);
    expect(afterFive.day).toBe(6);
    expect(afterFive.ships.sparrow).toEqual({ status: 'docked' });
    expect(afterFive.ships.bulwark.status).toBe('away');
    expect(afterFive.missions['ice-run'].completions).toBe(1);
    expect(afterFive.station.resources.ice).toBe(34);
    // All six crew eat daily, including the four away on the two ships.
    expect(afterFive.station.resources.food).toBe(0);
    const repeat = dispatch(afterFive, CONTENT, 'sparrow', 'ice-belt', 'ice-run', [MARA, IDRIS]);
    expect(repeat.ships.sparrow.status).toBe('away');
  });

  it('rejects duplicate, unknown, and away crew', () => {
    const state = fresh();
    expect(
      checkDispatch(state, CONTENT, { shipId: 'sparrow', siteId: 'ice-belt', missionId: 'ice-run', crewIds: [MARA, MARA] })?.code,
    ).toBe('crew-unavailable');
    expect(
      checkDispatch(state, CONTENT, { shipId: 'sparrow', siteId: 'ice-belt', missionId: 'ice-run', crewIds: ['nobody' as CrewId, IDRIS] })?.code,
    ).toBe('crew-unavailable');
    const away = dispatch(state, CONTENT, 'sparrow', 'ice-belt', 'ice-run', [MARA, IDRIS]);
    expect(
      checkDispatch(away, CONTENT, { shipId: 'bulwark', siteId: 'ice-belt', missionId: 'ice-run', crewIds: [MARA, SUNHEE] })?.code,
    ).toBe('crew-unavailable');
  });

  it('matches primary and secondary roles with distinct crew, one role per crew', () => {
    const state = fresh();
    // Primary roles: Mara (pilot) + Sun-Hee (miner).
    expect(
      checkDispatch(state, CONTENT, { shipId: 'sparrow', siteId: 'ice-belt', missionId: 'ice-run', crewIds: [MARA, SUNHEE] }),
    ).toBeNull();
    // Secondary roles: Tomas (pilot) + Idris (miner).
    expect(
      checkDispatch(state, CONTENT, { shipId: 'sparrow', siteId: 'ice-belt', missionId: 'ice-run', crewIds: [TOMAS, IDRIS] }),
    ).toBeNull();
    // Mixed primary/secondary on a 3-role Bulwark mission.
    expect(
      checkDispatch(state, CONTENT, {
        shipId: 'bulwark',
        siteId: 'ice-belt',
        missionId: 'ice-core',
        crewIds: [TOMAS, IDRIS, OVID],
      }),
    ).toBeNull();
    // One crew cannot cover both pilot and quartermaster.
    expect(
      checkDispatch(state, CONTENT, {
        shipId: 'sparrow',
        siteId: 'trade-station',
        missionId: 'trade-sell',
        crewIds: [MARA],
      })?.code,
    ).toBe('roles-unfilled');
    // Mara can cover quartermaster via secondary, but then nobody pilots.
    expect(
      checkDispatch(state, CONTENT, {
        shipId: 'sparrow',
        siteId: 'trade-station',
        missionId: 'trade-sell',
        crewIds: [MARA, NIA],
      })?.code,
    ).toBe('roles-unfilled');
    // A second pilot allows Mara to take quartermaster secondary.
    expect(
      checkDispatch(state, CONTENT, {
        shipId: 'sparrow',
        siteId: 'trade-station',
        missionId: 'trade-sell',
        crewIds: [MARA, TOMAS],
      }),
    ).toBeNull();
  });

  it('enforces ship berth limits', () => {
    const state = fresh();
    const rejection = checkDispatch(state, CONTENT, {
      shipId: 'sparrow',
      siteId: 'ice-belt',
      missionId: 'ice-run',
      crewIds: [MARA, IDRIS, OVID],
    });
    expect(rejection?.code).toBe('berths-exceeded');
    expect(rejection?.message).toContain('2 berths');
    expect(
      checkDispatch(state, CONTENT, {
        shipId: 'sparrow',
        siteId: 'ice-belt',
        missionId: 'ice-core',
        crewIds: [TOMAS, SUNHEE, OVID],
      })?.code,
    ).toBe('berths-exceeded');
    expect(
      checkDispatch(state, CONTENT, {
        shipId: 'bulwark',
        siteId: 'ice-belt',
        missionId: 'ice-core',
        crewIds: [TOMAS, SUNHEE, OVID],
      }),
    ).toBeNull();
  });

  it('enforces cargo capacity (via a content variant for the locked starter content)', () => {
    // No role-valid, berth-valid starter dispatch exceeds a ship's cargo cap;
    // the guard is exercised with a narrowed Sparrow hold.
    const content: Content = {
      ...CONTENT,
      ships: { ...CONTENT.ships, sparrow: { ...CONTENT.ships.sparrow, cargoCap: 6 } },
    };
    const state = createInitialState(content);
    const rejection = checkDispatch(state, content, {
      shipId: 'sparrow',
      siteId: 'ice-belt',
      missionId: 'ice-run',
      crewIds: [MARA, IDRIS],
    });
    expect(rejection?.code).toBe('cargo-exceeded');
    expect(rejection?.message).toContain('needs 10 cargo');
    expect(rejection?.message).toContain('carries 6');
  });

  it('enforces fuel/resource affordability and the morale floor', () => {
    const state = fresh();
    const noFuel = cloneState(state);
    noFuel.station.resources.fuel = 1;
    const fuelRejection = checkDispatch(noFuel, CONTENT, {
      shipId: 'sparrow',
      siteId: 'ice-belt',
      missionId: 'ice-run',
      crewIds: [MARA, IDRIS],
    });
    expect(fuelRejection?.code).toBe('insufficient-resources');
    expect(fuelRejection?.message).toContain('fuel (need 2, have 1)');

    const noScrip = cloneState(state);
    noScrip.station.resources.scrip = 14;
    const scripRejection = checkDispatch(noScrip, CONTENT, {
      shipId: 'sparrow',
      siteId: 'trade-station',
      missionId: 'trade-buy',
      crewIds: [MARA, TOMAS],
    });
    expect(scripRejection?.code).toBe('insufficient-resources');
    expect(scripRejection?.message).toContain('scrip (need 15, have 14)');

    const lowMorale = cloneState(state);
    lowMorale.station.morale = 9;
    expect(
      checkDispatch(lowMorale, CONTENT, {
        shipId: 'sparrow',
        siteId: 'ice-belt',
        missionId: 'ice-run',
        crewIds: [MARA, IDRIS],
      })?.code,
    ).toBe('morale-too-low');
    lowMorale.station.morale = 10;
    expect(
      checkDispatch(lowMorale, CONTENT, {
        shipId: 'sparrow',
        siteId: 'ice-belt',
        missionId: 'ice-run',
        crewIds: [MARA, IDRIS],
      }),
    ).toBeNull();
  });

  it('checks dispatch preconditions in the exact contract order', () => {
    const state = fresh();
    const low = cloneState(state);
    low.station.morale = 0;
    low.station.resources.fuel = 0;
    const noFuelNoMorale = cloneState(low);
    expect(
      checkDispatch(noFuelNoMorale, CONTENT, {
        shipId: 'sparrow',
        siteId: 'ice-belt',
        missionId: 'ice-run',
        crewIds: [MARA, IDRIS],
      })?.code,
    ).toBe('insufficient-resources');
    // Site mismatch beats resources and morale.
    expect(
      checkDispatch(noFuelNoMorale, CONTENT, {
        shipId: 'sparrow',
        siteId: 'ore-shoal',
        missionId: 'ice-run',
        crewIds: [MARA, IDRIS],
      })?.code,
    ).toBe('site-mismatch');
    // Roles unfilled beats berth and resource checks.
    expect(
      checkDispatch(state, CONTENT, {
        shipId: 'sparrow',
        siteId: 'ice-belt',
        missionId: 'ice-run',
        crewIds: [MARA, NIA, OVID],
      })?.code,
    ).toBe('roles-unfilled');
    // An away ship beats everything after playing.
    const away = dispatch(state, CONTENT, 'sparrow', 'ice-belt', 'ice-run', [MARA, IDRIS]);
    expect(
      checkDispatch(away, CONTENT, {
        shipId: 'sparrow',
        siteId: 'ore-shoal',
        missionId: 'trade-buy',
        crewIds: [MARA],
      })?.code,
    ).toBe('ship-unavailable');
    // A one-time in-flight mission beats crew and berth problems.
    const locked = dispatch(fresh(), CONTENT, 'bulwark', 'ice-belt', 'ice-core', [TOMAS, SUNHEE, OVID]);
    expect(
      checkDispatch(locked, CONTENT, {
        shipId: 'sparrow',
        siteId: 'ice-belt',
        missionId: 'ice-core',
        crewIds: [MARA, IDRIS, NIA],
      })?.code,
    ).toBe('mission-unavailable');
    // Berth exceeded beats cargo exceeded.
    const narrow: Content = {
      ...CONTENT,
      ships: { ...CONTENT.ships, sparrow: { ...CONTENT.ships.sparrow, cargoCap: 6 } },
    };
    expect(
      checkDispatch(createInitialState(narrow), narrow, {
        shipId: 'sparrow',
        siteId: 'ice-belt',
        missionId: 'ice-run',
        crewIds: [MARA, IDRIS, OVID],
      })?.code,
    ).toBe('berths-exceeded');
    // Cargo exceeded beats resources.
    const narrowNoFuel = createInitialState(narrow);
    narrowNoFuel.station.resources.fuel = 0;
    expect(
      checkDispatch(narrowNoFuel, narrow, {
        shipId: 'sparrow',
        siteId: 'ice-belt',
        missionId: 'ice-run',
        crewIds: [MARA, IDRIS],
      })?.code,
    ).toBe('cargo-exceeded');
  });

  it('can produce every RejectCode', () => {
    const codes = new Set<RejectCode>();
    const record = (rejection: { code: RejectCode } | null): void => {
      if (rejection !== null) codes.add(rejection.code);
    };

    const state = fresh();
    const over = cloneState(state);
    over.status = 'victory';
    record(checkBuild(over, CONTENT, 'hydro-farm', 0));
    record(checkBuild(state, CONTENT, 'hydro-farm', 7));

    const away = dispatch(state, CONTENT, 'sparrow', 'ice-belt', 'ice-run', [MARA, IDRIS]);
    record(checkDispatch(away, CONTENT, { shipId: 'sparrow', siteId: 'ice-belt', missionId: 'ice-run', crewIds: [MARA, IDRIS] }));

    const locked = dispatch(fresh(), CONTENT, 'bulwark', 'ice-belt', 'ice-core', [TOMAS, SUNHEE, OVID]);
    record(checkDispatch(locked, CONTENT, { shipId: 'sparrow', siteId: 'ice-belt', missionId: 'ice-core', crewIds: [] }));
    record(checkDispatch(state, CONTENT, { shipId: 'sparrow', siteId: 'trade-station', missionId: 'ice-run', crewIds: [MARA, IDRIS] }));
    record(checkDispatch(away, CONTENT, { shipId: 'bulwark', siteId: 'ice-belt', missionId: 'ice-run', crewIds: [MARA, SUNHEE] }));
    record(checkDispatch(state, CONTENT, { shipId: 'sparrow', siteId: 'trade-station', missionId: 'trade-sell', crewIds: [MARA] }));
    record(checkDispatch(state, CONTENT, { shipId: 'sparrow', siteId: 'ice-belt', missionId: 'ice-run', crewIds: [MARA, IDRIS, OVID] }));

    const narrow: Content = {
      ...CONTENT,
      ships: { ...CONTENT.ships, sparrow: { ...CONTENT.ships.sparrow, cargoCap: 6 } },
    };
    record(checkDispatch(createInitialState(narrow), narrow, { shipId: 'sparrow', siteId: 'ice-belt', missionId: 'ice-run', crewIds: [MARA, IDRIS] }));

    const broke = cloneState(state);
    broke.station.resources.fuel = 0;
    record(checkDispatch(broke, CONTENT, { shipId: 'sparrow', siteId: 'ice-belt', missionId: 'ice-run', crewIds: [MARA, IDRIS] }));

    const sad = cloneState(state);
    sad.station.morale = 9;
    record(checkDispatch(sad, CONTENT, { shipId: 'sparrow', siteId: 'ice-belt', missionId: 'ice-run', crewIds: [MARA, IDRIS] }));

    expect([...codes].sort()).toEqual(
      [
        'berths-exceeded',
        'cargo-exceeded',
        'cell-unavailable',
        'crew-unavailable',
        'game-over',
        'insufficient-resources',
        'mission-unavailable',
        'morale-too-low',
        'roles-unfilled',
        'ship-unavailable',
        'site-mismatch',
      ].sort(),
    );
  });
});

describe('day tick', () => {
  it('runs the ship phase cycle and docks on day d + T - 1', () => {
    let state = dispatch(fresh(), CONTENT, 'sparrow', 'ice-belt', 'ice-run', [MARA, IDRIS]);
    state = advanceDay(state, CONTENT).state;
    expect(state.day).toBe(2);
    expect(state.ships.sparrow).toMatchObject({ daysRemaining: 4, phase: 'outbound' });
    state = advanceDay(state, CONTENT).state;
    expect(state.ships.sparrow).toMatchObject({ daysRemaining: 3, phase: 'working' });
    state = advanceDay(state, CONTENT).state;
    expect(state.ships.sparrow).toMatchObject({ daysRemaining: 2, phase: 'returning' });
    state = advanceDay(state, CONTENT).state;
    expect(state.ships.sparrow).toMatchObject({ daysRemaining: 1, phase: 'returning' });
    const arrival = advanceDay(state, CONTENT);
    state = arrival.state;
    expect(state.day).toBe(6);
    expect(state.ships.sparrow).toEqual({ status: 'docked' });
    expect(state.crew[MARA]).toEqual({ status: 'station' });
    expect(state.crew[IDRIS]).toEqual({ status: 'station' });
    expect(state.missions['ice-run']).toEqual({ completions: 1, completedDay: 5 });
    expect(state.station.resources.ice).toBe(34);
    expect(state.station.morale).toBe(65);
    expect(arrival.events).toEqual([
      {
        type: 'ship.arrived',
        day: 5,
        shipId: 'sparrow',
        siteId: 'ice-belt',
        missionId: 'ice-run',
        cargo: { ice: 10 },
        overflow: {},
        moraleDelta: 1,
      },
    ]);
  });

  it('rounds Bulwark leg days up and records durations', () => {
    const expectations: { siteId: SiteId; missionId: MissionId; days: number; legDays: number; workDays: number }[] = [
      { siteId: 'ice-belt', missionId: 'ice-run', days: 7, legDays: 3, workDays: 1 },
      { siteId: 'ice-belt', missionId: 'ice-core', days: 8, legDays: 3, workDays: 2 },
      { siteId: 'trade-station', missionId: 'trade-charter', days: 12, legDays: 5, workDays: 2 },
      { siteId: 'derelict', missionId: 'derelict-recovery', days: 14, legDays: 6, workDays: 2 },
    ];
    for (const expected of expectations) {
      const crew: CrewId[] = expected.missionId === 'derelict-recovery'
        ? [TOMAS, SUNHEE, NIA]
        : expected.missionId === 'trade-charter'
          ? [MARA, TOMAS]
          : [MARA, SUNHEE, OVID];
      const result = applyAction(fresh(), CONTENT, {
        type: 'dispatch',
        shipId: 'bulwark',
        siteId: expected.siteId,
        missionId: expected.missionId,
        crewIds: crew,
      });
      expect(result.rejection).toBeUndefined();
      expect(result.events[0]).toMatchObject({ type: 'dispatch', days: expected.days });
      expect(result.state.ships.bulwark).toMatchObject({
        status: 'away',
        legDays: expected.legDays,
        workDays: expected.workDays,
        daysRemaining: expected.days,
        phase: 'outbound',
      });
    }
  });

  it('eats before producing and emits shortfall first', () => {
    let state = build(fresh(), CONTENT, 'hydro-farm', 0);
    state = cloneState(state);
    state.station.resources.food = 4;
    const result = advanceDay(state, CONTENT);
    expect(result.events.map((event) => event.type)).toEqual(['food.shortfall', 'production']);
    expect(result.events[0]).toEqual({ type: 'food.shortfall', day: 1, deficit: 2 });
    expect(result.events[1]).toEqual({
      type: 'production',
      day: 1,
      consumed: { ice: 1 },
      gained: { food: 6 },
      overflow: {},
    });
    expect(result.state.station.resources.food).toBe(6);
    expect(result.state.station.resources.ice).toBe(23);
    expect(result.state.station.morale).toBe(55);
  });

  it('produces after upkeep from initial state and aggregates modules', () => {
    const content: Content = {
      ...CONTENT,
      start: {
        ...CONTENT.start,
        resources: { ...CONTENT.start.resources, parts: 19 },
      },
    };
    let state = createInitialState(content);
    state = build(state, content, 'hydro-farm', 0);
    state = build(state, content, 'ore-smelter', 1);
    state = build(state, content, 'fuel-still', 2);
    const result = advanceDay(state, content);
    expect(result.events).toEqual([
      {
        type: 'production',
        day: 1,
        consumed: { ore: 2, ice: 3 },
        gained: { parts: 1, food: 6, fuel: 2 },
        overflow: {},
      },
      { type: 'objective.completed', day: 1, objectiveId: 'obj-foundry' },
    ]);
    expect(result.state.station.resources).toEqual({
      ore: 8,
      ice: 21,
      parts: 5,
      food: 30,
      fuel: 26,
      scrip: 20,
    });
  });

  it('runs production before ships, so same-tick arrivals cannot feed inputs', () => {
    let state = dispatch(fresh(), CONTENT, 'sparrow', 'ice-belt', 'ice-run', [MARA, IDRIS]);
    state = tickDays(state, 4);
    expect(state.day).toBe(5);
    state = cloneState(state);
    state.station.resources.ice = 0;
    const result = advanceDay(state, CONTENT);
    expect(result.events.map((event) => event.type)).toEqual(['ship.arrived']);
    expect(result.state.station.resources.ice).toBe(10);
    expect(result.state.station.resources.food).toBe(0);
  });

  it('clamps production and records overflow', () => {
    let state = build(fresh(), CONTENT, 'hydro-farm', 0);
    state = build(state, CONTENT, 'hydro-farm', 1);
    state = cloneState(state);
    state.station.resources.food = 60;
    expect(effectiveCaps(CONTENT, state.station.grid.cells).food).toBe(60);
    const result = advanceDay(state, CONTENT);
    expect(result.events).toEqual([
      {
        type: 'production',
        day: 1,
        consumed: { ice: 2 },
        gained: { food: 6 },
        overflow: { food: 6 },
      },
    ]);
    expect(result.state.station.resources.food).toBe(60);
  });

  it('lets earlier cells starve later ones', () => {
    let state = build(fresh(), CONTENT, 'hydro-farm', 0);
    state = build(state, CONTENT, 'hydro-farm', 1);
    state = cloneState(state);
    state.station.resources.ice = 1;
    const result = advanceDay(state, CONTENT);
    expect(result.events).toEqual([
      {
        type: 'production',
        day: 1,
        consumed: { ice: 1 },
        gained: { food: 6 },
        overflow: {},
      },
    ]);
    expect(result.state.station.resources.ice).toBe(0);
  });

  it('reduces each positive output by one while morale is below 25', () => {
    let state = build(fresh(), CONTENT, 'hydro-farm', 0);
    state = build(state, CONTENT, 'ore-smelter', 1);
    state = cloneState(state);
    state.station.morale = 24;
    const result = advanceDay(state, CONTENT);
    expect(result.events).toEqual([
      {
        type: 'production',
        day: 1,
        consumed: { ore: 2, ice: 1 },
        gained: { food: 5 },
        overflow: {},
      },
    ]);
    expect(result.state.station.resources.food).toBe(29);
    expect(result.state.station.resources.parts).toBe(4);
    expect(result.state.station.morale).toBe(25);
  });

  it('clamps arriving cargo to caps and emits the overflow', () => {
    let state = dispatch(fresh(), CONTENT, 'sparrow', 'ice-belt', 'ice-run', [MARA, IDRIS]);
    state = tickDays(state, 4);
    state = cloneState(state);
    state.station.resources.ice = 55;
    const result = advanceDay(state, CONTENT);
    const arrival = result.events.find((event) => event.type === 'ship.arrived');
    expect(arrival).toEqual({
      type: 'ship.arrived',
      day: 5,
      shipId: 'sparrow',
      siteId: 'ice-belt',
      missionId: 'ice-run',
      cargo: { ice: 5 },
      overflow: { ice: 5 },
      moraleDelta: 1,
    });
    expect(result.state.station.resources.ice).toBe(60);
  });

  it('updates ship phases for both ships independently', () => {
    let state = dispatch(fresh(), CONTENT, 'sparrow', 'ice-belt', 'ice-run', [MARA, IDRIS]);
    state = dispatch(state, CONTENT, 'bulwark', 'ice-belt', 'ice-run', [TOMAS, SUNHEE]);
    state = advanceDay(state, CONTENT).state;
    expect(state.ships.sparrow).toMatchObject({ daysRemaining: 4, phase: 'outbound' });
    expect(state.ships.bulwark).toMatchObject({ daysRemaining: 6, phase: 'outbound' });
    state = tickDays(state, 3);
    expect(state.ships.sparrow).toMatchObject({ daysRemaining: 1, phase: 'returning' });
    expect(state.ships.bulwark).toMatchObject({ daysRemaining: 3, phase: 'returning' });
  });

  it('processes arrivals in ship table order when both dock on the same tick', () => {
    let state = dispatch(fresh(), CONTENT, 'bulwark', 'ice-belt', 'ice-run', [TOMAS, SUNHEE]);
    state = tickDays(state, 2);
    expect(state.day).toBe(3);
    state = dispatch(state, CONTENT, 'sparrow', 'ice-belt', 'ice-run', [MARA, IDRIS]);
    state = tickDays(state, 4);
    expect(state.day).toBe(7);
    expect(state.ships.sparrow).toMatchObject({ status: 'away', daysRemaining: 1 });
    expect(state.ships.bulwark).toMatchObject({ status: 'away', daysRemaining: 1 });
    const result = advanceDay(state, CONTENT);
    const arrivals = result.events.filter((event) => event.type === 'ship.arrived');
    expect(arrivals.map((event) => event.shipId)).toEqual(['sparrow', 'bulwark']);
    expect(result.state.ships).toEqual({
      sparrow: { status: 'docked' },
      bulwark: { status: 'docked' },
    });
    expect(result.state.missions['ice-run'].completions).toBe(2);
  });

  it('does not mutate the input state', () => {
    const start = build(fresh(), CONTENT, 'hydro-farm', 0);
    const before = JSON.stringify(start);
    const result = advanceDay(start, CONTENT);
    expect(JSON.stringify(start)).toBe(before);
    expect(result.state).not.toBe(start);
  });
});

describe('morale', () => {
  it('drifts up toward the fed cap with food and housing, and rec-deck toward its cap', () => {
    let state = build(fresh(), CONTENT, 'hydro-farm', 0);
    state = build(state, CONTENT, 'rec-deck', 1);
    const seen: number[] = [];
    for (let day = 0; day < 18; day += 1) {
      state = advanceDay(state, CONTENT).state;
      seen.push(state.station.morale);
    }
    expect(seen.slice(0, 4)).toEqual([62, 64, 66, 67]);
    expect(seen[16]).toBe(80);
    expect(seen[17]).toBe(80);
    expect(state.station.morale).toBe(80);
    expect(state.status).toBe('playing');
  });

  it('loses 5 morale when food is short, even if housing is short and a rec deck exists', () => {
    let state = build(fresh(), CONTENT, 'rec-deck', 0);
    state = cloneState(state);
    state.station.grid.cells[7] = null;
    state.station.grid.cells[8] = null;
    state.station.resources.food = 0;
    const result = advanceDay(state, CONTENT);
    expect(result.events.find((event) => event.type === 'food.shortfall')).toEqual({
      type: 'food.shortfall',
      day: 1,
      deficit: 6,
    });
    // 60 - 5 starvation + 1 rec-deck; overcrowding is not also applied.
    expect(result.state.station.morale).toBe(56);
    expect(result.state.station.resources.food).toBe(0);
  });

  it('loses 3 morale for overcrowding when fed, and no fed drift then', () => {
    let state = build(fresh(), CONTENT, 'hydro-farm', 0);
    state = cloneState(state);
    state.station.grid.cells[7] = null;
    state.station.grid.cells[8] = null;
    const result = advanceDay(state, CONTENT);
    expect(result.events.some((event) => event.type === 'food.shortfall')).toBe(false);
    expect(result.state.station.morale).toBe(57);

    // Housing is restored by exactly 6 (two hab-pods) -> fed drift applies.
    const ok = advanceDay(fresh(), CONTENT);
    expect(ok.state.station.morale).toBe(61);
  });

  it('clamps morale to 0..100', () => {
    let starved = cloneState(fresh());
    starved.station.morale = 2;
    starved.station.resources.food = 0;
    expect(advanceDay(starved, CONTENT).state.station.morale).toBe(0);

    let happy = build(fresh(), CONTENT, 'hydro-farm', 0);
    happy = dispatch(happy, CONTENT, 'bulwark', 'derelict', 'derelict-recovery', [TOMAS, SUNHEE, NIA]);
    happy = tickDays(happy, 13);
    happy = cloneState(happy);
    happy.station.morale = 95;
    const arrival = advanceDay(happy, CONTENT);
    expect(arrival.state.station.morale).toBe(100);
  });

  it('applies a mission morale bonus before objectives are checked', () => {
    let state = build(fresh(), CONTENT, 'hydro-farm', 0);
    state = dispatch(state, CONTENT, 'bulwark', 'derelict', 'derelict-recovery', [TOMAS, SUNHEE, NIA]);
    state = tickDays(state, 13);
    expect(state.day).toBe(14);
    state = cloneState(state);
    state.station.morale = 60;
    const result = advanceDay(state, CONTENT);
    expect(result.events.map((event) => event.type)).toEqual([
      'production',
      'ship.arrived',
      'objective.completed',
    ]);
    expect(result.state.objectives['obj-recovery'].completedDay).toBe(14);
    expect(result.state.station.morale).toBe(70);

    // With a rec deck, the same arrival is still below 70 until the morale step.
    let rec = build(fresh(), CONTENT, 'hydro-farm', 0);
    rec = build(rec, CONTENT, 'rec-deck', 1);
    rec = dispatch(rec, CONTENT, 'bulwark', 'derelict', 'derelict-recovery', [TOMAS, SUNHEE, NIA]);
    rec = tickDays(rec, 13);
    rec = cloneState(rec);
    rec.station.morale = 59;
    const recResult = advanceDay(rec, CONTENT);
    expect(recResult.state.station.morale).toBe(70);
    expect(recResult.state.objectives['obj-recovery'].completedDay).toBe(14);
  });
});

describe('objectives and victory', () => {
  it('latches objectives in content order and only evaluates unlatched ones', () => {
    const script = runVictoryScript(CONTENT);
    expect(script.state.status).toBe('victory');
    expect(script.state.day).toBe(31);
    expect(script.state.objectives).toEqual({
      'obj-stockpile': { completedDay: 22 },
      'obj-foundry': { completedDay: 30 },
      'obj-trade-lane': { completedDay: 29 },
      'obj-recovery': { completedDay: 14 },
    });
    const completionOrder = script.days.flatMap((entry) =>
      entry.events
        .filter((event) => event.type === 'objective.completed')
        .map((event) => `${entry.day}:${event.objectiveId}`),
    );
    expect(completionOrder).toEqual([
      '14:obj-recovery',
      '22:obj-stockpile',
      '29:obj-trade-lane',
      '30:obj-foundry',
    ]);
  });

  it('announces victory exactly once', () => {
    const script = runVictoryScript(CONTENT);
    const victories = script.days.flatMap((entry) =>
      entry.events.filter((event) => event.type === 'victory'),
    );
    expect(victories).toEqual([{ type: 'victory', day: 30 }]);
    const day30 = script.days.find((entry) => entry.day === 30);
    expect(day30?.events.map((event) => event.type)).toEqual([
      'production',
      'objective.completed',
      'victory',
    ]);

    const after = advanceDay(script.state, CONTENT);
    expect(after.state).toBe(script.state);
    expect(after.events).toEqual([]);
    const rejected = applyAction(script.state, CONTENT, {
      type: 'dispatch',
      shipId: 'sparrow',
      siteId: 'ice-belt',
      missionId: 'ice-run',
      crewIds: [MARA, IDRIS],
    });
    expect(rejected.state).toBe(script.state);
    expect(rejected.events).toEqual([]);
    expect(rejected.rejection?.code).toBe('game-over');
    expect(rejected.rejection?.message).toBe('The run is complete.');
  });

  it('reaches victory in 30 days with the starter content', () => {
    const script = runVictoryScript(CONTENT);
    expect(script.state.status).toBe('victory');
    expect(script.state.day - 1).toBeLessThanOrEqual(40);
    expect(script.state.day).toBe(31);
    expect(script.state.ships).toEqual({
      sparrow: { status: 'docked' },
      bulwark: { status: 'docked' },
    });
    expect(Object.values(script.state.crew).every((crew) => crew.status === 'station')).toBe(true);
    expect(script.state.station.resources).toEqual({
      ore: 32,
      ice: 22,
      parts: 12,
      food: 36,
      fuel: 8,
      scrip: 35,
    });
    expect(script.state.station.morale).toBe(79);
    expect(script.state.missions).toMatchObject({
      'ice-run': { completions: 3, completedDay: 15 },
      'ore-haul': { completions: 2, completedDay: 22 },
      'trade-buy': { completions: 1, completedDay: 29 },
      'derelict-recovery': { completions: 1, completedDay: 14 },
    });
    expect(script.state.station.grid.cells[0]).toEqual({ moduleId: 'hydro-farm', cell: 0, builtDay: 1 });
    expect(script.state.station.grid.cells[1]).toEqual({ moduleId: 'ore-smelter', cell: 1, builtDay: 30 });
    expect(script.state.station.grid.cells[2]).toEqual({ moduleId: 'fuel-still', cell: 2, builtDay: 30 });
  });

  it('is deterministic for the same initial state and command sequence', () => {
    const first = runVictoryScript(CONTENT);
    const second = runVictoryScript(CONTENT);
    expect(JSON.stringify(second.state)).toBe(JSON.stringify(first.state));
    expect(JSON.stringify(second.days)).toBe(JSON.stringify(first.days));
  });
});
