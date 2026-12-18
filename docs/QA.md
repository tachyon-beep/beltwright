# Beltwright — WP-4 Integration QA

Final acceptance record for the WP-4 integration/QA package, tested against the
WP-4 handoff tip. Scope: the built browser app, the Vitest suite, and the
Chromium Playwright journeys in `tests/e2e`.

## Environment

Tested 2026-12-18 on the WP-4 lane worktree.

| Item | Value |
| --- | --- |
| Host | WSL2 on Windows; Ubuntu 24.04.5 LTS; kernel `6.18.58.1-microsoft-standard-WSL2`; x86_64 |
| Node / npm | Node v24.24.0 / npm 11.21.3 |
| Playwright | `@playwright/test` 1.63.0; Chromium 153.0.8010.12 (revision 1243, headless shell), cached locally |
| WebGL | Headless Chromium WebGL2 via SwiftShader (software rendering) |
| App toolchain | TypeScript 7.0.2, Vite 8.4.4, Vitest 5.1.2, Three.js 0.187.0 |

No browser download or package installation is required on this machine. On a
fresh machine, run `npx playwright install chromium` once before
`npm run e2e`.

## Final gate

Commands were run from the WP-4 worktree root, after removing generated
`dist/`, `test-results/`, and `playwright-report/` output. The sequence was run
twice at the handoff tip; both runs passed with the results below.

```text
npm run typecheck   -> exit 0 (tsc --noEmit)
npm test            -> exit 0; 9 test files, 137 tests passed (~0.2 s)
npm run build       -> exit 0 (tsc --noEmit && vite build)
                       dist/index.html                    0.61 kB | gzip 0.36 kB
                       dist/assets/index-BVYTifvs.css     21.27 kB | gzip 4.93 kB
                       dist/assets/index-B2Ehmpre.js     644.58 kB | gzip 166.19 kB
npm run e2e         -> exit 0; 11 Playwright tests passed
```

`npm run e2e` is self-contained: its webServer command runs `npm run build`
and then serves the built `dist/` with
`node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4173 --strictPort`
(equivalent to `npm run preview -- --port 4173 --strictPort`, invoking Vite's
preview binary directly so server shutdown is immediate in this environment).
It uses one worker and the Chromium project only, with `--no-sandbox` and
`--disable-dev-shm-usage` launch args for the WSL/headless environment. No
production dependency or root config (`package.json`, lockfile, tsconfig,
Vite/Vitest config, `index.html`) was changed by WP-4.

Timing note: on this WSL2/SwiftShader host the Playwright run normally
finishes in roughly 50 seconds, but headless Chromium/preview teardown
occasionally delayed process exit by about two minutes in one of the two clean
runs. Both runs passed with the same 11 results; the delay is environmental
and does not affect test outcomes.

## What the Playwright journeys cover

Fixtures are constructed in-test through `src/sim` (`createInitialState`,
`applyAction`, `advanceDay`, `saveGame`) and written to the app's single
`localStorage` slot. Journeys advance time with the deterministic **Advance
day** control; they do not wait on the real-time clock.

### `tests/e2e/boot-onboarding.spec.ts`

- Fresh boot: onboarding visible at step 1 with `aria-modal="false"`; paused
  badge and Resume aria-label; canvas visible with a live WebGL2 context and
  non-zero size; renderer fallback hidden; no page errors or console
  errors/warnings; all requests stay on the preview origin with no fetch/XHR.
- Onboarding steps 1–4 via **Next**, final CTA reads **Finish tour**, then
  persists as finished through Save → reload → Load.
- **Skip tour** persists as skipped through Save → reload → Load.
- Pause/Resume toggles PAUSED/RUNNING labels; 1×/2×/4× controls update
  `aria-pressed` (mouse and `1` key); **Advance day** increments the day
  deterministically while remaining paused.

### `tests/e2e/build-dispatch.spec.ts`

- Mouse build of a Depot: build preview/reason states, resource deduction
  (parts 14 → 8), ore cap 60 → 80, pad cell accessible name, event-log line,
  and canvas/fallback state.
- Keyboard-only build: `B` focuses the first module, `Enter` selects it, Tab
  reaches cell 0 and then **Place module**, `Enter` places a Hab-Pod, focus
  advances to the next empty cell, parts 14 → 10, event log updates.
- Dispatch: Sector view, site selection and mission filtering (other-site
  missions hidden), mission/ship selection, roles-unfilled preview with
  disabled submit, explicit Mara Okafor + Idris Vale selection, Ready preview,
  submit, focus moves to the first docked ship, fuel 24 → 22, crew/ship status
  changes, five deterministic day steps to arrival on day 6, ice 24 → 34,
  cargo event text, crew back at station, and ship docked.

### `tests/e2e/save-load.spec.ts`

- First Save writes the v1 envelope without a confirmation dialog; a second
  Save opens the overwrite confirmation (`aria-modal="true"`, focus on
  **Overwrite save**, background inert, Tab wraps between the two buttons).
  Cancel leaves the stored day unchanged; confirm overwrites it.
- Reload and Load: state (day, parts, built module), UI (Sector view, selected
  site, 2× speed), and finished onboarding are restored; loading forces
  PAUSED; the event log is empty; a later live day step is then discarded by
  another Load.
- Refusals: invalid JSON, wrong `kind`, and newer `saveVersion` each show a
  visible `role="alert"` error; day, parts, and pad cell stay unchanged and
  **Advance day** still works afterwards.

### `tests/e2e/victory-accessibility.spec.ts`

- Near-victory fixture: the WP-1 scripted victory plan through day 29 plus the
  day-30 smelter and fuel-still builds, saved at day 30 with three objectives
  complete. After Load and one **Advance day**, the foundry objective latches
  and the run completes.
- Victory overlay: visible with `role="dialog"`/`aria-modal="true"`, focus on
  the dismiss button, background inert, Tab/Shift+Tab trapped, event-log
  victory line, goals 4/4.
- `Esc` dismisses the overlay and moves focus to **Victory summary**; `Enter`
  on that focused control reopens it; the dismiss button and `Esc` both close
  it. Reopening after visiting Sector view also works.
- Victory wording: pause control shows **Run complete** (aria-label
  `Run complete — station secured`) and is disabled; speed and Advance-day
  titles and disabled build-card tooltips/reason use run-complete copy; the
  dispatch panel says `The run is complete.`; no `Game over` wording remains in
  rendered text.
- Help: `H` opens the help dialog with `aria-modal="true"`, focus on Close,
  background inert, Tab/Shift+Tab trapped, `Esc` closes and restores focus to
  Help. View toggles switch the panel and stage; `B` switches to Station and
  focuses the first build module; `Esc` clears a pending module selection.

## Visual and layout review

The final built app was reviewed in Chromium at 1280×720. Screenshots from the
final build are committed under `docs/screenshots/` and embedded in the
README:

- `docs/screenshots/station.png` — day 17 mid-game station view with built modules
  and an away ship.
- `docs/screenshots/sector.png` — Sector view with voxel set pieces, route labels,
  ship markers, and site status.
- `docs/screenshots/dispatch.png` — Sector dispatch with site, mission, Bulwark, and
  explicitly selected crew showing the Ready preview.
- `docs/screenshots/victory.png` — victory overlay with the run-complete top-bar
  state and log entries behind it.

Layout measurements at 1280×720 show the fresh game fitting without panel
overflow (the build and status panels' content height equals their client
height), with the primary **Place module** control fully visible. The same
panels also fit at 1280×800 and 1920×1080 on the fresh state. Later states
with active ships, wrapped status rows, or per-card rejection reasons scroll
vertically inside the Station works and status panels; all text and controls
remain reachable and no primary action is hidden at the fresh 1280×720
layout.

The Three.js canvas rendered through SwiftShader; modules, site set pieces,
routes, ships, and labels were visible in the captured screenshots. The
headless GL driver emits `GL Driver Message ... GPU stall due to ReadPixels`
performance warnings on this machine. Those exact warnings are the only
console messages filtered by the E2E diagnostics helper; every other console
error/warning and every page error fails a journey.

## Policy/nice-to-have follow-ups completed

1. **Run-complete wording.** The sim's `game-over` rejection messages now say
   `The run is complete.` (the internal `RejectCode` id and state/schema names
   are unchanged). The UI uses run-complete/victory copy for the pause control,
   speed/Advance-day titles, build/dispatch disabled reasons, and module
   tooltips. Added sim assertions and E2E coverage.
2. **Dialog focus containment.** Help, overwrite confirmation, and victory
   overlays now set `aria-modal="true"`, make the rest of the app `inert`,
   trap Tab/Shift+Tab inside the active dialog, focus the primary control on
   open, and restore focus on close. The onboarding coach is explicitly
   non-modal (`aria-modal="false"`), keeping its background reachable while
   open.
3. **Onboarding final CTA.** `Start playing` was renamed to **Finish tour** and
   the final step states that the simulation stays paused until **Resume**.
4. **Informative text sizes.** Player-facing descriptions/statuses were raised
   from 8–9.5px toward 10–11px (module descriptions, card metadata/status,
   objective descriptions, fleet/crew statuses, event log, modal help
   headings) with small vertical spacing trims so the fresh 1280×720 layout
   still fits. Decorative pad indices remain 8px and are `aria-hidden`.

### Non-owned `src/**` files changed for the above

| File | Why |
| --- | --- |
| `src/sim/rules.ts` | Replaced the two player-facing `The game is over.` rejection messages with `The run is complete.`; the `game-over` code is unchanged. |
| `src/sim/sim.test.ts` | Added assertions for the new run-complete rejection message. |
| `src/ui/app.ts` | Run-complete victory labels/titles/reasons, onboarding CTA rename, modal focus trap and inert background, onboarding non-modal behavior. |
| `src/ui/shell.ts` | Added `aria-modal` values to the three true dialogs and the non-modal onboarding coach. |
| `src/ui/onboarding.ts` | Final onboarding copy notes the paused start after finishing. |
| `src/styles/app.css` | Raised informative font sizes and trimmed vertical spacing to preserve the 1280×720 fresh layout. |

No other non-owned files were modified.

## Known and deferred limitations

- **Scrollable panels at 1280×720 mid-game.** Long mission cards, active-ship
  statuses, and rejection reasons can make the left and right panels taller
  than the viewport; they scroll. The fresh state fits, and all controls and
  status text remain reachable.
- **No automated accessibility audit.** Keyboard paths, focus trapping,
  inertness, Escape handling, and aria-modal attributes are exercised by
  Playwright; there is no axe/WCAG automation or screen-reader test suite.
- **WebGL2 fallback is not exercised in Chromium E2E.** WebGL2 is available in
  the headless test browser. `RenderInitError` and the controller/renderer seam
  are covered by Vitest, and the DOM fallback markup exists, but a
  no-WebGL browser run is deferred.
- **Save support starts at v1.** The migration seam is present and unit-tested
  with synthetic v0 data, but no real older-version fixture or migration ships
  yet. Newer, malformed, invalid, and content-incompatible saves are refused.
- **No autosave or multiple slots.** Closing the tab without saving loses
  progress; quota/blocked-storage failures are visible and non-fatal in the
  controller tests and UI, but persistence is still best-effort local storage.
- **Software-rendered QA.** Screenshots and console diagnostics come from
  headless Chromium with SwiftShader on WSL2; real-GPU rendering appearance is
  not pixel-verified. Canvas pixels are deliberately not asserted.
- **Starter-content guard.** The `cargo-exceeded` rejection is implemented and
  unit-tested with a narrowed-hull content variant, but no role/berth-valid
  dispatch in the locked starter content exceeds a ship's cargo cap, so it is
  not reachable through normal play in this content set.
- **No real-time E2E waits.** Clock cadence and dayFraction accumulation are
  covered by Vitest with a fake clock; the browser journeys deliberately use
  **Advance day** for determinism.
- **Intermittent E2E teardown delay.** On this WSL2/SwiftShader host, one of
  two otherwise identical Playwright runs took about 3 minutes instead of
  ~50 seconds after all 11 tests had passed. It was process shutdown, not a
  test failure; see the timing note in "Final gate".
