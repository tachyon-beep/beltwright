# Beltwright

Beltwright is a single-player, browser-only voxel station-management POC set in
the asteroid belt. You run **Kestrel Station**: build modules on its 6×4 pad,
feed and house six named crew, and dispatch the ships *Sparrow* and *Bulwark*
on mining, trade, and recovery missions. Latch all four objectives to secure
the station and complete the run.

## Provenance

This repository is the output of a single **zero-shot prompt** run through
**Switch Yard**, the multi-agent integration-yard workflow. The prompt asked
for a simple browser voxel station-management POC — a station, surrounding
locations, and ships that travel between them — while exercising Switch Yard
end to end. The game was built from that one prompt with no human design or
implementation feedback while the yard ran.

Switch Yard staffed a Lead, an ATC, a Policy Lead, an Architecture Lead, and
three work lanes. They produced and landed four packages: simulation/content,
voxel renderer, DOM UI/controller, and integration QA/documentation. The run
spent **48.4M tokens** and finished with 137 unit tests and 11 browser E2E
journeys passing.

The design and engineering records for the process live in
`.switchyard/ARCHITECTURE.md` and `.switchyard/POLICY.md`; they are process
records, not required to play.

## Screenshots

These are 1280×720 captures from the final build. They are documentation only
and are not loaded by the app.

| Station view | Sector view |
| :---: | :---: |
| [![Beltwright station view: Kestrel Station mid-run](docs/screenshots/station.png)](docs/screenshots/station.png) | [![Beltwright sector view: Kestrel Station and four surrounding locations](docs/screenshots/sector.png)](docs/screenshots/sector.png) |
| **Station view** — Kestrel Station mid-run with built modules, an away ship, objectives, and event log. | **Sector view** — Kestrel Station and the four surrounding voxel locations, routes, ships, and labels. |
| [![Beltwright dispatch panel: explicit crew and ship selection](docs/screenshots/dispatch.png)](docs/screenshots/dispatch.png) | [![Beltwright victory overlay](docs/screenshots/victory.png)](docs/screenshots/victory.png) |
| **Dispatch** — explicit ship and crew selection with the live rule-check preview. | **Victory** — all four objectives complete, with the run-complete summary open. |

## Requirements

- Node.js 22 or newer and npm.
- A modern desktop browser. The 3D stage uses WebGL2; if WebGL2 is unavailable,
  the app shows a DOM notice and the entire game remains playable through the
  panels around the stage.

The built app makes no runtime network requests and uses no CDN, remote font,
or binary runtime asset. All in-game visuals are procedural voxels and CSS.
The screenshots under `docs/screenshots/` are documentation captures only.

## Quick start

```bash
npm install
npm run dev
```

Vite prints the local URL (normally `http://127.0.0.1:5173`).

For a production build served locally:

```bash
npm run build
npm run preview
```

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server on `127.0.0.1:5173`. |
| `npm run build` | `tsc --noEmit` followed by the production Vite build in `dist/`. |
| `npm run preview` | Serve the built app on `127.0.0.1:4173`. |
| `npm run typecheck` | Strict TypeScript check of `src`, `tests`, and config files. |
| `npm test` | Vitest unit and component tests (`137` tests). |
| `npm run test:watch` | Vitest watch mode. |
| `npm run e2e` | Playwright end-to-end suite. It builds, starts a strict preview on port 4173, and runs Chromium with one worker. |

For end-to-end tests on a fresh machine, install the pinned Chromium once:

```bash
npx playwright install chromium
# or, on a fresh Linux machine without browser libraries:
npx playwright install --with-deps chromium
```

The Playwright version (1.63.0) is recorded in `package-lock.json`; tests use
only the local preview origin.

## Controls

Everything is controllable with a mouse or keyboard; the 3D canvas is
decorative for gameplay and is an optional input path for selecting cells,
ships, and sites.

| Input | Action |
| --- | --- |
| **Pause / Resume** | Starts or stops the day clock. The game starts paused. |
| **1× / 2× / 4×** | Changes the day-tick rate; it never changes rules. One day is 6 seconds at 1×. |
| **Advance day** | Settles exactly one day immediately, whether paused or running. Disabled after the run is complete. |
| **Station / Sector** | Switches the 3D scene and the action panel. |
| **Module card → pad cell → Place module** | Builds a module with the mouse. The keyboard path is `B`, then `Tab`/`Enter` through modules, cells, and **Place module**. |
| **Site → mission → ship → crew → Dispatch mission** | Dispatches a mission. Crew are always selected explicitly; the preview shows the live rule check. |
| **Save / Load** | Writes or reads the single browser save slot. |
| **Help** | Opens the field manual. |

Keyboard shortcuts:

- `Space` — pause/resume (when focus is not on a control that uses Space and no modal is open)
- `1`, `2`, `4` — set simulation speed
- `B` — open the Station works and focus the first build module
- `H` or `?` — open Help
- `Esc` — close the active overlay, clear a pending build/dispatch selection, or skip the onboarding tour
- `Tab` / `Shift+Tab` — move focus; focus is trapped inside the Help, overwrite-confirmation, and victory dialogs

Onboarding is a four-step, explicitly non-modal coach. Its final button is
**Finish tour**; the simulation stays paused until you press **Resume**.

## Game loop

One tick is one day. The frame clock runs in `requestAnimationFrame` and clamps
long frames; speed changes how quickly days settle, not what they do.
Manual **Advance day** calls the same day-tick directly and is deterministic.

Each day settles in this order:

1. **Upkeep** — all six crew eat 1 food each, including crew away on ships.
2. **Production** — modules run in pad order (cell 0 to 23); earlier cells can
   consume inputs that later cells need. Outputs are clamped to storage caps
   and overflow is discarded.
3. **Ships** — away ships decrement remaining days; arrivals return crew, add
   rewards clamped to caps, apply mission morale, and mark the mission done.
4. **Morale** — starvation or overcrowding losses, or fed drift toward the fed
   cap; then a Rec Deck bonus while morale is below its cap.
5. **Objectives** — unlatched objectives are evaluated in content order; when
   all four are latched the run is complete.

There is no randomness, seed, or failure state. The simulation is pure,
immutable, serializable, and lives behind `src/sim`.

### Resources and caps

Six resources: **ore, ice, parts, food, fuel, scrip**. Base caps are ore 40,
ice 40, parts 30, food 40, fuel 30, scrip 100; each Depot adds 20 to ore, ice,
parts, food, and fuel. Scrip is never cargo. Start state: ore 10, ice 24,
parts 14, food 30, fuel 24, scrip 20; cells 7 and 8 hold Hab-Pods and cell 9
holds the starting Depot.

### Modules

| Module | Cost | Effect each day |
| --- | --- | --- |
| Hab-Pod | 4 parts | Houses 3 crew. |
| Depot | 6 parts | +20 cap to ore, ice, parts, food, and fuel. |
| Hydro-Farm | 5 parts | 1 ice → 6 food. |
| Fuel-Still | 5 parts | 2 ice → 2 fuel. |
| Ore-Smelter | 5 parts | 2 ore → 1 part. |
| Rec Deck | 4 parts | +1 morale while morale is below 80. |

Modules cost parts only. A module runs only when all of its inputs are in
stock. While morale is below 25, each positive production output is reduced
by 1 (minimum 0) before clamping.

### Crew, ships, and missions

The six crew each have a primary and a secondary role: Mara Okafor
(pilot/quartermaster), Idris Vale (engineer/miner), Sun-Hee Park
(miner/engineer), Tomas Brandt (quartermaster/pilot), Nia Adeyemi
(medic/surveyor), and Ovid Sokolov (surveyor/medic). A crew member covers at
most one required role per dispatch, via either role. Six crew require six
housing spaces; two Hab-Pods provide that at the start.

- **Sparrow** — 2 berths, 10 cargo, travel factor 1.0.
- **Bulwark** — 3 berths, 18 cargo, travel factor 1.5. Leg days are
  `max(1, ceil(travelDays × factor))`.

Sites are Kessler Ice Belt (ice-belt, 2 travel days, 1 fuel/leg), Anvil Ore
Shoal (ore-shoal, 2/1), Port Meridian (trade-station, 3/2), and The Drydock
Wreck (derelict, 4/2). Mission duration is `2 × legDays + workDays`; fuel cost
is `2 × fuelPerLeg`; required cargo is the larger of physical dispatch cost and
physical reward (scrip excluded). One-time missions lock while in flight and
after completion; repeatable missions may overlap. The Sector dispatch cards
show each mission's roles, work days, cost, reward, and morale change.

### Morale and victory

Morale starts at 60 (0–100 scale). With food and housing covered it drifts up
by 1 toward 65; a Rec Deck adds 1 toward 80. Food shortfall costs 5, housing
below the crew count costs 3 (not both), and dispatch requires morale of at
least 10. Running out of food or housing has no separate defeat state.

The four objectives latch once met and never un-latch:

- **Stockpile** — finish a day with at least 30 ore and 30 ice.
- **Foundry** — have an Ore-Smelter and a Fuel-Still on the grid.
- **Trade Lane** — complete a mission at the ice belt, the ore shoal, and Port
  Meridian.
- **Drydock Salvage** — complete Drydock Recovery and have morale of at least
  70 at settlement.

When the fourth objective latches, the run is complete: the victory summary
opens, the simulation pauses, the pause control reports **Run complete**, and
the speed and Advance-day controls are locked. Dismiss the summary with
**Continue viewing** or `Esc`; reopen it with **Victory summary**. Load a
saved game to play another run.

## Save and load

Saving is explicit and uses exactly one browser slot (`localStorage` key
`beltwright.save`). There is no autosave. Saving over an existing slot asks
for confirmation. Loading validates the complete envelope before replacing the
current game; a mismatch, corrupt file, newer version, or invalid state is
refused with a visible, non-fatal message and the live game is preserved.
Loading clears the event log, resets transient selections, and resumes paused
with the saved speed and day fraction.

The v1 envelope is:

```json
{
  "kind": "beltwright-save",
  "saveVersion": 1,
  "state": { "...": "complete sim GameState" },
  "ui": {
    "speed": 1,
    "dayFraction": 0,
    "view": "station",
    "selectedShipId": null,
    "selectedSiteId": null,
    "onboarding": { "step": 0, "skipped": false }
  }
}
```

- Supported schema: **v1 only**. `SAVE_VERSION` lives in `src/sim/save.ts`
  beside the schema and its migration seam. The migration table is empty at
  v1; an old save without a migration is refused clearly rather than guessed
  at. Future schema changes must bump the version and add a pure migration (or
  an explicit refusal) plus an old-version fixture.
- Saves contain no timestamps, wall-clock data, random state, or event log.
  `paused` is not saved; loading always resumes paused.
- Content ids are save-facing and stable. Numeric values may be tuned without
  invalidating a save; missing or unknown content ids are refused as
  content-incompatible.
- A blocked or full `localStorage` produces a visible error and does not
  interrupt the running game.

## Scope

**In scope for this POC**

- One deterministic station-management loop from fresh boot to a completed
  run: build modules, manage six resources and caps, feed and house six crew,
  dispatch *Sparrow* and *Bulwark* on eight missions to four sites, latch four
  objectives, and reach victory.
- A procedural Three.js voxel station and sector scene, DOM-equivalent
  controls and status, keyboard operation, explicit single-slot Save/Load,
  onboarding, help, event log, and responsive layout from 1280×720 to
  1920×1080.
- Offline build, Vitest unit/component coverage, and Playwright Chromium
  journeys against the built app.

**Out of scope (non-goals)**

Combat or ship damage; crew death, skills, traits, or per-crew morale; random
events, procedural generation, or difficulty settings; ship upgrades, fleet
growth, or manual flight; multiple save slots, cloud saves, autosave, or
mid-mission saves; a defeat/mutiny state; a content editor, mods, i18n,
audio, mobile/touch, gamepad, orbit camera, minimap, or a 2D/WebGL-fallback
renderer; backend, accounts, multiplayer, CI, or deployment; canvas pixel or
visual-regression tests. Runtime network calls, CDNs, remote fonts, and binary
runtime assets are excluded; the documentation screenshots live under
`docs/screenshots/`.

## Source layout

```text
src/content/    typed content tables, schema types, shared validation, role matching
src/sim/        pure deterministic sim, day tick, actions, objectives, save/load + fixtures
src/render/     Three.js renderer, procedural voxel visuals, labels, renderer contract + tests
src/app/        controller, frame clock, storage wrapper, display formatting
src/ui/         DOM shell, bindings, onboarding copy, labels, focus helpers
src/styles/     CSS tokens and layout/theme styles
src/main.ts     browser entry: shell, renderer, controller wiring
tests/e2e/      Playwright journeys, diagnostics helpers, sim-built fixtures
docs/           QA record and README screenshots
.switchyard/    architecture and policy records for the Switch Yard process
```

Build output (`dist/`), Playwright output (`test-results/`), and local review
artifacts (`.artifacts/`, `.switchyard/artifacts/`) are not committed. The
README screenshots are committed under `docs/screenshots/`.

## Tests and QA

- `npm test` runs Vitest under Node: content validation, the sim rules, every
  consequence of the day tick, dispatch/build checks, save/load and
  migrations, determinism/purity guards, renderer routes/visuals/contracts,
  controller behaviour with fake clock/renderer/storage, and formatting.
- `npm run e2e` runs the Chromium journeys in `tests/e2e/`: fresh boot,
  onboarding steps and skip, pause/speed/manual day stepping, mouse and
  keyboard-only building, dispatch and arrival, explicit Save/overwrite/reload/
  Load, corrupt/malformed/newer-save refusal, a sim-built near-victory fixture
  and victory overlay, Help/Esc, view switching, modal focus containment, and
  inert background checks. Tests use sim fixtures and **Advance day**, not
  real-time sleeps.
- The final gate results, environment (Ubuntu/WSL2, Node, Playwright, Chromium
  and SwiftShader), visual review notes, and known/deferred limitations are
  recorded in [`docs/QA.md`](docs/QA.md).

Stable DOM hooks (`data-testid`):

`stage`, `stage-canvas`, `renderer-fallback`, `day`, `morale`,
`resource-<ore|ice|parts|food|fuel|scrip>`, `pause-toggle`, `pause-badge`,
`step-day`, `speed-1|2|4`, `view-station|view-sector`, `site-<siteId>`,
`mission-<missionId>`, `ship-<shipId>`, `crew-<crewId>`,
`crew-status-<crewId>`, `fleet-ship-<shipId>`, `objective-<objectiveId>`,
`module-list`, `build-<moduleId>`, `build-submit`, `build-cancel`,
`build-feedback`, `cell-<0..23>`, `dispatch-preview`, `dispatch-reason`,
`dispatch-submit`, `dispatch-clear`, `event-log`, `sim-alert`, `save-button`,
`save-confirm-dialog`, `save-confirm`, `save-cancel`, `save-status`,
`save-error`, `load-button`, `help-button`, `help-overlay`, `help-close`,
`victory-overlay`, `victory-dismiss`, `victory-reopen`,
`onboarding-overlay`, `onboarding-next`, `onboarding-skip`.

## Dependency and license notes

Beltwright has one runtime dependency and uses local platform APIs for
everything else.

| Package | Tested version | License | Use |
| --- | --- | --- | --- |
| `three` | 0.187.0 | MIT | WebGL2 voxel rendering. |
| `@playwright/test` | 1.63.0 | Apache-2.0 | End-to-end browser tests. |
| `typescript` | 7.0.2 | Apache-2.0 | Strict typechecking. |
| `vite` | 8.4.4 | MIT | Dev server and production build. |
| `vitest` | 5.1.2 | MIT | Unit/component tests. |
| `@types/node`, `@types/three` | 26.6.12, 0.187.0 | MIT | Type declarations. |

Playwright downloads its own Chromium build for test runs on the developer's
machine; Chromium is not redistributed with Beltwright. No third-party art,
models, audio, fonts, or code from other games are included. The in-game
names, places, and text are original Beltwright content. See `docs/QA.md` for
the verified toolchain and environment.

## Known limitations

- This is a POC: one station, one save slot, one deterministic ruleset, no
  defeat state, and no mid-mission save. Closed tabs lose unsaved progress.
- The 3D stage requires WebGL2. Where it is unavailable, the DOM notice
  replaces the canvas and the game remains fully operable; there is no 2D
  canvas fallback.
- The renderer uses fixed station and sector cameras; there are no orbit,
  zoom, or pan controls. Motion is visual only and honors
  `prefers-reduced-motion`.
- Keyboard and focus paths are exercised by Playwright, but this POC does not
  include an automated WCAG/axe audit or full-screen-reader testing.
- Save format support begins at v1. Saves from future versions, or states
  referencing content ids that no longer exist, are refused rather than
  partially imported. No migration ships yet because no schema change has
  happened since v1.
- A blocked or full `localStorage` prevents persistence; the game shows the
  error and keeps running, but progress will not survive a reload until
  storage is available.
- The Playwright suite runs headless Chromium with software WebGL
  (SwiftShader) on this machine. Software rendering can emit a GL driver
  `ReadPixels` performance warning, which the E2E diagnostics filter because
  it is environmental; see `docs/QA.md`.
- Panel content scrolls at the 1280×720 minimum when missions and crew are
  mid-flight; every control and status remains reachable, and the fresh
  1280×720 layout has no clipped primary controls.

## Switch Yard records

The yard process records are in `.switchyard/`:

- `.switchyard/ARCHITECTURE.md` — accepted architecture, content schema, sim
  API, renderer contract, UI/save rules, package plan, and definition of done.
- `.switchyard/POLICY.md` — engineering, content, accessibility, and save
  policy.

Work was split across four packages (simulation/content, renderer, DOM UI/
controller, and integration QA). Worktree directories under
`.switchyard/trees/` are process-local and ignored by Git. None of these
records is needed to run the game.
