import {
  CREW_IDS,
  OBJECTIVE_IDS,
  RESOURCE_IDS,
  SHIP_IDS,
  type Content,
  type GameEvent,
  type GameState,
  type ModuleDef,
  type PlacedModule,
} from '../content';
import {
  cloneState,
  costAmounts,
  effectiveCaps,
  hasRecDeck,
  normalizeCost,
  shipPhaseForRemaining,
  totalHousing,
  zeroResources,
} from './state';

function clampMorale(value: number): number {
  return Math.min(100, Math.max(0, value));
}

/**
 * Settle the current day and return day + 1. Input state is never mutated;
 * a victory state is returned unchanged with no events.
 *
 * Exact tick order (architecture section 5):
 * 1. upkeep (all crew eat, including those away)
 * 2. production (cells 0..23, low-morale output penalty, cap clamping)
 * 3. ships in table order (Sparrow then Bulwark)
 * 4. morale
 * 5. objectives, then victory once
 * 6. day += 1
 */
export function advanceDay(
  state: GameState,
  content: Content,
): { state: GameState; events: GameEvent[] } {
  if (state.status !== 'playing') return { state, events: [] };

  const settledDay = state.day;
  const events: GameEvent[] = [];
  const next = cloneState(state);
  const resources = next.station.resources;

  // 1. Upkeep: all six crew eat, including those away on ships.
  const foodRequired = CREW_IDS.length * content.rules.foodPerCrew;
  const foodConsumed = Math.max(0, Math.min(resources.food, foodRequired));
  resources.food -= foodConsumed;
  const foodDeficit = foodRequired - foodConsumed;
  if (foodDeficit > 0) {
    events.push({ type: 'food.shortfall', day: settledDay, deficit: foodDeficit });
  }

  // 2. Production: scan cells in index order; earlier cells may starve later ones.
  const caps = effectiveCaps(content, next.station.grid.cells);
  const lowMorale = next.station.morale < content.rules.morale.low;
  const consumedAmounts = zeroResources();
  const gainedAmounts = zeroResources();
  const overflowAmounts = zeroResources();
  let anyModuleRan = false;
  for (let cellIndex = 0; cellIndex < next.station.grid.cells.length; cellIndex += 1) {
    const placed: PlacedModule | null | undefined = next.station.grid.cells[cellIndex];
    if (placed === null || placed === undefined) continue;
    const moduleDef: ModuleDef | undefined = content.modules[placed.moduleId];
    if (moduleDef === undefined) continue;
    const inputs = costAmounts(moduleDef.inputs);
    const outputs = costAmounts(moduleDef.outputs);
    const hasInputs = RESOURCE_IDS.some((id) => inputs[id] > 0);
    const hasOutputs = RESOURCE_IDS.some((id) => outputs[id] > 0);
    // Housing and cap-only modules (hab-pod, depot, rec-deck) do not run here.
    if (!hasInputs && !hasOutputs) continue;
    if (hasInputs && !RESOURCE_IDS.every((id) => inputs[id] === 0 || resources[id] >= inputs[id])) {
      continue;
    }
    anyModuleRan = true;
    for (const id of RESOURCE_IDS) {
      const amount = inputs[id];
      if (amount > 0) {
        resources[id] -= amount;
        consumedAmounts[id] += amount;
      }
    }
    for (const id of RESOURCE_IDS) {
      let amount = outputs[id];
      if (amount <= 0) continue;
      if (lowMorale) amount = Math.max(0, amount - content.rules.morale.lowPenalty);
      if (amount === 0) continue;
      const room = Math.max(0, caps[id] - resources[id]);
      const stored = Math.min(amount, room);
      resources[id] += stored;
      gainedAmounts[id] += stored;
      overflowAmounts[id] += amount - stored;
    }
  }
  if (anyModuleRan) {
    events.push({
      type: 'production',
      day: settledDay,
      consumed: normalizeCost(consumedAmounts),
      gained: normalizeCost(gainedAmounts),
      overflow: normalizeCost(overflowAmounts),
    });
  }

  // 3. Ships, in table order: decrement, dock on zero, else update phase.
  for (const shipId of SHIP_IDS) {
    const shipState = next.ships[shipId];
    if (shipState.status !== 'away') continue;
    const remaining = shipState.daysRemaining - 1;
    if (remaining <= 0) {
      const missionDef = content.missions[shipState.missionId];
      for (const crewId of CREW_IDS) {
        const crewState = next.crew[crewId];
        if (crewState.status === 'aboard' && crewState.shipId === shipId) {
          next.crew[crewId] = { status: 'station' };
        }
      }
      const reward = costAmounts(missionDef.reward);
      const cargoAmounts = zeroResources();
      const overflowAmountsForShip = zeroResources();
      for (const resource of RESOURCE_IDS) {
        const amount = reward[resource];
        if (amount <= 0) continue;
        const room = Math.max(0, caps[resource] - resources[resource]);
        const stored = Math.min(amount, room);
        resources[resource] += stored;
        cargoAmounts[resource] += stored;
        overflowAmountsForShip[resource] += amount - stored;
      }
      next.station.morale = clampMorale(next.station.morale + missionDef.moraleDelta);
      const missionState = next.missions[shipState.missionId];
      missionState.completions += 1;
      missionState.completedDay = settledDay;
      next.ships[shipId] = { status: 'docked' };
      events.push({
        type: 'ship.arrived',
        day: settledDay,
        shipId,
        siteId: shipState.siteId,
        missionId: shipState.missionId,
        cargo: normalizeCost(cargoAmounts),
        overflow: normalizeCost(overflowAmountsForShip),
        moraleDelta: missionDef.moraleDelta,
      });
    } else {
      const phase = shipPhaseForRemaining(remaining, shipState.legDays, shipState.workDays);
      next.ships[shipId] = { ...shipState, daysRemaining: remaining, phase };
    }
  }

  // 4. Morale: starvation, else overcrowding, else fed drift; then rec-deck.
  const moraleRules = content.rules.morale;
  const housing = totalHousing(content, next.station.grid.cells);
  let morale = next.station.morale;
  if (foodDeficit > 0) {
    morale -= moraleRules.starve;
  } else if (housing < CREW_IDS.length) {
    morale -= moraleRules.overcrowd;
  } else if (morale < moraleRules.fedCap) {
    morale += moraleRules.fed;
  }
  if (hasRecDeck(next.station.grid.cells) && morale < moraleRules.recDeckCap) {
    morale += moraleRules.recDeck;
  }
  next.station.morale = clampMorale(morale);

  // 5. Objectives in content order; latch and emit, then victory once.
  for (const objectiveId of OBJECTIVE_IDS) {
    const objectiveState = next.objectives[objectiveId];
    if (objectiveState.completedDay !== null) continue;
    const objectiveDef = content.objectives[objectiveId];
    if (objectiveDef.done(next, content)) {
      objectiveState.completedDay = settledDay;
      events.push({ type: 'objective.completed', day: settledDay, objectiveId });
    }
  }
  const allComplete = OBJECTIVE_IDS.every(
    (objectiveId) => next.objectives[objectiveId].completedDay !== null,
  );
  if (allComplete) {
    next.status = 'victory';
    events.push({ type: 'victory', day: settledDay });
  }

  // 6. Advance the day.
  next.day = settledDay + 1;
  return { state: next, events };
}
