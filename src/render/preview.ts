/**
 * Dev-only preview harness for the WP-2 renderer. It is not imported by the
 * app. It builds display-only sample states through the public sim API and
 * drives the two renderers with a local rAF sweep of `dayFraction`, mirroring
 * how the app clock will call `sync`.
 */
import {
  CONTENT,
  createInitialState,
  type GameState,
  type MissionId,
  type ModuleId,
  type ShipId,
  type ShipPhase,
  type ShipState,
  type SiteId,
} from '../sim';
import { createRenderer } from './index';
import type { GameRenderer, RenderSnapshot } from './types';

const SCENARIO_MODES = [
  'cycle',
  'docked',
  'outbound',
  'working',
  'returning',
  'mixed',
] as const;
type ScenarioMode = (typeof SCENARIO_MODES)[number];
type SectorPhaseSample = Exclude<ScenarioMode, 'cycle'>;
const SECTOR_PHASES: SectorPhaseSample[] = [
  'docked',
  'outbound',
  'working',
  'returning',
  'mixed',
];

const STATION_LAYOUT: { cell: number; moduleId: ModuleId }[] = [
  { cell: 1, moduleId: 'hab-pod' },
  { cell: 2, moduleId: 'depot' },
  { cell: 3, moduleId: 'hydro-farm' },
  { cell: 4, moduleId: 'fuel-still' },
  { cell: 5, moduleId: 'rec-deck' },
  { cell: 6, moduleId: 'ore-smelter' },
  { cell: 7, moduleId: 'hab-pod' },
  { cell: 8, moduleId: 'hab-pod' },
  { cell: 9, moduleId: 'depot' },
  { cell: 10, moduleId: 'hydro-farm' },
  { cell: 11, moduleId: 'ore-smelter' },
  { cell: 12, moduleId: 'fuel-still' },
  { cell: 14, moduleId: 'rec-deck' },
  { cell: 15, moduleId: 'hab-pod' },
  { cell: 17, moduleId: 'depot' },
  { cell: 19, moduleId: 'fuel-still' },
  { cell: 20, moduleId: 'hydro-farm' },
  { cell: 21, moduleId: 'ore-smelter' },
  { cell: 23, moduleId: 'rec-deck' },
];

function makeStationState(): GameState {
  const state = createInitialState(CONTENT);
  for (const entry of STATION_LAYOUT) {
    state.station.grid.cells[entry.cell] = {
      moduleId: entry.moduleId,
      cell: entry.cell,
      builtDay: 3,
    };
  }
  return state;
}

function away(
  siteId: SiteId,
  missionId: MissionId,
  phase: ShipPhase,
  legDays: number,
  workDays: number,
  daysRemaining: number,
): ShipState {
  return { status: 'away', siteId, missionId, phase, daysRemaining, legDays, workDays };
}

function makeSectorState(sample: SectorPhaseSample): GameState {
  const state = createInitialState(CONTENT);
  if (sample === 'docked') {
    return state;
  }
  if (sample === 'outbound') {
    state.ships.sparrow = away('ice-belt', 'ice-run', 'outbound', 2, 1, 5);
    state.ships.bulwark = away('derelict', 'derelict-recovery', 'outbound', 6, 2, 14);
    return state;
  }
  if (sample === 'working') {
    state.ships.sparrow = away('ice-belt', 'ice-run', 'working', 2, 1, 3);
    state.ships.bulwark = away('trade-station', 'trade-sell', 'working', 5, 1, 6);
    return state;
  }
  if (sample === 'returning') {
    state.ships.sparrow = away('ore-shoal', 'ore-haul', 'returning', 2, 1, 2);
    state.ships.bulwark = away('derelict', 'derelict-recovery', 'returning', 6, 2, 6);
    return state;
  }
  state.ships.sparrow = away('ice-belt', 'ice-run', 'outbound', 2, 1, 4);
  state.ships.bulwark = away('derelict', 'derelict-recovery', 'returning', 6, 2, 3);
  return state;
}

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (element === null) throw new Error(`Preview markup is missing ${selector}`);
  return element;
}

const stationCanvas = requireElement<HTMLCanvasElement>('#bw-preview-station');
const sectorCanvas = requireElement<HTMLCanvasElement>('#bw-preview-sector');
const scenarioSelect = requireElement<HTMLSelectElement>('#bw-preview-scenario');
const pauseCheckbox = requireElement<HTMLInputElement>('#bw-preview-pause');
const fractionSlider = requireElement<HTMLInputElement>('#bw-preview-fraction');
const remountButton = requireElement<HTMLButtonElement>('#bw-preview-remount');
const statusLine = requireElement<HTMLParagraphElement>('#bw-preview-status');

const params = new URLSearchParams(window.location.search);
const requestedScenario = params.get('scenario');
const initialMode: ScenarioMode =
  requestedScenario !== null && (SCENARIO_MODES as readonly string[]).includes(requestedScenario)
    ? (requestedScenario as ScenarioMode)
    : 'cycle';
const requestedFraction = Number.parseFloat(params.get('fraction') ?? '0');

const stationState = makeStationState();
let stationCell: number | null = 13;
const ghostModuleId: ModuleId | null = 'ore-smelter';
let selectedShipId: ShipId | null = null;
let selectedSiteId: SiteId | null = null;
const requestedShip = params.get('selectedShip');
if (requestedShip === 'sparrow' || requestedShip === 'bulwark') selectedShipId = requestedShip;
const requestedSite = params.get('selectedSite');
if (requestedSite !== null && requestedSite in CONTENT.sites) {
  selectedSiteId = requestedSite as SiteId;
}

let scenarioMode: ScenarioMode = initialMode;
let activePhase: SectorPhaseSample =
  scenarioMode === 'cycle' ? 'outbound' : scenarioMode;
let sectorState = makeSectorState(activePhase);
let dayFraction = Number.isFinite(requestedFraction)
  ? Math.min(0.999, Math.max(0, requestedFraction))
  : 0;
let paused = params.get('frozen') === '1';
let lastScenarioSwitch = performance.now();

let stationRenderer: GameRenderer | null = null;
let sectorRenderer: GameRenderer | null = null;

function stationSnapshot(): RenderSnapshot {
  return {
    state: stationState,
    view: 'station',
    dayFraction,
    selectedShipId: null,
    selectedSiteId: null,
    selectedCell: stationCell,
    ghostModuleId,
  };
}

function sectorSnapshot(): RenderSnapshot {
  return {
    state: sectorState,
    view: 'sector',
    dayFraction,
    selectedShipId,
    selectedSiteId,
    selectedCell: null,
    ghostModuleId: null,
  };
}

function updateStatus(): void {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const phaseLabel = scenarioMode === 'cycle' ? `cycle (${activePhase})` : scenarioMode;
  const stationSelection = stationCell === null ? 'none' : String(stationCell);
  const sectorSelection =
    selectedSiteId !== null
      ? `site ${selectedSiteId}`
      : selectedShipId !== null
        ? `ship ${selectedShipId}`
        : 'none';
  statusLine.textContent = [
    `dayFraction ${dayFraction.toFixed(3)}`,
    `scenario ${phaseLabel}`,
    `station cell ${stationSelection}`,
    `sector selection ${sectorSelection}`,
    `reduced motion ${reduced ? 'on' : 'off'}`,
    `${stationRenderer !== null && sectorRenderer !== null ? 'renderers mounted' : 'renderers disposed'}`,
  ].join(' · ');
}

function renderNow(): void {
  stationRenderer?.sync(stationSnapshot());
  sectorRenderer?.sync(sectorSnapshot());
  fractionSlider.value = dayFraction.toFixed(3);
  updateStatus();
}

function mountRenderers(): void {
  stationRenderer?.dispose();
  sectorRenderer?.dispose();
  stationRenderer = createRenderer(stationCanvas, CONTENT, {
    onSelectShip: () => undefined,
    onSelectSite: () => undefined,
    onSelectCell: (cell) => {
      stationCell = cell;
      renderNow();
    },
  });
  sectorRenderer = createRenderer(sectorCanvas, CONTENT, {
    onSelectShip: (shipId) => {
      selectedShipId = shipId;
      selectedSiteId = null;
      renderNow();
    },
    onSelectSite: (siteId) => {
      selectedSiteId = siteId;
      selectedShipId = null;
      renderNow();
    },
    onSelectCell: () => undefined,
  });
}

scenarioSelect.value = scenarioMode;
pauseCheckbox.checked = paused;
fractionSlider.value = dayFraction.toFixed(3);

scenarioSelect.addEventListener('change', () => {
  scenarioMode = scenarioSelect.value as ScenarioMode;
  activePhase = scenarioMode === 'cycle' ? 'outbound' : scenarioMode;
  sectorState = makeSectorState(activePhase);
  lastScenarioSwitch = performance.now();
  renderNow();
});

pauseCheckbox.addEventListener('change', () => {
  paused = pauseCheckbox.checked;
  if (!paused) lastScenarioSwitch = performance.now();
});

fractionSlider.addEventListener('input', () => {
  paused = true;
  pauseCheckbox.checked = true;
  dayFraction = Math.min(0.999, Math.max(0, Number.parseFloat(fractionSlider.value)));
  renderNow();
});

remountButton.addEventListener('click', () => {
  mountRenderers();
  renderNow();
});

mountRenderers();
renderNow();

let lastFrame = performance.now();
function frame(now: number): void {
  const delta = Math.min(120, Math.max(0, now - lastFrame));
  lastFrame = now;
  if (!paused) {
    dayFraction = (dayFraction + delta / 6000) % 1;
    if (scenarioMode === 'cycle' && now - lastScenarioSwitch > 3400) {
      lastScenarioSwitch = now;
      const nextIndex = (SECTOR_PHASES.indexOf(activePhase) + 1) % SECTOR_PHASES.length;
      activePhase = SECTOR_PHASES[nextIndex];
      sectorState = makeSectorState(activePhase);
    }
    renderNow();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
