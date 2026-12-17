import {
  CREW_IDS,
  GRID_CELL_COUNT,
  MISSION_IDS,
  MODULE_IDS,
  OBJECTIVE_IDS,
  RESOURCE_IDS,
  ROLE_IDS,
  SHIP_IDS,
  SITE_IDS,
  SITE_KINDS,
  type Content,
  type ResourceId,
} from './types';
import { coverRoles } from './matching';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return isInteger(value) && value >= 0;
}

function isPositiveInteger(value: unknown): value is number {
  return isInteger(value) && value >= 1;
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}

function checkIdSet(errors: string[], label: string, expected: readonly string[], table: object): void {
  for (const id of expected) {
    if (!(id in table)) errors.push(`${label} is missing "${id}".`);
  }
  for (const key of Object.keys(table)) {
    if (!expected.includes(key)) errors.push(`${label} has unknown id "${key}".`);
  }
}

function checkCost(errors: string[], label: string, value: unknown, required: boolean): void {
  if (value === undefined) {
    if (required) errors.push(`${label} is required.`);
    return;
  }
  if (!isRecord(value)) {
    errors.push(`${label} must be an object.`);
    return;
  }
  for (const [resource, amount] of Object.entries(value)) {
    if (!isOneOf(RESOURCE_IDS, resource)) {
      errors.push(`${label} has unknown resource "${resource}".`);
      continue;
    }
    if (!isNonNegativeInteger(amount)) {
      errors.push(`${label}.${resource} must be a non-negative integer.`);
    }
  }
}

/** Physical cargo units; scrip never counts as cargo. */
function physicalCargo(value: unknown): number {
  if (!isRecord(value)) return 0;
  let total = 0;
  for (const resource of RESOURCE_IDS) {
    if (resource === 'scrip') continue;
    const amount = value[resource];
    if (typeof amount === 'number' && Number.isFinite(amount) && amount > 0) total += amount;
  }
  return total;
}

function startingCaps(content: Content): Record<ResourceId, number> {
  const caps: Record<ResourceId, number> = { ...content.rules.baseCaps };
  for (const rawEntry of content.start.modules as unknown[]) {
    if (!isRecord(rawEntry)) continue;
    const moduleId = rawEntry.moduleId;
    if (typeof moduleId !== 'string') continue;
    const def: unknown = (content.modules as Record<string, unknown>)[moduleId];
    if (!isRecord(def)) continue;
    const bonus: unknown = def.capBonus;
    if (!isRecord(bonus)) continue;
    for (const resource of RESOURCE_IDS) {
      const amount = bonus[resource];
      if (typeof amount === 'number' && Number.isFinite(amount) && amount > 0) {
        caps[resource] += amount;
      }
    }
  }
  return caps;
}

/**
 * Validate the content tables against the Beltwright schema.
 * Returns user-facing error strings; an empty array means the content is usable.
 * Tests rely on this rejecting bad ids, bad references, negative or non-integer
 * costs, out-of-range start cells, overlapping start cells, and unfillable roles.
 */
export function validateContent(content: Content): string[] {
  const errors: string[] = [];
  const raw: unknown = content;
  if (!isRecord(raw)) return ['Content must be an object.'];

  const requiredTables = ['modules', 'ships', 'crew', 'sites', 'missions', 'objectives'] as const;
  let structurallySound = true;
  for (const tableName of requiredTables) {
    if (!isRecord(raw[tableName])) {
      errors.push(`Content.${tableName} must be an object.`);
      structurallySound = false;
    }
  }
  if (!isRecord(raw.rules)) {
    errors.push('Content.rules must be an object.');
    structurallySound = false;
  }
  if (!isRecord(raw.start)) {
    errors.push('Content.start must be an object.');
    structurallySound = false;
  }
  if (!structurallySound) return errors;

  // Rules first: later checks use base caps and the habitat-space constant.
  const rules = content.rules;
  let baseCapsUsable = true;
  if (!isPositiveInteger(rules.foodPerCrew)) {
    errors.push('rules.foodPerCrew must be a positive integer.');
  }
  const habitatSpaceUsable = isPositiveInteger(rules.habitatSpace);
  if (!habitatSpaceUsable) {
    errors.push('rules.habitatSpace must be a positive integer.');
  }
  const baseCapsRaw: unknown = rules.baseCaps;
  if (!isRecord(baseCapsRaw)) {
    errors.push('rules.baseCaps must be an object.');
    baseCapsUsable = false;
  } else {
    checkIdSet(errors, 'rules.baseCaps', RESOURCE_IDS, baseCapsRaw);
    for (const resource of RESOURCE_IDS) {
      if (!isNonNegativeInteger(baseCapsRaw[resource])) {
        errors.push(`rules.baseCaps.${resource} must be a non-negative integer.`);
        baseCapsUsable = false;
      }
    }
  }

  const moraleRaw: unknown = rules.morale;
  if (!isRecord(moraleRaw)) {
    errors.push('rules.morale must be an object.');
  } else {
    for (const key of ['start', 'fedCap', 'recDeckCap', 'low', 'minDispatch'] as const) {
      const value = moraleRaw[key];
      if (!isInteger(value) || value < 0 || value > 100) {
        errors.push(`rules.morale.${key} must be an integer from 0 to 100.`);
      }
    }
    for (const key of ['fed', 'recDeck', 'starve', 'overcrowd', 'lowPenalty'] as const) {
      if (!isNonNegativeInteger(moraleRaw[key])) {
        errors.push(`rules.morale.${key} must be a non-negative integer.`);
      }
    }
  }

  // Modules.
  checkIdSet(errors, 'modules', MODULE_IDS, content.modules);
  const seenModuleIds = new Set<string>();
  for (const [key, entry] of Object.entries(content.modules)) {
    const label = `modules.${key}`;
    if (!isRecord(entry)) {
      errors.push(`${label} must be an object.`);
      continue;
    }
    if (entry.id !== key) errors.push(`${label}.id must equal "${key}".`);
    if (typeof entry.id === 'string') {
      if (seenModuleIds.has(entry.id)) errors.push(`modules has duplicate id "${entry.id}".`);
      seenModuleIds.add(entry.id);
    }
    if (!isNonEmptyString(entry.name)) errors.push(`${label}.name must be a non-empty string.`);
    if (!isNonEmptyString(entry.desc)) errors.push(`${label}.desc must be a non-empty string.`);
    checkCost(errors, `${label}.cost`, entry.cost, true);
    if (isRecord(entry.cost)) {
      for (const resource of Object.keys(entry.cost)) {
        if (resource !== 'parts') {
          errors.push(`${label}.cost only allows parts, not "${resource}".`);
        }
      }
    }
    checkCost(errors, `${label}.inputs`, entry.inputs, false);
    checkCost(errors, `${label}.outputs`, entry.outputs, false);
    checkCost(errors, `${label}.capBonus`, entry.capBonus, false);
    if (entry.housing !== undefined) {
      if (!isPositiveInteger(entry.housing)) {
        errors.push(`${label}.housing must be a positive integer.`);
      } else if (habitatSpaceUsable && entry.housing !== rules.habitatSpace) {
        errors.push(`${label}.housing must equal rules.habitatSpace (${rules.habitatSpace}).`);
      }
    }
  }

  // Ships.
  checkIdSet(errors, 'ships', SHIP_IDS, content.ships);
  const seenShipIds = new Set<string>();
  let shipsUsable = true;
  let maxBerths = 0;
  let maxCargoCap = 0;
  for (const [key, entry] of Object.entries(content.ships)) {
    const label = `ships.${key}`;
    if (!isRecord(entry)) {
      errors.push(`${label} must be an object.`);
      shipsUsable = false;
      continue;
    }
    if (entry.id !== key) errors.push(`${label}.id must equal "${key}".`);
    if (typeof entry.id === 'string') {
      if (seenShipIds.has(entry.id)) errors.push(`ships has duplicate id "${entry.id}".`);
      seenShipIds.add(entry.id);
    }
    if (!isNonEmptyString(entry.name)) errors.push(`${label}.name must be a non-empty string.`);
    if (!isPositiveInteger(entry.berths)) {
      errors.push(`${label}.berths must be a positive integer.`);
      shipsUsable = false;
    } else {
      maxBerths = Math.max(maxBerths, entry.berths);
    }
    if (!isNonNegativeInteger(entry.cargoCap)) {
      errors.push(`${label}.cargoCap must be a non-negative integer.`);
      shipsUsable = false;
    } else {
      maxCargoCap = Math.max(maxCargoCap, entry.cargoCap);
    }
    if (!isPositiveNumber(entry.travelFactor)) {
      errors.push(`${label}.travelFactor must be a positive finite number.`);
      shipsUsable = false;
    }
  }

  // Crew.
  checkIdSet(errors, 'crew', CREW_IDS, content.crew);
  const seenCrewIds = new Set<string>();
  let crewRolesUsable = true;
  for (const [key, entry] of Object.entries(content.crew)) {
    const label = `crew.${key}`;
    if (!isRecord(entry)) {
      errors.push(`${label} must be an object.`);
      crewRolesUsable = false;
      continue;
    }
    if (entry.id !== key) errors.push(`${label}.id must equal "${key}".`);
    if (typeof entry.id === 'string') {
      if (seenCrewIds.has(entry.id)) errors.push(`crew has duplicate id "${entry.id}".`);
      seenCrewIds.add(entry.id);
    }
    if (!isNonEmptyString(entry.name)) errors.push(`${label}.name must be a non-empty string.`);
    const roleOk = isOneOf(ROLE_IDS, entry.role);
    const secondaryOk = isOneOf(ROLE_IDS, entry.secondary);
    if (!roleOk) {
      errors.push(`${label}.role must be a known role.`);
      crewRolesUsable = false;
    }
    if (!secondaryOk) {
      errors.push(`${label}.secondary must be a known role.`);
      crewRolesUsable = false;
    }
    if (roleOk && secondaryOk && entry.role === entry.secondary) {
      errors.push(`${label}.secondary must differ from its primary role.`);
      crewRolesUsable = false;
    }
  }

  // Sites.
  checkIdSet(errors, 'sites', SITE_IDS, content.sites);
  const seenSiteIds = new Set<string>();
  for (const [key, entry] of Object.entries(content.sites)) {
    const label = `sites.${key}`;
    if (!isRecord(entry)) {
      errors.push(`${label} must be an object.`);
      continue;
    }
    if (entry.id !== key) errors.push(`${label}.id must equal "${key}".`);
    if (typeof entry.id === 'string') {
      if (seenSiteIds.has(entry.id)) errors.push(`sites has duplicate id "${entry.id}".`);
      seenSiteIds.add(entry.id);
    }
    if (!isNonEmptyString(entry.name)) errors.push(`${label}.name must be a non-empty string.`);
    if (!isOneOf(SITE_KINDS, entry.kind)) {
      errors.push(`${label}.kind must be a known site kind.`);
    }
    if (!isPositiveInteger(entry.travelDays)) {
      errors.push(`${label}.travelDays must be a positive integer.`);
    }
    if (!isNonNegativeInteger(entry.fuelPerLeg)) {
      errors.push(`${label}.fuelPerLeg must be a non-negative integer.`);
    }
  }

  // Missions.
  checkIdSet(errors, 'missions', MISSION_IDS, content.missions);
  const seenMissionIds = new Set<string>();
  for (const [key, entry] of Object.entries(content.missions)) {
    const label = `missions.${key}`;
    if (!isRecord(entry)) {
      errors.push(`${label} must be an object.`);
      continue;
    }
    if (entry.id !== key) errors.push(`${label}.id must equal "${key}".`);
    if (typeof entry.id === 'string') {
      if (seenMissionIds.has(entry.id)) errors.push(`missions has duplicate id "${entry.id}".`);
      seenMissionIds.add(entry.id);
    }
    if (!isNonEmptyString(entry.name)) errors.push(`${label}.name must be a non-empty string.`);
    if (!isOneOf(SITE_IDS, entry.siteId) || !(entry.siteId in content.sites)) {
      errors.push(`${label}.siteId must name a known site.`);
    }
    if (typeof entry.repeatable !== 'boolean') {
      errors.push(`${label}.repeatable must be a boolean.`);
    }
    if (!isNonNegativeInteger(entry.workDays)) {
      errors.push(`${label}.workDays must be a non-negative integer.`);
    }
    checkCost(errors, `${label}.cost`, entry.cost, true);
    checkCost(errors, `${label}.reward`, entry.reward, true);
    if (!isInteger(entry.moraleDelta)) {
      errors.push(`${label}.moraleDelta must be an integer.`);
    }

    const rolesRaw: unknown = entry.roles;
    if (!Array.isArray(rolesRaw)) {
      errors.push(`${label}.roles must be an array.`);
    } else {
      let rolesValid = rolesRaw.length > 0;
      if (rolesRaw.length === 0) errors.push(`${label}.roles must list at least one role.`);
      for (const role of rolesRaw) {
        if (!isOneOf(ROLE_IDS, role)) {
          errors.push(`${label}.roles has unknown role "${String(role)}".`);
          rolesValid = false;
        }
      }
      if (rolesValid) {
        const roles: typeof entry.roles = entry.roles;
        if (crewRolesUsable && coverRoles(roles, CREW_IDS, content.crew) === null) {
          errors.push(`${label}.roles cannot be covered by the available crew.`);
        }
        if (shipsUsable && roles.length > maxBerths) {
          errors.push(`${label}.roles needs ${roles.length} crew but the largest ship has ${maxBerths} berths.`);
        }
      }
    }

    if (shipsUsable) {
      const cargo = Math.max(physicalCargo(entry.cost), physicalCargo(entry.reward));
      if (cargo > maxCargoCap) {
        errors.push(`${label} needs ${cargo} cargo but the largest ship carries ${maxCargoCap}.`);
      }
    }
  }

  // Objectives.
  checkIdSet(errors, 'objectives', OBJECTIVE_IDS, content.objectives);
  const seenObjectiveIds = new Set<string>();
  for (const [key, entry] of Object.entries(content.objectives)) {
    const label = `objectives.${key}`;
    if (!isRecord(entry)) {
      errors.push(`${label} must be an object.`);
      continue;
    }
    if (entry.id !== key) errors.push(`${label}.id must equal "${key}".`);
    if (typeof entry.id === 'string') {
      if (seenObjectiveIds.has(entry.id)) errors.push(`objectives has duplicate id "${entry.id}".`);
      seenObjectiveIds.add(entry.id);
    }
    if (!isNonEmptyString(entry.name)) errors.push(`${label}.name must be a non-empty string.`);
    if (!isNonEmptyString(entry.desc)) errors.push(`${label}.desc must be a non-empty string.`);
    if (typeof entry.done !== 'function') errors.push(`${label}.done must be a function.`);
  }

  // Start state.
  const start = content.start;
  checkCost(errors, 'start.resources', start.resources, true);
  const startModulesRaw: unknown = start.modules;
  if (!Array.isArray(startModulesRaw)) {
    errors.push('start.modules must be an array.');
  } else {
    const usedCells = new Set<number>();
    for (let index = 0; index < startModulesRaw.length; index += 1) {
      const label = `start.modules[${index}]`;
      const entry: unknown = startModulesRaw[index];
      if (!isRecord(entry)) {
        errors.push(`${label} must be an object.`);
        continue;
      }
      if (!isOneOf(MODULE_IDS, entry.moduleId) || !(entry.moduleId in content.modules)) {
        errors.push(`${label}.moduleId must name a known module.`);
      }
      if (!isInteger(entry.cell) || entry.cell < 0 || entry.cell >= GRID_CELL_COUNT) {
        errors.push(`${label}.cell must be an integer from 0 to ${GRID_CELL_COUNT - 1}.`);
      } else if (usedCells.has(entry.cell)) {
        errors.push(`${label}.cell ${entry.cell} is used more than once.`);
      } else {
        usedCells.add(entry.cell);
      }
    }
    if (baseCapsUsable && isRecord(start.resources)) {
      const caps = startingCaps(content);
      for (const resource of RESOURCE_IDS) {
        const amount = start.resources[resource];
        if (typeof amount === 'number' && Number.isFinite(amount) && amount > caps[resource]) {
          errors.push(`start.resources.${resource} (${amount}) exceeds the starting cap (${caps[resource]}).`);
        }
      }
    }
  }

  return errors;
}
