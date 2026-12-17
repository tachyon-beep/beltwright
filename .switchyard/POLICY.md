# Beltwright — Engineering & Content Policy

Advisory record of the Policy Lead; the Integration Lead decides. Applies to `main` and every lane branch. "The Expanse meets Dwarf Fortress" is internal pitch shorthand only — never product copy. Where this file and the Lead's direction differ, the Lead decides.

## Scope (POC)

**In scope**
- Browser-only, single-player voxel station management: build modules on a bounded station grid, manage ore, ice, parts, food, fuel, and scrip with storage caps and housing, track morale, and assign named crew by role to ship missions.
- Explicit day-based time; explicit Save/Load to one browser slot; a short objective chain ending in victory.
- Static build from `npm run build`; no backend, accounts, or runtime network access.
- Original sci-fi setting; procedural voxel visuals; desktop browser with keyboard and mouse.

**Out of scope unless the Lead re-plans**
- Multiplayer, server simulation, cloud saves, multiple save slots, autosave.
- Hand-authored 3D models, textures, audio, voice, localization, or other binary assets.
- Combat, crew death/skills/per-crew morale, random events, procedural generation, difficulty settings, ship upgrades or fleet growth, modding, mobile/touch.

**POC is done when** a new player can start, build, dispatch missions, manage resources and morale, reach victory, save, reload, and continue without errors, with all gates green.

## Determinism & Testability

- Keep the simulation in `src/sim/` (or the agreed equivalent) with no DOM, canvas, WebGL, storage, clock, timers, or network imports.
- The POC simulation is fully deterministic: same initial state + same ordered actions ⇒ same state. It contains no randomness; simulation and content logic must never call `Math.random()`.
- Time advances only through explicit day ticks (one tick = one day) driven by the app clock. Speed 1×/2×/4× changes ticks per second (6 s per day at 1×), never tick size or rules; pause stops ticks.
- Player actions are immediate, serializable sim commands (build, dispatch) applied through the simulation's rule checks, including while paused. UI and render code never mutate sim state directly and never duplicate rule validation.
- Use integers for resources, days, crew counts, and morale; the fractional day position is UI/visual state only and never affects rules.
- Content/table order and explicit keys determine iteration; object-key order, `Map`/`Set` iteration, or unstable sorts must never affect rules.
- Cosmetic animation may vary with frame timing, but it must never flow back into sim state.

Checklist:
- [ ] Sim rules covered by headless tests (no browser) under `npm test`.
- [ ] Determinism test: same initial state + same command sequence ⇒ identical state.
- [ ] Save → load → continue equals an uninterrupted run from the same state.
- [ ] Tests assert sim state/events and rejection reasons, not pixels or screenshots.
- [ ] A guard test shows sim/content import no DOM, storage, timers, clock, or network APIs.
- [ ] Speed changes ticks per second, never tick rules.

## Save Compatibility

- One save is one JSON-serializable object with an integer `saveVersion`, a save kind tag, the sim state, and the UI snapshot; the current version is a named constant beside the schema.
- Persistence is explicit Save and Load into one `localStorage` slot. There is no autosave and no second slot in the POC.
- Load validates before applying. Malformed, invalid, content-incompatible, and newer-than-supported saves are refused with a visible message; the current game stays intact and is never partially loaded.
- Migrations are pure old-save → new-save functions chained version by version. Each schema change ships with a migration (or an explicit refusal) and an old-save fixture in tests.
- Bump `saveVersion` in the same package as any breaking `GameState`/UI-shape change; never reuse a version number. Keep content ids stable — renaming or removing an id is content-incompatible and needs a Lead decision.
- Saves hold sim and UI state (speed, view, selections, onboarding), not wall-clock time; loading resumes paused. Serialize fully, then one `setItem` write; quota or blocked-storage failures are visible, non-fatal errors.
- Overwriting an occupied slot asks for confirmation. Once the demo is shared, keep the previous save version loadable via migration or refuse it clearly; document supported versions in the README.

## Quality Gates

Run in the lane worktree before handoff; repeat after syncing with a moved base:
- [ ] `npm run typecheck` passes.
- [ ] `npm test` passes; new or changed behaviour has coverage.
- [ ] `npm run build` passes and the built app loads cleanly.
- [ ] No new console errors or warnings during normal play.
- [ ] Exact commands and results are reported in the handoff.

A missing script is not a pass: add the script in the package that introduces the capability, or say so in the handoff. Do not land with a known failing gate.

- Runtime dependencies need the Lead's agreement; prefer platform APIs and small local code. Keep dev dependencies to typechecking, testing, building, and E2E only.
- No runtime network calls: no CDNs, remote fonts, telemetry, or analytics. The built app runs offline.
- Commit the lockfile; never commit `node_modules`, build output, caches, or `.switchyard/trees/`. Never hand-edit the lockfile.
- Working POC targets: smooth ~60 fps interaction on a typical laptop, initial JS under about 2 MB gzipped, and a built app that loads without console noise. If a feature threatens these, cut scope or ask the Lead — do not land it and promise to optimize later.

## Code Style

- TypeScript strict. Avoid `any` in sim/content code; do not silence errors with non-null assertions. Any suppression is local and commented.
- Keep the module boundaries: `src/content` imports nothing, `src/sim` imports only content, `src/render` imports only sim types/content and Three.js, and app/UI may import all three; nothing imports app/UI. Lane-owned paths follow the package plan in `.switchyard/ARCHITECTURE.md`.
- Model sim state, commands, and events as explicit types (command/event unions). Rule checks live once in the sim (`checkBuild`/`checkDispatch`-style); the UI shows their messages verbatim.
- Use the domain vocabulary: day, tick, module, crew, mission, morale, cap, and resources ore/ice/parts/food/fuel/scrip. Do not reintroduce power or air as separate resources.
- Comments explain constraints (determinism, save compatibility), not mechanics. Delete dead code and commented-out code; no TODOs without an owner.
- Match existing formatting; do not reformat files you do not own. Add no new linter/formatter stack for the POC unless the Lead asks.
- Validate at boundaries (load, input) with user-readable errors; invariant violations inside the sim may throw for tests.

## Accessibility & UX

- Every core action (build, select crew, dispatch, pause/speed, save/load, onboarding) is reachable by keyboard, with visible focus, no traps, and `Esc` closes panels. The canvas is decorative/optional; every action and status has a DOM equivalent, and Playwright never asserts pixels.
- Current day, speed, pause state, resources (against caps), morale, ships, and crew must be readable as text, not only via canvas, colour, or gauges.
- Never rely on colour alone; pair status colours with text, icon, or pattern. Target contrast ≥ 4.5:1 for text and ≥ 3:1 for UI graphics; centralize palette tokens in code.
- Respect `prefers-reduced-motion`; freeze ambient motion and never flash. Use a system font stack; body text readable at 1280×720 and layout scales to 1920×1080.
- Every command gives visible feedback or a reason it failed (e.g. not enough fuel, roles unfilled, no berth, storage cap) and rejected commands change nothing. Load/save errors appear in the UI, not only the console.
- Confirm overwriting an existing save. Give a short first-run onboarding hint; tooltips supplement visible labels.
- Give icon-only buttons accessible names; use semantic headings; use polite `aria-live` for important sim alerts without spam.

## Content & Asset Rules

- No external copyrighted material: no art, models, audio, fonts, code, names, lore, or UI copied from The Expanse, Dwarf Fortress, or any other source. All station, module, crew, ship, site, and mission names and text are original Beltwright content.
- No binary asset files for the POC (images, models, audio, fonts). Visuals are procedural: code-defined voxel geometry, a small code-defined palette, simple lighting; textures, if any, are generated in code. System fonts only. Audio is omitted.
- Names and descriptions are short and functional; skip lore dumps and franchise-adjacent naming.
- Content data (modules, ships, crew, sites, missions, objectives, rules, start state) lives in the content module, is typed, and is covered by validation tests (unique ids, valid references, sane bounds, role coverage). Content contains no randomness or clock access.
- Stable content ids are save-facing: tune values freely, but id or shape changes go to the Lead/architecture-lead first.
- Any code dependency requires a compatible license and a recorded license note if added. External assets need the Lead's explicit approval with source and license before landing — the default answer for the POC is no.
- Keep in-game text free of real-world brands, personal data, and tracking text. Language: English.

## Package Ownership & Merge Etiquette

- One package = one lane = one branch/worktree (e.g. `lane/WP-n` under `.switchyard/trees/WP-n`). Work only there; never edit the main checkout. Lanes never merge; the Lead merges in ATC order inside the booked window.
- Own the paths named in your brief. No drive-by edits, renames, reformatting, or dependency bumps outside your package. Shared files (package.json, app entry, shared types, design tokens) change only as the package plan says; keep diffs minimal and flag them in the handoff and to the Lead. Lane workers never edit another package's seam file; contract changes go through the Lead to architecture-lead.
- `package.json` and the lockfile have one editor at a time. Request new scripts or dependencies before editing; if two packages collide, the Lead resolves it at landing.
- Check `git status` before handoff; keep generated output, caches, and worktrees out of commits. Commit in small logical steps; never force-push shared refs or rewrite landed history.
- If the base moved, sync as the Lead directs, resolve conflicts in your own paths, rerun all gates, and report anything outside your paths.
- Handoff includes branch, tip, exact checks with results, product summary, known gaps, and any reviewer request. If blocked or held, stop and report early rather than working around the Lead.

## Documentation

- The README is the entry point: what Beltwright is, install/run/test/build/E2E commands, controls, POC scope and non-goals, save-version support, dependency license notes, and source layout. Update it in the package that changes those facts.
- Document the save schema, migrations, and the determinism model (day ticks, explicit commands, no randomness) beside the code that implements them; list determinism exceptions there too.
- This file is maintained by the Policy Lead and changed when the Lead asks; the Lead decides interpretations and exceptions. Architecture and structural decisions live in `.switchyard/ARCHITECTURE.md` (architecture-lead); policy defers to the Lead where they differ.
- Docs are part of "done" for any behaviour change. Prefer short notes close to the code over a large docs tree; no docs-only package unless the Lead plans it.
- Player-visible limitations belong in the README or UI, not only in commit messages.
