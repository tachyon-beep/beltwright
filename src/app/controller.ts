import {
  GRID_CELL_COUNT,
  advanceDay,
  applyAction,
  createInitialState,
  loadGame,
  saveGame,
  type Content,
  type CrewId,
  type GameAction,
  type GameEvent,
  type GameState,
  type MissionId,
  type ModuleId,
  type Rejection,
  type ShipId,
  type SiteId,
  type UiSnapshot,
  type ViewMode,
} from '../sim';
import type { GameRenderer, RenderSnapshot } from '../render/types';
import type { FrameClock } from './clock';
import { describeEvent, type LogKind } from './format';
import { SAVE_STORAGE_KEY, type SaveStorage } from './storage';

/** One sim day lasts six real seconds at 1× speed. */
export const DAY_MS = 6000;
/** Frame delta clamp: guarantees at most one day tick per frame at 4×. */
export const MAX_FRAME_MS = 250;
/** Event log is app memory only, capped at 200 entries. */
export const LOG_LIMIT = 200;
export const DEFAULT_ALERT = 'Station online. Use Help for controls.';

export type Speed = 1 | 2 | 4;

export interface LogEntry {
  id: number;
  day: number;
  kind: LogKind;
  text: string;
}

/** Transient dispatch-panel selections; never written to a save. */
export interface DispatchDraft {
  shipId: ShipId | null;
  missionId: MissionId | null;
  crewIds: CrewId[];
}

export interface AppSnapshot {
  state: GameState;
  ui: UiSnapshot;
  paused: boolean;
  selectedCell: number | null;
  ghostModuleId: ModuleId | null;
  log: readonly LogEntry[];
  dispatch: DispatchDraft;
  alert: string;
  onboardingOpen: boolean;
}

export type CommandResult =
  | { ok: true; events: GameEvent[] }
  | { ok: false; rejection: Rejection };

export type StepResult = { ok: true; events: GameEvent[] } | { ok: false; events: [] };

export type SaveResult =
  | { status: 'saved' }
  | { status: 'confirm' }
  | { status: 'error'; message: string };

export type LoadOutcome = { ok: true } | { ok: false; message: string };

export interface AppController {
  subscribe(listener: (snapshot: AppSnapshot) => void): () => void;
  getSnapshot(): AppSnapshot;
  dispatch(action: GameAction): CommandResult;
  stepDay(): StepResult;
  setSpeed(speed: Speed): void;
  togglePause(): void;
  setView(view: ViewMode): void;
  selectShip(shipId: ShipId | null): void;
  selectSite(siteId: SiteId | null): void;
  selectCell(cell: number | null): void;
  startBuild(moduleId: ModuleId | null): void;
  selectMission(missionId: MissionId | null): void;
  toggleCrew(crewId: CrewId): void;
  clearDispatch(): void;
  save(overwrite?: boolean): SaveResult;
  load(): LoadOutcome;
  advanceOnboarding(): void;
  skipOnboarding(): void;
  dispose(): void;
}

export interface AppControllerOptions {
  content: Content;
  renderer: GameRenderer | null;
  clock: FrameClock;
  storage: SaveStorage;
}

export function createInitialUi(): UiSnapshot {
  return {
    speed: 1,
    dayFraction: 0,
    view: 'station',
    selectedShipId: null,
    selectedSiteId: null,
    onboarding: { step: 0, skipped: false },
  };
}

function emptyDispatch(): DispatchDraft {
  return { shipId: null, missionId: null, crewIds: [] };
}

function errorDetail(error: unknown): string {
  if (error instanceof Error) {
    const name = error.name !== '' && error.name !== 'Error' ? `${error.name}: ` : '';
    const message = error.message.trim();
    return message === '' ? `${name.replace(/: $/, '')}storage error` : `${name}${message}`;
  }
  return 'storage error';
}

/**
 * App controller: the only place that owns the sim state reference, the UI
 * snapshot, app-memory log entries, the rAF accumulator, and persistence.
 * All rule checks stay in the sim; this layer decides when ticks, commands,
 * save/load, and UI selections happen.
 */
export function createAppController(options: AppControllerOptions): AppController {
  const { content, clock, storage } = options;
  const renderer = options.renderer;

  let state: GameState = createInitialState(content);
  let ui: UiSnapshot = createInitialUi();
  let paused = true;
  let accumulator = 0;
  let selectedCell: number | null = null;
  let ghostModuleId: ModuleId | null = null;
  let log: LogEntry[] = [];
  let nextLogId = 1;
  let dispatchDraft: DispatchDraft = emptyDispatch();
  let alert: string = DEFAULT_ALERT;
  let disposed = false;
  let lastTimestamp = clock.now();
  let frameHandle: number | null = null;

  const listeners = new Set<(snapshot: AppSnapshot) => void>();

  function onboardingOpen(): boolean {
    return !ui.onboarding.skipped && ui.onboarding.step < 4;
  }

  function uiSnapshot(): UiSnapshot {
    return {
      speed: ui.speed,
      dayFraction: accumulator / DAY_MS,
      view: ui.view,
      selectedShipId: ui.selectedShipId,
      selectedSiteId: ui.selectedSiteId,
      onboarding: { step: ui.onboarding.step, skipped: ui.onboarding.skipped },
    };
  }

  function buildSnapshot(): AppSnapshot {
    return {
      state,
      ui: uiSnapshot(),
      paused,
      selectedCell,
      ghostModuleId,
      log: [...log],
      dispatch: {
        shipId: dispatchDraft.shipId,
        missionId: dispatchDraft.missionId,
        crewIds: [...dispatchDraft.crewIds],
      },
      alert,
      onboardingOpen: onboardingOpen(),
    };
  }

  function buildRenderSnapshot(): RenderSnapshot {
    return {
      state,
      view: ui.view,
      dayFraction: accumulator / DAY_MS,
      selectedShipId: ui.selectedShipId,
      selectedSiteId: ui.selectedSiteId,
      selectedCell,
      ghostModuleId,
    };
  }

  function notify(): void {
    const snapshot = buildSnapshot();
    for (const listener of [...listeners]) listener(snapshot);
    renderer?.sync(buildRenderSnapshot());
  }

  /** Append events to the app log and return the important-alert text, if any. */
  function appendEvents(events: readonly GameEvent[]): string | null {
    const alertParts: string[] = [];
    for (const event of events) {
      const description = describeEvent(event, content);
      log.push({ id: nextLogId, day: event.day, kind: description.kind, text: description.text });
      nextLogId += 1;
      if (description.alert !== null) alertParts.push(description.alert);
    }
    if (log.length > LOG_LIMIT) {
      log = log.slice(log.length - LOG_LIMIT);
    }
    return alertParts.length === 0 ? null : alertParts.join(' · ');
  }

  function scheduleFrame(): void {
    if (disposed || frameHandle !== null) return;
    frameHandle = clock.requestFrame(handleFrame);
  }

  function handleFrame(timestamp: number): void {
    frameHandle = null;
    if (disposed) return;
    const elapsed = timestamp - lastTimestamp;
    lastTimestamp = timestamp;
    const dt = Math.min(Math.max(elapsed, 0), MAX_FRAME_MS);

    if (!paused && state.status === 'playing') {
      accumulator += dt * ui.speed;
      if (accumulator >= DAY_MS) {
        // The dt clamp bounds accumulator growth to 1000ms per frame, so a
        // single subtraction both advances the day and leaves a sub-day rest.
        accumulator -= DAY_MS;
        const result = advanceDay(state, content);
        state = result.state;
        const alertText = appendEvents(result.events);
        if (alertText !== null) alert = alertText;
        if (state.status === 'victory') paused = true;
        notify();
      } else {
        renderer?.sync(buildRenderSnapshot());
      }
    } else {
      renderer?.sync(buildRenderSnapshot());
    }
    scheduleFrame();
  }

  function dispatch(action: GameAction): CommandResult {
    const result = applyAction(state, content, action);
    if (result.rejection !== undefined) {
      // Rejected commands leave state, log, selections, and alert untouched.
      return { ok: false, rejection: result.rejection };
    }
    state = result.state;
    const alertText = appendEvents(result.events);
    if (alertText !== null) alert = alertText;
    if (action.type === 'build') {
      selectedCell = null;
    } else {
      dispatchDraft = emptyDispatch();
    }
    notify();
    return { ok: true, events: result.events };
  }

  function stepDay(): StepResult {
    if (state.status !== 'playing') return { ok: false, events: [] };
    const result = advanceDay(state, content);
    state = result.state;
    accumulator = 0;
    const alertText = appendEvents(result.events);
    alert = alertText ?? `Advanced to day ${state.day}.`;
    if (state.status === 'victory') paused = true;
    notify();
    return { ok: true, events: result.events };
  }

  function setSpeed(speed: Speed): void {
    if (speed !== 1 && speed !== 2 && speed !== 4) return;
    if (ui.speed === speed) return;
    ui = { ...ui, speed };
    notify();
  }

  function togglePause(): void {
    if (state.status === 'victory') {
      paused = true;
      return;
    }
    paused = !paused;
    notify();
  }

  function setView(view: ViewMode): void {
    if (view !== 'station' && view !== 'sector') return;
    if (ui.view === view) return;
    ui = { ...ui, view };
    notify();
  }

  function selectShip(shipId: ShipId | null): void {
    if (shipId !== null && !Object.hasOwn(content.ships, shipId)) return;
    if (ui.selectedShipId === shipId && dispatchDraft.shipId === shipId) return;
    ui = { ...ui, selectedShipId: shipId };
    dispatchDraft = { ...dispatchDraft, shipId };
    notify();
  }

  function selectSite(siteId: SiteId | null): void {
    if (siteId !== null && !Object.hasOwn(content.sites, siteId)) return;
    let nextDraft = dispatchDraft;
    if (
      siteId !== null &&
      dispatchDraft.missionId !== null &&
      content.missions[dispatchDraft.missionId].siteId !== siteId
    ) {
      nextDraft = { ...dispatchDraft, missionId: null };
    }
    if (ui.selectedSiteId === siteId && nextDraft === dispatchDraft) return;
    ui = { ...ui, selectedSiteId: siteId };
    dispatchDraft = nextDraft;
    notify();
  }

  function selectCell(cell: number | null): void {
    const next =
      cell !== null && Number.isInteger(cell) && cell >= 0 && cell < GRID_CELL_COUNT ? cell : null;
    if (selectedCell === next) return;
    selectedCell = next;
    notify();
  }

  function startBuild(moduleId: ModuleId | null): void {
    if (moduleId !== null && !Object.hasOwn(content.modules, moduleId)) return;
    const next = moduleId !== null && ghostModuleId === moduleId ? null : moduleId;
    if (ghostModuleId === next) return;
    ghostModuleId = next;
    notify();
  }

  function selectMission(missionId: MissionId | null): void {
    if (missionId !== null && !Object.hasOwn(content.missions, missionId)) return;
    const nextSite = missionId !== null ? content.missions[missionId].siteId : ui.selectedSiteId;
    if (dispatchDraft.missionId === missionId && ui.selectedSiteId === nextSite) return;
    dispatchDraft = { ...dispatchDraft, missionId };
    ui = { ...ui, selectedSiteId: nextSite };
    notify();
  }

  function toggleCrew(crewId: CrewId): void {
    if (!Object.hasOwn(content.crew, crewId)) return;
    const selected = dispatchDraft.crewIds.includes(crewId);
    dispatchDraft = {
      ...dispatchDraft,
      crewIds: selected
        ? dispatchDraft.crewIds.filter((id) => id !== crewId)
        : [...dispatchDraft.crewIds, crewId],
    };
    notify();
  }

  function clearDispatch(): void {
    if (
      dispatchDraft.shipId === null &&
      dispatchDraft.missionId === null &&
      dispatchDraft.crewIds.length === 0
    ) {
      return;
    }
    dispatchDraft = emptyDispatch();
    notify();
  }

  function save(overwrite = false): SaveResult {
    if (!overwrite) {
      let existing: string | null;
      try {
        existing = storage.getItem(SAVE_STORAGE_KEY);
      } catch (error) {
        return {
          status: 'error',
          message: `Could not save the game: browser storage is unavailable (${errorDetail(error)}). Your game is still running.`,
        };
      }
      if (existing !== null) return { status: 'confirm' };
    }

    let payload: string;
    try {
      payload = JSON.stringify(saveGame(state, uiSnapshot()));
    } catch (error) {
      return {
        status: 'error',
        message: `Could not save the game: the save could not be prepared (${errorDetail(error)}). Your game is still running.`,
      };
    }

    try {
      storage.setItem(SAVE_STORAGE_KEY, payload);
    } catch (error) {
      return {
        status: 'error',
        message: `Could not save the game: browser storage is unavailable or full (${errorDetail(error)}). Your game is still running.`,
      };
    }
    return { status: 'saved' };
  }

  function load(): LoadOutcome {
    let raw: string | null;
    try {
      raw = storage.getItem(SAVE_STORAGE_KEY);
    } catch (error) {
      return {
        ok: false,
        message: `Could not load the save: browser storage is unavailable (${errorDetail(error)}).`,
      };
    }
    if (raw === null) {
      return { ok: false, message: 'No saved game found in this browser. Use Save first.' };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { ok: false, message: 'Could not load the save: the stored data is not valid JSON.' };
    }

    const result = loadGame(parsed, content);
    if (!result.ok) return { ok: false, message: `Could not load the save: ${result.error.message}` };

    // Replace the live game only after the whole envelope validated.
    state = result.save.state;
    ui = { ...result.save.ui, onboarding: { ...result.save.ui.onboarding } };
    paused = true;
    accumulator = result.save.ui.dayFraction * DAY_MS;
    log = [];
    nextLogId = 1;
    selectedCell = null;
    ghostModuleId = null;
    dispatchDraft = emptyDispatch();
    alert = `Loaded save — day ${state.day}. Simulation paused.`;
    notify();
    return { ok: true };
  }

  function advanceOnboarding(): void {
    if (ui.onboarding.skipped || ui.onboarding.step >= 4) return;
    ui = { ...ui, onboarding: { ...ui.onboarding, step: ui.onboarding.step + 1 } };
    notify();
  }

  function skipOnboarding(): void {
    if (ui.onboarding.skipped) return;
    ui = { ...ui, onboarding: { ...ui.onboarding, skipped: true } };
    notify();
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    if (frameHandle !== null) {
      clock.cancelFrame(frameHandle);
      frameHandle = null;
    }
    listeners.clear();
  }

  renderer?.sync(buildRenderSnapshot());
  scheduleFrame();

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: buildSnapshot,
    dispatch,
    stepDay,
    setSpeed,
    togglePause,
    setView,
    selectShip,
    selectSite,
    selectCell,
    startBuild,
    selectMission,
    toggleCrew,
    clearDispatch,
    save,
    load,
    advanceOnboarding,
    skipOnboarding,
    dispose,
  };
}
