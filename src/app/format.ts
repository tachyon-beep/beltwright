import {
  RESOURCE_IDS,
  RESOURCE_NAMES,
  ROLE_NAMES,
  type Content,
  type Cost,
  type CrewId,
  type GameEvent,
  type RoleId,
} from '../sim';

export type LogKind =
  | 'build'
  | 'dispatch'
  | 'production'
  | 'arrival'
  | 'warning'
  | 'objective'
  | 'victory';

/** Short text label shown next to each event-log row; never colour alone. */
export const LOG_KIND_LABELS: Record<LogKind, string> = {
  build: 'BUILD',
  dispatch: 'DISPATCH',
  production: 'PROD',
  arrival: 'ARRIVAL',
  warning: 'ALERT',
  objective: 'GOAL',
  victory: 'VICTORY',
};

/**
 * Display strings for the app layer. Nothing here changes game rules; costs,
 * rewards, and event payloads come straight from the sim/content tables.
 */

function singularize(name: string, amount: number): string {
  if (amount === 1 && name.endsWith('s')) return name.slice(0, -1);
  return name;
}

/** e.g. { parts: 4 } -> "4 parts"; empty -> the supplied empty label. */
export function formatCost(cost: Cost | undefined, emptyLabel = 'nothing'): string {
  if (cost === undefined) return emptyLabel;
  const parts: string[] = [];
  for (const id of RESOURCE_IDS) {
    const amount = cost[id] ?? 0;
    if (amount <= 0) continue;
    const name = singularize(RESOURCE_NAMES[id].toLowerCase(), amount);
    parts.push(`${amount} ${name}`);
  }
  return parts.length === 0 ? emptyLabel : parts.join(', ');
}

export function formatSigned(value: number): string {
  return value > 0 ? `+${value}` : `${value}`;
}

export function formatRoleNames(roles: readonly RoleId[]): string {
  if (roles.length === 0) return 'no roles';
  return roles.map((role) => ROLE_NAMES[role]).join(', ');
}

export function formatCrewNames(crewIds: readonly CrewId[], content: Content): string {
  if (crewIds.length === 0) return 'no crew';
  return crewIds.map((crewId) => content.crew[crewId].name).join(', ');
}

export function formatDayCount(days: number): string {
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

export interface EventDescription {
  kind: LogKind;
  text: string;
  /** Important-alert wording for the polite live region, or null for quiet events. */
  alert: string | null;
}

function announce(day: number, text: string): string {
  return `Day ${day}: ${text}`;
}

function hasAnyAmount(cost: Cost | undefined): boolean {
  if (cost === undefined) return false;
  return RESOURCE_IDS.some((id) => (cost[id] ?? 0) > 0);
}

/**
 * Turn one sim event into a log line plus (for important events) an alert.
 * Production is deliberately quiet in the live region; the log still records
 * it. Food shortfalls keep a stable alert string so a run of shortages does
 * not re-announce every day.
 */
export function describeEvent(event: GameEvent, content: Content): EventDescription {
  switch (event.type) {
    case 'build': {
      const moduleDef = content.modules[event.moduleId];
      const text = `${moduleDef.name} built at cell ${event.cell} (${formatCost(event.cost)}).`;
      return { kind: 'build', text, alert: announce(event.day, text) };
    }
    case 'dispatch': {
      const shipDef = content.ships[event.shipId];
      const siteDef = content.sites[event.siteId];
      const missionDef = content.missions[event.missionId];
      const crewText = formatCrewNames(event.crewIds, content);
      const text =
        `${shipDef.name} dispatched to ${siteDef.name} on ${missionDef.name} with ${crewText} ` +
        `(${formatDayCount(event.days)}, ${event.fuelCost} fuel).`;
      return { kind: 'dispatch', text, alert: announce(event.day, text) };
    }
    case 'food.shortfall': {
      const text = `Food shortfall: the crew went hungry (${event.deficit} food short).`;
      return { kind: 'warning', text, alert: text };
    }
    case 'production': {
      const overflow = hasAnyAmount(event.overflow)
        ? `; overflow ${formatCost(event.overflow)}`
        : '';
      const text =
        `Production: consumed ${formatCost(event.consumed)}; ` +
        `gained ${formatCost(event.gained)}${overflow}.`;
      return { kind: 'production', text, alert: null };
    }
    case 'ship.arrived': {
      const shipDef = content.ships[event.shipId];
      const siteDef = content.sites[event.siteId];
      const missionDef = content.missions[event.missionId];
      const overflow = hasAnyAmount(event.overflow)
        ? `; overflow ${formatCost(event.overflow)}`
        : '';
      const text =
        `${shipDef.name} returned from ${siteDef.name} on ${missionDef.name}: ` +
        `gained ${formatCost(event.cargo)}; morale ${formatSigned(event.moraleDelta)}${overflow}.`;
      return { kind: 'arrival', text, alert: announce(event.day, text) };
    }
    case 'objective.completed': {
      const objectiveDef = content.objectives[event.objectiveId];
      const text = `Objective complete: ${objectiveDef.name}.`;
      return { kind: 'objective', text, alert: announce(event.day, text) };
    }
    case 'victory': {
      const text = 'Victory — every objective is complete.';
      return { kind: 'victory', text, alert: announce(event.day, text) };
    }
  }
}
