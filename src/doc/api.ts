/**
 * High-level Yjs document mutation and query API for canvas objects.
 * Every mutation executes inside `doc.transact(..., localOrigin)` for per-user undo.
 */
import {
  DUPLICATE_OFFSET_PX,
  MAX_BOARD_OBJECTS,
  MAX_NAME_LENGTH,
  MAX_TEXT_LENGTH,
  MIN_OBJECT_SIZE,
} from '../constants.ts';
import {
  doc,
  getNoteYText,
  localOrigin,
  objects,
  order,
  readObjectSnapshot,
  type CanvasObjectSnapshot,
  type TextAlign,
  type YObjectMap,
} from './schema.ts';
import {
  createObjectId,
  getDescendants,
  getOrderedObjectIds,
  removeFromOrder,
  shiftMapBy,
  wouldCreateCycle,
  writeObjectToMap,
  type CreateObjectInput,
} from './api-hierarchy.ts';

export type { CreateObjectInput };
export {
  bringForward,
  bringToFront,
  createObjectId,
  getDescendants,
  getOrderedObjectIds,
  groupObjects,
  reorderObject,
  reparentObject,
  sendBackward,
  sendToBack,
  ungroupObject,
} from './api-hierarchy.ts';
export { alignObjects, distributeObjects, type AlignMode } from './api-layout.ts';

/** Mutable fields accepted by `updateObject` and `updateObjects`. */
export interface UpdateObjectFields {
  name?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  rotation?: number;
  color?: string;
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
  fromId?: string | undefined;
  toId?: string | undefined;
  x2?: number;
  y2?: number;
}

/** Reads an object snapshot by ID, or returns `undefined` if missing. */
export function getObjectSnapshot(id: string): CanvasObjectSnapshot | undefined {
  const map = objects.get(id);
  return map ? readObjectSnapshot(map) : undefined;
}

function applyGeometryFields(map: YObjectMap, fields: UpdateObjectFields): void {
  if (fields.x !== undefined) map.set('x', fields.x);
  if (fields.y !== undefined) map.set('y', fields.y);
  if (fields.w !== undefined) map.set('w', fields.w);
  if (fields.h !== undefined) map.set('h', fields.h);
  if (fields.rotation !== undefined) map.set('rotation', fields.rotation);
  if (fields.x2 !== undefined) map.set('x2', fields.x2);
  if (fields.y2 !== undefined) map.set('y2', fields.y2);
}

function applyStyleFields(map: YObjectMap, fields: UpdateObjectFields): void {
  if (fields.name !== undefined) map.set('name', fields.name.slice(0, MAX_NAME_LENGTH));
  if (fields.color !== undefined) map.set('color', fields.color);
  if (fields.fill !== undefined) map.set('fill', fields.fill);
  if (fields.stroke !== undefined) map.set('stroke', fields.stroke);
  if (fields.strokeWidth !== undefined) map.set('strokeWidth', Math.max(0, fields.strokeWidth));
  if (fields.radius !== undefined) map.set('radius', Math.max(0, fields.radius));
  if (fields.opacity !== undefined) map.set('opacity', Math.min(1, Math.max(0, fields.opacity)));
}

function applyMetaAndTextFields(map: YObjectMap, fields: UpdateObjectFields): void {
  if (fields.locked !== undefined) map.set('locked', fields.locked);
  if (fields.visible !== undefined) map.set('visible', fields.visible);
  if (fields.fontSize !== undefined) map.set('fontSize', Math.max(8, fields.fontSize));
  if (fields.fontWeight !== undefined) map.set('fontWeight', fields.fontWeight);
  if (fields.textAlign !== undefined) map.set('textAlign', fields.textAlign);
  if (fields.clipContent !== undefined) map.set('clipContent', fields.clipContent);
}

function applyEndpointRef(
  map: YObjectMap,
  key: 'fromId' | 'toId',
  value: string | undefined
): void {
  if (value === undefined) map.delete(key);
  else map.set(key, value);
}

/** Creates a new canvas object in `objects` and appends it to `order`. Returns its ID. */
export function createObject(input: CreateObjectInput): string {
  const id = input.id ?? createObjectId();
  if (objects.size >= MAX_BOARD_OBJECTS) return id;
  doc.transact(() => {
    objects.set(id, writeObjectToMap(id, input));
    order.push([id]);
  }, localOrigin);
  return id;
}

/** Updates fields on a single object inside one local undo transaction. */
export function updateObject(id: string, fields: UpdateObjectFields): void {
  const map = objects.get(id);
  if (!map) return;

  doc.transact(() => {
    applyGeometryFields(map, fields);
    applyStyleFields(map, fields);
    applyMetaAndTextFields(map, fields);

    if ('parentId' in fields) {
      const nextParent = fields.parentId ?? null;
      if (nextParent === null || !wouldCreateCycle(id, nextParent)) {
        map.set('parentId', nextParent);
      }
    }
    if ('fromId' in fields) applyEndpointRef(map, 'fromId', fields.fromId);
    if ('toId' in fields) applyEndpointRef(map, 'toId', fields.toId);
  }, localOrigin);
}

/** Batch-updates common scalar fields across multiple object IDs in one transaction. */
export function updateObjects(ids: string[], fields: UpdateObjectFields): void {
  if (ids.length === 0) return;
  doc.transact(() => {
    for (const id of ids) {
      const map = objects.get(id);
      if (!map) continue;
      applyGeometryFields(map, fields);
      applyStyleFields(map, fields);
      applyMetaAndTextFields(map, fields);
    }
  }, localOrigin);
}

/** Moves the given objects and all of their descendants by `(dx, dy)`. */
export function moveObjects(ids: string[], dx: number, dy: number): void {
  if (ids.length === 0 || (dx === 0 && dy === 0)) return;
  const allIds = new Set<string>(ids);
  for (const desc of getDescendants(ids)) allIds.add(desc);

  doc.transact(() => {
    for (const id of allIds) {
      const map = objects.get(id);
      if (map) shiftMapBy(map, dx, dy);
    }
  }, localOrigin);
}

/** Resizes and repositions a single object, clamping dimensions to `MIN_OBJECT_SIZE`. */
export function resizeObject(
  id: string,
  bounds: { x: number; y: number; w: number; h: number }
): void {
  const map = objects.get(id);
  if (!map) return;
  doc.transact(() => {
    map.set('x', bounds.x);
    map.set('y', bounds.y);
    map.set('w', Math.max(MIN_OBJECT_SIZE, bounds.w));
    map.set('h', Math.max(MIN_OBJECT_SIZE, bounds.h));
  }, localOrigin);
}

/** Deletes a single object and its descendants. */
export function deleteObject(id: string): void {
  deleteObjects([id]);
}

/** Deletes multiple objects, all descendants, and their `order` entries. */
export function deleteObjects(ids: string[]): void {
  if (ids.length === 0) return;
  const toDelete = new Set<string>(ids.filter((id) => objects.has(id)));
  for (const desc of getDescendants(Array.from(toDelete))) toDelete.add(desc);
  if (toDelete.size === 0) return;

  doc.transact(() => {
    for (const id of toDelete) objects.delete(id);
    for (const id of toDelete) removeFromOrder(id);
  }, localOrigin);
}

function cloneSnapshotToDoc(
  snap: CanvasObjectSnapshot,
  newId: string,
  mappedParent: string | null,
  options: { offset: number; suffixCopy: boolean; createdBy: string }
): void {
  const copyMap = writeObjectToMap(newId, {
    id: newId,
    type: snap.type,
    name: options.suffixCopy ? `${snap.name} Copy` : snap.name,
    x: snap.x + options.offset,
    y: snap.y + options.offset,
    w: snap.w,
    h: snap.h,
    rotation: snap.rotation,
    color: snap.color,
    fill: snap.hasExplicitFill ? snap.fill : undefined,
    stroke: snap.hasExplicitStroke ? snap.stroke : undefined,
    strokeWidth: snap.strokeWidth,
    radius: snap.radius,
    opacity: snap.opacity,
    locked: false,
    visible: snap.visible,
    parentId: mappedParent,
    fontSize: snap.fontSize,
    fontWeight: snap.fontWeight,
    textAlign: snap.textAlign,
    clipContent: snap.clipContent,
    text: snap.text,
    src: snap.src,
    x2: snap.x2 !== undefined ? snap.x2 + options.offset : undefined,
    y2: snap.y2 !== undefined ? snap.y2 + options.offset : undefined,
    points: snap.points,
    createdBy: options.createdBy,
  });
  objects.set(newId, copyMap);
  order.push([newId]);
}

/** Duplicates the selected objects (and descendants) with an optional coordinate offset. */
export function duplicateObjects(
  ids: string[],
  offset = DUPLICATE_OFFSET_PX,
  createdBy = localOrigin.user
): string[] {
  const validRoots = ids.filter((id) => objects.has(id));
  if (validRoots.length === 0) return [];

  const allSource = new Set<string>(validRoots);
  for (const d of getDescendants(validRoots)) allSource.add(d);

  const orderedSource = getOrderedObjectIds().filter((id) => allSource.has(id));
  const idRemap = new Map<string, string>();
  for (const oldId of orderedSource) idRemap.set(oldId, createObjectId());

  doc.transact(() => {
    for (const oldId of orderedSource) {
      const snap = getObjectSnapshot(oldId);
      const newId = idRemap.get(oldId);
      if (!snap || !newId) continue;
      const mappedParent = snap.parentId ? (idRemap.get(snap.parentId) ?? snap.parentId) : null;
      cloneSnapshotToDoc(snap, newId, mappedParent, { offset, suffixCopy: true, createdBy });
    }
  }, localOrigin);

  return validRoots
    .map((id) => idRemap.get(id))
    .filter((id): id is string => typeof id === 'string');
}

/** Pastes serialized clipboard snapshots into the board as new root/child objects. */
export function pasteObjects(
  snapshots: CanvasObjectSnapshot[],
  offset = DUPLICATE_OFFSET_PX,
  createdBy = localOrigin.user
): string[] {
  if (snapshots.length === 0) return [];
  const idRemap = new Map<string, string>();
  for (const snap of snapshots) idRemap.set(snap.id, createObjectId());

  const createdRoots: string[] = [];
  doc.transact(() => {
    for (const snap of snapshots) {
      const newId = idRemap.get(snap.id);
      if (!newId) continue;
      const mappedParent = snap.parentId ? (idRemap.get(snap.parentId) ?? null) : null;
      if (!mappedParent) createdRoots.push(newId);
      cloneSnapshotToDoc(snap, newId, mappedParent, { offset, suffixCopy: false, createdBy });
    }
  }, localOrigin);

  return createdRoots;
}

function computeTextDiff(
  prevText: string,
  nextText: string
): { prefix: number; deleteLen: number; insertStr: string } | null {
  if (prevText === nextText) return null;

  let prefix = 0;
  const minLen = Math.min(prevText.length, nextText.length);
  while (prefix < minLen && prevText.charCodeAt(prefix) === nextText.charCodeAt(prefix)) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < prevText.length - prefix &&
    suffix < nextText.length - prefix &&
    prevText.charCodeAt(prevText.length - 1 - suffix) ===
      nextText.charCodeAt(nextText.length - 1 - suffix)
  ) {
    suffix++;
  }

  const deleteLen = prevText.length - prefix - suffix;
  const insertStr = nextText.slice(prefix, nextText.length - suffix);
  return deleteLen === 0 && insertStr.length === 0 ? null : { prefix, deleteLen, insertStr };
}

/** Applies a prefix/suffix diff from `nextText` against the object's `Y.Text`. */
export function applyNoteTextDiff(id: string, nextText: string): void {
  const map = objects.get(id);
  const yText = map ? getNoteYText(map) : undefined;
  if (!yText) return;

  const clamped = nextText.slice(0, MAX_TEXT_LENGTH);
  const diff = computeTextDiff(yText.toString(), clamped);
  if (!diff) return;

  doc.transact(() => {
    if (diff.deleteLen > 0) yText.delete(diff.prefix, diff.deleteLen);
    if (diff.insertStr.length > 0) yText.insert(diff.prefix, diff.insertStr);
  }, localOrigin);
}
