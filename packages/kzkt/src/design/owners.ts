import type { Group } from "./design";

/** A node's owners as rules read them, and the group they came from when the node names none. */
export interface EffectiveOwners {
  owners: readonly string[];
  inheritedFrom?: Group;
}

/**
 * The nearest group around a node that `isWanted` accepts. The search goes breadth first
 * outwards, so a group that holds the node wins over a group that holds that group.
 */
export const findNearestGroup = (
  nodeId: string,
  groups: readonly Group[],
  isWanted: (group: Group) => boolean,
): Group | undefined => {
  const visited = new Set<string>();
  const toHolders = (memberId: string): Group[] => {
    const parentId = groups.find((group) => group.id === memberId)?.parentId;
    return groups.filter((group) => group.childIds.includes(memberId) || group.id === parentId);
  };
  const findAmong = (memberIds: readonly string[]): Group | undefined => {
    const holders = memberIds.flatMap(toHolders).filter((group) => !visited.has(group.id));
    if (holders.length === 0) return undefined;

    holders.forEach((group) => visited.add(group.id));
    return holders.find(isWanted) ?? findAmong(holders.map((group) => group.id));
  };

  return findAmong([nodeId]);
};

/** A node's own owners when it names some, otherwise those of the nearest group that names some. */
export const getEffectiveOwners = (
  nodeId: string,
  ownOwners: readonly string[],
  groups: readonly Group[],
): EffectiveOwners => {
  if (ownOwners.length > 0) return { owners: ownOwners };

  const owningGroup = findNearestGroup(nodeId, groups, (group) => (group.owners ?? []).length > 0);
  if (owningGroup === undefined) return { owners: [] };
  return { owners: owningGroup.owners ?? [], inheritedFrom: owningGroup };
};
