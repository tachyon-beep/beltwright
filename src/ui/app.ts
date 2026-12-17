import {
  CREW_IDS,
  GRID_CELL_COUNT,
  GRID_WIDTH,
  MISSION_IDS,
  MODULE_IDS,
  OBJECTIVE_IDS,
  RESOURCE_IDS,
  RESOURCE_NAMES,
  ROLE_NAMES,
  SHIP_IDS,
  SITE_IDS,
  checkBuild,
  checkDispatch,
  effectiveCaps,
  type Content,
  type CrewId,
  type MissionId,
  type ModuleId,
  type ShipId,
  type SiteId,
} from '../sim';
import { LOG_LIMIT, type AppController, type AppSnapshot } from '../app/controller';
import { LOG_KIND_LABELS, formatCost, formatCrewNames } from '../app/format';
import { escapeHtml, focusTestId, setHidden, setText } from './dom';
import { MODULE_SHORT_LABELS, SHIP_PHASE_LABELS, STAGE_HINTS, VIEW_LABELS } from './labels';
import { ONBOARDING_STEPS } from './onboarding';
import type { AppShell } from './shell';

export interface AppBindings {
  destroy(): void;
}

interface OverlayState {
  onboarding: boolean;
  victory: boolean;
  help: boolean;
  saveDialog: boolean;
}

const FOCUSABLE_SELECTOR =
  'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';

function dayWord(count: number): string {
  return count === 1 ? 'day' : 'days';
}

/**
 * Bind the controller to the static shell. The controller is the only owner
 * of sim state; this function patches the DOM from snapshots, handles UI-only
 * overlay state, and is the single keyboard/click entry point.
 */
export function bindApp(shell: AppShell, controller: AppController, content: Content): AppBindings {
  const root = shell.root;
  const appEl = shell.ref('app');

  let helpOpen = false;
  let saveDialogOpen = false;
  let victoryDismissed = false;
  let saveErrorText: string | null = null;
  let saveStatusText: string | null = null;
  let lastOverlays: OverlayState = {
    onboarding: false,
    victory: false,
    help: false,
    saveDialog: false,
  };
  let lastLogHtml: string | null = null;

  /** Only the true modals take focus and make the rest of the app inert. */
  function activeTrueModal(): HTMLElement | null {
    if (saveDialogOpen) return shell.ref('saveDialog');
    if (helpOpen) return shell.ref('helpOverlay');
    const snapshot = controller.getSnapshot();
    if (snapshot.state.status === 'victory' && !victoryDismissed) {
      return shell.ref('victoryOverlay');
    }
    return null;
  }

  function syncInert(): void {
    const modal = activeTrueModal();
    for (const child of Array.from(appEl.children)) {
      if (!(child instanceof HTMLElement)) continue;
      if (modal === null || child === modal) child.removeAttribute('inert');
      else child.setAttribute('inert', '');
    }
  }

  function focusableIn(container: HTMLElement): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
      (element) =>
        element.closest('[hidden]') === null &&
        !element.matches(':disabled') &&
        element.getAttribute('tabindex') !== '-1' &&
        element.getClientRects().length > 0,
    );
  }

  function trapFocus(event: KeyboardEvent, modal: HTMLElement): void {
    event.preventDefault();
    const focusable = focusableIn(modal);
    if (focusable.length === 0) return;
    const active = document.activeElement;
    const index = active instanceof HTMLElement ? focusable.indexOf(active) : -1;
    const nextIndex = event.shiftKey
      ? index <= 0
        ? focusable.length - 1
        : index - 1
      : index === -1 || index === focusable.length - 1
        ? 0
        : index + 1;
    focusable[nextIndex].focus();
  }

  function render(snapshot: AppSnapshot = controller.getSnapshot()): void {
    const { state, ui } = snapshot;
    const paused = snapshot.paused;
    const victory = state.status === 'victory';
    const playing = state.status === 'playing';
    const caps = effectiveCaps(content, state.station.grid.cells);

    appEl.dataset.view = ui.view;
    appEl.dataset.paused = String(paused);
    appEl.classList.toggle('is-paused', paused);
    appEl.classList.toggle('is-victory', victory);

    // ----- Top bar -----
    setText(shell.ref('day'), String(state.day));
    setText(shell.ref('morale'), String(state.station.morale));

    const moraleBadge = shell.ref('moraleBadge');
    let moraleBadgeText = '';
    let moraleTone: 'danger' | 'warn' | null = null;
    if (state.station.morale < content.rules.morale.minDispatch) {
      moraleBadgeText = 'DISPATCH LOCKED';
      moraleTone = 'danger';
    } else if (state.station.morale < content.rules.morale.low) {
      moraleBadgeText = 'LOW';
      moraleTone = 'warn';
    }
    setText(moraleBadge, moraleBadgeText);
    setHidden(moraleBadge, moraleBadgeText === '');
    moraleBadge.classList.toggle('is-danger', moraleTone === 'danger');
    moraleBadge.classList.toggle('is-warn', moraleTone === 'warn');
    shell.ref('moraleStat').title =
      `Morale ${state.station.morale} of 100. Dispatch needs at least ${content.rules.morale.minDispatch}; ` +
      `below ${content.rules.morale.low}, each positive production output is reduced by ${content.rules.morale.lowPenalty}.`;

    for (const resourceId of RESOURCE_IDS) {
      const current = state.station.resources[resourceId];
      const cap = caps[resourceId];
      setText(shell.ref(`res-val-${resourceId}`), String(current));
      setText(shell.ref(`res-cap-${resourceId}`), String(cap));
      const chip = shell.testEl(`resource-${resourceId}`);
      const full = current >= cap;
      chip.classList.toggle('is-full', full);
      setHidden(shell.ref(`res-flag-${resourceId}`), !full);
      chip.title = `${RESOURCE_NAMES[resourceId]}: ${current} of ${cap} storage cap`;
    }

    const pauseToggle = shell.testEl('pause-toggle') as HTMLButtonElement;
    pauseToggle.disabled = victory;
    let pauseGlyph = '❚❚';
    let pauseLabel = 'Pause';
    let pauseAria = 'Pause simulation';
    let pauseTitle = 'Pause the simulation (Space)';
    if (victory) {
      pauseGlyph = '✓';
      pauseLabel = 'Run complete';
      pauseAria = 'Run complete — station secured';
      pauseTitle = 'Run complete. Kestrel Station is secured; load a save to start another run.';
    } else if (paused) {
      pauseGlyph = '▶';
      pauseLabel = 'Resume';
      pauseAria = 'Resume simulation';
      pauseTitle = 'Resume the simulation (Space)';
    }
    setText(shell.ref('pauseGlyph'), pauseGlyph);
    setText(shell.ref('pauseLabel'), pauseLabel);
    pauseToggle.setAttribute('aria-label', pauseAria);
    pauseToggle.title = pauseTitle;

    for (const speed of [1, 2, 4] as const) {
      const button = shell.testEl(`speed-${speed}`) as HTMLButtonElement;
      button.setAttribute('aria-pressed', String(ui.speed === speed));
      button.disabled = victory;
      button.title = victory ? 'Run complete — speed controls are locked.' : `Speed ${speed}× (key ${speed})`;
    }
    for (const view of ['station', 'sector'] as const) {
      const button = shell.testEl(`view-${view}`) as HTMLButtonElement;
      button.setAttribute('aria-pressed', String(ui.view === view));
    }
    const stepDay = shell.testEl('step-day') as HTMLButtonElement;
    stepDay.disabled = victory;
    stepDay.title = victory
      ? 'Run complete — the day no longer advances.'
      : 'Advance exactly one day (works while paused)';
    setHidden(shell.ref('victoryReopen'), !victory);

    // ----- Stage labels -----
    setText(shell.ref('stageView'), VIEW_LABELS[ui.view]);
    setText(shell.ref('stageHint'), STAGE_HINTS[ui.view]);
    const pauseBadge = shell.ref('pauseBadge');
    pauseBadge.classList.remove('is-paused', 'is-running', 'is-victory');
    if (victory) {
      setText(pauseBadge, 'VICTORY');
      pauseBadge.classList.add('is-victory');
    } else if (paused) {
      setText(pauseBadge, 'PAUSED');
      pauseBadge.classList.add('is-paused');
    } else {
      setText(pauseBadge, 'RUNNING');
      pauseBadge.classList.add('is-running');
    }

    // ----- Action panel visibility -----
    const showStation = ui.view === 'station';
    setHidden(shell.ref('stationPanel'), !showStation);
    setHidden(shell.ref('sectorPanel'), showStation);
    setText(shell.ref('actionsTitle'), showStation ? 'Station works' : 'Sector dispatch');

    // ----- Station build panel -----
    const cells = state.station.grid.cells;
    const firstEmpty = cells.findIndex((cell) => cell === null);
    const ghostId = snapshot.ghostModuleId;
    const ghostDef = ghostId !== null ? content.modules[ghostId] : null;
    for (const moduleId of MODULE_IDS) {
      const moduleDef = content.modules[moduleId];
      let blockReason: string | null;
      if (firstEmpty === -1) {
        blockReason = playing
          ? 'The pad is full — no free cells.'
          : (checkBuild(state, content, moduleId, 0)?.message ?? 'The run is complete.');
      } else {
        blockReason = checkBuild(state, content, moduleId, firstEmpty)?.message ?? null;
      }
      const card = shell.testEl(`build-${moduleId}`) as HTMLButtonElement;
      const selected = ghostId === moduleId;
      card.disabled = blockReason !== null;
      card.setAttribute('aria-pressed', String(selected));
      card.classList.toggle('is-selected', selected);
      card.title = blockReason ?? `Select ${moduleDef.name} for placement.`;
      const reasonEl = shell.ref(`mod-reason-${moduleId}`);
      setText(reasonEl, blockReason ?? '');
      setHidden(reasonEl, blockReason === null);
      setHidden(shell.ref(`mod-selected-${moduleId}`), !selected);
    }

    const targetCell = snapshot.selectedCell;
    for (let cellIndex = 0; cellIndex < GRID_CELL_COUNT; cellIndex += 1) {
      const placed = cells[cellIndex] ?? null;
      const cellButton = shell.testEl(`cell-${cellIndex}`) as HTMLButtonElement;
      const selected = targetCell === cellIndex;
      cellButton.setAttribute('aria-pressed', String(selected));
      cellButton.classList.toggle('is-occupied', placed !== null);
      cellButton.classList.toggle('is-selected', selected);
      cellButton.classList.toggle(
        'is-ghost',
        placed === null && ghostId !== null && selected,
      );
      const moduleDef = placed !== null ? content.modules[placed.moduleId] : null;
      setText(
        shell.ref(`cell-label-${cellIndex}`),
        placed !== null ? MODULE_SHORT_LABELS[placed.moduleId] : '·',
      );
      const row = Math.floor(cellIndex / GRID_WIDTH) + 1;
      const column = (cellIndex % GRID_WIDTH) + 1;
      cellButton.setAttribute(
        'aria-label',
        `Cell ${cellIndex}, row ${row}, column ${column}: ${moduleDef !== null ? moduleDef.name : 'empty'}`,
      );
      cellButton.title =
        moduleDef !== null
          ? `${moduleDef.name} — built day ${placed !== null ? placed.builtDay : '?'}`
          : `Cell ${cellIndex} — empty`;
    }

    setText(shell.ref('buildSelected'), ghostDef !== null ? ghostDef.name : 'No module selected');
    let targetText = 'No cell selected';
    if (targetCell !== null) {
      targetText =
        `Cell ${targetCell} — row ${Math.floor(targetCell / GRID_WIDTH) + 1}, ` +
        `column ${(targetCell % GRID_WIDTH) + 1}`;
    }
    setText(shell.ref('buildTarget'), targetText);

    let feedbackText: string;
    let feedbackTone: 'info' | 'ok' | 'error' = 'info';
    let canBuild = false;
    if (!playing) {
      feedbackText = 'The run is complete.';
      feedbackTone = 'error';
    } else if (ghostId === null || ghostDef === null) {
      feedbackText =
        targetCell === null ? 'Select a module, then choose a pad cell.' : 'Select a module to place.';
    } else if (targetCell === null) {
      feedbackText = `Choose a pad cell for ${ghostDef.name}.`;
    } else {
      const rejection = checkBuild(state, content, ghostId, targetCell);
      if (rejection !== null) {
        feedbackText = rejection.message;
        feedbackTone = 'error';
      } else {
        feedbackText = `Ready: ${ghostDef.name} at cell ${targetCell} (${formatCost(ghostDef.cost, 'free')}).`;
        feedbackTone = 'ok';
        canBuild = true;
      }
    }
    const buildFeedback = shell.ref('buildFeedback');
    setText(buildFeedback, feedbackText);
    buildFeedback.classList.toggle('is-ok', feedbackTone === 'ok');
    buildFeedback.classList.toggle('is-error', feedbackTone === 'error');
    const buildSubmit = shell.ref('buildSubmit') as HTMLButtonElement;
    buildSubmit.disabled = !canBuild;
    buildSubmit.title = canBuild ? 'Place the selected module on the target cell.' : feedbackText;
    const buildCancel = shell.ref('buildCancel') as HTMLButtonElement;
    buildCancel.disabled = ghostId === null && targetCell === null;

    // ----- Sector panel -----
    const draft = snapshot.dispatch;
    const selectedSiteDef = ui.selectedSiteId !== null ? content.sites[ui.selectedSiteId] : null;
    setText(shell.ref('sitesFocus'), `Map focus: ${selectedSiteDef !== null ? selectedSiteDef.name : 'none'}`);

    for (const siteId of SITE_IDS) {
      const siteDef = content.sites[siteId];
      const card = shell.testEl(`site-${siteId}`) as HTMLButtonElement;
      const selected = ui.selectedSiteId === siteId;
      card.setAttribute('aria-pressed', String(selected));
      card.classList.toggle('is-selected', selected);
      card.title = selected
        ? `${siteDef.name} — map focus`
        : `Focus ${siteDef.name} on the sector map.`;
      const underway: string[] = [];
      for (const shipId of SHIP_IDS) {
        const shipState = state.ships[shipId];
        if (shipState.status === 'away' && shipState.siteId === siteId) {
          underway.push(
            `${content.ships[shipId].name}: ${content.missions[shipState.missionId].name}, ` +
              `${shipState.daysRemaining} ${dayWord(shipState.daysRemaining)} left`,
          );
        }
      }
      const siteStatus = shell.ref(`site-status-${siteId}`);
      setText(siteStatus, underway.length === 0 ? '' : `Underway — ${underway.join(' · ')}`);
      setHidden(siteStatus, underway.length === 0);
    }

    const siteFilterId = ui.selectedSiteId;
    const siteFilterDef = selectedSiteDef;
    setText(
      shell.ref('missionScope'),
      siteFilterDef !== null ? `at ${siteFilterDef.name}` : 'all sites',
    );
    for (const missionId of MISSION_IDS) {
      const missionDef = content.missions[missionId];
      const missionState = state.missions[missionId];
      const completed = missionState.completions > 0;
      const inFlightShips = SHIP_IDS.filter((shipId) => {
        const shipState = state.ships[shipId];
        return shipState.status === 'away' && shipState.missionId === missionId;
      }).map((shipId) => content.ships[shipId].name);
      let badge: string;
      let disabled: boolean;
      if (missionDef.repeatable) {
        const bits = ['Repeatable'];
        if (inFlightShips.length > 0) bits.push(`in flight (${inFlightShips.join(', ')})`);
        else if (completed) bits.push(`done ${missionState.completions}×`);
        badge = bits.join(' · ');
        disabled = !playing;
      } else if (completed) {
        badge =
          missionState.completedDay !== null
            ? `Completed day ${missionState.completedDay}`
            : 'Completed';
        disabled = true;
      } else if (inFlightShips.length > 0) {
        badge = `In flight — ${inFlightShips.join(', ')}`;
        disabled = true;
      } else {
        badge = 'One-time';
        disabled = !playing;
      }
      const card = shell.testEl(`mission-${missionId}`) as HTMLButtonElement;
      const selected = draft.missionId === missionId;
      setHidden(card, siteFilterId !== null && missionDef.siteId !== siteFilterId);
      card.setAttribute('aria-pressed', String(selected));
      card.classList.toggle('is-selected', selected);
      card.disabled = disabled;
      card.title = disabled ? badge : `Select ${missionDef.name} for dispatch.`;
      setText(shell.ref(`mission-state-${missionId}`), badge);
    }

    for (const shipId of SHIP_IDS) {
      const shipDef = content.ships[shipId];
      const shipState = state.ships[shipId];
      const card = shell.testEl(`ship-${shipId}`) as HTMLButtonElement;
      const selected = draft.shipId === shipId;
      const docked = shipState.status === 'docked';
      card.setAttribute('aria-pressed', String(selected));
      card.classList.toggle('is-selected', selected);
      card.disabled = !playing || !docked;
      let statusText: string;
      if (docked) {
        statusText = playing ? 'Docked — ready for dispatch.' : 'Docked.';
      } else {
        statusText =
          `Away — ${content.missions[shipState.missionId].name} at ` +
          `${content.sites[shipState.siteId].name}; ${SHIP_PHASE_LABELS[shipState.phase].toLowerCase()}, ` +
          `${shipState.daysRemaining} ${dayWord(shipState.daysRemaining)} remaining.`;
      }
      setText(shell.ref(`ship-status-${shipId}`), statusText);
      card.title = card.disabled ? statusText : `Select ${shipDef.name} for dispatch.`;
    }

    for (const crewId of CREW_IDS) {
      const crewDef = content.crew[crewId];
      const crewState = state.crew[crewId];
      const input = shell.ref(`crew-input-${crewId}`) as HTMLInputElement;
      const selected = draft.crewIds.includes(crewId);
      if (input.checked !== selected) input.checked = selected;
      const aboard = crewState.status !== 'station';
      input.disabled = !playing || aboard;
      const option = input.closest<HTMLElement>('.crew-option');
      if (option !== null) {
        option.classList.toggle('is-selected', selected);
        option.classList.toggle('is-disabled', input.disabled);
      }
      const crewStatusEl = shell.ref(`crew-status-${crewId}`);
      if (crewState.status === 'station') {
        setText(crewStatusEl, '');
        setHidden(crewStatusEl, true);
      } else {
        setText(crewStatusEl, `Aboard ${content.ships[crewState.shipId].name}`);
        setHidden(crewStatusEl, false);
      }
      input.title = `Select ${crewDef.name} (${ROLE_NAMES[crewDef.role]} / ${ROLE_NAMES[crewDef.secondary]}) for the dispatch.`;
    }

    const shipDef = draft.shipId !== null ? content.ships[draft.shipId] : null;
    const missionDef = draft.missionId !== null ? content.missions[draft.missionId] : null;
    let summary: string;
    if (shipDef !== null && missionDef !== null) {
      summary =
        `${shipDef.name} → ${missionDef.name} at ${content.sites[missionDef.siteId].name} · ` +
        `crew: ${formatCrewNames(draft.crewIds, content)}`;
    } else if (shipDef !== null) {
      summary = `${shipDef.name} · choose a mission.`;
    } else if (missionDef !== null) {
      summary = `${missionDef.name} · choose a ship.`;
    } else {
      summary = 'No ship or mission selected.';
    }

    let reason: string;
    let ready = false;
    if (shipDef !== null && missionDef !== null) {
      const rejection = checkDispatch(state, content, {
        shipId: shipDef.id,
        siteId: missionDef.siteId,
        missionId: missionDef.id,
        crewIds: draft.crewIds,
      });
      if (rejection === null) {
        reason = 'Ready to launch.';
        ready = true;
      } else {
        reason = rejection.message;
      }
    } else if (!playing) {
      reason = 'The run is complete.';
    } else if (shipDef === null && missionDef === null) {
      reason = 'Choose a ship and a mission.';
    } else if (shipDef === null) {
      reason = 'Choose a ship.';
    } else {
      reason = 'Choose a mission.';
    }
    setText(shell.ref('dispatchSummary'), summary);
    const dispatchReason = shell.ref('dispatchReason');
    setText(dispatchReason, reason);
    dispatchReason.classList.toggle('is-ready', ready);
    const dispatchSubmit = shell.ref('dispatchSubmit') as HTMLButtonElement;
    dispatchSubmit.disabled = !ready;
    dispatchSubmit.title = ready ? 'Dispatch the selected ship and crew.' : reason;
    const dispatchClear = shell.ref('dispatchClear') as HTMLButtonElement;
    dispatchClear.disabled =
      shipDef === null && missionDef === null && draft.crewIds.length === 0;

    // ----- Status panel -----
    let completedObjectives = 0;
    for (const objectiveId of OBJECTIVE_IDS) {
      const completedDay = state.objectives[objectiveId].completedDay;
      const completed = completedDay !== null;
      if (completed) completedObjectives += 1;
      const item = shell.ref(`objective-${objectiveId}`);
      item.classList.toggle('is-complete', completed);
      setText(
        shell.ref(`objective-state-${objectiveId}`),
        completed ? `Complete — day ${completedDay}` : 'Open',
      );
      item.title = content.objectives[objectiveId].desc;
    }
    setText(
      shell.ref('objectivesProgress'),
      `${completedObjectives} / ${OBJECTIVE_IDS.length} complete`,
    );

    for (const shipId of SHIP_IDS) {
      const shipState = state.ships[shipId];
      const row = shell.ref(`fleet-row-${shipId}`);
      row.classList.toggle('is-away', shipState.status === 'away');
      let text: string;
      if (shipState.status === 'docked') {
        text = 'Docked at Kestrel Station.';
      } else {
        const aboard = CREW_IDS.filter((crewId) => {
          const crewState = state.crew[crewId];
          return crewState.status === 'aboard' && crewState.shipId === shipId;
        }).map((crewId) => content.crew[crewId].name);
        text =
          `Away — ${content.missions[shipState.missionId].name} at ` +
          `${content.sites[shipState.siteId].name}; ${SHIP_PHASE_LABELS[shipState.phase].toLowerCase()}, ` +
          `${shipState.daysRemaining} ${dayWord(shipState.daysRemaining)} left.` +
          (aboard.length > 0 ? ` Crew: ${aboard.join(', ')}.` : '');
      }
      setText(shell.ref(`fleet-status-${shipId}`), text);
    }

    for (const crewId of CREW_IDS) {
      const crewState = state.crew[crewId];
      let text: string;
      if (crewState.status === 'station') {
        text = 'At station';
      } else {
        const shipState = state.ships[crewState.shipId];
        const shipName = content.ships[crewState.shipId].name;
        text =
          shipState.status === 'away'
            ? `Aboard ${shipName} — ${content.missions[shipState.missionId].name}`
            : `Aboard ${shipName}`;
      }
      setText(shell.ref(`crew-status-text-${crewId}`), text);
    }

    // ----- Event log (app memory, rendered newest at the bottom) -----
    const log = snapshot.log;
    const logHtml =
      log.length === 0
        ? '<li class="log-empty">No events yet. Advance a day or place a module.</li>'
        : log
            .map(
              (entry) =>
                `<li class="log-entry log-${entry.kind}"><span class="log-day">D${entry.day}</span>` +
                `<span class="log-kind">${LOG_KIND_LABELS[entry.kind]}</span>` +
                `<span class="log-text">${escapeHtml(entry.text)}</span></li>`,
            )
            .join('');
    const logEl = shell.ref('eventLog');
    if (logHtml !== lastLogHtml) {
      const nearBottom = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 24;
      logEl.innerHTML = logHtml;
      if (lastLogHtml === null || nearBottom) logEl.scrollTop = logEl.scrollHeight;
      lastLogHtml = logHtml;
    }
    setText(shell.ref('logCount'), `${log.length} of ${LOG_LIMIT} entries`);

    // ----- Status strip and save messages -----
    setText(shell.ref('simAlert'), snapshot.alert);
    shell.ref('alertStrip').title = snapshot.alert;
    setText(shell.ref('saveError'), saveErrorText ?? '');
    setHidden(shell.ref('saveError'), saveErrorText === null);
    setText(shell.ref('saveStatus'), saveStatusText ?? '');
    setHidden(shell.ref('saveStatus'), saveStatusText === null);
    setHidden(shell.ref('saveBanner'), saveErrorText === null && saveStatusText === null);

    // ----- Overlays -----
    appEl.dataset.onboarding = String(snapshot.onboardingOpen);
    setHidden(shell.ref('helpOverlay'), !helpOpen);
    setHidden(shell.ref('saveDialog'), !saveDialogOpen);
    const onboardingOpen = snapshot.onboardingOpen;
    setHidden(shell.ref('onboardingOverlay'), !onboardingOpen);
    if (onboardingOpen) {
      const stepIndex = Math.min(
        Math.max(ui.onboarding.step, 0),
        ONBOARDING_STEPS.length - 1,
      );
      const step = ONBOARDING_STEPS[stepIndex];
      setText(
        shell.ref('onboardingProgress'),
        `Step ${stepIndex + 1} of ${ONBOARDING_STEPS.length}`,
      );
      setText(shell.ref('onboardingTitle'), step.title);
      setText(shell.ref('onboardingBody'), step.body);
      setText(
        shell.ref('onboardingNext'),
        stepIndex === ONBOARDING_STEPS.length - 1 ? 'Finish tour' : 'Next',
      );
    }

    const victoryOpen = victory && !victoryDismissed;
    setHidden(shell.ref('victoryOverlay'), !victoryOpen);
    if (victoryOpen) {
      setText(
        shell.ref('victoryBody'),
        'Every objective is complete. The crew is safe, the pad is productive, and the trade lane is open. Kestrel Station is secure.',
      );
      setText(
        shell.ref('victoryStats'),
        `Day ${state.day} · morale ${state.station.morale} · ${completedObjectives} of ${OBJECTIVE_IDS.length} objectives complete`,
      );
    }

    // ----- Focus the primary control when a dialog/overlay newly opens -----
    if (saveDialogOpen && !lastOverlays.saveDialog) {
      focusTestId(root, 'save-confirm');
    } else if (helpOpen && !lastOverlays.help) {
      focusTestId(root, 'help-close');
    } else if (victoryOpen && !lastOverlays.victory) {
      focusTestId(root, 'victory-dismiss');
    } else if (onboardingOpen && !lastOverlays.onboarding) {
      focusTestId(root, 'onboarding-next');
    }
    lastOverlays = {
      onboarding: onboardingOpen,
      victory: victoryOpen,
      help: helpOpen,
      saveDialog: saveDialogOpen,
    };
    syncInert();
  }

  function focusFirstBuildModule(): void {
    for (const moduleId of MODULE_IDS) {
      if (focusTestId(root, `build-${moduleId}`)) return;
    }
    focusTestId(root, 'view-station');
  }

  function focusFirstMission(): void {
    for (const missionId of MISSION_IDS) {
      if (focusTestId(root, `mission-${missionId}`)) return;
    }
    focusTestId(root, 'view-sector');
  }

  function focusFirstDockedShip(): void {
    for (const shipId of SHIP_IDS) {
      if (focusTestId(root, `ship-${shipId}`)) return;
    }
    focusTestId(root, 'view-sector');
  }

  function clearBuildSelection(): void {
    controller.startBuild(null);
    controller.selectCell(null);
    focusFirstBuildModule();
  }

  function clearDispatchSelection(): void {
    controller.clearDispatch();
    focusFirstMission();
  }

  function handleEscape(event: KeyboardEvent): void {
    if (saveDialogOpen) {
      saveDialogOpen = false;
      render();
      focusTestId(root, 'save-button');
      event.preventDefault();
      return;
    }
    if (helpOpen) {
      helpOpen = false;
      render();
      focusTestId(root, 'help-button');
      event.preventDefault();
      return;
    }
    const snapshot = controller.getSnapshot();
    if (snapshot.state.status === 'victory' && !victoryDismissed) {
      victoryDismissed = true;
      render();
      focusTestId(root, 'victory-reopen');
      event.preventDefault();
      return;
    }
    if (snapshot.onboardingOpen) {
      controller.skipOnboarding();
      focusTestId(root, 'pause-toggle');
      event.preventDefault();
      return;
    }
    const hasBuild = snapshot.ghostModuleId !== null || snapshot.selectedCell !== null;
    const hasDispatch =
      snapshot.dispatch.shipId !== null ||
      snapshot.dispatch.missionId !== null ||
      snapshot.dispatch.crewIds.length > 0;
    if (snapshot.ui.view === 'sector') {
      if (hasDispatch) {
        clearDispatchSelection();
        event.preventDefault();
        return;
      }
      if (hasBuild) {
        clearBuildSelection();
        event.preventDefault();
        return;
      }
    } else {
      if (hasBuild) {
        clearBuildSelection();
        event.preventDefault();
        return;
      }
      if (hasDispatch) {
        clearDispatchSelection();
        event.preventDefault();
        return;
      }
    }
  }

  function handleClick(event: MouseEvent): void {
    const target =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>('[data-action]')
        : null;
    if (target === null || !root.contains(target)) return;
    const action = target.dataset.action;
    const victoryOverlayOpen =
      !victoryDismissed && controller.getSnapshot().state.status === 'victory';
    if (
      (saveDialogOpen && action !== 'save-confirm' && action !== 'save-cancel') ||
      (helpOpen && action !== 'help-close') ||
      (victoryOverlayOpen && action !== 'victory-dismiss')
    ) {
      return;
    }
    switch (action) {
      case 'toggle-pause':
        controller.togglePause();
        break;
      case 'step-day':
        controller.stepDay();
        break;
      case 'set-speed': {
        const speed = Number(target.dataset.speed);
        if (speed === 1 || speed === 2 || speed === 4) controller.setSpeed(speed);
        break;
      }
      case 'set-view': {
        const view = target.dataset.view;
        if (view === 'station' || view === 'sector') controller.setView(view);
        break;
      }
      case 'save': {
        saveErrorText = null;
        saveStatusText = null;
        const result = controller.save(false);
        if (result.status === 'confirm') {
          saveDialogOpen = true;
          render();
        } else if (result.status === 'error') {
          saveErrorText = result.message;
          render();
          focusTestId(root, 'save-button');
        } else {
          saveStatusText = `Saved day ${controller.getSnapshot().state.day} to this browser's local slot.`;
          render();
          focusTestId(root, 'save-button');
        }
        break;
      }
      case 'save-confirm': {
        const result = controller.save(true);
        saveDialogOpen = false;
        if (result.status === 'error') {
          saveErrorText = result.message;
          saveStatusText = null;
        } else if (result.status === 'saved') {
          saveErrorText = null;
          saveStatusText = `Saved day ${controller.getSnapshot().state.day} to this browser's local slot.`;
        }
        render();
        focusTestId(root, 'save-button');
        break;
      }
      case 'save-cancel':
        saveDialogOpen = false;
        render();
        focusTestId(root, 'save-button');
        break;
      case 'load': {
        saveErrorText = null;
        saveStatusText = null;
        const result = controller.load();
        if (!result.ok) {
          saveErrorText = result.message;
          render();
          focusTestId(root, 'load-button');
        } else {
          victoryDismissed = false;
          render();
        }
        break;
      }
      case 'help':
        helpOpen = true;
        render();
        break;
      case 'help-close':
        helpOpen = false;
        render();
        focusTestId(root, 'help-button');
        break;
      case 'onboarding-next': {
        controller.advanceOnboarding();
        if (!controller.getSnapshot().onboardingOpen) focusTestId(root, 'pause-toggle');
        break;
      }
      case 'onboarding-skip':
        controller.skipOnboarding();
        focusTestId(root, 'pause-toggle');
        break;
      case 'victory-dismiss':
        victoryDismissed = true;
        render();
        focusTestId(root, 'victory-reopen');
        break;
      case 'victory-reopen':
        victoryDismissed = false;
        render();
        break;
      case 'build-module': {
        const moduleId = target.dataset.moduleId as ModuleId | undefined;
        if (moduleId !== undefined) controller.startBuild(moduleId);
        break;
      }
      case 'select-cell': {
        const cell = Number(target.dataset.cell);
        if (Number.isInteger(cell)) controller.selectCell(cell);
        break;
      }
      case 'build-submit': {
        const snapshot = controller.getSnapshot();
        const moduleId = snapshot.ghostModuleId;
        const cell = snapshot.selectedCell;
        if (moduleId === null || cell === null) break;
        const result = controller.dispatch({ type: 'build', moduleId, cell });
        if (!result.ok) {
          render();
          focusTestId(root, `cell-${cell}`);
          break;
        }
        const nextEmpty = controller
          .getSnapshot()
          .state.station.grid.cells.findIndex((entry) => entry === null);
        if (nextEmpty !== -1) focusTestId(root, `cell-${nextEmpty}`);
        else focusTestId(root, 'build-cancel');
        break;
      }
      case 'build-cancel':
        clearBuildSelection();
        break;
      case 'select-site': {
        const siteId = target.dataset.siteId as SiteId | undefined;
        if (siteId !== undefined) controller.selectSite(siteId);
        break;
      }
      case 'select-mission': {
        const missionId = target.dataset.missionId as MissionId | undefined;
        if (missionId !== undefined) controller.selectMission(missionId);
        break;
      }
      case 'select-ship': {
        const shipId = target.dataset.shipId as ShipId | undefined;
        if (shipId !== undefined) controller.selectShip(shipId);
        break;
      }
      case 'dispatch-submit': {
        const snapshot = controller.getSnapshot();
        const { shipId, missionId } = snapshot.dispatch;
        if (shipId === null || missionId === null) break;
        const missionDef = content.missions[missionId];
        const result = controller.dispatch({
          type: 'dispatch',
          shipId,
          siteId: missionDef.siteId,
          missionId,
          crewIds: [...snapshot.dispatch.crewIds],
        });
        if (!result.ok) {
          render();
          break;
        }
        focusFirstDockedShip();
        break;
      }
      case 'dispatch-clear':
        clearDispatchSelection();
        break;
      default:
        break;
    }
  }

  function handleChange(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    const crewId = target.dataset.crewId as CrewId | undefined;
    if (crewId === undefined) return;
    if (
      saveDialogOpen ||
      helpOpen ||
      (!victoryDismissed && controller.getSnapshot().state.status === 'victory')
    ) {
      render();
      return;
    }
    const snapshot = controller.getSnapshot();
    if (target.checked !== snapshot.dispatch.crewIds.includes(crewId)) {
      controller.toggleCrew(crewId);
    } else {
      render();
    }
  }

  function handleKeyDown(event: KeyboardEvent): void {
    const modal = activeTrueModal();
    if (event.key === 'Tab' && modal !== null) {
      trapFocus(event, modal);
      return;
    }
    if (event.repeat) return;
    if (event.key === 'Escape') {
      handleEscape(event);
      return;
    }
    if (event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const element = event.target instanceof Element ? event.target : null;
    if (
      element !== null &&
      element.closest(
        'input, textarea, select, [contenteditable="true"], [contenteditable=""]',
      ) !== null
    ) {
      return;
    }
    const snapshot = controller.getSnapshot();
    const victoryOpen = snapshot.state.status === 'victory' && !victoryDismissed;
    const modalOpen = saveDialogOpen || helpOpen || victoryOpen || snapshot.onboardingOpen;

    if (event.key === ' ' || event.code === 'Space') {
      if (modalOpen) return;
      const interactive =
        element !== null &&
        element.closest(
          'button, a, input, select, textarea, summary, [role="button"], [role="checkbox"]',
        ) !== null;
      if (interactive) return;
      event.preventDefault();
      controller.togglePause();
      return;
    }
    if (modalOpen) return;

    const key = event.key.toLowerCase();
    if (key === '1') {
      controller.setSpeed(1);
      event.preventDefault();
    } else if (key === '2') {
      controller.setSpeed(2);
      event.preventDefault();
    } else if (key === '4') {
      controller.setSpeed(4);
      event.preventDefault();
    } else if (key === 'b') {
      controller.setView('station');
      focusFirstBuildModule();
      event.preventDefault();
    } else if (key === 'h' || key === '?') {
      helpOpen = true;
      render();
      event.preventDefault();
    }
  }

  root.addEventListener('click', handleClick);
  root.addEventListener('change', handleChange);
  window.addEventListener('keydown', handleKeyDown);
  const unsubscribe = controller.subscribe((snapshot) => render(snapshot));
  render(controller.getSnapshot());

  return {
    destroy(): void {
      root.removeEventListener('click', handleClick);
      root.removeEventListener('change', handleChange);
      window.removeEventListener('keydown', handleKeyDown);
      unsubscribe();
    },
  };
}
