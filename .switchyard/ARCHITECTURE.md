# Beltwright — POC architecture and package plan

Advisory design from `architecture-lead` (2026-12-18), refining the Lead's direction for "Beltwright" (working pitch shorthand, never product copy). It is written under `.switchyard/POLICY.md` (Policy Lead, same date); where policy and the Lead's brief differ, the Lead decides and this file flags the gap. No implementation lives here; lanes own their code.
Target: a winnable browser POC — Vite + strict TypeScript + Three.js instanced voxels, framework-free DOM UI, Vitest, Playwright smoke E2E, pure deterministic headless sim.

## 1. Lead decisions (locked for the POC; lanes do not re-litigate)

- Home station **Kestrel Station** on the asteroid; ships **Sparrow** and **Bulwark**; 6×4 module grid; fixed renderer cameras, no orbit/zoom controls; crew are always selected explicitly for dispatch (no auto-assign); explicit Save/Load only (no autosave); deterministic rules with no randomness and no seed/PRNG; four objectives and all resource/role/cargo/fuel constraints in section 4 stay in scope; no combat.
- Scaffold: the Lead has installed the base on `main` — `package.json` (scripts `dev`, `build`, `preview`, `typecheck`, `test`, `test:watch`, `e2e`; runtime `three` 0.187; dev deps TypeScript 7, Vite 8, Vitest 5, Playwright 1.63), `tsconfig.json` (`strict`, `noUnusedLocals`, `noUnusedParameters`, bundler resolution), `vite.config.ts`, `vitest.config.ts`, `.gitignore`, `index.html`, placeholder `src/main.ts`. Root configs stay Lead-owned for now; do not add `noUncheckedIndexedAccess`/`exactOptionalPropertyTypes`; the E2E script is `e2e`.

## 2. Key decisions

- **Sim and content are the rules.** Pure deterministic TypeScript under `src/sim` and `src/content`, with no DOM, WebGL, storage, clock, timers, or network. Rules use no randomness and carry no seed or PRNG. One tick = one day (the Lead's day-tick semantics); speed changes day-ticks per real second, never tick rules. The app decides how many ticks to run.
- **Rules are written once.** `checkBuild`/`checkDispatch` are the only validation; UI renders their messages. Commands are serializable `GameAction`s applied by the pure reducer at tick boundaries; UI and renderer never mutate state.
- **Contract-first.** WP-1 lands sim, content, `src/render/types.ts`, and a throwing `createRenderer` stub without touching the Lead-owned scaffold; WP-2 and WP-3 then build in parallel against them; WP-3 tests through an injected fake renderer.
- **DOM parity.** Every action, selection, and status is keyboard-reachable DOM with stable test ids; the canvas is decorative and an optional input path; Playwright never asserts pixels.
- **UI state is not sim state.** Pause, speed (1×/2×/4×), `dayFraction`, selections, and onboarding live in the save's `ui` block. One localStorage slot, versioned envelope, validated load.

## 3. Packages, owned paths, order

| Pkg | Scope | Prereqs | Lane plan |
| --- | --- | --- | --- |
| WP-1 | sim, content, Vitest, renderer contract + stub | — | lane 1; no other lane opens before it lands |
| WP-2 | Three.js renderer + dev preview | WP-1 (Lead prereq) | lane 2 |
| WP-3 | DOM UI, app controller, clock, storage, onboarding | WP-1 (Lead prereq) | lane 3; inherits the `src/main.ts` placeholder |
| WP-4 | Playwright config + E2E, README/docs, integration QA | WP-2 (Lead prereq), WP-3 (ATC edge) | reuse the first lane that frees |

The yard has 3 lanes for 4 packages, so WP-4 waits for a lane. Lead prerequisites: WP-2 and WP-3 after WP-1; WP-4 after WP-2. ATC edge: WP-3 → WP-4 only. Both graphs are load-bearing: WP-4 cannot land until WP-3 has, even though its Lead prerequisite is satisfied. Lane workers at delegation depth 1 cannot spawn helpers; any reviewer is the Lead's helper.

```text
.switchyard/ARCHITECTURE.md              architecture-lead; Lead/policy records live beside it
Lead-owned for now: package.json package-lock.json tsconfig.json vite.config.ts vitest.config.ts .gitignore index.html
src/content/**                           WP-1  schema, modules/ships/crew/sites/missions/objectives, rules, start, validation tests
src/sim/**                               WP-1  types, state, actions, day, objectives, save (+fixtures), index, tests
src/render/types.ts src/render/index.ts  WP-1 writes contract + throwing stub; WP-2 inherits and replaces the stub
src/render/**                            WP-2  voxel, station, sector, visuals, route, preview.html/preview.ts
src/main.ts src/ui/** src/app/** src/styles/**  WP-3  DOM views, controller, clock, storage, onboarding, CSS (inherits src/main.ts placeholder)
tests/e2e/** playwright.config.ts docs/** README.md   WP-4
```

Boundaries: lanes edit only owned paths; root configs, `package.json`, and `index.html` stay Lead-owned (request changes through the Lead). `src/content` imports nothing; `src/sim` imports only `src/content`; `src/render` imports only sim types/content and `three`; `src/main.ts`, `src/app`, and `src/ui` may import all three, and nothing imports app/ui except `src/main.ts`. `src/main.ts` builds the DOM and canvas; WP-4 adds only new files (`playwright.config.ts`, `tests/e2e/**`, docs, README). Contract changes go through the Lead to `architecture-lead`; lanes never edit another package's seam file.

## 4. Domain types and content schema

```ts
type ResourceId = 'ore' | 'ice' | 'parts' | 'food' | 'fuel' | 'scrip'; // scrip is not cargo
type RoleId = 'pilot' | 'engineer' | 'miner' | 'quartermaster' | 'medic' | 'surveyor';
type Cost = Partial<Record<ResourceId, number>>; // non-negative integers; all other ids are literal unions from the tables below

interface GameState {
  day: number; status: 'playing' | 'victory';   // "day d" is the day being played
  station: { resources: Record<ResourceId, number>; morale: number; grid: { width: 6; height: 4; cells: (PlacedModule | null)[] } };
  ships: Record<ShipId, ShipState>; crew: Record<CrewId, { status: 'station' } | { status: 'aboard'; shipId: ShipId }>;
  missions: Record<MissionId, { completions: number; completedDay: number | null }>;
  objectives: Record<ObjectiveId, { completedDay: number | null }>;              // non-null = latched
}
interface PlacedModule { moduleId: ModuleId; cell: number; builtDay: number }      // cell = y*6+x
type ShipState = { status: 'docked' } | { status: 'away'; siteId: SiteId; missionId: MissionId;
  phase: 'outbound' | 'working' | 'returning'; daysRemaining: number; legDays: number; workDays: number };
interface Content { modules: Record<ModuleId, ModuleDef>; ships: Record<ShipId, ShipDef>; crew: Record<CrewId, CrewDef>;
  sites: Record<SiteId, SiteDef>; missions: Record<MissionId, MissionDef>; objectives: Record<ObjectiveId, ObjectiveDef>;
  rules: Rules; start: { resources: Cost; modules: { moduleId: ModuleId; cell: number }[] } }
interface ModuleDef { id: ModuleId; name: string; cost: Cost; inputs?: Cost; outputs?: Cost; capBonus?: Cost; housing?: number; desc: string }
interface ShipDef { id: ShipId; name: string; berths: number; cargoCap: number; travelFactor: number }
interface CrewDef { id: CrewId; name: string; role: RoleId; secondary: RoleId }
interface SiteDef { id: SiteId; name: string; kind: 'ice-belt' | 'ore-shoal' | 'trade-station' | 'derelict'; travelDays: number; fuelPerLeg: number }
interface MissionDef { id: MissionId; siteId: SiteId; name: string; repeatable: boolean; roles: RoleId[]; workDays: number; cost: Cost; reward: Cost; moraleDelta: number }
interface ObjectiveDef { id: ObjectiveId; name: string; desc: string; done: (state: GameState, content: Content) => boolean }
interface Rules { foodPerCrew: number; habitatSpace: number; baseCaps: Record<ResourceId, number>;
  morale: { start: number; fedCap: number; recDeckCap: number; low: number; minDispatch: number; fed: number; recDeck: number; starve: number; overcrowd: number; lowPenalty: number } }
```

Content rules: table insertion order is contract (ships iterate Sparrow then Bulwark; objectives evaluate in listed order). `validateContent` returns error strings; tests assert empty and cover unique ids, sane bounds, references, and role coverage. Home station: Kestrel Station. Rules and start: 6 crew, 1 food per crew/day, 6×4 grid, hab-pod houses 3; base caps ore 40 / ice 40 / parts 30 / food 40 / fuel 30 / scrip 100; morale starts 60, fed +1 toward 65, rec-deck +1 toward 80, starving −5, overcrowded −3, low threshold 25 (each positive output −1), dispatch floor 10. Start (after WP-1 numeric tuning): ore 10, ice 24, parts 14, food 30, fuel 24, scrip 20; cells 7 hab-pod, 8 hab-pod, 9 depot.

Modules (cost in parts; daily inputs → outputs): hab-pod 4, houses 3; depot 6, +20 cap to ore/ice/parts/food/fuel; hydro-farm 5, 1 ice → 6 food; fuel-still 5, 2 ice → 2 fuel; ore-smelter 5, 2 ore → 1 part; rec-deck 4, +1 morale/day while below 80.

Crew (id, name — primary/secondary role): mara-okafor Mara Okafor — pilot/quartermaster; idris-vale Idris Vale — engineer/miner; sunhee-park Sun-Hee Park — miner/engineer; tomas-brandt Tomas Brandt — quartermaster/pilot; nia-adeyemi Nia Adeyemi — medic/surveyor; ovid-sokolov Ovid Sokolov — surveyor/medic.

Ships: sparrow Sparrow — 2 berths, cargo 10, travel factor 1.0; bulwark Bulwark — 3 berths, cargo 18, travel factor 1.5 (legDays = max(1, ceil(travelDays × factor))). Mission duration = 2 × legDays + workDays; fuel cost = 2 × fuelPerLeg; cargo required = max(physical units in cost, physical units in reward); scrip is not cargo. Sites (base travel days / fuel per leg): ice-belt Kessler Ice Belt 2/1; ore-shoal Anvil Ore Shoal 2/1; trade-station Port Meridian 3/2; derelict The Drydock Wreck 4/2.

| Mission | Site | Repeatable | Roles needed | Work days | Cost at dispatch | Reward on return | Morale |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ice-run | ice-belt | yes | pilot, miner | 1 | — | ice 10 | +1 |
| ice-core | ice-belt | no | pilot, miner, surveyor | 2 | — | ice 14, scrip 10 | +3 |
| ore-haul | ore-shoal | yes | pilot, miner | 1 | — | ore 10 | +1 |
| ore-seam | ore-shoal | no | pilot, miner, engineer | 2 | — | ore 16 | +3 |
| trade-sell | trade-station | yes | pilot, quartermaster | 1 | ore 6 | scrip 24 | 0 |
| trade-buy | trade-station | yes | pilot, quartermaster | 1 | scrip 15 | parts 4, food 6 | 0 |
| trade-charter | trade-station | no | pilot, quartermaster | 2 | — | scrip 40 | +3 |
| derelict-recovery | derelict | no | pilot, engineer, medic | 2 | — | parts 8, ore 4, scrip 30 | +10 |

The 3-role / 12–16 cargo missions require Bulwark; trade-buy needs exactly 10 cargo. Objectives (latched; victory = all four): `obj-stockpile` ore ≥ 30 and ice ≥ 30 at settlement; `obj-foundry` grid holds ≥ 1 ore-smelter and ≥ 1 fuel-still; `obj-trade-lane` ≥ 1 completed mission at each of ice-belt, ore-shoal, trade-station; `obj-recovery` derelict-recovery completed and morale ≥ 70. Values are starter content: WP-1 may tune numbers, but id or shape changes return here.

## 5. Simulation API, dispatch rules, day tick

```ts
// src/sim/index.ts is the only import path for app, renderer, and tests
export function createInitialState(content: Content): GameState;
export function validateContent(content: Content): string[];
export function effectiveCaps(content: Content, cells: readonly (PlacedModule | null)[]): Record<ResourceId, number>;
export function checkBuild(state: GameState, content: Content, moduleId: ModuleId, cell: number): Rejection | null;
export function checkDispatch(state: GameState, content: Content, cmd: DispatchCommand): Rejection | null;
export function applyAction(state: GameState, content: Content, action: GameAction):
  { state: GameState; events: GameEvent[]; rejection?: Rejection };   // rejected => input ref, events []
export function advanceDay(state: GameState, content: Content): { state: GameState; events: GameEvent[] }; // victory => unchanged, no events
export function listMissionsForSite(content: Content, siteId: SiteId): MissionDef[];  // content order
export function saveGame(state: GameState, ui: UiSnapshot): SaveFileV1;
export function loadGame(raw: unknown, content: Content): { ok: true; save: SaveFileV1 } | { ok: false; error: LoadError };
export function runMigrations(raw: unknown, table?: MigrationTable): unknown;           // test seam for migration fixtures

type GameAction = { type: 'build'; moduleId: ModuleId; cell: number }
  | { type: 'dispatch'; shipId: ShipId; siteId: SiteId; missionId: MissionId; crewIds: CrewId[] };
type DispatchCommand = Omit<Extract<GameAction, { type: 'dispatch' }>, 'type'>;
type Rejection = { code: RejectCode; message: string };   // message is user-facing and displayed verbatim
type RejectCode = 'game-over' | 'ship-unavailable' | 'mission-unavailable' | 'site-mismatch'
  | 'crew-unavailable' | 'roles-unfilled' | 'berths-exceeded' | 'cargo-exceeded'
  | 'insufficient-resources' | 'morale-too-low' | 'cell-unavailable';
```

Dispatch accepts only if all hold, checked in this order: status playing; ship docked; mission exists for that site; one-time mission neither completed nor in flight on any ship (repeatable missions may run concurrently); every listed crew distinct and station-side; required roles coverable by distinct selected crew, each crew covering at most one role via primary or secondary; crew count ≤ berths; cargo required ≤ cargo cap; fuel plus mission cost affordable; morale ≥ 10. On accept: deduct fuel and cost, mark crew aboard, set ship away with computed `legDays`/`workDays`/`daysRemaining`, phase `outbound`; emit `dispatch`. There is no randomness: a mission succeeds because its constraints passed. Build accepts only if playing, cell an integer 0..23 and empty, cost affordable (module costs are parts only); no adjacency rule. On accept: deduct cost, place module with `builtDay`, emit `build`.

`advanceDay` settles the current `day` and returns `day + 1`; events carry the settled day. A mission dispatched on day d with total T days docks on the tick settling day d+T−1 and is available from day d+T. Input state is never mutated.

1. Upkeep: all six crew eat, including those away: consume `min(food, 6)`, deficit = 6 − consumed; emit `food.shortfall` if deficit > 0.
2. Production: scan cells 0..23 in order; a module runs only if all inputs are in stock. Consume inputs, add outputs, clamp to effective caps; earlier cells may starve later ones. While morale < 25, each positive output amount is reduced by 1 (min 0) before clamping. Overflow is discarded. Emit one aggregated `production` event if any module ran.
3. Ships, in table order (Sparrow, then Bulwark): decrement away ships' `daysRemaining`; if it reaches 0, dock, return crew to station, add reward clamped to caps, apply `moraleDelta`, emit `ship.arrived`; otherwise set phase from remaining (`≤ legDays` returning, `≤ legDays + workDays` working, else outbound).
4. Morale: deficit > 0 → −5; else if total housing < 6 → −3; else if morale < 65 → +1. Then if any rec-deck is on the grid and morale < 80 → +1. Clamp 0..100. No morale events; the value lives in state.
5. Objectives/victory: evaluate not-yet-latched objectives in content order; latch satisfied ones with `completedDay` and emit `objective.completed`; when all four are latched set `status = 'victory'` and emit `victory` once.
6. `day += 1`; return the new state plus events in emitted order.

```ts
type GameEvent =
  | { type: 'build'; day: number; moduleId: ModuleId; cell: number; cost: Cost }
  | { type: 'dispatch'; day: number; shipId: ShipId; siteId: SiteId; missionId: MissionId; crewIds: CrewId[]; fuelCost: number; days: number }
  | { type: 'food.shortfall'; day: number; deficit: number }
  | { type: 'production'; day: number; consumed: Cost; gained: Cost; overflow: Cost }
  | { type: 'ship.arrived'; day: number; shipId: ShipId; siteId: SiteId; missionId: MissionId; cargo: Cost; overflow: Cost; moraleDelta: number }
  | { type: 'objective.completed'; day: number; objectiveId: ObjectiveId }
  | { type: 'victory'; day: number };
```

Events are returned per call in deterministic order and kept only in app memory (log capped at 200 entries), not saved; loading clears the log.

## 6. Renderer interface

```ts
// src/render/types.ts — contract authored in WP-1, owned by WP-2 after landing
export type ViewMode = 'station' | 'sector';
export interface RenderCallbacks { onSelectShip(shipId: ShipId): void; onSelectSite(siteId: SiteId): void; onSelectCell(cell: number): void }
export interface RenderSnapshot {
  state: GameState;                 // read-only; the renderer must never mutate it
  view: ViewMode;
  dayFraction: number;              // [0, 1), progress through the current sim day; visual only
  selectedShipId: ShipId | null; selectedSiteId: SiteId | null; selectedCell: number | null;
  ghostModuleId: ModuleId | null;   // build preview on the station view
}
export interface GameRenderer {
  sync(snapshot: RenderSnapshot): void;  // draw one frame; no autonomous rAF or main loop
  resize(): void;                        // re-read canvas CSS size and DPR (cap 2)
  dispose(): void;                       // remove listeners/observers, dispose GPU resources, leave the canvas element
}
export function createRenderer(canvas: HTMLCanvasElement, content: Content, callbacks: RenderCallbacks): GameRenderer;
```

- Station view: voxel asteroid base plus the 6×4 pad; placed modules as distinct voxel clusters (hab-pod ring, depot tanks, hydro-farm greenhouse, fuel-still stacks, ore-smelter furnace, rec-deck with lit windows) from one shared BoxGeometry + `InstancedMesh` with per-instance colour; `ghostModuleId` preview and cell highlight; raycast to `onSelectCell`.
- Sector view: Kestrel Station plus four surrounding voxel set pieces — Kessler Ice Belt (ice shards), Anvil Ore Shoal (ore rocks), Port Meridian (small trade station), and The Drydock Wreck (broken hull) — connected by fixed routes. Sparrow and Bulwark render as small multi-voxel ships that move along the routes; pure `route.ts` maps `(shipState, dayFraction, content)` to progress/position; ship/site clicks call the callbacks. Both cameras fixed; no orbit controls. These voxel set pieces are the core visual deliverable, not flat markers.
- `sync` diffs against the previous snapshot and draws one frame; no geometry, material, or texture allocation after mount; bounded counts (24 cells, 2 ships, 4 sites, 1 ghost). All motion derives from `dayFraction`, never from renderer-owned timers; respect `prefers-reduced-motion` (freeze ambient motion) and never flash.
- Renderer owns a ResizeObserver and a `webglcontextlost` handler. `dispose()` removes listeners/observers, cancels pending work, disposes every GPU resource, and nulls references; the app owns the canvas and calls `dispose()` on unload and before replacing the renderer. `createRenderer` throws a typed `RenderInitError` when WebGL is unavailable; the app hides the canvas and shows a DOM notice while gameplay continues.
- Visuals live in renderer-local `visuals.ts` (`Record<ModuleId, ModuleVisual>` etc., exhaustiveness enforced by type + test), not in content. The renderer imports no app/ui code and never calls sim mutators. The dev-only preview at `/src/render/preview.html` lets WP-2 exercise states without the app.

## 7. UI and app controller

- `main.ts` builds the shell (top bar, scene canvas, station/sector panels, event log, overlays) with plain DOM and CSS in `src/styles/`. `controller.ts` holds `{ state, ui, log, renderer }` with `subscribe`, exposing only: `dispatch(action)`, `setSpeed`, `togglePause`, `setView`, `selectShip/site/cell`, `startBuild(moduleId)`, `save`, `load`, `advanceOnboarding`.
- Clock: rAF; `dt = min(now − last, 250ms)`; if playing and not paused, `accumulator += dt × speed`; when `accumulator ≥ 6000`, subtract 6000 and call `advanceDay` once (the dt clamp guarantees at most one tick per frame); `dayFraction = accumulator / 6000`. Pause freezes the accumulator; speed changes do not reset it; victory and load force pause. Load also replaces state/ui, clears the log, and syncs the renderer. The controller also exposes a manual “Advance day” action (`data-testid="step-day"`) that calls `advanceDay` once, resets `dayFraction` to 0, and works while paused; it is disabled on victory.
- UI reads state/content through sim helpers. Build buttons show cost and disable with `checkBuild`'s message. The dispatch panel offers ship, mission, crew checkboxes, and a live `checkDispatch` preview/reason plus submit. Every command gives visible feedback or the rejection reason.
- Policy UX: every core action keyboard-reachable with visible focus, no traps, `Esc` closes panels/overlays; never colour alone; palette tokens centralized with text contrast ≥ 4.5:1 and graphics ≥ 3:1; system font stack; layout from 1280×720 to 1920×1080; paused state clearly visible with reduced-motion support; polite `aria-live` for important sim alerts; semantic headings; icon-only buttons named. Saving over an existing slot asks for confirmation (`save-confirm`); save/load/quota/blocked-storage failures show `save-error` and stay non-fatal.
- Onboarding: 4 coach steps (resources/caps → build a module → dispatch a mission → objectives/victory), persisted as `onboarding { step, skipped }`; finishing or skipping hides it permanently.
- Required `data-testid`s (WP-3 emits, WP-4 consumes): `stage`, `day`, `morale`, `resource-<id>`, `pause-toggle`, `step-day`, `speed-1|2|4`, `view-station|view-sector`, `site-<siteId>`, `cell-<0..23>`, `build-<moduleId>`, `module-list`, `ship-<shipId>`, `mission-<missionId>`, `crew-<crewId>`, `dispatch-preview`, `dispatch-submit`, `dispatch-reason`, `objective-<objectiveId>`, `event-log`, `save-button`, `save-confirm`, `load-button`, `save-error`, `victory-overlay`, `onboarding-overlay`, `onboarding-next`, `onboarding-skip`.

## 8. Save schema and migration seam

```ts
// src/sim/save.ts — schema, SAVE_VERSION, migrations, determinism notes documented beside this code
interface SaveFileV1 { kind: 'beltwright-save'; saveVersion: 1; state: GameState; ui: UiSnapshot }
interface UiSnapshot { speed: 1 | 2 | 4; dayFraction: number; view: 'station' | 'sector'; selectedShipId: ShipId | null;
  selectedSiteId: SiteId | null; onboarding: { step: number; skipped: boolean } }
type LoadError = { code: 'save.malformed' | 'save.unsupported-version' | 'save.incompatible-content' | 'save.invalid'; message: string };
type MigrationTable = Record<number, (raw: Record<string, unknown>) => Record<string, unknown>>; // key = source saveVersion; pure old → new
const SAVE_VERSION = 1;
const MIGRATIONS: MigrationTable = {}; // empty at v1; first real entry lands with the first breaking state change
```

- Load order: envelope shape (`kind`, integer `saveVersion`) → if `saveVersion > SAVE_VERSION` fail `unsupported-version` → run migrations for each missing integer version → full validation. Validation covers state and ui shapes, finite integer quantities, resources within 0..effective cap, grid size and unique cells, known module/ship/crew/site/mission/objective ids against current content, crew-aboard and away-ship cross-references, phase/remaining consistency, `day ≥ 1`, morale 0..100, a one-time mission not both completed and in flight, `dayFraction` in [0, 1), and valid enum selections. Unknown content ids are `incompatible-content`, never dropped silently.
- Bump `SAVE_VERSION` for any `GameState`/`UiSnapshot` shape change in the same package and add a pure migration (or an explicit refusal) plus the old-version fixture under `src/sim/save/fixtures/`; v1 ships with `save-v1.json`. Content value tuning keeps ids stable so saves load; renaming or removing an id is content-incompatible and goes to the Lead.
- `paused` is not saved: loading resumes paused with the saved speed and `dayFraction`. No timestamps or clock data in the envelope. Persistence is fully serialized then one `setItem` write.
- Tests: v1 round-trip; malformed, future-version, wrong-kind, unknown-id, wrong-cap, NaN, and quota-failure cases; save → load → continue equals an uninterrupted run; same initial state + same command sequence produces identical state; migration of a synthetic v0 save through `runMigrations`.

## 9. Risks and non-goals

| Risk | Why it bites | Mitigation decided here |
| --- | --- | --- |
| Contract drift while WP-2/WP-3 run in parallel | merge breaks typing or the render seam | contracts frozen in WP-1; WP-3 injects a fake renderer; one `createRenderer` seam in `src/main.ts`; combined typecheck/build gate as soon as both land; changes via Lead |
| Renderer schedule risk | most visual work; nothing gameplay-critical depends on it | DOM parity makes the game playable and testable without canvas; fixed cameras, bounded instances, no particles; if WP-2 slips, the app shows a DOM notice and WP-3/WP-4 checks still pass |
| Wall clock leaking into outcomes | pause/tab-switch/test flakiness, irreproducible saves | purity guard test; only the app clock touches rAF; sim tests call `advanceDay`; E2E writes a sim-built save and drives DOM |
| Balance unproven | unwinnable or trivial POC | numbers are starting values; WP-1 owns a scripted-victory test (≤ 40 days) and tunes content values only; schema changes return to architecture-lead |
| Scope creep (combat, per-crew morale, camera controls, procgen, defeat) | WP-4 squeezed out or POC never closes | non-goals below and locked Lead decisions in section 1; anything new needs a Lead scope decision and a new package |
| Root files and package.json | merge conflicts, dependency drift, script renames | root configs, `index.html`, and `package.json` stay Lead-owned; lanes request changes through the Lead; WP-4 adds only new files; the script stays `e2e` |

Non-goals for the POC: combat or ship damage; crew death, skills, traits, or per-crew morale; random events, procedural generation, or difficulty settings; ship upgrades, fleet growth, or manual flight; multiple save slots, cloud saves, autosave, or separate mid-mission saves; content editor, mods, i18n, audio, mobile/touch, gamepad, orbit camera, minimap, or a 2D/WebGL-fallback renderer; canvas pixel or visual regression tests; backend, multiplayer, accounts; CI or deployment; a defeat/mutiny state; replay viewer; migrations beyond the seam plus fixtures. Runtime network calls, CDNs, remote fonts, and binary assets are out (policy).

## 10. Definition of done

**WP-1 — simulation, content, renderer contract, tests**
- Uses the Lead-owned scaffold as-is: no edits to `package.json`, `tsconfig.json`, Vite/Vitest configs, `index.html`, or `src/main.ts`; no new tsconfig flags, scripts, or dependencies. `npm run typecheck`, `npm test`, and `npm run build` green. No `any` or non-null assertions in sim/content.
- Content: `validateContent(CONTENT)` empty; tests prove rejection of bad references, negative costs, overlapping start cells, duplicate ids, roles no crew can fill, and unknown ids.
- Sim tests: initial state; every `RejectCode` reachable; role matching (primary, secondary, distinct crew); berth, cargo, fuel, and resource limits; one-time lock and repeatable concurrency; exact step order (upkeep → production → ships → morale → objectives); cap clamping and overflow; Bulwark rounding; starvation, overcrowding, rec-deck drift; objective latching and single victory; scripted victory in ≤ 40 days; determinism replay (same initial state + commands); save → load → continue equals uninterrupted; purity guard scanning `src/sim` and `src/content` for forbidden imports/globals (`three`, `src/app`, `src/ui`, `src/render`, storage, network, `Date`, `Math.random`, `performance`, timers, `window`, `document`).
- Contract: `src/render/types.ts` final; `src/render/index.ts` is a throwing stub; `src/sim/index.ts` exports exactly the section 5 surface; `save.ts` carries the determinism/save-version notes. Handoff lists content values tuned and deviations.

**WP-2 — Three.js renderer**
- `createRenderer` implements section 6; dev preview at `/src/render/preview.html` renders both views from sample states (docked, away, built modules, ghost preview) while sweeping `dayFraction`, including a reduced-motion run. Station modules, all four site set pieces, and both moving ships are visibly voxel-built in Chromium screenshots, not flat markers.
- Vitest covers route progress/position per phase, phase mapping, and visuals exhaustiveness. `npm run typecheck`, `npm test`, `npm run build` green.
- No app/ui imports; no GPU allocation inside `sync`; mount → dispose → remount leaves no console errors or leaked listeners; resize works; missing WebGL throws the typed error; ambient motion honors reduced-motion; no console warnings in normal play.

**WP-3 — DOM UI and app controller**
- Complete browser loop: build, dispatch with crew selection, clock ticks, manual step-day, arrival with cargo, objectives and victory, save/load, pause and 1×/2×/4× speed, onboarding, event log — all DOM-reachable with the required test ids and keyboard-operable (`Esc` closes panels), visible pause state, focus visible, overwrite confirmation, visible save failures.
- Controller Vitest tests with fake renderer/clock/storage: pause freezes accumulation; speed cadence; at most one tick per frame; victory and load auto-pause; rejected actions leave state and log unchanged; save → load restores state/ui; quota/blocked/corrupt saves show `save-error` and preserve the game; onboarding persists.
- `npm run typecheck`, `npm test`, `npm run build` green; `three` is imported only under `src/render`; no game rule lives outside `src/sim`/`src/content`. Handoff notes the manual play script and any added test ids.

**WP-4 — integration QA, E2E, docs**
- WP-4 owns `playwright.config.ts` (Chromium, one worker, fixed port, webServer `npm run preview -- --port 4173 --strictPort`); the Lead-owned `e2e` script runs it, so run `npm run build` first unless that script does. E2E constructs save fixtures in-test through the sim API and writes them into `localStorage`.
- E2E covers: fresh boot with visible canvas, no console/page errors or warnings; pause and speed; build a module and see caps/production change; submit a valid dispatch and see the ship return at 4× (fixture positioned near arrival); objective completion and victory overlay via scripted fixture; save → page reload → load restores; corrupt save rejected with the game intact; onboarding next/skip; keyboard-only build and dispatch; Esc closes a panel.
- README (replacing the demo text) covers commands, loop, controls, POC scope and non-goals, save-version support, dependency license notes, source layout, test ids; `docs/QA.md` records final check results and deferred defects with owners.
- Product defects found are reported to the Lead with a failing E2E repro for return to the owning package; WP-4 edits only its own paths (`playwright.config.ts`, `tests/e2e/**`, `docs/**`, `README.md`) unless the Lead widens scope.
- Final gate from a clean checkout, run twice: `npm run typecheck && npm test && npm run build && npm run e2e` green; built app loads offline with initial JS under about 2 MB gzipped and no runtime network calls.

## 11. Balance acceptance

Victory in ≤ 40 days and the starter numbers are the WP-1 acceptance target. WP-1's scripted victory reaches victory on settled day 30 with the tuned start values above. WP-1 may tune content values only; schema or id changes return to the Lead before implementation.
