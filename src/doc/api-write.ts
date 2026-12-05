/**
 * Factory serialization from `CreateObjectInput` into a per-field `Y.Map`.
 */
import * as Y from 'yjs';
import { MAX_NAME_LENGTH, MAX_STROKE_POINTS, MAX_TEXT_LENGTH } from '../constants.ts';
import {
  defaultLayerName,
  localOrigin,
  type ShapeType,
  type TextAlign,
  type YObjectMap,
} from './schema.ts';
import { stampLastEditedBy } from './editor-meta.ts';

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
  lastEditedBy?: string;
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
    if (input.points && input.points.length > 0) {
      yPoints.push(input.points.slice(0, MAX_STROKE_POINTS));
    }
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
  stampLastEditedBy(map, input.lastEditedBy);

  writeOptionalProps(map, input);
  writeShapeSpecificFields(map, input);
  return map;
}
