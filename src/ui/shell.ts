import {
  CREW_IDS,
  GRID_CELL_COUNT,
  MISSION_IDS,
  MODULE_IDS,
  OBJECTIVE_IDS,
  RESOURCE_IDS,
  RESOURCE_NAMES,
  ROLE_NAMES,
  SITE_IDS,
  SHIP_IDS,
  type Content,
} from '../sim';
import { formatCost, formatRoleNames, formatSigned } from '../app/format';
import { escapeHtml } from './dom';
import { SITE_KIND_LABELS } from './labels';

export interface AppShell {
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  stage: HTMLElement;
  fallback: HTMLElement;
  fallbackDetail: HTMLElement;
  /** Cached `[data-ref]` lookup; throws when the static skeleton is incomplete. */
  ref(name: string): HTMLElement;
  /** Cached `[data-testid]` lookup; throws for unknown ids. */
  testEl(testId: string): HTMLElement;
}

function dayWord(count: number): string {
  return count === 1 ? 'day' : 'days';
}

/**
 * Build the static shell once. Fixed content tables make every control node
 * stable, so focus, keyboard shortcuts, and live regions survive re-renders;
 * bindApp only patches text, attributes, and the growing event log.
 */
export function createAppShell(root: HTMLElement, content: Content): AppShell {
  const esc = escapeHtml;

  const resourceChips = RESOURCE_IDS.map(
    (id) => `
        <li class="chip" data-testid="resource-${id}" data-resource="${id}">
          <span class="chip-name">${esc(RESOURCE_NAMES[id])}</span>
          <span class="chip-value"><span data-ref="res-val-${id}">0</span><span class="chip-sep">/</span><span data-ref="res-cap-${id}">0</span></span>
          <span class="chip-flag" data-ref="res-flag-${id}" hidden>FULL</span>
        </li>`,
  ).join('');

  const moduleCards = MODULE_IDS.map((moduleId) => {
    const def = content.modules[moduleId];
    return `
          <button type="button" class="module-card" data-testid="build-${moduleId}" data-action="build-module" data-module-id="${moduleId}" aria-pressed="false">
            <span class="module-head">
              <span class="module-name">${esc(def.name)}</span>
              <span class="module-cost">${esc(formatCost(def.cost, 'free'))}</span>
              <span class="module-selected" data-ref="mod-selected-${moduleId}" hidden>Selected</span>
            </span>
            <span class="module-desc">${esc(def.desc)}</span>
            <span class="module-reason" data-ref="mod-reason-${moduleId}" hidden></span>
          </button>`;
  }).join('');

  const padCells = Array.from(
    { length: GRID_CELL_COUNT },
    (_, index) => `
            <button type="button" class="pad-cell" data-testid="cell-${index}" data-action="select-cell" data-cell="${index}" aria-pressed="false" aria-label="Cell ${index}, empty">
              <span class="pad-cell-index" aria-hidden="true">${index}</span>
              <span class="pad-cell-label" data-ref="cell-label-${index}">·</span>
            </button>`,
  ).join('');

  const siteCards = SITE_IDS.map((siteId) => {
    const def = content.sites[siteId];
    return `
              <button type="button" class="site-card" data-testid="site-${siteId}" data-action="select-site" data-site-id="${siteId}" aria-pressed="false">
                <span class="card-head">
                  <span class="card-title">${esc(def.name)}</span>
                  <span class="card-kind">${esc(SITE_KIND_LABELS[def.kind])}</span>
                </span>
                <span class="card-meta">${def.travelDays} travel ${dayWord(def.travelDays)} · ${def.fuelPerLeg} fuel per leg</span>
                <span class="card-status" data-ref="site-status-${siteId}"></span>
              </button>`;
  }).join('');

  const missionCards = MISSION_IDS.map((missionId) => {
    const def = content.missions[missionId];
    const site = content.sites[def.siteId];
    const hasCost = RESOURCE_IDS.some((id) => (def.cost[id] ?? 0) > 0);
    const economics: string[] = [];
    if (hasCost) economics.push(`Cost: ${formatCost(def.cost)}`);
    economics.push(`Reward: ${formatCost(def.reward, 'none')}`);
    if (def.moraleDelta !== 0) economics.push(`Morale ${formatSigned(def.moraleDelta)}`);
    return `
              <button type="button" class="mission-card" data-testid="mission-${missionId}" data-action="select-mission" data-mission-id="${missionId}" aria-pressed="false">
                <span class="card-head">
                  <span class="card-title">${esc(def.name)}</span>
                  <span class="badge" data-ref="mission-state-${missionId}">${def.repeatable ? 'Repeatable' : 'One-time'}</span>
                </span>
                <span class="card-meta">${esc(site.name)} · ${esc(formatRoleNames(def.roles))} · ${def.workDays} work ${dayWord(def.workDays)}</span>
                <span class="card-meta">${esc(economics.join(' · '))}</span>
              </button>`;
  }).join('');

  const shipCards = SHIP_IDS.map((shipId) => {
    const def = content.ships[shipId];
    return `
              <button type="button" class="ship-card" data-testid="ship-${shipId}" data-action="select-ship" data-ship-id="${shipId}" aria-pressed="false">
                <span class="card-head">
                  <span class="card-title">${esc(def.name)}</span>
                  <span class="card-kind">${def.berths} berths · ${def.cargoCap} cargo</span>
                </span>
                <span class="card-status" data-ref="ship-status-${shipId}"></span>
              </button>`;
  }).join('');

  const crewOptions = CREW_IDS.map((crewId) => {
    const def = content.crew[crewId];
    return `
              <label class="crew-option">
                <input type="checkbox" data-testid="crew-${crewId}" data-crew-id="${crewId}" data-ref="crew-input-${crewId}" />
                <span class="crew-text">
                  <span class="crew-name">${esc(def.name)}</span>
                  <span class="crew-meta">
                    <span class="crew-roles">${esc(ROLE_NAMES[def.role])} / ${esc(ROLE_NAMES[def.secondary])}</span>
                    <span class="crew-status" data-ref="crew-status-${crewId}" hidden></span>
                  </span>
                </span>
              </label>`;
  }).join('');

  const objectiveItems = OBJECTIVE_IDS.map((objectiveId) => {
    const def = content.objectives[objectiveId];
    return `
              <li class="objective" data-testid="objective-${objectiveId}" data-ref="objective-${objectiveId}">
                <span class="objective-state" data-ref="objective-state-${objectiveId}">Open</span>
                <span class="objective-text">
                  <span class="objective-name">${esc(def.name)}</span>
                  <span class="objective-desc">${esc(def.desc)}</span>
                </span>
              </li>`;
  }).join('');

  const fleetRows = SHIP_IDS.map((shipId) => {
    const def = content.ships[shipId];
    return `
              <li class="fleet-row" data-testid="fleet-ship-${shipId}" data-ref="fleet-row-${shipId}">
                <span class="fleet-name">${esc(def.name)}</span>
                <span class="fleet-status" data-ref="fleet-status-${shipId}"></span>
              </li>`;
  }).join('');

  const crewRows = CREW_IDS.map((crewId) => {
    const def = content.crew[crewId];
    return `
              <li class="crew-status-row" data-testid="crew-status-${crewId}">
                <span class="crew-status-name">
                  <span class="crew-status-title">${esc(def.name)}</span>
                  <small>${esc(ROLE_NAMES[def.role])} / ${esc(ROLE_NAMES[def.secondary])}</small>
                </span>
                <span class="crew-status-text" data-ref="crew-status-text-${crewId}">At station</span>
              </li>`;
  }).join('');

  root.innerHTML = `
  <div class="app" data-ref="app" data-view="station" data-paused="true">
    <header class="topbar">
      <div class="topbar-main">
        <div class="brand">
          <span class="brand-glyph" aria-hidden="true">◈</span>
          <div class="brand-text">
            <h1 class="wordmark">BELTWRIGHT</h1>
            <p class="brand-sub">Kestrel Station</p>
          </div>
        </div>
        <div class="hud" role="group" aria-label="Station status">
          <div class="stat">
            <span class="stat-label">Day</span>
            <span class="stat-value" data-testid="day" data-ref="day">1</span>
          </div>
          <div class="stat stat-morale" data-ref="moraleStat" title="Morale">
            <span class="stat-label">Morale</span>
            <span class="stat-value"><span data-testid="morale" data-ref="morale">60</span><span class="stat-max">/100</span></span>
            <span class="badge" data-ref="moraleBadge" hidden></span>
          </div>
        </div>
        <div class="controls" role="group" aria-label="Game controls">
          <button type="button" class="btn btn-primary btn-pause" data-testid="pause-toggle" data-ref="pauseToggle" data-action="toggle-pause" aria-label="Resume simulation">
            <span class="btn-glyph" aria-hidden="true" data-ref="pauseGlyph">▶</span>
            <span data-ref="pauseLabel">Resume</span>
          </button>
          <div class="btn-group" role="group" aria-label="Simulation speed">
            <button type="button" class="btn btn-seg" data-testid="speed-1" data-action="set-speed" data-speed="1" aria-pressed="true" aria-label="Simulation speed 1×" title="Speed 1× (key 1)">1×</button>
            <button type="button" class="btn btn-seg" data-testid="speed-2" data-action="set-speed" data-speed="2" aria-pressed="false" aria-label="Simulation speed 2×" title="Speed 2× (key 2)">2×</button>
            <button type="button" class="btn btn-seg" data-testid="speed-4" data-action="set-speed" data-speed="4" aria-pressed="false" aria-label="Simulation speed 4×" title="Speed 4× (key 4)">4×</button>
          </div>
          <button type="button" class="btn btn-ghost" data-testid="step-day" data-ref="stepDay" data-action="step-day" title="Advance exactly one day (works while paused)">Advance day</button>
          <div class="btn-group" role="group" aria-label="Scene view">
            <button type="button" class="btn btn-seg" data-testid="view-station" data-action="set-view" data-view="station" aria-pressed="true">Station</button>
            <button type="button" class="btn btn-seg" data-testid="view-sector" data-action="set-view" data-view="sector" aria-pressed="false">Sector</button>
          </div>
          <button type="button" class="btn btn-ghost" data-testid="save-button" data-action="save" title="Save to this browser's single slot">Save</button>
          <button type="button" class="btn btn-ghost" data-testid="load-button" data-action="load" title="Load the browser save">Load</button>
          <button type="button" class="btn btn-ghost" data-testid="help-button" data-action="help" aria-label="Help and controls" title="Help and controls (H or ?)"><span class="btn-glyph" aria-hidden="true">?</span>Help</button>
          <button type="button" class="btn btn-victory" data-testid="victory-reopen" data-ref="victoryReopen" data-action="victory-reopen" hidden title="View the victory summary">Victory summary</button>
        </div>
      </div>
      <ul class="resource-strip" aria-label="Resources">${resourceChips}
      </ul>
    </header>

    <div class="alert-strip" data-ref="alertStrip">
      <span class="alert-label" aria-hidden="true">STATUS</span>
      <span class="alert-text" data-testid="sim-alert" data-ref="simAlert" role="status" aria-live="polite" aria-atomic="true"></span>
    </div>

    <div class="save-banner" data-ref="saveBanner" hidden>
      <p class="save-error" data-testid="save-error" data-ref="saveError" role="alert" hidden></p>
      <p class="save-status" data-testid="save-status" data-ref="saveStatus" role="status" hidden></p>
    </div>

    <main class="workspace">
      <aside class="panel panel-actions" aria-labelledby="actions-title">
        <h2 id="actions-title" class="panel-title" data-ref="actionsTitle">Station works</h2>
        <section class="station-panel" data-ref="stationPanel" aria-label="Station works">
          <h3 class="section-title">Build modules</h3>
          <p class="hint">Select a module, pick a free pad cell, then place it.</p>
          <div class="module-list" data-testid="module-list">${moduleCards}
          </div>
          <h3 class="section-title">Station pad <span class="section-note">6 × 4</span></h3>
          <div class="pad" role="group" aria-label="Station pad, 4 rows of 6 cells">${padCells}
          </div>
          <div class="build-console">
            <dl class="build-readout">
              <div><dt>Placing</dt><dd data-ref="buildSelected">No module selected</dd></div>
              <div><dt>Target</dt><dd data-ref="buildTarget">No cell selected</dd></div>
            </dl>
            <p class="feedback" data-testid="build-feedback" data-ref="buildFeedback" aria-live="polite"></p>
            <div class="button-row">
              <button type="button" class="btn btn-primary" data-testid="build-submit" data-ref="buildSubmit" data-action="build-submit" disabled>Place module</button>
              <button type="button" class="btn btn-ghost" data-testid="build-cancel" data-ref="buildCancel" data-action="build-cancel" disabled>Cancel build</button>
            </div>
          </div>
        </section>

        <section class="sector-panel" data-ref="sectorPanel" aria-label="Sector dispatch" hidden>
          <h3 class="section-title">Sites</h3>
          <p class="hint" data-ref="sitesFocus">Map focus: none</p>
          <div class="site-list">${siteCards}
          </div>
          <h3 class="section-title">Missions <span class="section-note" data-ref="missionScope">all sites</span></h3>
          <div class="mission-list">${missionCards}
          </div>
          <h3 class="section-title">Ship</h3>
          <div class="ship-list" role="group" aria-label="Choose a ship">${shipCards}
          </div>
          <h3 class="section-title">Crew <span class="section-note">selected explicitly</span></h3>
          <div class="crew-list">${crewOptions}
          </div>
          <div class="dispatch-console">
            <div class="preview" data-testid="dispatch-preview" data-ref="dispatchPreview">
              <p class="preview-summary" data-ref="dispatchSummary"></p>
              <p class="preview-reason" data-testid="dispatch-reason" data-ref="dispatchReason" aria-live="polite"></p>
            </div>
            <div class="button-row">
              <button type="button" class="btn btn-primary" data-testid="dispatch-submit" data-ref="dispatchSubmit" data-action="dispatch-submit" disabled>Dispatch mission</button>
              <button type="button" class="btn btn-ghost" data-testid="dispatch-clear" data-ref="dispatchClear" data-action="dispatch-clear" disabled>Clear selection</button>
            </div>
          </div>
        </section>
      </aside>

      <section class="center-column" aria-label="Scene and event log">
        <section class="stage" data-testid="stage" data-ref="stage" aria-label="Station scene">
          <canvas class="stage-canvas" data-testid="stage-canvas" data-ref="canvas" aria-hidden="true"></canvas>
          <div class="stage-fallback" data-testid="renderer-fallback" data-ref="rendererFallback" role="status" hidden>
            <p class="fallback-kicker">Renderer offline</p>
            <p class="fallback-title">3D scene unavailable</p>
            <p class="fallback-body">The station renderer could not start in this browser. Every action and status remains available in the panels around the stage.</p>
            <p class="fallback-detail" data-ref="rendererDetail"></p>
          </div>
          <div class="stage-hud stage-hud-top">
            <span class="stage-view" data-ref="stageView">Station view</span>
            <span class="stage-badge is-paused" data-testid="pause-badge" data-ref="pauseBadge">PAUSED</span>
          </div>
          <div class="stage-hud stage-hud-bottom">
            <span class="stage-hint" data-ref="stageHint"></span>
          </div>
          <div class="onboarding" data-testid="onboarding-overlay" data-ref="onboardingOverlay" role="dialog" aria-modal="false" aria-labelledby="onboarding-title" hidden>
            <p class="onboarding-progress" data-ref="onboardingProgress"></p>
            <h2 id="onboarding-title" class="onboarding-title" data-ref="onboardingTitle"></h2>
            <p class="onboarding-body" data-ref="onboardingBody"></p>
            <div class="button-row">
              <button type="button" class="btn btn-primary" data-testid="onboarding-next" data-ref="onboardingNext" data-action="onboarding-next">Next</button>
              <button type="button" class="btn btn-ghost" data-testid="onboarding-skip" data-action="onboarding-skip">Skip tour</button>
            </div>
            <p class="onboarding-esc-hint">Esc skips the tour.</p>
          </div>
        </section>

        <section class="panel log-panel" aria-labelledby="log-title">
          <div class="log-head">
            <h2 id="log-title" class="panel-title">Event log</h2>
            <span class="log-count" data-ref="logCount"></span>
          </div>
          <ol class="event-log" data-testid="event-log" data-ref="eventLog" aria-label="Event log"></ol>
        </section>
      </section>

      <aside class="panel panel-status" aria-label="Station status">
        <section class="status-section">
          <h2 class="panel-title">Objectives <span class="title-note" data-ref="objectivesProgress"></span></h2>
          <ol class="objective-list">${objectiveItems}
          </ol>
        </section>
        <section class="status-section">
          <h2 class="panel-title">Fleet</h2>
          <ul class="fleet-list">${fleetRows}
          </ul>
        </section>
        <section class="status-section">
          <h2 class="panel-title">Crew</h2>
          <ul class="crew-status-list">${crewRows}
          </ul>
        </section>
      </aside>
    </main>

    <div class="modal" data-testid="help-overlay" data-ref="helpOverlay" role="dialog" aria-modal="true" aria-labelledby="help-title" hidden>
      <div class="modal-card">
        <p class="eyebrow">Field manual</p>
        <h2 id="help-title">Running Kestrel Station</h2>
        <div class="help-grid">
          <section>
            <h3>Goal</h3>
            <p>Keep six crew fed and housed, build a working station, and finish all four objectives to secure Kestrel Station.</p>
          </section>
          <section>
            <h3>Each day</h3>
            <p>The crew eat, modules run in pad order, ships travel, and morale settles. One day takes 6 seconds at 1×; 2× and 4× run faster, and pause stops time.</p>
          </section>
          <section>
            <h3>Controls</h3>
            <ul class="plain-list">
              <li><strong>Advance day</strong> settles one day while paused or running.</li>
              <li><strong>Station / Sector</strong> switches the scene and the action panel.</li>
              <li><strong>Save / Load</strong> uses one browser slot; loading resumes paused.</li>
              <li><strong>Dispatch</strong> requires a docked ship, a mission, and explicitly selected crew.</li>
            </ul>
          </section>
          <section>
            <h3>Keys</h3>
            <ul class="plain-list">
              <li><kbd>Space</kbd> pause or resume</li>
              <li><kbd>1</kbd> <kbd>2</kbd> <kbd>4</kbd> simulation speed</li>
              <li><kbd>B</kbd> station build panel</li>
              <li><kbd>H</kbd> or <kbd>?</kbd> this help</li>
              <li><kbd>Esc</kbd> close panels and overlays</li>
            </ul>
          </section>
        </div>
        <p class="help-note">No autosave: use Save before leaving. Loading validates the whole save before replacing the current game.</p>
        <div class="button-row">
          <button type="button" class="btn btn-primary" data-testid="help-close" data-ref="helpClose" data-action="help-close">Close</button>
        </div>
      </div>
    </div>

    <div class="modal" data-testid="save-confirm-dialog" data-ref="saveDialog" role="dialog" aria-modal="true" aria-labelledby="save-dialog-title" hidden>
      <div class="modal-card modal-card-small">
        <p class="eyebrow">One save slot</p>
        <h2 id="save-dialog-title">Overwrite the existing save?</h2>
        <p>A saved game already exists in this browser. Overwriting replaces it.</p>
        <div class="button-row">
          <button type="button" class="btn btn-primary" data-testid="save-confirm" data-ref="saveConfirm" data-action="save-confirm">Overwrite save</button>
          <button type="button" class="btn btn-ghost" data-testid="save-cancel" data-ref="saveCancel" data-action="save-cancel">Cancel</button>
        </div>
      </div>
    </div>

    <div class="modal" data-testid="victory-overlay" data-ref="victoryOverlay" role="dialog" aria-modal="true" aria-labelledby="victory-title" hidden>
      <div class="modal-card victory-card">
        <p class="eyebrow">All objectives complete</p>
        <h2 id="victory-title">Kestrel Station secured</h2>
        <p class="victory-body" data-ref="victoryBody"></p>
        <p class="victory-stats" data-ref="victoryStats"></p>
        <div class="button-row">
          <button type="button" class="btn btn-primary" data-testid="victory-dismiss" data-ref="victoryDismiss" data-action="victory-dismiss">Continue viewing</button>
        </div>
      </div>
    </div>
  </div>`;

  const refCache = new Map<string, HTMLElement>();
  const testCache = new Map<string, HTMLElement>();

  function ref(name: string): HTMLElement {
    const cached = refCache.get(name);
    if (cached !== undefined) return cached;
    const found = root.querySelector<HTMLElement>(`[data-ref="${name}"]`);
    if (found === null) throw new Error(`Missing shell ref "${name}".`);
    refCache.set(name, found);
    return found;
  }

  function testEl(testId: string): HTMLElement {
    const cached = testCache.get(testId);
    if (cached !== undefined) return cached;
    const found = root.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
    if (found === null) throw new Error(`Missing shell test element "${testId}".`);
    testCache.set(testId, found);
    return found;
  }

  return {
    root,
    canvas: testEl('stage-canvas') as HTMLCanvasElement,
    stage: testEl('stage'),
    fallback: testEl('renderer-fallback'),
    fallbackDetail: ref('rendererDetail'),
    ref,
    testEl,
  };
}
