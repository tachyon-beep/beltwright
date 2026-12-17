import { describe, expect, it } from 'vitest';
import fixture from './save/fixtures/save-v1.json';
import {
  CONTENT,
  MIGRATIONS,
  SAVE_VERSION,
  advanceDay,
  applyAction,
  createInitialState,
  loadGame,
  runMigrations,
  saveGame,
  type CrewId,
  type GameAction,
  type GameEvent,
  type GameState,
  type LoadErrorCode,
  type MigrationTable,
  type SaveFileV1,
  type UiSnapshot,
} from './index';

const MARA: CrewId = 'mara-okafor';
const IDRIS: CrewId = 'idris-vale';
const SUNHEE: CrewId = 'sunhee-park';
const TOMAS: CrewId = 'tomas-brandt';
const NIA: CrewId = 'nia-adeyemi';
const OVID: CrewId = 'ovid-sokolov';

function baseUi(overrides: Partial<UiSnapshot> = {}): UiSnapshot {
  return {
    speed: 1,
    dayFraction: 0,
    view: 'station',
    selectedShipId: null,
    selectedSiteId: null,
    onboarding: { step: 0, skipped: false },
    ...overrides,
  };
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>;
}

function baseSave(state: GameState = createInitialState(CONTENT), ui: UiSnapshot = baseUi()): SaveFileV1 {
  return saveGame(state, ui);
}

function mutateSave(mutate: (save: SaveFileV1) => void): unknown {
  const save = cloneJson(baseSave());
  mutate(save);
  return save;
}

function setCell(save: SaveFileV1, index: number, value: unknown): void {
  (save.state.station.grid.cells as unknown[])[index] = value;
}

function expectLoadError(raw: unknown, code: LoadErrorCode): void {
  const result = loadGame(raw, CONTENT);
  if (result.ok) throw new Error(`Expected load to fail with ${code}`);
  expect(result.error.code).toBe(code);
}

function dispatchedSparrow(): GameState {
  const result = applyAction(createInitialState(CONTENT), CONTENT, {
    type: 'dispatch',
    shipId: 'sparrow',
    siteId: 'ice-belt',
    missionId: 'ice-run',
    crewIds: [MARA, IDRIS],
  });
  expect(result.rejection).toBeUndefined();
  return result.state;
}

function dispatchedBulwarkCore(): GameState {
  const result = applyAction(createInitialState(CONTENT), CONTENT, {
    type: 'dispatch',
    shipId: 'bulwark',
    siteId: 'ice-belt',
    missionId: 'ice-core',
    crewIds: [TOMAS, SUNHEE, OVID],
  });
  expect(result.rejection).toBeUndefined();
  return result.state;
}

function applyPlanDay(state: GameState, day: number): { state: GameState; events: GameEvent[] } {
  let current = state;
  const act = (action: GameAction): void => {
    const result = applyAction(current, CONTENT, action);
    expect(result.rejection).toBeUndefined();
    current = result.state;
  };
  if (day === 1) {
    act({ type: 'build', moduleId: 'hydro-farm', cell: 0 });
    act({
      type: 'dispatch',
      shipId: 'bulwark',
      siteId: 'derelict',
      missionId: 'derelict-recovery',
      crewIds: [TOMAS, SUNHEE, NIA],
    });
    act({
      type: 'dispatch',
      shipId: 'sparrow',
      siteId: 'ice-belt',
      missionId: 'ice-run',
      crewIds: [MARA, IDRIS],
    });
  } else if (day === 6 || day === 11) {
    act({
      type: 'dispatch',
      shipId: 'sparrow',
      siteId: 'ice-belt',
      missionId: 'ice-run',
      crewIds: [MARA, IDRIS],
    });
  } else if (day === 16) {
    act({
      type: 'dispatch',
      shipId: 'sparrow',
      siteId: 'ore-shoal',
      missionId: 'ore-haul',
      crewIds: [MARA, IDRIS],
    });
    act({
      type: 'dispatch',
      shipId: 'bulwark',
      siteId: 'ore-shoal',
      missionId: 'ore-haul',
      crewIds: [TOMAS, SUNHEE],
    });
  } else if (day === 23) {
    act({
      type: 'dispatch',
      shipId: 'sparrow',
      siteId: 'trade-station',
      missionId: 'trade-buy',
      crewIds: [MARA, TOMAS],
    });
  } else if (day === 30) {
    act({ type: 'build', moduleId: 'ore-smelter', cell: 1 });
    act({ type: 'build', moduleId: 'fuel-still', cell: 2 });
  }
  return advanceDay(current, CONTENT);
}

describe('save envelope', () => {
  it('builds a clean, serializable v1 envelope and clones its inputs', () => {
    const state = createInitialState(CONTENT);
    const ui = baseUi({ speed: 2, dayFraction: 0.25 });
    const save = saveGame(state, ui);
    expect(Object.keys(save)).toEqual(['kind', 'saveVersion', 'state', 'ui']);
    expect(save.kind).toBe('beltwright-save');
    expect(save.saveVersion).toBe(SAVE_VERSION);
    expect(Object.keys(save.state)).toEqual([
      'day',
      'status',
      'station',
      'ships',
      'crew',
      'missions',
      'objectives',
    ]);
    expect(JSON.parse(JSON.stringify(save))).toEqual(save);
    expect(Object.keys(MIGRATIONS)).toEqual([]);
    expect(SAVE_VERSION).toBe(1);

    state.station.resources.ore = 0;
    state.ships.bulwark = {
      status: 'away',
      siteId: 'ice-belt',
      missionId: 'ice-run',
      phase: 'outbound',
      daysRemaining: 7,
      legDays: 3,
      workDays: 1,
    };
    ui.onboarding.step = 4;
    expect(save.state.station.resources.ore).toBe(10);
    expect(save.ui.onboarding.step).toBe(0);
    expect(save.state.ships.bulwark).toEqual({ status: 'docked' });
  });

  it('round-trips a save through JSON and loads the v1 fixture', () => {
    const save = baseSave(dispatchedSparrow(), baseUi({ selectedShipId: 'sparrow' }));
    const result = loadGame(JSON.parse(JSON.stringify(save)), CONTENT);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.save).toEqual(save);

    const fixtureResult = loadGame(fixture, CONTENT);
    expect(fixtureResult.ok).toBe(true);
    if (fixtureResult.ok) {
      expect(fixtureResult.save.state.day).toBe(3);
      expect(fixtureResult.save.state.ships.sparrow).toMatchObject({
        status: 'away',
        missionId: 'ice-run',
        daysRemaining: 3,
        phase: 'working',
      });
      expect(fixtureResult.save.state.station.grid.cells[0]).toEqual({
        moduleId: 'hydro-farm',
        cell: 0,
        builtDay: 1,
      });
      expect(fixtureResult.save.state.crew[MARA]).toEqual({ status: 'aboard', shipId: 'sparrow' });
      expect(fixtureResult.save.ui).toEqual({
        speed: 2,
        dayFraction: 0.5,
        view: 'sector',
        selectedShipId: 'sparrow',
        selectedSiteId: 'ice-belt',
        onboarding: { step: 1, skipped: false },
      });
    }
  });

  it('accepts UI edge values and invalid-free state after gameplay', () => {
    const play = applyAction(createInitialState(CONTENT), CONTENT, {
      type: 'build',
      moduleId: 'hydro-farm',
      cell: 0,
    });
    expect(play.rejection).toBeUndefined();
    const result = loadGame(
      baseSave(play.state, baseUi({
        speed: 4,
        dayFraction: 0.999,
        view: 'sector',
        selectedShipId: 'bulwark',
        selectedSiteId: 'derelict',
        onboarding: { step: 4, skipped: true },
      })),
      CONTENT,
    );
    expect(result.ok).toBe(true);
  });
});

describe('save -> load -> continue', () => {
  it('matches an uninterrupted run after loading at the day-15 boundary', () => {
    let uninterrupted = createInitialState(CONTENT);
    const expectedDays: Record<number, GameEvent[]> = {};
    for (let day = 1; day <= 30; day += 1) {
      const result = applyPlanDay(uninterrupted, day);
      uninterrupted = result.state;
      expectedDays[day] = result.events;
    }
    expect(uninterrupted.status).toBe('victory');
    expect(uninterrupted.day).toBe(31);

    let resumed = createInitialState(CONTENT);
    const resumedDays: Record<number, GameEvent[]> = {};
    let loaded = false;
    for (let day = 1; day <= 30; day += 1) {
      const result = applyPlanDay(resumed, day);
      resumed = result.state;
      if (day >= 15) resumedDays[day] = result.events;
      if (day === 14) {
        const envelope = saveGame(resumed, baseUi({ dayFraction: 0.5 }));
        const loadedResult = loadGame(JSON.parse(JSON.stringify(envelope)), CONTENT);
        if (!loadedResult.ok) throw new Error(`expected load to succeed: ${loadedResult.error.message}`);
        resumed = loadedResult.save.state;
        loaded = true;
        expect(resumed.day).toBe(15);
        expect(resumed.status).toBe('playing');
      }
    }
    expect(loaded).toBe(true);
    expect(JSON.stringify(resumed)).toBe(JSON.stringify(uninterrupted));
    for (let day = 15; day <= 30; day += 1) {
      expect(resumedDays[day]).toEqual(expectedDays[day]);
    }
  });

  it('loads a completed victory state', () => {
    let state = createInitialState(CONTENT);
    for (let day = 1; day <= 30; day += 1) {
      state = applyPlanDay(state, day).state;
    }
    expect(state.status).toBe('victory');
    const loaded = loadGame(
      JSON.parse(JSON.stringify(saveGame(state, baseUi({ speed: 4, view: 'sector' })))),
      CONTENT,
    );
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.save.state.status).toBe('victory');
      expect(loaded.save.state.day).toBe(31);
      expect(loaded.save.state.objectives['obj-foundry'].completedDay).toBe(30);
    }
  });
});

describe('migrations', () => {
  it('returns the input unchanged when no migration applies', () => {
    const v0 = { ...cloneJson(baseSave()), saveVersion: 0 };
    expect(runMigrations(v0)).toEqual(v0);
    expect(runMigrations(v0, {})).toEqual(v0);
    expect(runMigrations(null, {})).toBeNull();
    expect(runMigrations('save', {})).toBe('save');
    const future = { ...v0, saveVersion: 5 };
    expect(runMigrations(future, { 0: () => ({}) })).toBe(future);
    const noVersion = { kind: 'beltwright-save' };
    expect(runMigrations(noVersion, { 0: () => ({}) })).toBe(noVersion);
    const badResult = runMigrations(v0, {
      0: () => null as unknown as Record<string, unknown>,
    });
    expect(badResult).toEqual(v0);
  });

  it('migrates a synthetic v0 save through the test seam and stamps the version', () => {
    const base = cloneJson(baseSave());
    const oldUi = asRecord(base.ui);
    delete oldUi.onboarding;
    const v0 = { kind: 'beltwright-save', saveVersion: 0, state: base.state, ui: oldUi };
    const table: MigrationTable = {
      0: (raw) => {
        const ui = asRecord(raw.ui);
        return {
          ...raw,
          ui: { ...ui, onboarding: { step: 0, skipped: false } },
        };
      },
    };
    const migrated = runMigrations(v0, table);
    expect(asRecord(migrated).saveVersion).toBe(1);
    expect(asRecord(migrated).kind).toBe('beltwright-save');
    const loaded = loadGame(migrated, CONTENT);
    expect(loaded.ok).toBe(true);
    if (loaded.ok) expect(loaded.save.saveVersion).toBe(1);

    // Default table is empty at v1, so loadGame refuses the old version.
    expectLoadError(v0, 'save.unsupported-version');
  });
});

describe('malformed envelopes and versions', () => {
  it('refuses non-objects, wrong kinds, and missing or non-integer versions', () => {
    expectLoadError(null, 'save.malformed');
    expectLoadError('save', 'save.malformed');
    expectLoadError([], 'save.malformed');
    expectLoadError({}, 'save.malformed');
    expectLoadError({ kind: 'other', saveVersion: 1 }, 'save.malformed');
    expectLoadError({ kind: 'beltwright-save' }, 'save.malformed');
    expectLoadError({ kind: 'beltwright-save', saveVersion: 1.5 }, 'save.malformed');
    expectLoadError({ kind: 'beltwright-save', saveVersion: '1' }, 'save.malformed');
    expectLoadError({ kind: 'beltwright-save', saveVersion: 1 }, 'save.invalid');
  });

  it('refuses future versions and unmigratable old versions', () => {
    const base = cloneJson(baseSave());
    expectLoadError({ ...base, saveVersion: 2 }, 'save.unsupported-version');
    expectLoadError({ ...base, saveVersion: 99 }, 'save.unsupported-version');
    expectLoadError({ ...base, saveVersion: 0 }, 'save.unsupported-version');
    expectLoadError({ ...base, saveVersion: -3 }, 'save.unsupported-version');
  });
});

describe('state validation', () => {
  it('rejects bad day, status, morale, and resource values', () => {
    expectLoadError(mutateSave((save) => { save.state.day = 0; }), 'save.invalid');
    expectLoadError(mutateSave((save) => { save.state.day = 1.5; }), 'save.invalid');
    expectLoadError(
      mutateSave((save) => {
        (save.state as { status: string }).status = 'paused';
      }),
      'save.invalid',
    );
    expectLoadError(mutateSave((save) => { save.state.station.morale = 101; }), 'save.invalid');
    expectLoadError(mutateSave((save) => { save.state.station.morale = -1; }), 'save.invalid');
    expectLoadError(mutateSave((save) => { save.state.station.morale = 10.5; }), 'save.invalid');
    expectLoadError(mutateSave((save) => { save.state.station.resources.ore = -1; }), 'save.invalid');
    expectLoadError(mutateSave((save) => { save.state.station.resources.ore = 1.5; }), 'save.invalid');
    expectLoadError(
      mutateSave((save) => { save.state.station.resources.ore = Number.NaN; }),
      'save.invalid',
    );
    expectLoadError(mutateSave((save) => { save.state.station.resources.ore = 61; }), 'save.invalid');
    expectLoadError(
      mutateSave((save) => {
        asRecord(save.state.station.resources).gold = 5;
      }),
      'save.invalid',
    );
    expectLoadError(
      mutateSave((save) => {
        delete asRecord(save.state.station.resources).scrip;
      }),
      'save.invalid',
    );
  });

  it('validates the grid shape, cells, modules, and build days', () => {
    expectLoadError(
      mutateSave((save) => {
        (save.state.station.grid as { width: number }).width = 5;
      }),
      'save.invalid',
    );
    expectLoadError(
      mutateSave((save) => {
        (save.state.station.grid as { height: number }).height = 3;
      }),
      'save.invalid',
    );
    expectLoadError(
      mutateSave((save) => {
        setCell(save, 0, null);
        save.state.station.grid.cells.pop();
      }),
      'save.invalid',
    );
    expectLoadError(mutateSave((save) => setCell(save, 0, 'module')), 'save.invalid');
    expectLoadError(
      mutateSave((save) => setCell(save, 0, { moduleId: 'hydro-farm', cell: 1, builtDay: 1 })),
      'save.invalid',
    );
    expectLoadError(
      mutateSave((save) => setCell(save, 0, { moduleId: 'hydro-farm', cell: 0, builtDay: 0 })),
      'save.invalid',
    );
    expectLoadError(
      mutateSave((save) => setCell(save, 0, { moduleId: 'hydro-farm', cell: 0, builtDay: 2 })),
      'save.invalid',
    );
    expectLoadError(
      mutateSave((save) => setCell(save, 0, { moduleId: 'reactor', cell: 0, builtDay: 1 })),
      'save.incompatible-content',
    );
    expectLoadError(
      mutateSave((save) => {
        delete asRecord(save.state.station.grid).cells;
      }),
      'save.invalid',
    );
  });

  it('checks content id compatibility for every record', () => {
    expectLoadError(
      mutateSave((save) => {
        asRecord(save.state.ships).frigate = { status: 'docked' };
      }),
      'save.incompatible-content',
    );
    expectLoadError(
      mutateSave((save) => {
        delete asRecord(save.state.ships).bulwark;
      }),
      'save.incompatible-content',
    );
    expectLoadError(
      mutateSave((save) => {
        asRecord(save.state.crew).stranger = { status: 'station' };
      }),
      'save.incompatible-content',
    );
    expectLoadError(
      mutateSave((save) => {
        delete asRecord(save.state.crew)[OVID];
      }),
      'save.incompatible-content',
    );
    expectLoadError(
      mutateSave((save) => {
        asRecord(save.state.missions)['moon-run'] = { completions: 0, completedDay: null };
      }),
      'save.incompatible-content',
    );
    expectLoadError(
      mutateSave((save) => {
        delete asRecord(save.state.missions)['ice-core'];
      }),
      'save.incompatible-content',
    );
    expectLoadError(
      mutateSave((save) => {
        asRecord(save.state.objectives)['obj-unknown'] = { completedDay: null };
      }),
      'save.incompatible-content',
    );
    expectLoadError(
      mutateSave((save) => {
        delete asRecord(save.state.objectives)['obj-foundry'];
      }),
      'save.incompatible-content',
    );
  });

  it('validates away ships against content, remaining days, and phase', () => {
    const away = dispatchedSparrow();
    expectLoadError(
      mutateSaveFrom(away, (save) => {
        (save.state.ships.sparrow as { status: string }).status = 'lost';
      }),
      'save.invalid',
    );
    expectLoadError(
      mutateSaveFrom(away, (save) => {
        delete (save.state.ships.sparrow as { missionId?: string }).missionId;
      }),
      'save.incompatible-content',
    );
    expectLoadError(
      mutateSaveFrom(away, (save) => {
        (save.state.ships.sparrow as { siteId: string }).siteId = 'ore-shoal';
      }),
      'save.invalid',
    );
    expectLoadError(
      mutateSaveFrom(away, (save) => {
        (save.state.ships.sparrow as { siteId: string }).siteId = 'moon-base';
      }),
      'save.incompatible-content',
    );
    expectLoadError(
      mutateSaveFrom(away, (save) => {
        (save.state.ships.sparrow as { missionId: string }).missionId = 'moon-run';
      }),
      'save.incompatible-content',
    );
    expectLoadError(
      mutateSaveFrom(away, (save) => {
        (save.state.ships.sparrow as { phase: string }).phase = 'working';
      }),
      'save.invalid',
    );
    expectLoadError(
      mutateSaveFrom(away, (save) => {
        (save.state.ships.sparrow as { daysRemaining: number }).daysRemaining = 0;
      }),
      'save.invalid',
    );
    expectLoadError(
      mutateSaveFrom(away, (save) => {
        (save.state.ships.sparrow as { daysRemaining: number }).daysRemaining = 6;
      }),
      'save.invalid',
    );
    expectLoadError(
      mutateSaveFrom(away, (save) => {
        (save.state.ships.sparrow as { legDays: number }).legDays = 3;
      }),
      'save.invalid',
    );
    expectLoadError(
      mutateSaveFrom(away, (save) => {
        (save.state.ships.sparrow as { workDays: number }).workDays = 2;
      }),
      'save.invalid',
    );
    expectLoadError(
      mutateSaveFrom(away, (save) => {
        (save.state.ships.sparrow as { legDays: unknown }).legDays = '2';
      }),
      'save.invalid',
    );
  });

  it('validates crew cross-references and berth counts', () => {
    const away = dispatchedSparrow();
    expectLoadError(
      mutateSaveFrom(away, (save) => {
        save.state.crew[MARA] = { status: 'aboard', shipId: 'bulwark' };
      }),
      'save.invalid',
    );
    expectLoadError(
      mutateSaveFrom(away, (save) => {
        (save.state.ships.sparrow as { status: string }).status = 'docked';
      }),
      'save.invalid',
    );
    expectLoadError(
      mutateSaveFrom(away, (save) => {
        (save.state.crew[MARA] as { shipId: string }).shipId = 'frigate';
      }),
      'save.incompatible-content',
    );
    expectLoadError(
      mutateSave((save) => {
        (save.state.crew[MARA] as { status: string }).status = 'aboard';
        (save.state.crew[MARA] as { shipId: string }).shipId = 'bulwark';
      }),
      'save.invalid',
    );
    const bulwarkIceRun = applyAction(createInitialState(CONTENT), CONTENT, {
      type: 'dispatch',
      shipId: 'bulwark',
      siteId: 'ice-belt',
      missionId: 'ice-run',
      crewIds: [TOMAS, SUNHEE],
    });
    expect(bulwarkIceRun.rejection).toBeUndefined();
    expectLoadError(
      mutateSaveFrom(bulwarkIceRun.state, (save) => {
        save.state.crew[NIA] = { status: 'aboard', shipId: 'bulwark' };
        save.state.crew[OVID] = { status: 'aboard', shipId: 'bulwark' };
      }),
      'save.invalid',
    );
  });

  it('validates mission completion data and one-time locks', () => {
    expectLoadError(
      mutateSave((save) => { save.state.missions['ice-run'].completions = -1; }),
      'save.invalid',
    );
    expectLoadError(
      mutateSave((save) => { save.state.missions['ice-run'].completions = 1.5; }),
      'save.invalid',
    );
    expectLoadError(
      mutateSave((save) => { save.state.missions['ice-run'].completions = 1; }),
      'save.invalid',
    );
    expectLoadError(
      mutateSave((save) => { save.state.missions['ice-run'].completedDay = 1; }),
      'save.invalid',
    );
    expectLoadError(
      mutateSave((save) => {
        save.state.missions['ice-run'] = { completions: 1, completedDay: 0 };
      }),
      'save.invalid',
    );
    expectLoadError(
      mutateSave((save) => {
        save.state.missions['ice-run'] = { completions: 1, completedDay: 2 };
      }),
      'save.invalid',
    );
    expectLoadError(
      mutateSave((save) => {
        save.state.missions['ice-core'] = { completions: 2, completedDay: 1 };
      }),
      'save.invalid',
    );
    const core = dispatchedBulwarkCore();
    expectLoadError(
      mutateSaveFrom(core, (save) => {
        save.state.missions['ice-core'] = { completions: 1, completedDay: 1 };
      }),
      'save.invalid',
    );
    expectLoadError(
      mutateSaveFrom(core, (save) => {
        save.state.ships.sparrow = {
          status: 'away',
          siteId: 'ice-belt',
          missionId: 'ice-core',
          phase: 'outbound',
          daysRemaining: 6,
          legDays: 2,
          workDays: 2,
        };
      }),
      'save.invalid',
    );
  });

  it('validates objective completion and victory consistency', () => {
    expectLoadError(
      mutateSave((save) => { save.state.objectives['obj-stockpile'].completedDay = 0; }),
      'save.invalid',
    );
    expectLoadError(
      mutateSave((save) => { save.state.objectives['obj-stockpile'].completedDay = 2; }),
      'save.invalid',
    );
    expectLoadError(
      mutateSave((save) => {
        (save.state as { status: string }).status = 'victory';
      }),
      'save.invalid',
    );
    expectLoadError(
      mutateSave((save) => {
        save.state.objectives['obj-stockpile'].completedDay = 1;
        save.state.objectives['obj-foundry'].completedDay = 1;
        save.state.objectives['obj-trade-lane'].completedDay = 1;
        save.state.objectives['obj-recovery'].completedDay = 1;
      }),
      'save.invalid',
    );
  });
});

describe('UI validation', () => {
  it('validates speed, dayFraction, view, selections, and onboarding', () => {
    expectLoadError(mutateSave((save) => { (save.ui as { speed: number }).speed = 3; }), 'save.invalid');
    expectLoadError(mutateSave((save) => { (save.ui as { speed: number }).speed = 0; }), 'save.invalid');
    expectLoadError(mutateSave((save) => { save.ui.dayFraction = 1; }), 'save.invalid');
    expectLoadError(mutateSave((save) => { save.ui.dayFraction = -0.1; }), 'save.invalid');
    expectLoadError(mutateSave((save) => { save.ui.dayFraction = Number.NaN; }), 'save.invalid');
    expectLoadError(
      mutateSave((save) => { (save.ui as { dayFraction: unknown }).dayFraction = '0.5'; }),
      'save.invalid',
    );
    expectLoadError(mutateSave((save) => { (save.ui as { view: string }).view = 'map'; }), 'save.invalid');
    expectLoadError(
      mutateSave((save) => { (save.ui as { selectedShipId: string }).selectedShipId = 'frigate'; }),
      'save.incompatible-content',
    );
    expectLoadError(
      mutateSave((save) => { (save.ui as { selectedSiteId: string }).selectedSiteId = 'moon-base'; }),
      'save.incompatible-content',
    );
    expectLoadError(
      mutateSave((save) => { (save.ui as { selectedShipId: unknown }).selectedShipId = 5; }),
      'save.invalid',
    );
    expectLoadError(mutateSave((save) => { delete asRecord(save.ui).onboarding; }), 'save.invalid');
    expectLoadError(
      mutateSave((save) => { save.ui.onboarding.step = 5; }),
      'save.invalid',
    );
    expectLoadError(
      mutateSave((save) => { save.ui.onboarding.step = -1; }),
      'save.invalid',
    );
    expectLoadError(
      mutateSave((save) => { save.ui.onboarding.step = 1.5; }),
      'save.invalid',
    );
    expectLoadError(
      mutateSave((save) => { (save.ui.onboarding as { skipped: unknown }).skipped = 'no'; }),
      'save.invalid',
    );
  });

  it('does not mutate the raw save while rejecting it', () => {
    const raw = mutateSave((save) => { save.ui.dayFraction = 2; });
    const before = JSON.stringify(raw);
    expectLoadError(raw, 'save.invalid');
    expect(JSON.stringify(raw)).toBe(before);
  });
});

function mutateSaveFrom(state: GameState, mutate: (save: SaveFileV1) => void): unknown {
  const save = cloneJson(saveGame(state, baseUi()));
  mutate(save);
  return save;
}
