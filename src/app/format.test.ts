import { describe, expect, it } from 'vitest';
import { CONTENT, type GameEvent } from '../sim';
import { describeEvent, formatCost, formatRoleNames, formatSigned } from './format';

describe('app display formatting', () => {
  it('formats sparse costs in resource order and singularises parts', () => {
    expect(formatCost(undefined)).toBe('nothing');
    expect(formatCost({}, 'none')).toBe('none');
    expect(formatCost({ parts: 4, ore: 1 })).toBe('1 ore, 4 parts');
    expect(formatCost({ parts: 1 })).toBe('1 part');
    expect(formatCost({ scrip: 100 })).toBe('100 scrip');
  });

  it('formats roles and signed morale deltas', () => {
    expect(formatRoleNames(['pilot', 'miner'])).toBe('Pilot, Miner');
    expect(formatRoleNames([])).toBe('no roles');
    expect(formatSigned(3)).toBe('+3');
    expect(formatSigned(0)).toBe('0');
    expect(formatSigned(-5)).toBe('-5');
  });

  it('describes build, dispatch, and production events', () => {
    const build: GameEvent = {
      type: 'build',
      day: 2,
      moduleId: 'hab-pod',
      cell: 10,
      cost: { parts: 4 },
    };
    expect(describeEvent(build, CONTENT)).toEqual({
      kind: 'build',
      text: 'Hab-Pod built at cell 10 (4 parts).',
      alert: 'Day 2: Hab-Pod built at cell 10 (4 parts).',
    });

    const dispatch: GameEvent = {
      type: 'dispatch',
      day: 2,
      shipId: 'sparrow',
      siteId: 'ice-belt',
      missionId: 'ice-run',
      crewIds: ['mara-okafor', 'sunhee-park'],
      fuelCost: 2,
      days: 5,
    };
    const dispatched = describeEvent(dispatch, CONTENT);
    expect(dispatched.kind).toBe('dispatch');
    expect(dispatched.text).toBe(
      'Sparrow dispatched to Kessler Ice Belt on Kessler Ice Run with Mara Okafor, Sun-Hee Park (5 days, 2 fuel).',
    );
    expect(dispatched.alert).toBe(`Day 2: ${dispatched.text}`);

    const production: GameEvent = {
      type: 'production',
      day: 2,
      consumed: { ice: 1 },
      gained: { food: 6 },
      overflow: {},
    };
    const produced = describeEvent(production, CONTENT);
    expect(produced.kind).toBe('production');
    expect(produced.text).toBe('Production: consumed 1 ice; gained 6 food.');
    expect(produced.alert).toBeNull();

    const capped: GameEvent = {
      type: 'production',
      day: 2,
      consumed: {},
      gained: {},
      overflow: { food: 6 },
    };
    expect(describeEvent(capped, CONTENT).text).toBe(
      'Production: consumed nothing; gained nothing; overflow 6 food.',
    );
  });

  it('describes shortfall, arrival, objective, and victory events', () => {
    const shortfall: GameEvent = { type: 'food.shortfall', day: 3, deficit: 6 };
    expect(describeEvent(shortfall, CONTENT)).toEqual({
      kind: 'warning',
      text: 'Food shortfall: the crew went hungry (6 food short).',
      alert: 'Food shortfall: the crew went hungry (6 food short).',
    });

    const arrival: GameEvent = {
      type: 'ship.arrived',
      day: 5,
      shipId: 'sparrow',
      siteId: 'ice-belt',
      missionId: 'ice-run',
      cargo: { ice: 10 },
      overflow: { ice: 4 },
      moraleDelta: 1,
    };
    const arrived = describeEvent(arrival, CONTENT);
    expect(arrived.kind).toBe('arrival');
    expect(arrived.text).toBe(
      'Sparrow returned from Kessler Ice Belt on Kessler Ice Run: gained 10 ice; morale +1; overflow 4 ice.',
    );
    expect(arrived.alert).toBe(`Day 5: ${arrived.text}`);

    const objective: GameEvent = {
      type: 'objective.completed',
      day: 5,
      objectiveId: 'obj-foundry',
    };
    expect(describeEvent(objective, CONTENT)).toEqual({
      kind: 'objective',
      text: 'Objective complete: Foundry.',
      alert: 'Day 5: Objective complete: Foundry.',
    });

    const victory: GameEvent = { type: 'victory', day: 5 };
    expect(describeEvent(victory, CONTENT)).toEqual({
      kind: 'victory',
      text: 'Victory — every objective is complete.',
      alert: 'Day 5: Victory — every objective is complete.',
    });
  });
});
