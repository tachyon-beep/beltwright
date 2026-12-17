import {
  CONTENT,
  advanceDay,
  applyAction,
  createInitialState,
  saveGame,
  type GameAction,
  type GameState,
  type SaveFileV1,
} from '../../src/sim';

/** Drives the WP-1 scripted victory plan for one day. */
export function applyPlanDay(state: GameState, day: number): GameState {
  let current = state;
  const act = (action: GameAction): void => {
    const result = applyAction(current, CONTENT, action);
    if (result.rejection !== undefined) {
      throw new Error(
        `Fixture plan rejected on day ${day}: ${result.rejection.code} — ${result.rejection.message}`,
      );
    }
    current = result.state;
  };
  if (day === 1) {
    act({ type: 'build', moduleId: 'hydro-farm', cell: 0 });
    act({
      type: 'dispatch',
      shipId: 'bulwark',
      siteId: 'derelict',
      missionId: 'derelict-recovery',
      crewIds: ['tomas-brandt', 'sunhee-park', 'nia-adeyemi'],
    });
    act({
      type: 'dispatch',
      shipId: 'sparrow',
      siteId: 'ice-belt',
      missionId: 'ice-run',
      crewIds: ['mara-okafor', 'idris-vale'],
    });
  } else if (day === 6 || day === 11) {
    act({
      type: 'dispatch',
      shipId: 'sparrow',
      siteId: 'ice-belt',
      missionId: 'ice-run',
      crewIds: ['mara-okafor', 'idris-vale'],
    });
  } else if (day === 16) {
    act({
      type: 'dispatch',
      shipId: 'sparrow',
      siteId: 'ore-shoal',
      missionId: 'ore-haul',
      crewIds: ['mara-okafor', 'idris-vale'],
    });
    act({
      type: 'dispatch',
      shipId: 'bulwark',
      siteId: 'ore-shoal',
      missionId: 'ore-haul',
      crewIds: ['tomas-brandt', 'sunhee-park'],
    });
  } else if (day === 23) {
    act({
      type: 'dispatch',
      shipId: 'sparrow',
      siteId: 'trade-station',
      missionId: 'trade-buy',
      crewIds: ['mara-okafor', 'tomas-brandt'],
    });
  } else if (day === 30) {
    act({ type: 'build', moduleId: 'ore-smelter', cell: 1 });
    act({ type: 'build', moduleId: 'fuel-still', cell: 2 });
  }
  return advanceDay(current, CONTENT).state;
}

/**
 * The WP-1 scripted victory plan through day 29, then the day-30 foundry
 * builds. Loading this fixture leaves a playing save at day 30 with three
 * objectives complete; the next settled day latches the fourth and wins.
 */
export function nearVictorySave(): SaveFileV1 {
  let state = createInitialState(CONTENT);
  for (let day = 1; day <= 29; day += 1) state = applyPlanDay(state, day);
  for (const action of [
    { type: 'build', moduleId: 'ore-smelter', cell: 1 },
    { type: 'build', moduleId: 'fuel-still', cell: 2 },
  ] as const) {
    const result = applyAction(state, CONTENT, action);
    if (result.rejection !== undefined) {
      throw new Error(`Fixture build rejected: ${result.rejection.message}`);
    }
    state = result.state;
  }
  if (state.day !== 30 || state.status !== 'playing') {
    throw new Error(`Fixture expected day 30 playing, got day ${state.day} ${state.status}.`);
  }
  if (state.objectives['obj-foundry'].completedDay !== null) {
    throw new Error('Fixture expected the foundry objective to still be open.');
  }
  return saveGame(state, {
    speed: 1,
    dayFraction: 0,
    view: 'station',
    selectedShipId: null,
    selectedSiteId: null,
    onboarding: { step: 4, skipped: false },
  });
}
