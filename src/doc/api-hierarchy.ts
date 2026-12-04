/**
 * Shared Y.Doc hierarchy, z-order, and alignment helpers.
 */
import * as Y from 'yjs';
import {
  DEFAULT_GROUP_MIN_SIZE,
  MAX_NAME_LENGTH,
  MAX_STROKE_POINTS,
  MAX_TEXT_LENGTH,
} from '../constants.ts';
import {
  defaultLayerName,
  doc,
  localOrigin,
  objects,
  order,
  readNumber,
  readObjectSnapshot,
  readString,
  type ShapeType,
  type TextAlign,
  type YObjectMap,
} from './schema.ts';

/** Input payload when creating a new canvas object in `objects`. */
export interface CreateObjectInput {
  id?: string;
  type: ShapeType;
  name?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation?: number;
  color: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  radius?: number;
  opacity?: number;
  locked?: boolean;
  visible?: boolean;
  parentId?: string | null;
  fontSize?: number;
  fontWeight?: string;
  textAlign?: TextAlign;
  clipContent?: boolean;
  text?: string;
  src?: string;
  fromId?: string;
  toId?: string;
  x2?: number;
  y2?: number;
  points?: number[];
  createdBy?: string;
}

/** Generates a collision-resistant object ID. */
export function createObjectId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `obj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

/** Returns all object IDs sorted in bottom-to-top render order. */
export function getOrderedObjectIds(): string[] {
  const ordered = order.toArray();
  const seen = new Set<string>();
  const result: string[] = [];

  for (const id of ordered) {
    if (objects.has(id) && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  for (const id of objects.keys()) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

/** Returns all direct children IDs of `parentId` in z-order. */
function getChildIds(parentId: string): string[] {
  const children: string[] = [];
  for (const id of getOrderedObjectIds()) {
    const map = objects.get(id);
    if (map && map.get('parentId') === parentId) {
      children.push(id);
    }
  }
  return children;
}

/** Collects every descendant ID underneath the given `rootIds`. */
export function getDescendants(rootIds: string[]): string[] {
  const collected: string[] = [];
  const visited = new Set<string>();
  const queue = [...rootIds];

  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined || visited.has(current)) continue;
    visited.add(current);

    for (const [id, map] of objects.entries()) {
      if (!visited.has(id) && map.get('parentId') === current) {
        collected.push(id);
        queue.push(id);
      }
    }
  }
  return collected;
}

/** Returns true if reparenting `id` under `candidateParentId` would create a cycle. */
export function wouldCreateCycle(id: string, candidateParentId: string | null): boolean {
  if (!candidateParentId) return false;
  if (candidateParentId === id) return true;
  let cursor: string | null = candidateParentId;
  const seen = new Set<string>([id]);
  while (cursor) {
    if (seen.has(cursor)) return true;
    seen.add(cursor);
    const next: unknown = objects.get(cursor)?.get('parentId');
    cursor = typeof next === 'string' && next.length > 0 ? next : null;
  }
  return false;
}

/** Removes an object ID from `order`. Call inside an active transaction. */
export function removeFromOrder(id: string): void {
  const arr = order.toArray();
  for (let i = arr.length - 1; i >= 0; i--) {
    if (arr[i] === id) {
      order.delete(i, 1);
    }
  }
}

/** Moves an object in the z-order array to `targetIndex`. */
export function reorderObject(id: string, targetIndex: number): void {
  if (!objects.has(id)) return;
  doc.transact(
    () => (
      removeFromOrder(id),
      order.insert(Math.max(0, Math.min(order.length, targetIndex)), [id])
    ),
    localOrigin
  );
}

/** Moves an object to the top of the z-order stack. */
export function bringToFront(id: string): void {
  if (!objects.has(id)) return;
  doc.transact(() => (removeFromOrder(id), order.push([id])), localOrigin);
}

/** Moves an object to the bottom of the z-order stack. */
export function sendToBack(id: string): void {
  if (!objects.has(id)) return;
  doc.transact(() => (removeFromOrder(id), order.insert(0, [id])), localOrigin);
}

/** Moves an object one step forward or backward in z-order. */
export function bringForward(id: string): void {
  if (!objects.has(id)) return;
  const idx = getOrderedObjectIds().indexOf(id);
  if (idx !== -1 && idx < order.length - 1) reorderObject(id, idx + 1);
}

/** Moves an object one step backward in z-order. */
export function sendBackward(id: string): void {
  if (!objects.has(id)) return;
  const idx = getOrderedObjectIds().indexOf(id);
  if (idx > 0) reorderObject(id, idx - 1);
}

/** Sets `parentId` on `id` if it exists and would not form a cycle. */
export function reparentObject(id: string, newParentId: string | null): void {
  const map = objects.get(id);
  if (!map) return;
  if (newParentId !== null && (!objects.has(newParentId) || wouldCreateCycle(id, newParentId)))
    return;
  doc.transact(() => map.set('parentId', newParentId), localOrigin);
}

function writeOptionalProps(map: YObjectMap, input: CreateObjectInput): void {
  const keys = [
    'fill',
    'stroke',
    'strokeWidth',
    'radius',
    'opacity',
    'locked',
    'visible',
    'parentId',
    'fontSize',
    'fontWeight',
    'textAlign',
    'clipContent',
    'src',
  ] as const;
  for (const key of keys) {
    const val = input[key];
    if (val !== undefined) map.set(key, val);
  }
}

function writeConnectorFields(map: YObjectMap, input: CreateObjectInput): void {
  if (input.fromId !== undefined) map.set('fromId', input.fromId);
  if (input.toId !== undefined) map.set('toId', input.toId);
  map.set('x2', input.x2 ?? input.x + input.w);
  map.set('y2', input.y2 ?? input.y + input.h);
}

function writeShapeSpecificFields(map: YObjectMap, input: CreateObjectInput): void {
  if (input.type === 'note' || input.type === 'text') {
    map.set('text', new Y.Text((input.text ?? '').slice(0, MAX_TEXT_LENGTH)));
  } else if (input.type === 'arrow' || input.type === 'line') {
    writeConnectorFields(map, input);
  } else if (input.type === 'stroke') {
    const yPoints = new Y.Array<number>();
    if (input.points && input.points.length > 0)
      yPoints.push(input.points.slice(0, MAX_STROKE_POINTS));
    map.set('points', yPoints);
  }
}

/** Serializes a `CreateObjectInput` into a newly constructed `YObjectMap`. */
export function writeObjectToMap(id: string, input: CreateObjectInput): YObjectMap {
  const map: YObjectMap = new Y.Map<unknown>();
  map.set('id', id);
  map.set('type', input.type);
  map.set('name', (input.name ?? defaultLayerName(input.type)).slice(0, MAX_NAME_LENGTH));
  map.set('x', input.x);
  map.set('y', input.y);
  map.set('w', input.w);
  map.set('h', input.h);
  map.set('rotation', input.rotation ?? 0);
  map.set('color', input.color);
  map.set('createdBy', input.createdBy ?? localOrigin.user);

  writeOptionalProps(map, input);
  writeShapeSpecificFields(map, input);
  return map;
}

function computeUnionBounds(ids: string[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const id of ids) {
    const map = objects.get(id);
    if (!map) continue;
    const snap = readObjectSnapshot(map);
    minX = Math.min(minX, snap.x);
    minY = Math.min(minY, snap.y);
    maxX = Math.max(maxX, snap.x + snap.w);
    maxY = Math.max(maxY, snap.y + snap.h);
  }
  return { minX, minY, maxX, maxY };
}

/** Groups two or more objects under a shared `group` container. */
export function groupObjects(ids: string[], createdBy = localOrigin.user): string | null {
  const validIds = ids.filter((id) => objects.has(id));
  const firstId = validIds[0];
  if (validIds.length < 2 || !firstId) return null;

  const { minX, minY, maxX, maxY } = computeUnionBounds(validIds);
  const firstMap = objects.get(firstId);
  const firstParent = firstMap ? readObjectSnapshot(firstMap).parentId : null;
  const allSameParent = validIds.every((id) => {
    const m = objects.get(id);
    return (m ? readObjectSnapshot(m).parentId : null) === firstParent;
  });

  const groupId = createObjectId();
  doc.transact(() => {
    const groupMap = writeObjectToMap(groupId, {
      id: groupId,
      type: 'group',
      name: 'Group',
      x: minX,
      y: minY,
      w: Math.max(DEFAULT_GROUP_MIN_SIZE, maxX - minX),
      h: Math.max(DEFAULT_GROUP_MIN_SIZE, maxY - minY),
      color: '#7DA9FF',
      fill: 'none',
      stroke: 'none',
      strokeWidth: 0,
      parentId: allSameParent ? firstParent : null,
      createdBy,
    });
    objects.set(groupId, groupMap);
    order.push([groupId]);
    for (const id of validIds) {
      const m = objects.get(id);
      if (m && !wouldCreateCycle(id, groupId)) m.set('parentId', groupId);
    }
  }, localOrigin);
  return groupId;
}

/** Dissolves a group and promotes its direct children to the group's parent. */
export function ungroupObject(groupId: string): string[] {
  const groupMap = objects.get(groupId);
  if (!groupMap) return [];
  const groupSnap = readObjectSnapshot(groupMap);
  if (groupSnap.type !== 'group') return [];

  const childIds = getChildIds(groupId);
  doc.transact(() => {
    for (const cid of childIds) {
      objects.get(cid)?.set('parentId', groupSnap.parentId);
    }
    objects.delete(groupId);
    removeFromOrder(groupId);
  }, localOrigin);

  return childIds;
}

/** Shifts a single object map by `(dx, dy)` and clears snap anchors on moved connectors. */
export function shiftMapBy(map: YObjectMap, dx: number, dy: number): void {
  const type = readString(map, 'type');
  const oldX = readNumber(map, 'x');
  const oldY = readNumber(map, 'y');
  map.set('x', oldX + dx);
  map.set('y', oldY + dy);
  if (type === 'arrow' || type === 'line') {
    map.set('x2', readNumber(map, 'x2', oldX) + dx);
    map.set('y2', readNumber(map, 'y2', oldY) + dy);
    map.delete('fromId');
    map.delete('toId');
  }
}
