import type { Equipment } from './types';

/**
 * Returns all descendant equipment IDs (children, grandchildren, etc.) of a given equipment.
 * Safe against corrupted/cyclic graphs via visited tracking.
 */
export function getDescendantEquipmentIds(
  equipmentId: string,
  allEquipment: readonly Equipment[],
): Set<string> {
  const childrenByParent = new Map<string, string[]>();
  for (const eq of allEquipment) {
    if (eq.deletedAt || !eq.parentEquipmentId) continue;
    const list = childrenByParent.get(eq.parentEquipmentId) ?? [];
    list.push(eq.id);
    childrenByParent.set(eq.parentEquipmentId, list);
  }

  const descendants = new Set<string>();
  const queue: string[] = [...(childrenByParent.get(equipmentId) ?? [])];
  while (queue.length > 0) {
    const next = queue.shift()!;
    if (next === equipmentId || descendants.has(next)) continue;
    descendants.add(next);
    const children = childrenByParent.get(next);
    if (children) {
      queue.push(...children);
    }
  }
  return descendants;
}

/**
 * Checks whether setting `candidateParentId` as the parent of `equipmentId`
 * would introduce a self-reference or cycle in the asset hierarchy.
 */
export function wouldCreateEquipmentCycle(
  equipmentId: string,
  candidateParentId: string | null | undefined,
  allEquipment: readonly Equipment[],
): boolean {
  if (!candidateParentId) return false;
  if (candidateParentId === equipmentId) return true;
  const descendants = getDescendantEquipmentIds(equipmentId, allEquipment);
  return descendants.has(candidateParentId);
}

/**
 * Returns the ancestor chain from root parent down to immediate parent (excluding self).
 */
export function getEquipmentAncestors(
  equipmentId: string,
  allEquipment: readonly Equipment[],
): Equipment[] {
  const byId = new Map<string, Equipment>();
  for (const eq of allEquipment) {
    if (!eq.deletedAt) {
      byId.set(eq.id, eq);
    }
  }

  const ancestors: Equipment[] = [];
  const visited = new Set<string>([equipmentId]);
  let current = byId.get(equipmentId);

  while (current?.parentEquipmentId) {
    const parentId = current.parentEquipmentId;
    if (visited.has(parentId)) break;
    visited.add(parentId);
    const parent = byId.get(parentId);
    if (!parent) break;
    ancestors.unshift(parent);
    current = parent;
  }

  return ancestors;
}

/**
 * Counts direct active sub-assets for every parent equipment ID.
 */
export function countDirectSubAssets(allEquipment: readonly Equipment[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const eq of allEquipment) {
    if (eq.deletedAt || !eq.parentEquipmentId) continue;
    counts.set(eq.parentEquipmentId, (counts.get(eq.parentEquipmentId) ?? 0) + 1);
  }
  return counts;
}

/**
 * Returns active equipment eligible to be selected as parent of `equipmentId`
 * (excludes self and any descendants to guarantee an acyclic hierarchy).
 */
export function getAvailableParentCandidates(
  equipmentId: string | null | undefined,
  allEquipment: readonly Equipment[],
): Equipment[] {
  const excluded = new Set<string>();
  if (equipmentId) {
    excluded.add(equipmentId);
    for (const descId of getDescendantEquipmentIds(equipmentId, allEquipment)) {
      excluded.add(descId);
    }
  }
  return allEquipment
    .filter((eq) => !eq.deletedAt && !excluded.has(eq.id))
    .sort((a, b) => a.code.localeCompare(b.code, 'pt-BR'));
}

/**
 * Returns active equipment eligible to be attached as a direct sub-asset of `parentId`
 * (excludes `parentId`, already-attached children of `parentId`, and ancestors of `parentId`).
 */
export function getLinkableSubAssetCandidates(
  parentId: string,
  allEquipment: readonly Equipment[],
): Equipment[] {
  const ancestorIds = new Set(getEquipmentAncestors(parentId, allEquipment).map((a) => a.id));
  return allEquipment
    .filter(
      (eq) =>
        !eq.deletedAt &&
        eq.id !== parentId &&
        eq.parentEquipmentId !== parentId &&
        !ancestorIds.has(eq.id),
    )
    .sort((a, b) => a.code.localeCompare(b.code, 'pt-BR'));
}
