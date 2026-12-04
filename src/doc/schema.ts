import * as Y from 'yjs';

export type ShapeType = 'note' | 'rect' | 'ellipse' | 'arrow' | 'stroke';

export type YObjectMap = Y.Map<unknown>;

export interface LocalOrigin {
  readonly user: string;
}

export interface CanvasObjectSnapshot {
  id: string;
  type: ShapeType;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  color: string;
  text?: string;
  fromId?: string;
  toId?: string;
  x2?: number;
  y2?: number;
  points?: number[];
  createdBy: string;
}

export const doc = new Y.Doc();

export const objects: Y.Map<YObjectMap> = doc.getMap('objects');
export const order: Y.Array<string> = doc.getArray('order');
export const meta: Y.Map<unknown> = doc.getMap('meta');

function generateClientTag(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `user-${doc.clientID}-${Math.random().toString(36).slice(2, 10)}`;
}

export const localOrigin: LocalOrigin = {
  user: generateClientTag(),
};

export function readNumber(map: YObjectMap, key: string, fallback = 0): number {
  const val = map.get(key);
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

export function readString(map: YObjectMap, key: string, fallback = ''): string {
  const val = map.get(key);
  return typeof val === 'string' ? val : fallback;
}

export function readOptionalString(map: YObjectMap, key: string): string | undefined {
  const val = map.get(key);
  return typeof val === 'string' && val.length > 0 ? val : undefined;
}

export function readOptionalNumber(map: YObjectMap, key: string): number | undefined {
  const val = map.get(key);
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

export function getNoteYText(map: YObjectMap): Y.Text | undefined {
  const val = map.get('text');
  return val instanceof Y.Text ? val : undefined;
}

export function getStrokeYPoints(map: YObjectMap): Y.Array<number> | undefined {
  const val = map.get('points');
  return val instanceof Y.Array ? (val as Y.Array<number>) : undefined;
}

export function readObjectSnapshot(map: YObjectMap): CanvasObjectSnapshot {
  const typeRaw = readString(map, 'type', 'rect');
  const type: ShapeType =
    typeRaw === 'note' ||
    typeRaw === 'rect' ||
    typeRaw === 'ellipse' ||
    typeRaw === 'arrow' ||
    typeRaw === 'stroke'
      ? typeRaw
      : 'rect';

  const yText = getNoteYText(map);
  const yPoints = getStrokeYPoints(map);

  return {
    id: readString(map, 'id'),
    type,
    x: readNumber(map, 'x'),
    y: readNumber(map, 'y'),
    w: readNumber(map, 'w', 100),
    h: readNumber(map, 'h', 100),
    rotation: readNumber(map, 'rotation', 0),
    color: readString(map, 'color', '#FFD34A'),
    text: yText ? yText.toString() : undefined,
    fromId: readOptionalString(map, 'fromId'),
    toId: readOptionalString(map, 'toId'),
    x2: readOptionalNumber(map, 'x2'),
    y2: readOptionalNumber(map, 'y2'),
    points: yPoints ? yPoints.toArray() : undefined,
    createdBy: readString(map, 'createdBy', localOrigin.user),
  };
}
