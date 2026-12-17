import { describe, expect, it } from 'vitest';
import {
  CONTENT,
  CREW_IDS,
  MISSION_IDS,
  MODULE_IDS,
  OBJECTIVE_IDS,
  RESOURCES,
  RESOURCE_IDS,
  ROLES,
  ROLE_IDS,
  SHIP_IDS,
  SITE_IDS,
  validateContent,
  type CrewId,
  type Content,
  type ModuleId,
  type RoleId,
  type SiteId,
} from './index';

function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => cloneValue(item)) as T;
  if (typeof value === 'object' && value !== null) {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) result[key] = cloneValue(item);
    return result as T;
  }
  return value;
}

function mutated(mutate: (content: Content) => void): Content {
  const copy = cloneValue(CONTENT);
  mutate(copy);
  return copy;
}

function asUnknownRecord(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>;
}

describe('CONTENT tables', () => {
  it('is valid', () => {
    expect(validateContent(CONTENT)).toEqual([]);
  });

  it('has the fixed resource and role vocabulary', () => {
    expect(RESOURCE_IDS).toEqual(['ore', 'ice', 'parts', 'food', 'fuel', 'scrip']);
    expect(ROLE_IDS).toEqual(['pilot', 'engineer', 'miner', 'quartermaster', 'medic', 'surveyor']);
    expect(RESOURCES.map((def) => def.id)).toEqual([...RESOURCE_IDS]);
    expect(ROLES.map((def) => def.id)).toEqual([...ROLE_IDS]);
  });

  it('has the exact table sizes and insertion orders the rules rely on', () => {
    expect(Object.keys(CONTENT.modules)).toEqual([...MODULE_IDS]);
    expect(Object.keys(CONTENT.ships)).toEqual([...SHIP_IDS]);
    expect(Object.keys(CONTENT.ships)).toEqual(['sparrow', 'bulwark']);
    expect(Object.keys(CONTENT.crew)).toEqual([...CREW_IDS]);
    expect(Object.keys(CONTENT.sites)).toEqual([...SITE_IDS]);
    expect(Object.keys(CONTENT.missions)).toEqual([...MISSION_IDS]);
    expect(Object.keys(CONTENT.objectives)).toEqual([...OBJECTIVE_IDS]);
    expect(MODULE_IDS).toHaveLength(6);
    expect(SHIP_IDS).toHaveLength(2);
    expect(CREW_IDS).toHaveLength(6);
    expect(SITE_IDS).toHaveLength(4);
    expect(MISSION_IDS).toHaveLength(8);
    expect(OBJECTIVE_IDS).toHaveLength(4);
  });

  it('records the starter-content tuning used for winnability', () => {
    expect(CONTENT.modules['hydro-farm'].outputs).toEqual({ food: 6 });
    expect(CONTENT.missions['ice-run'].reward).toEqual({ ice: 10 });
    expect(CONTENT.start.resources.ice).toBe(24);
    expect(CONTENT.start.resources.fuel).toBe(24);
  });

  it('keeps the untuned rule and start values from the architecture', () => {
    expect(CONTENT.rules.foodPerCrew).toBe(1);
    expect(CONTENT.rules.habitatSpace).toBe(3);
    expect(CONTENT.rules.baseCaps).toEqual({
      ore: 40,
      ice: 40,
      parts: 30,
      food: 40,
      fuel: 30,
      scrip: 100,
    });
    expect(CONTENT.rules.morale).toEqual({
      start: 60,
      fedCap: 65,
      recDeckCap: 80,
      low: 25,
      minDispatch: 10,
      fed: 1,
      recDeck: 1,
      starve: 5,
      overcrowd: 3,
      lowPenalty: 1,
    });
    expect(CONTENT.start.modules).toEqual([
      { moduleId: 'hab-pod', cell: 7 },
      { moduleId: 'hab-pod', cell: 8 },
      { moduleId: 'depot', cell: 9 },
    ]);
    expect(CONTENT.start.resources.ore).toBe(10);
    expect(CONTENT.start.resources.parts).toBe(14);
    expect(CONTENT.start.resources.food).toBe(30);
    expect(CONTENT.start.resources.scrip).toBe(20);
  });

  it('keeps starter mission identity and shapes', () => {
    expect(CONTENT.missions['ice-run']).toMatchObject({
      siteId: 'ice-belt',
      repeatable: true,
      roles: ['pilot', 'miner'],
      workDays: 1,
      cost: {},
      moraleDelta: 1,
    });
    expect(CONTENT.missions['derelict-recovery']).toMatchObject({
      siteId: 'derelict',
      repeatable: false,
      roles: ['pilot', 'engineer', 'medic'],
      workDays: 2,
      reward: { parts: 8, ore: 4, scrip: 30 },
      moraleDelta: 10,
    });
    expect(CONTENT.missions['trade-buy'].cost).toEqual({ scrip: 15 });
    expect(CONTENT.missions['trade-buy'].reward).toEqual({ parts: 4, food: 6 });
  });
});

describe('validateContent rejections', () => {
  it('rejects an entry whose id does not match its key', () => {
    const content = mutated((c) => {
      c.modules['hab-pod'] = { ...c.modules['hab-pod'], id: 'depot' as ModuleId };
    });
    const errors = validateContent(content);
    expect(errors.some((error) => error.includes('modules.hab-pod.id must equal "hab-pod"'))).toBe(true);
  });

  it('rejects duplicate ids across table entries', () => {
    const content = mutated((c) => {
      c.crew['mara-okafor'] = {
        ...c.crew['mara-okafor'],
        id: 'idris-vale' as CrewId,
      };
    });
    const errors = validateContent(content);
    expect(errors.some((error) => error.includes('duplicate id "idris-vale"'))).toBe(true);
  });

  it('rejects unknown table ids and missing ids', () => {
    const content = mutated((c) => {
      const ships = asUnknownRecord(c.ships);
      delete ships.bulwark;
      ships.frigate = { id: 'frigate', name: 'Frigate', berths: 1, cargoCap: 1, travelFactor: 1 };
    });
    const errors = validateContent(content);
    expect(errors.some((error) => error.includes('ships is missing "bulwark"'))).toBe(true);
    expect(errors.some((error) => error.includes('ships has unknown id "frigate"'))).toBe(true);
  });

  it('rejects negative and non-integer costs', () => {
    const negative = mutated((c) => {
      c.modules.depot.cost.parts = -1;
    });
    expect(validateContent(negative).some((error) => error.includes('modules.depot.cost.parts'))).toBe(true);

    const fractional = mutated((c) => {
      c.missions['ice-run'].cost.ice = 1.5;
    });
    expect(validateContent(fractional).some((error) => error.includes('missions.ice-run.cost.ice'))).toBe(true);
  });

  it('rejects module costs that use resources other than parts', () => {
    const content = mutated((c) => {
      c.modules.depot.cost.ore = 3;
    });
    expect(validateContent(content).some((error) => error.includes('modules.depot.cost only allows parts'))).toBe(true);
  });

  it('rejects unknown resource ids in costs and start resources', () => {
    const mission = mutated((c) => {
      c.missions['ore-haul'].reward = { ore: 4, gold: 5 } as unknown as Content['missions']['ore-haul']['reward'];
    });
    expect(validateContent(mission).some((error) => error.includes('unknown resource "gold"'))).toBe(true);

    const start = mutated((c) => {
      c.start.resources.fuel = 10;
      asUnknownRecord(c.start.resources).gold = 3;
    });
    expect(validateContent(start).some((error) => error.includes('start.resources has unknown resource "gold"'))).toBe(true);
  });

  it('rejects unknown references', () => {
    const content = mutated((c) => {
      c.missions['ice-run'].siteId = 'moon-base' as SiteId;
    });
    expect(validateContent(content).some((error) => error.includes('missions.ice-run.siteId'))).toBe(true);
  });

  it('rejects negative, fractional, or unknown module housing', () => {
    const negative = mutated((c) => {
      c.modules['hab-pod'].housing = -1;
    });
    expect(validateContent(negative).some((error) => error.includes('modules.hab-pod.housing'))).toBe(true);

    const mismatch = mutated((c) => {
      c.modules['hab-pod'].housing = 4;
    });
    expect(
      validateContent(mismatch).some((error) => error.includes('modules.hab-pod.housing must equal rules.habitatSpace')),
    ).toBe(true);
  });

  it('rejects overlapping and out-of-range start cells', () => {
    const overlap = mutated((c) => {
      c.start.modules[1].cell = c.start.modules[0].cell;
    });
    expect(validateContent(overlap).some((error) => error.includes('is used more than once'))).toBe(true);

    const outOfRange = mutated((c) => {
      c.start.modules[0].cell = 24;
    });
    expect(validateContent(outOfRange).some((error) => error.includes('start.modules[0].cell'))).toBe(true);

    const fractional = mutated((c) => {
      c.start.modules[0].cell = 1.5;
    });
    expect(validateContent(fractional).some((error) => error.includes('start.modules[0].cell'))).toBe(true);
  });

  it('rejects an unknown start module', () => {
    const content = mutated((c) => {
      c.start.modules[0].moduleId = 'reactor' as ModuleId;
    });
    expect(validateContent(content).some((error) => error.includes('start.modules[0].moduleId'))).toBe(true);
  });

  it('rejects start resources above the starting caps', () => {
    const content = mutated((c) => {
      c.start.resources.ice = 999;
    });
    const errors = validateContent(content);
    expect(errors.some((error) => error.includes('start.resources.ice'))).toBe(true);
  });

  it('rejects missions whose roles no crew can fill', () => {
    const content = mutated((c) => {
      c.missions['ice-core'].roles = ['pilot', 'pilot', 'pilot'];
    });
    expect(
      validateContent(content).some((error) => error.includes('missions.ice-core.roles cannot be covered')),
    ).toBe(true);
  });

  it('rejects missions that need more crew or cargo than any ship can carry', () => {
    const crewHeavy = mutated((c) => {
      c.missions['ice-run'].roles = ['pilot', 'miner', 'engineer', 'medic'];
    });
    expect(validateContent(crewHeavy).some((error) => error.includes('largest ship has 3 berths'))).toBe(true);

    const cargoHeavy = mutated((c) => {
      c.missions['ice-run'].reward = { ice: 30 };
    });
    expect(validateContent(cargoHeavy).some((error) => error.includes('largest ship carries 18'))).toBe(true);
  });

  it('rejects unknown roles and duplicate primary/secondary roles', () => {
    const content = mutated((c) => {
      c.crew['mara-okafor'].role = 'captain' as RoleId;
      c.crew['idris-vale'].secondary = c.crew['idris-vale'].role;
    });
    const errors = validateContent(content);
    expect(errors.some((error) => error.includes('crew.mara-okafor.role'))).toBe(true);
    expect(errors.some((error) => error.includes('crew.idris-vale.secondary must differ'))).toBe(true);
  });

  it('rejects bad bounds in rules, ships, sites, and missions', () => {
    const content = mutated((c) => {
      c.rules.foodPerCrew = 0;
      c.rules.morale.start = 150;
      c.rules.morale.starve = -1;
      c.ships.sparrow.berths = 0;
      c.ships.bulwark.travelFactor = 0;
      c.sites.derelict.travelDays = 0;
      c.sites['ice-belt'].fuelPerLeg = -2;
      c.missions['trade-sell'].workDays = 1.5;
      c.missions['trade-sell'].repeatable = 'yes' as unknown as boolean;
    });
    const errors = validateContent(content);
    for (const expected of [
      'rules.foodPerCrew',
      'rules.morale.start',
      'rules.morale.starve',
      'ships.sparrow.berths',
      'ships.bulwark.travelFactor',
      'sites.derelict.travelDays',
      'sites.ice-belt.fuelPerLeg',
      'missions.trade-sell.workDays',
      'missions.trade-sell.repeatable',
    ]) {
      expect(errors.some((error) => error.includes(expected))).toBe(true);
    }
  });

  it('rejects bad base-caps shape', () => {
    const missing = mutated((c) => {
      delete asUnknownRecord(c.rules.baseCaps).ice;
    });
    expect(validateContent(missing).some((error) => error.includes('rules.baseCaps is missing "ice"'))).toBe(true);

    const extra = mutated((c) => {
      asUnknownRecord(c.rules.baseCaps).gold = 5;
      c.rules.baseCaps.ore = -1;
    });
    const errors = validateContent(extra);
    expect(errors.some((error) => error.includes('rules.baseCaps has unknown id "gold"'))).toBe(true);
    expect(errors.some((error) => error.includes('rules.baseCaps.ore'))).toBe(true);
  });

  it('rejects bad objective definitions', () => {
    const content = mutated((c) => {
      c.objectives['obj-foundry'].name = '';
      c.objectives['obj-stockpile'].done = 'nope' as unknown as Content['objectives']['obj-stockpile']['done'];
    });
    const errors = validateContent(content);
    expect(errors.some((error) => error.includes('objectives.obj-foundry.name'))).toBe(true);
    expect(errors.some((error) => error.includes('objectives.obj-stockpile.done'))).toBe(true);
  });

  it('rejects a non-object content value', () => {
    expect(validateContent(null as unknown as Content)).toEqual(['Content must be an object.']);
  });

  it('is deterministic and does not mutate the content it checks', () => {
    const before = cloneValue(CONTENT);
    const first = validateContent(CONTENT);
    const second = validateContent(CONTENT);
    expect(first).toEqual(second);
    expect(cloneValue(CONTENT)).toEqual(before);
  });
});
