/**
 * O(1) reverse dependency index mapping shapes/frames to dependent arrows and children.
 */
import type { Container } from 'pixi.js';
import { getOrderedObjectIds } from '../doc/api.ts';
import type { CanvasObjectSnapshot } from '../doc/schema.ts';

export interface ReverseDeps {
  endpoints: Map<string, Set<string>>;
  children: Map<string, Set<string>>;
  refs: Map<string, { fromId?: string; toId?: string; parentId: string | null }>;
}

export function createReverseDeps(): ReverseDeps {
  return { endpoints: new Map(), children: new Map(), refs: new Map() };
}

function toggleRefSet(
  bucketMap: Map<string, Set<string>>,
  targetId: string | null | undefined,
  ownerId: string,
  add: boolean
): void {
  if (!targetId) return;
  let set = bucketMap.get(targetId);
  if (add) {
    if (!set) bucketMap.set(targetId, (set = new Set()));
    set.add(ownerId);
    return;
  }
  if (!set) return;
  set.delete(ownerId);
  if (set.size === 0) bucketMap.delete(targetId);
}

export function updateReverseDeps(
  deps: ReverseDeps,
  snap: CanvasObjectSnapshot | null,
  id: string
): void {
  const prev = deps.refs.get(id);
  if (prev) {
    toggleRefSet(deps.endpoints, prev.fromId, id, false);
    toggleRefSet(deps.endpoints, prev.toId, id, false);
    toggleRefSet(deps.children, prev.parentId, id, false);
    deps.refs.delete(id);
  }
  if (!snap) return;
  toggleRefSet(deps.endpoints, snap.fromId, id, true);
  toggleRefSet(deps.endpoints, snap.toId, id, true);
  toggleRefSet(deps.children, snap.parentId, id, true);
  deps.refs.set(id, { fromId: snap.fromId, toId: snap.toId, parentId: snap.parentId });
}

export function queueDependentsFromIndex(
  deps: ReverseDeps,
  dirtyIds: Set<string>,
  mountDirtyIds: Set<string>,
  targetId: string
): void {
  const epSet = deps.endpoints.get(targetId);
  if (epSet) {
    for (const id of epSet) dirtyIds.add(id);
  }
  const childSet = deps.children.get(targetId);
  if (childSet) {
    for (const id of childSet) {
      dirtyIds.add(id);
      mountDirtyIds.add(id);
    }
  }
}

export function applyZOrderToViews<T extends { container: Container }>(
  views: Map<string, T>
): void {
  const parentIndices = new Map<Container, number>();
  for (const id of getOrderedObjectIds()) {
    const entry = views.get(id);
    const parent = entry?.container.parent;
    if (!entry || !parent) continue;
    const nextIdx = parentIndices.get(parent) ?? 0;
    const curIdx = parent.children.indexOf(entry.container);
    if (curIdx !== -1 && curIdx !== nextIdx) parent.setChildIndex(entry.container, nextIdx);
    parentIndices.set(parent, nextIdx + 1);
  }
}

export function resolveFrameAncestorId<T extends { type: string; snap: CanvasObjectSnapshot }>(
  views: Map<string, T>,
  snap: CanvasObjectSnapshot
): string | null {
  let cursor = snap.parentId;
  const seen = new Set<string>([snap.id]);
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const entry = views.get(cursor);
    if (!entry) return null;
    if (entry.type === 'frame') return cursor;
    cursor = entry.snap.parentId;
  }
  return null;
}
