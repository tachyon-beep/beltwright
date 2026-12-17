import { describe, expect, it } from 'vitest';
import {
  CONTENT,
  SAVE_VERSION,
  checkDispatch,
  createInitialState,
  saveGame,
  type DispatchCommand,
  type GameState,
  type SaveFileV1,
} from '../sim';
import type { GameRenderer, RenderSnapshot } from '../render/types';
import {
  DAY_MS,
  LOG_LIMIT,
  createAppController,
  createInitialUi,
  type AppController,
} from './controller';
import type { FrameClock } from './clock';
import { SAVE_STORAGE_KEY, type SaveStorage } from './storage';

class FakeClock implements FrameClock {
  private time = 0;
  private pending: { handle: number; callback: (timestamp: number) => void } | null = null;
  private nextHandle = 1;

  now(): number {
    return this.time;
  }

  requestFrame(callback: (timestamp: number) => void): number {
    const handle = this.nextHandle;
    this.nextHandle += 1;
    this.pending = { handle, callback };
    return handle;
  }

  cancelFrame(handle: number): void {
    if (this.pending !== null && this.pending.handle === handle) this.pending = null;
  }

  get hasPendingFrame(): boolean {
    return this.pending !== null;
  }

  frame(ms: number): void {
    this.time += ms;
    const pending = this.pending;
    this.pending = null;
    if (pending !== null) pending.callback(this.time);
  }

  frames(count: number, ms: number): void {
    for (let index = 0; index < count; index += 1) this.frame(ms);
  }
}

class FakeRenderer implements GameRenderer {
  readonly snapshots: RenderSnapshot[] = [];
  resizes = 0;
  disposed = false;

  sync(snapshot: RenderSnapshot): void {
    this.snapshots.push(snapshot);
  }

  resize(): void {
    this.resizes += 1;
  }

  dispose(): void {
    this.disposed = true;
  }

  get last(): RenderSnapshot {
    const snapshot = this.snapshots[this.snapshots.length - 1];
    if (snapshot === undefined) throw new Error('Renderer never received a snapshot.');
    return snapshot;
  }
}

class FakeStorage implements SaveStorage {
  readonly values = new Map<string, string>();
  failGet: Error | null = null;
  failSet: Error | null = null;

  getItem(key: string): string | null {
    if (this.failGet !== null) throw this.failGet;
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failSet !== null) throw this.failSet;
    this.values.set(key, value);
  }
}

interface Harness {
  controller: AppController;
  clock: FakeClock;
  renderer: FakeRenderer;
  storage: FakeStorage;
}

function setup(storage: FakeStorage = new FakeStorage()): Harness {
  const clock = new FakeClock();
  const renderer = new FakeRenderer();
  const controller = createAppController({ content: CONTENT, renderer, clock, storage });
  return { controller, clock, renderer, storage };
}

function readSave(storage: FakeStorage): SaveFileV1 {
  const raw = storage.values.get(SAVE_STORAGE_KEY);
  if (raw === undefined) throw new Error('Expected a save in the fake storage.');
  return JSON.parse(raw) as SaveFileV1;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** A valid playing save whose last missing objective completes on the next tick. */
function nearVictorySave(): SaveFileV1 {
  const state = createInitialState(CONTENT);
  state.station.resources.ore = 30;
  state.station.resources.ice = 30;
  state.objectives['obj-foundry'].completedDay = 1;
  state.objectives['obj-trade-lane'].completedDay = 1;
  state.objectives['obj-recovery'].completedDay = 1;
  const ui = createInitialUi();
  ui.onboarding = { step: 4, skipped: false };
  return saveGame(state, ui);
}

function saveObject(): Record<string, unknown> {
  return clone(saveGame(createInitialState(CONTENT), createInitialUi())) as unknown as Record<
    string,
    unknown
  >;
}

describe('app controller clock and pause', () => {
  it('starts paused with the onboarding coach open', () => {
    const { controller, renderer } = setup();
    const snapshot = controller.getSnapshot();
    expect(snapshot.paused).toBe(true);
    expect(snapshot.onboardingOpen).toBe(true);
    expect(snapshot.ui).toEqual(createInitialUi());
    expect(snapshot.ghostModuleId).toBeNull();
    expect(snapshot.selectedCell).toBeNull();
    expect(renderer.snapshots.length).toBeGreaterThan(0);
    expect(renderer.last.view).toBe('station');
  });

  it('advancing onboarding never resumes a paused game', () => {
    const { controller } = setup();
    for (let step = 0; step < 4; step += 1) controller.advanceOnboarding();
    const snapshot = controller.getSnapshot();
    expect(snapshot.ui.onboarding.step).toBe(4);
    expect(snapshot.onboardingOpen).toBe(false);
    expect(snapshot.paused).toBe(true);
  });

  it('freezes the accumulator while paused and resumes from the same fraction', () => {
    const { controller, clock } = setup();
    controller.togglePause();
    clock.frames(6, 250);
    expect(controller.getSnapshot().state.day).toBe(1);
    expect(controller.getSnapshot().ui.dayFraction).toBeCloseTo(1500 / DAY_MS, 10);

    controller.togglePause();
    expect(controller.getSnapshot().paused).toBe(true);
    clock.frames(40, 250);
    expect(controller.getSnapshot().state.day).toBe(1);
    expect(controller.getSnapshot().ui.dayFraction).toBeCloseTo(1500 / DAY_MS, 10);

    controller.togglePause();
    clock.frames(17, 250);
    expect(controller.getSnapshot().state.day).toBe(1);
    clock.frame(250);
    expect(controller.getSnapshot().state.day).toBe(2);
  });

  it('runs 6s per day at 1x, 3s at 2x, and 1.5s at 4x', () => {
    const one = setup();
    one.controller.togglePause();
    one.clock.frames(23, 250);
    expect(one.controller.getSnapshot().state.day).toBe(1);
    one.clock.frame(250);
    expect(one.controller.getSnapshot().state.day).toBe(2);

    const two = setup();
    two.controller.togglePause();
    two.controller.setSpeed(2);
    two.clock.frames(11, 250);
    expect(two.controller.getSnapshot().state.day).toBe(1);
    two.clock.frame(250);
    expect(two.controller.getSnapshot().state.day).toBe(2);

    const four = setup();
    four.controller.togglePause();
    four.controller.setSpeed(4);
    four.clock.frames(5, 250);
    expect(four.controller.getSnapshot().state.day).toBe(1);
    four.clock.frame(250);
    expect(four.controller.getSnapshot().state.day).toBe(2);
  });

  it('changing speed does not reset the accumulator', () => {
    const { controller, clock } = setup();
    controller.togglePause();
    clock.frames(12, 250);
    expect(controller.getSnapshot().ui.dayFraction).toBeCloseTo(3000 / DAY_MS, 10);
    controller.setSpeed(2);
    clock.frames(5, 250);
    expect(controller.getSnapshot().state.day).toBe(1);
    expect(controller.getSnapshot().ui.dayFraction).toBeCloseTo(5500 / DAY_MS, 10);
    clock.frame(250);
    expect(controller.getSnapshot().state.day).toBe(2);
  });

  it('clamps a long frame delta and ticks at most once per frame', () => {
    const { controller, clock, renderer } = setup();
    controller.togglePause();
    controller.setSpeed(4);
    clock.frames(5, 250);
    expect(controller.getSnapshot().ui.dayFraction).toBeCloseTo(5000 / DAY_MS, 10);
    expect(controller.getSnapshot().state.day).toBe(1);

    clock.frame(20000);
    expect(controller.getSnapshot().state.day).toBe(2);
    expect(controller.getSnapshot().ui.dayFraction).toBe(0);

    clock.frame(20000);
    expect(controller.getSnapshot().state.day).toBe(2);
    expect(controller.getSnapshot().ui.dayFraction).toBeCloseTo(1000 / DAY_MS, 10);
    expect(renderer.last.dayFraction).toBeCloseTo(1000 / DAY_MS, 10);
  });

  it('streams dayFraction to the renderer during frames', () => {
    const { controller, clock, renderer } = setup();
    controller.togglePause();
    clock.frames(2, 250);
    expect(renderer.last.dayFraction).toBeCloseTo(500 / DAY_MS, 10);
  });

  it('stops requesting frames after dispose', () => {
    const { controller, clock } = setup();
    controller.togglePause();
    clock.frames(4, 250);
    controller.dispose();
    expect(clock.hasPendingFrame).toBe(false);
    clock.frame(250);
    expect(controller.getSnapshot().state.day).toBe(1);
  });
});

describe('app controller manual day step', () => {
  it('advances one day while paused, resets dayFraction, and logs events', () => {
    const { controller, clock } = setup();
    controller.togglePause();
    clock.frames(5, 250);
    controller.togglePause();
    expect(controller.getSnapshot().ui.dayFraction).toBeCloseTo(1250 / DAY_MS, 10);

    const build = controller.dispatch({ type: 'build', moduleId: 'hydro-farm', cell: 0 });
    expect(build.ok).toBe(true);
    expect(controller.getSnapshot().log).toHaveLength(1);

    const result = controller.stepDay();
    expect(result.ok).toBe(true);
    expect(result.events).toHaveLength(1);
    const snapshot = controller.getSnapshot();
    expect(snapshot.state.day).toBe(2);
    expect(snapshot.ui.dayFraction).toBe(0);
    expect(snapshot.paused).toBe(true);
    expect(snapshot.log.map((entry) => entry.kind)).toEqual(['build', 'production']);
    expect(snapshot.alert).toBe('Advanced to day 2.');
  });

  it('uses a day counter message on quiet manual steps', () => {
    const { controller } = setup();
    const result = controller.stepDay();
    expect(result.ok).toBe(true);
    const snapshot = controller.getSnapshot();
    expect(snapshot.state.day).toBe(2);
    expect(snapshot.alert).toBe('Advanced to day 2.');
    expect(snapshot.log).toEqual([]);
  });
});

describe('app controller commands and selections', () => {
  it('drives the build selection flow and places a module through the sim', () => {
    const { controller, renderer } = setup();
    controller.startBuild('hab-pod');
    expect(controller.getSnapshot().ghostModuleId).toBe('hab-pod');
    controller.selectCell(0);
    expect(controller.getSnapshot().selectedCell).toBe(0);
    expect(renderer.last.ghostModuleId).toBe('hab-pod');
    expect(renderer.last.selectedCell).toBe(0);

    const result = controller.dispatch({ type: 'build', moduleId: 'hab-pod', cell: 0 });
    expect(result.ok).toBe(true);
    const snapshot = controller.getSnapshot();
    expect(snapshot.state.station.grid.cells[0]?.moduleId).toBe('hab-pod');
    expect(snapshot.state.station.resources.parts).toBe(10);
    expect(snapshot.selectedCell).toBeNull();
    expect(snapshot.ghostModuleId).toBe('hab-pod');
    expect(snapshot.log).toHaveLength(1);
    expect(snapshot.log[0].kind).toBe('build');
    expect(snapshot.alert).toContain('Hab-Pod built at cell 0');
    expect(renderer.last.state.station.grid.cells[0]?.moduleId).toBe('hab-pod');

    controller.startBuild('hab-pod');
    expect(controller.getSnapshot().ghostModuleId).toBeNull();
  });

  it('rejected actions leave state, log, alert, and selections untouched', () => {
    const { controller } = setup();
    controller.startBuild('hab-pod');
    controller.selectCell(10);
    const before = controller.getSnapshot();

    const badBuild = controller.dispatch({ type: 'build', moduleId: 'hab-pod', cell: 7 });
    expect(badBuild.ok).toBe(false);
    if (!badBuild.ok) {
      expect(badBuild.rejection.code).toBe('cell-unavailable');
      expect(badBuild.rejection.message).toBe('That pad cell is already occupied.');
    }

    const badDispatch = controller.dispatch({
      type: 'dispatch',
      shipId: 'sparrow',
      siteId: 'ice-belt',
      missionId: 'ice-run',
      crewIds: ['mara-okafor'],
    });
    expect(badDispatch.ok).toBe(false);
    if (!badDispatch.ok) expect(badDispatch.rejection.code).toBe('roles-unfilled');

    const after = controller.getSnapshot();
    expect(after.state).toBe(before.state);
    expect(after.log).toEqual([]);
    expect(after.alert).toBe(before.alert);
    expect(after.dispatch).toEqual(before.dispatch);
    expect(after.selectedCell).toBe(10);
    expect(after.ghostModuleId).toBe('hab-pod');
    expect(after.ui).toEqual(before.ui);
  });

  it('selects ship, mission, and explicit crew, then dispatches', () => {
    const { controller, renderer } = setup();
    controller.selectMission('ice-run');
    expect(controller.getSnapshot().ui.selectedSiteId).toBe('ice-belt');
    controller.selectShip('sparrow');
    controller.toggleCrew('mara-okafor');
    controller.toggleCrew('sunhee-park');
    expect(controller.getSnapshot().dispatch).toEqual({
      shipId: 'sparrow',
      missionId: 'ice-run',
      crewIds: ['mara-okafor', 'sunhee-park'],
    });
    expect(renderer.last.selectedShipId).toBe('sparrow');
    expect(renderer.last.selectedSiteId).toBe('ice-belt');

    controller.toggleCrew('sunhee-park');
    expect(controller.getSnapshot().dispatch.crewIds).toEqual(['mara-okafor']);
    controller.toggleCrew('sunhee-park');

    const command: DispatchCommand = {
      shipId: 'sparrow',
      siteId: 'ice-belt',
      missionId: 'ice-run',
      crewIds: ['mara-okafor', 'sunhee-park'],
    };
    expect(checkDispatch(controller.getSnapshot().state, CONTENT, command)).toBeNull();
    const result = controller.dispatch({ type: 'dispatch', ...command });
    expect(result.ok).toBe(true);

    const snapshot = controller.getSnapshot();
    const sparrow = snapshot.state.ships.sparrow;
    expect(sparrow.status).toBe('away');
    if (sparrow.status === 'away') {
      expect(sparrow.missionId).toBe('ice-run');
      expect(sparrow.daysRemaining).toBe(5);
    }
    expect(snapshot.state.crew['mara-okafor'].status).toBe('aboard');
    expect(snapshot.state.crew['sunhee-park'].status).toBe('aboard');
    expect(snapshot.state.station.resources.fuel).toBe(22);
    expect(snapshot.dispatch).toEqual({ shipId: null, missionId: null, crewIds: [] });
    expect(snapshot.log).toHaveLength(1);
    expect(snapshot.log[0].kind).toBe('dispatch');
    expect(snapshot.alert).toContain('Sparrow dispatched');
  });

  it('clears a mismatched mission when another site is selected', () => {
    const { controller } = setup();
    controller.selectMission('ice-run');
    controller.selectSite('ore-shoal');
    const snapshot = controller.getSnapshot();
    expect(snapshot.ui.selectedSiteId).toBe('ore-shoal');
    expect(snapshot.dispatch.missionId).toBeNull();
  });

  it('clears the dispatch draft without changing the map selection', () => {
    const { controller } = setup();
    controller.selectMission('ice-run');
    controller.selectShip('sparrow');
    controller.toggleCrew('mara-okafor');
    controller.clearDispatch();
    const snapshot = controller.getSnapshot();
    expect(snapshot.dispatch).toEqual({ shipId: null, missionId: null, crewIds: [] });
    expect(snapshot.ui.selectedShipId).toBe('sparrow');
    expect(snapshot.ui.selectedSiteId).toBe('ice-belt');
  });
});

describe('app controller persistence', () => {
  it('writes one save slot and asks before overwriting an existing save', () => {
    const { controller, storage } = setup();
    expect(controller.save()).toEqual({ status: 'saved' });
    const first = storage.values.get(SAVE_STORAGE_KEY);
    expect(first).toBeDefined();
    const firstSave = readSave(storage);
    expect(firstSave.saveVersion).toBe(SAVE_VERSION);
    expect(firstSave.kind).toBe('beltwright-save');

    controller.dispatch({ type: 'build', moduleId: 'hab-pod', cell: 0 });
    expect(controller.save()).toEqual({ status: 'confirm' });
    expect(storage.values.get(SAVE_STORAGE_KEY)).toBe(first);

    expect(controller.save(true)).toEqual({ status: 'saved' });
    expect(storage.values.get(SAVE_STORAGE_KEY)).not.toBe(first);
    expect(readSave(storage).state.station.resources.parts).toBe(10);
  });

  it('load replaces state and ui, clears the log, resets transients, and pauses', () => {
    const { controller, clock, renderer, storage } = setup();
    controller.togglePause();
    clock.frames(10, 250);
    expect(controller.save()).toEqual({ status: 'saved' });
    const saved = readSave(storage);

    clock.frames(14, 250);
    expect(controller.getSnapshot().state.day).toBe(2);
    controller.dispatch({ type: 'build', moduleId: 'hab-pod', cell: 0 });
    controller.setSpeed(4);
    controller.setView('sector');
    controller.selectShip('sparrow');
    controller.selectMission('ice-run');
    controller.toggleCrew('mara-okafor');
    controller.selectCell(5);
    controller.startBuild('depot');
    controller.advanceOnboarding();
    controller.skipOnboarding();
    const live = controller.getSnapshot();
    expect(live.paused).toBe(false);
    expect(live.state.day).toBe(2);
    expect(live.log.length).toBeGreaterThan(0);
    expect(live.ui.onboarding).toEqual({ step: 1, skipped: true });
    expect(live.selectedCell).toBe(5);
    expect(live.ghostModuleId).toBe('depot');

    expect(controller.load()).toEqual({ ok: true });
    const snapshot = controller.getSnapshot();
    expect(snapshot.state).toEqual(saved.state);
    expect(snapshot.state.day).toBe(1);
    expect(snapshot.ui.speed).toBe(1);
    expect(snapshot.ui.view).toBe('station');
    expect(snapshot.ui.selectedShipId).toBeNull();
    expect(snapshot.ui.selectedSiteId).toBeNull();
    expect(snapshot.ui.onboarding).toEqual({ step: 0, skipped: false });
    expect(snapshot.ui.dayFraction).toBeCloseTo(2500 / DAY_MS, 10);
    expect(snapshot.paused).toBe(true);
    expect(snapshot.log).toEqual([]);
    expect(snapshot.selectedCell).toBeNull();
    expect(snapshot.ghostModuleId).toBeNull();
    expect(snapshot.dispatch).toEqual({ shipId: null, missionId: null, crewIds: [] });
    expect(snapshot.alert).toContain('Loaded save');
    expect(snapshot.onboardingOpen).toBe(true);
    expect(renderer.last.state).toBe(snapshot.state);
    expect(renderer.last.selectedCell).toBeNull();
    expect(renderer.last.ghostModuleId).toBeNull();
    expect(renderer.last.view).toBe('station');

    // The saved fraction resumes the accumulator rather than restarting the day.
    controller.togglePause();
    clock.frames(13, 250);
    expect(controller.getSnapshot().state.day).toBe(1);
    clock.frame(250);
    expect(controller.getSnapshot().state.day).toBe(2);
  });

  it('reports every bad load visibly and leaves the live game and log intact', () => {
    const { controller, clock, storage } = setup();
    controller.togglePause();
    clock.frames(3, 250);
    controller.dispatch({ type: 'build', moduleId: 'hydro-farm', cell: 0 });
    const before = controller.getSnapshot();
    expect(before.log.length).toBeGreaterThan(0);
    expect(before.paused).toBe(false);

    const badCases: { label: string; raw: string; expected: string }[] = [];
    const corrupt = '{ this is not json';
    badCases.push({ label: 'corrupt JSON', raw: corrupt, expected: 'not valid JSON' });

    const wrongKind = saveObject();
    wrongKind.kind = 'not-beltwright';
    badCases.push({
      label: 'wrong kind',
      raw: JSON.stringify(wrongKind),
      expected: 'Not a Beltwright save',
    });

    const newer = saveObject();
    newer.saveVersion = SAVE_VERSION + 1;
    badCases.push({
      label: 'newer version',
      raw: JSON.stringify(newer),
      expected: 'newer than the supported version',
    });

    const invalid = saveObject();
    (invalid.state as { day: number }).day = 0;
    badCases.push({
      label: 'invalid state',
      raw: JSON.stringify(invalid),
      expected: 'Save day must be an integer',
    });

    const incompatible = saveObject();
    const state = incompatible.state as {
      station: { grid: { cells: unknown[] } };
    };
    state.station.grid.cells[0] = { moduleId: 'alien-module', cell: 0, builtDay: 1 };
    badCases.push({
      label: 'unknown content',
      raw: JSON.stringify(incompatible),
      expected: 'unknown module "alien-module"',
    });

    for (const bad of badCases) {
      storage.values.set(SAVE_STORAGE_KEY, bad.raw);
      const result = controller.load();
      expect(result.ok, bad.label).toBe(false);
      if (!result.ok) expect(result.message, bad.label).toContain(bad.expected);
      const after = controller.getSnapshot();
      expect(after.state, bad.label).toBe(before.state);
      expect(after.log, bad.label).toEqual(before.log);
      expect(after.alert, bad.label).toBe(before.alert);
      expect(after.paused, bad.label).toBe(before.paused);
      expect(after.dispatch, bad.label).toEqual(before.dispatch);
      expect(after.ui, bad.label).toEqual(before.ui);
    }
  });

  it('turns full or blocked storage into a visible, non-fatal error', () => {
    const storage = new FakeStorage();
    const { controller } = setup(storage);
    const before = controller.getSnapshot();

    const quota = new Error('quota exceeded');
    quota.name = 'QuotaExceededError';
    storage.failSet = quota;
    const full = controller.save();
    expect(full.status).toBe('error');
    if (full.status === 'error') {
      expect(full.message).toContain('browser storage is unavailable or full');
      expect(full.message).toContain('QuotaExceededError');
    }
    expect(controller.getSnapshot().state).toBe(before.state);
    expect(controller.getSnapshot().log).toEqual(before.log);
    expect(storage.values.size).toBe(0);

    storage.failSet = null;
    storage.failGet = new Error('Storage access is blocked');
    const blockedSave = controller.save();
    expect(blockedSave.status).toBe('error');
    if (blockedSave.status === 'error') {
      expect(blockedSave.message).toContain('browser storage is unavailable');
    }
    const blockedLoad = controller.load();
    expect(blockedLoad.ok).toBe(false);
    if (!blockedLoad.ok) expect(blockedLoad.message).toContain('browser storage is unavailable');
    expect(controller.getSnapshot().state).toBe(before.state);
    expect(controller.getSnapshot().log).toEqual(before.log);
  });

  it('reports a missing save without touching the live game', () => {
    const { controller } = setup();
    const before = controller.getSnapshot();
    const result = controller.load();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('No saved game found');
    expect(controller.getSnapshot().state).toBe(before.state);
    expect(controller.getSnapshot().log).toEqual(before.log);
  });

  it('persists onboarding step and skip through save and load', () => {
    const storage = new FakeStorage();
    const first = createAppController({
      content: CONTENT,
      renderer: null,
      clock: new FakeClock(),
      storage,
    });
    expect(first.getSnapshot().paused).toBe(true);
    expect(first.getSnapshot().onboardingOpen).toBe(true);
    first.advanceOnboarding();
    first.advanceOnboarding();
    expect(first.getSnapshot().ui.onboarding).toEqual({ step: 2, skipped: false });
    expect(first.save()).toEqual({ status: 'saved' });
    first.dispose();

    const second = createAppController({
      content: CONTENT,
      renderer: null,
      clock: new FakeClock(),
      storage,
    });
    expect(second.load()).toEqual({ ok: true });
    let snapshot = second.getSnapshot();
    expect(snapshot.ui.onboarding).toEqual({ step: 2, skipped: false });
    expect(snapshot.onboardingOpen).toBe(true);
    expect(snapshot.paused).toBe(true);

    second.advanceOnboarding();
    second.advanceOnboarding();
    snapshot = second.getSnapshot();
    expect(snapshot.ui.onboarding).toEqual({ step: 4, skipped: false });
    expect(snapshot.onboardingOpen).toBe(false);
    expect(second.save(true)).toEqual({ status: 'saved' });
    second.dispose();

    const third = createAppController({
      content: CONTENT,
      renderer: null,
      clock: new FakeClock(),
      storage,
    });
    expect(third.load()).toEqual({ ok: true });
    snapshot = third.getSnapshot();
    expect(snapshot.ui.onboarding).toEqual({ step: 4, skipped: false });
    expect(snapshot.onboardingOpen).toBe(false);
    third.skipOnboarding();
    snapshot = third.getSnapshot();
    expect(snapshot.ui.onboarding).toEqual({ step: 4, skipped: true });
    expect(snapshot.onboardingOpen).toBe(false);
    third.dispose();
  });

  it('caps the event log at 200 entries and clears it on load', () => {
    const { controller } = setup();
    for (let index = 0; index < 250; index += 1) {
      expect(controller.stepDay().ok).toBe(true);
    }
    let snapshot = controller.getSnapshot();
    expect(snapshot.state.day).toBe(251);
    expect(snapshot.log).toHaveLength(LOG_LIMIT);
    expect(snapshot.log[0].day).toBe(51);
    expect(snapshot.log[snapshot.log.length - 1].day).toBe(250);
    expect(snapshot.log.every((entry) => entry.kind === 'warning')).toBe(true);

    expect(controller.save(true)).toEqual({ status: 'saved' });
    expect(controller.load()).toEqual({ ok: true });
    snapshot = controller.getSnapshot();
    expect(snapshot.log).toEqual([]);
    expect(snapshot.state.day).toBe(251);
  });
});

describe('app controller victory', () => {
  it('forces pause on victory and refuses to step or resume afterwards', () => {
    const storage = new FakeStorage();
    storage.values.set(SAVE_STORAGE_KEY, JSON.stringify(nearVictorySave()));
    const clock = new FakeClock();
    const renderer = new FakeRenderer();
    const controller = createAppController({ content: CONTENT, renderer, clock, storage });

    expect(controller.load()).toEqual({ ok: true });
    expect(controller.getSnapshot().paused).toBe(true);
    expect(controller.getSnapshot().state.status).toBe('playing');
    controller.togglePause();
    expect(controller.getSnapshot().paused).toBe(false);

    clock.frames(23, 250);
    expect(controller.getSnapshot().state.day).toBe(1);
    expect(controller.getSnapshot().state.status).toBe('playing');
    clock.frame(250);

    let snapshot = controller.getSnapshot();
    expect(snapshot.state.status).toBe('victory');
    expect(snapshot.state.day).toBe(2);
    expect(snapshot.paused).toBe(true);
    expect(snapshot.log.map((entry) => entry.kind)).toEqual(['objective', 'victory']);
    expect(snapshot.alert).toContain('Victory');
    expect(renderer.last.state.status).toBe('victory');

    controller.togglePause();
    expect(controller.getSnapshot().paused).toBe(true);
    const before = controller.getSnapshot();
    const step = controller.stepDay();
    expect(step).toEqual({ ok: false, events: [] });
    snapshot = controller.getSnapshot();
    expect(snapshot.state).toBe(before.state);
    expect(snapshot.log).toEqual(before.log);
    expect(snapshot.alert).toBe(before.alert);
    expect(snapshot.ui.dayFraction).toBe(before.ui.dayFraction);

    // Save validation accepts the completed victory state.
    expect(controller.save(true)).toEqual({ status: 'saved' });
    const saved = readSave(storage);
    const savedState: GameState = saved.state;
    expect(savedState.status).toBe('victory');
  });
});
