import * as Y from 'yjs';
import {
  doc,
  objects,
  order,
  meta,
  localOrigin,
  getNoteYText,
  readNumber,
  readString,
  readObjectSnapshot,
  type ShapeType,
  type YObjectMap,
  type CanvasObjectSnapshot,
} from './schema.ts';

export { doc, objects, order, meta, localOrigin };
export type { ShapeType, YObjectMap, CanvasObjectSnapshot };

export interface CreateObjectInput {
  id?: string;
  type: ShapeType;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation?: number;
  color: string;
  text?: string;
  fromId?: string;
  toId?: string;
  x2?: number;
  y2?: number;
  points?: number[];
  createdBy?: string;
}

export interface UpdateObjectFields {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  rotation?: number;
  color?: string;
  fromId?: string | undefined;
  toId?: string | undefined;
  x2?: number;
  y2?: number;
}

export function createObjectId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `obj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

export function getObjectMap(id: string): YObjectMap | undefined {
  return objects.get(id);
}

export function getObjectSnapshot(id: string): CanvasObjectSnapshot | undefined {
  const map = objects.get(id);
  return map ? readObjectSnapshot(map) : undefined;
}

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

export function createObject(input: CreateObjectInput): string {
  const id = input.id ?? createObjectId();

  doc.transact(() => {
    const map: YObjectMap = new Y.Map<unknown>();
    map.set('id', id);
    map.set('type', input.type);
    map.set('x', input.x);
    map.set('y', input.y);
    map.set('w', input.w);
    map.set('h', input.h);
    map.set('rotation', input.rotation ?? 0);
    map.set('color', input.color);
    map.set('createdBy', input.createdBy ?? localOrigin.user);

    if (input.type === 'note') {
      map.set('text', new Y.Text(input.text ?? ''));
    }

    if (input.type === 'arrow') {
      if (input.fromId !== undefined) map.set('fromId', input.fromId);
      if (input.toId !== undefined) map.set('toId', input.toId);
      map.set('x2', input.x2 ?? input.x + input.w);
      map.set('y2', input.y2 ?? input.y + input.h);
    }

    if (input.type === 'stroke') {
      const yPoints = new Y.Array<number>();
      if (input.points && input.points.length > 0) {
        yPoints.push(input.points);
      }
      map.set('points', yPoints);
    }

    objects.set(id, map);
    order.push([id]);
  }, localOrigin);

  return id;
}

export function updateObject(id: string, fields: UpdateObjectFields): void {
  const map = objects.get(id);
  if (!map) return;

  doc.transact(() => {
    if (fields.x !== undefined) map.set('x', fields.x);
    if (fields.y !== undefined) map.set('y', fields.y);
    if (fields.w !== undefined) map.set('w', fields.w);
    if (fields.h !== undefined) map.set('h', fields.h);
    if (fields.rotation !== undefined) map.set('rotation', fields.rotation);
    if (fields.color !== undefined) map.set('color', fields.color);
    if (fields.x2 !== undefined) map.set('x2', fields.x2);
    if (fields.y2 !== undefined) map.set('y2', fields.y2);

    if ('fromId' in fields) {
      if (fields.fromId === undefined) {
        map.delete('fromId');
      } else {
        map.set('fromId', fields.fromId);
      }
    }

    if ('toId' in fields) {
      if (fields.toId === undefined) {
        map.delete('toId');
      } else {
        map.set('toId', fields.toId);
      }
    }
  }, localOrigin);
}

export function moveObject(id: string, x: number, y: number): void {
  const map = objects.get(id);
  if (!map) return;

  doc.transact(() => {
    const type = readString(map, 'type');
    if (type === 'arrow') {
      const oldX = readNumber(map, 'x');
      const oldY = readNumber(map, 'y');
      const oldX2 = readNumber(map, 'x2', oldX);
      const oldY2 = readNumber(map, 'y2', oldY);
      const dx = x - oldX;
      const dy = y - oldY;
      map.set('x', x);
      map.set('y', y);
      map.set('x2', oldX2 + dx);
      map.set('y2', oldY2 + dy);
      map.delete('fromId');
      map.delete('toId');
    } else {
      map.set('x', x);
      map.set('y', y);
    }
  }, localOrigin);
}

export function resizeObject(id: string, x: number, y: number, w: number, h: number): void {
  const map = objects.get(id);
  if (!map) return;

  doc.transact(() => {
    map.set('x', x);
    map.set('y', y);
    map.set('w', Math.max(12, w));
    map.set('h', Math.max(12, h));
  }, localOrigin);
}

export function deleteObject(id: string): void {
  if (!objects.has(id)) return;

  doc.transact(() => {
    objects.delete(id);
    const arr = order.toArray();
    for (let i = arr.length - 1; i >= 0; i--) {
      if (arr[i] === id) {
        order.delete(i, 1);
      }
    }
  }, localOrigin);
}

export function bringToFront(id: string): void {
  if (!objects.has(id)) return;

  doc.transact(() => {
    const arr = order.toArray();
    for (let i = arr.length - 1; i >= 0; i--) {
      if (arr[i] === id) {
        order.delete(i, 1);
      }
    }
    order.push([id]);
  }, localOrigin);
}

/**
 * Applies a prefix/suffix diff from nextText against the current Y.Text
 * so concurrent edits to other parts of the sticky note merge cleanly.
 */
export function applyNoteTextDiff(id: string, nextText: string): void {
  const map = objects.get(id);
  if (!map) return;

  const yText = getNoteYText(map);
  if (!yText) return;

  const prevText = yText.toString();
  if (prevText === nextText) return;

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

  if (deleteLen === 0 && insertStr.length === 0) return;

  doc.transact(() => {
    if (deleteLen > 0) {
      yText.delete(prefix, deleteLen);
    }
    if (insertStr.length > 0) {
      yText.insert(prefix, insertStr);
    }
  }, localOrigin);
}

export function setBoardTitle(title: string): void {
  doc.transact(() => {
    meta.set('title', title);
  }, localOrigin);
}

export function getBoardTitle(): string {
  const val = meta.get('title');
  return typeof val === 'string' && val.length > 0 ? val : 'SyncForge Board';
}
