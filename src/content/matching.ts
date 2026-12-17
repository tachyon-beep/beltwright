import type { CrewDef, CrewId, RoleId } from './types';

/**
 * Assign distinct crew to each required role, using primary or secondary role.
 * Each crew member covers at most one role; extra selected crew are ignored.
 * Bipartite matching (Kuhn's algorithm) with deterministic iteration order:
 * roles in the mission's listed order, crew in the selected order.
 * Returns the crew assigned to each role slot, or null when no cover exists.
 */
export function coverRoles(
  roles: readonly RoleId[],
  crewIds: readonly CrewId[],
  crewDefs: Record<CrewId, CrewDef>,
): CrewId[] | null {
  const roleForCrew: number[] = crewIds.map(() => -1);

  const assign = (roleIndex: number, seen: boolean[]): boolean => {
    const role = roles[roleIndex];
    for (let crewIndex = 0; crewIndex < crewIds.length; crewIndex += 1) {
      if (seen[crewIndex]) continue;
      const def = crewDefs[crewIds[crewIndex]];
      if (def === undefined) continue;
      if (def.role !== role && def.secondary !== role) continue;
      seen[crewIndex] = true;
      const previousRole = roleForCrew[crewIndex];
      if (previousRole === -1 || assign(previousRole, seen)) {
        roleForCrew[crewIndex] = roleIndex;
        return true;
      }
    }
    return false;
  };

  for (let roleIndex = 0; roleIndex < roles.length; roleIndex += 1) {
    if (!assign(roleIndex, crewIds.map(() => false))) return null;
  }

  const assignment: CrewId[] = [];
  for (let roleIndex = 0; roleIndex < roles.length; roleIndex += 1) {
    let assigned: CrewId | null = null;
    for (let crewIndex = 0; crewIndex < crewIds.length; crewIndex += 1) {
      if (roleForCrew[crewIndex] === roleIndex) {
        assigned = crewIds[crewIndex];
        break;
      }
    }
    if (assigned === null) return null;
    assignment.push(assigned);
  }
  return assignment;
}
