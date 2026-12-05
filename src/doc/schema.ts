/**
 * Shared Yjs document schema, object snapshot types, and map reader helpers.
 */
import * as Y from 'yjs';
import { DEFAULT_OBJECT_SIZE } from '../constants.ts';

/** Supported object types stored in the board `objects` Y.Map. */
export type ShapeType =
  'note' | 'rect' | 'ellipse' | 'arrow' | 'stroke' | 'frame' | 'text' | 'group' | 'line' | 'image';

/** Horizontal alignment options for note and text shapes. */
export type TextAlign = 'left' | 'center' | 'right';

/** Typed alias for each object's per-field Y.Map. */
export type YObjectMap = Y.Map<unknown>;

/** Local transaction origin marker used by Y.UndoManager for per-user undo. */
export interface LocalOrigin {
  readonly user: string;
}

/** Immutable snapshot of a single canvas object decoded from its Y.Map. */
export interface CanvasObjectSnapshot {
  id: string;
  type: ShapeType;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  color: string;
  fill: string;
  stroke: string;
  strokeWidth: number;
  radius: number;
  opacity: number;
  locked: boolean;
  visible: boolean;
  parentId: string | null;
  fontSize: number;
  fontWeight: string;
  textAlign: TextAlign;
  clipContent: boolean;
  hasExplicitFill: boolean;
  hasExplicitStroke: boolean;
  text?: string;
  src?: string;
  fromId?: string;
  toId?: string;
  x2?: number;
  y2?: number;
  points?: number[];
  createdBy: string;
  lastEditedBy?: string;
}

/** Singleton shared Y.Doc instance for the active board. */
export const doc = new Y.Doc();

/** Map of object ID to per-field object Y.Map. */
export const objects: Y.Map<YObjectMap> = doc.getMap('objects');

/** Z-order array of object IDs (end of array renders on top). */
export const order: Y.Array<string> = doc.getArray('order');

function generateClientTag(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `user-${doc.clientID}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Per-session local origin tag attached to every local `doc.transact`. */
export const localOrigin: LocalOrigin = {
  user: generateClientTag(),
};

const LAYER_NAMES: Record<ShapeType, string> = {
  frame: 'Frame',
  note: 'Sticky Note',
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  arrow: 'Arrow',
  line: 'Line',
  stroke: 'Stroke',
  text: 'Text',
  group: 'Group',
  image: 'Image',
};

const DEFAULT_STROKE_WIDTHS: Record<ShapeType, number> = {
  note: 0,
  text: 0,
  group: 0,
  image: 0,
  frame: 1.5,
  stroke: 3.5,
  arrow: 3,
  line: 3,
  rect: 2.5,
  ellipse: 2.5,
};

const DEFAULT_RADII: Record<ShapeType, number> = {
  note: 10,
  rect: 8,
  frame: 8,
  ellipse: 0,
  arrow: 0,
  line: 0,
  stroke: 0,
  text: 0,
  group: 0,
  image: 0,
};

const NO_DEFAULT_FILL = new Set<ShapeType>(['group', 'arrow', 'line', 'stroke', 'image']);
const NO_DEFAULT_STROKE = new Set<ShapeType>(['note', 'text', 'group', 'image']);

/** Reads a finite number from a Y.Map or returns `fallback`. */
export function readNumber(map: YObjectMap, key: string, fallback = 0): number {
  const val = map.get(key);
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function readBoolean(map: YObjectMap, key: string, fallback: boolean): boolean {
  const val = map.get(key);
  return typeof val === 'boolean' ? val : fallback;
}

/** Reads a string field from a Y.Map or returns `fallback`. */
export function readString(map: YObjectMap, key: string, fallback = ''): string {
  const val = map.get(key);
  return typeof val === 'string' ? val : fallback;
}

function readOptionalString(map: YObjectMap, key: string): string | undefined {
  const val = map.get(key);
  return typeof val === 'string' && val.length > 0 ? val : undefined;
}

function readOptionalNumber(map: YObjectMap, key: string): number | undefined {
  const val = map.get(key);
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

/** Returns the collaborative `Y.Text` backing a sticky note or text object, if present. */
export function getNoteYText(map: YObjectMap): Y.Text | undefined {
  const val = map.get('text');
  return val instanceof Y.Text ? val : undefined;
}

function getStrokeYPoints(map: YObjectMap): Y.Array<number> | undefined {
  const val = map.get('points');
  return val instanceof Y.Array ? (val as Y.Array<number>) : undefined;
}

/** Returns the default layer name for a given shape type. */
export function defaultLayerName(type: ShapeType): string {
  return LAYER_NAMES[type];
}

function parseShapeType(raw: string): ShapeType {
  return Object.hasOwn(LAYER_NAMES, raw) ? (raw as ShapeType) : 'rect';
}

function resolveColors(
  map: YObjectMap,
  type: ShapeType,
  color: string
): { fill: string; stroke: string; hasExplicitFill: boolean; hasExplicitStroke: boolean } {
  const hasExplicitFill = typeof map.get('fill') === 'string';
  const hasExplicitStroke = typeof map.get('stroke') === 'string';
  const defaultFill = type === 'frame' ? '#1A1F2B' : NO_DEFAULT_FILL.has(type) ? 'none' : color;
  const defaultStroke = type === 'frame' ? '#4E5A75' : NO_DEFAULT_STROKE.has(type) ? 'none' : color;

  return {
    fill: hasExplicitFill ? readString(map, 'fill', defaultFill) : defaultFill,
    stroke: hasExplicitStroke ? readString(map, 'stroke', defaultStroke) : defaultStroke,
    hasExplicitFill,
    hasExplicitStroke,
  };
}

/** Decodes an object's `Y.Map` into a normalized `CanvasObjectSnapshot`. */
export function readObjectSnapshot(map: YObjectMap): CanvasObjectSnapshot {
  const type = parseShapeType(readString(map, 'type', 'rect'));
  const color = readString(map, 'color', '#FFD34A');
  const colors = resolveColors(map, type, color);
  const rawAlign = readString(map, 'textAlign', 'left');
  const textAlign: TextAlign = rawAlign === 'center' || rawAlign === 'right' ? rawAlign : 'left';
  const rawParent = map.get('parentId');
  const parentId = typeof rawParent === 'string' && rawParent.length > 0 ? rawParent : null;
  const yText = getNoteYText(map);
  const yPoints = getStrokeYPoints(map);

  return {
    id: readString(map, 'id'),
    type,
    name: readString(map, 'name', LAYER_NAMES[type]),
    x: readNumber(map, 'x'),
    y: readNumber(map, 'y'),
    w: readNumber(map, 'w', DEFAULT_OBJECT_SIZE),
    h: readNumber(map, 'h', DEFAULT_OBJECT_SIZE),
    rotation: readNumber(map, 'rotation', 0),
    color,
    fill: colors.fill,
    stroke: colors.stroke,
    strokeWidth: readNumber(map, 'strokeWidth', DEFAULT_STROKE_WIDTHS[type]),
    radius: Math.max(0, readNumber(map, 'radius', DEFAULT_RADII[type])),
    opacity: Math.min(1, Math.max(0, readNumber(map, 'opacity', 1))),
    locked: readBoolean(map, 'locked', false),
    visible: readBoolean(map, 'visible', true),
    parentId,
    fontSize: Math.max(8, readNumber(map, 'fontSize', type === 'text' ? 20 : 15)),
    fontWeight: readString(map, 'fontWeight', '500'),
    textAlign,
    clipContent: readBoolean(map, 'clipContent', true),
    hasExplicitFill: colors.hasExplicitFill,
    hasExplicitStroke: colors.hasExplicitStroke,
    text: yText ? yText.toString() : undefined,
    src: readOptionalString(map, 'src'),
    fromId: readOptionalString(map, 'fromId'),
    toId: readOptionalString(map, 'toId'),
    x2: readOptionalNumber(map, 'x2'),
    y2: readOptionalNumber(map, 'y2'),
    points: yPoints ? yPoints.toArray() : undefined,
    createdBy: readString(map, 'createdBy', localOrigin.user),
    lastEditedBy: readOptionalString(map, 'lastEditedBy'),
  };
}
