/**
 * Compact per-object snapshots for offline-to-reconnect catch-up comparison.
 */
import * as Y from 'yjs';
import {
  doc,
  getNoteYText,
  readNumber,
  readString,
  type ShapeType,
  type YObjectMap,
} from '../doc/schema.ts';

/** Compact serializable signature of one canvas object (never holds Pixi objects). */
export interface ObjectSignature {
  id: string;
  type: ShapeType;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  fill: string;
  stroke: string;
  radius: number;
  opacity: number;
  parentId: string | null;
  text: string;
  z: number;
  lastEditedBy: string;
}

export type BoardSnapshot = Map<string, ObjectSignature>;

type CatchupSource = 'reconnect' | 'adhoc' | 'import';

export interface CatchupCycle {
  source: CatchupSource;
  baseline: BoardSnapshot;
  preMerge: BoardSnapshot;
  merged: BoardSnapshot;
  offlineAt: number;
  reconnectedAt: number;
  customLabel?: string;
}

interface SerializedBaseline {
  room: string;
  offlineAt: number;
  entries: ObjectSignature[];
}

const DB_NAME = 'syncforge-catchup';
const STORE_NAME = 'baselines';

function buildZIndexMap(orderArr: Y.Array<string>): Map<string, number> {
  const zMap = new Map<string, number>();
  const len = orderArr.length;
  for (let i = 0; i < len; i++) {
    const id = orderArr.get(i);
    if (typeof id === 'string' && !zMap.has(id)) zMap.set(id, i);
  }
  return zMap;
}

function readSignature(id: string, map: YObjectMap, z: number): ObjectSignature {
  const yText = getNoteYText(map);
  const rawParent = map.get('parentId');
  const rawType = readString(map, 'type', 'rect') as ShapeType;
  const createdBy = readString(map, 'createdBy');
  return {
    id,
    type: rawType,
    label: readString(map, 'name'),
    x: readNumber(map, 'x'),
    y: readNumber(map, 'y'),
    w: readNumber(map, 'w'),
    h: readNumber(map, 'h'),
    rotation: readNumber(map, 'rotation', 0),
    fill: readString(map, 'fill'),
    stroke: readString(map, 'stroke'),
    radius: readNumber(map, 'radius', 0),
    opacity: readNumber(map, 'opacity', 1),
    parentId: typeof rawParent === 'string' && rawParent.length > 0 ? rawParent : null,
    text: yText ? yText.toString() : readString(map, 'text'),
    z,
    lastEditedBy: readString(map, 'lastEditedBy', createdBy),
  };
}

/** Captures an immutable Map of compact per-object signatures from `targetDoc`. */
export function takeBoardSnapshot(targetDoc: Y.Doc = doc): BoardSnapshot {
  const objsMap = targetDoc.getMap('objects') as Y.Map<YObjectMap>;
  const orderArr = targetDoc.getArray<string>('order');
  const zMap = buildZIndexMap(orderArr);
  const snapshot: BoardSnapshot = new Map();
  let nextFallbackZ = orderArr.length;

  for (const [id, map] of objsMap.entries()) {
    const z = zMap.get(id) ?? nextFallbackZ++;
    snapshot.set(id, readSignature(id, map, z));
  }
  return snapshot;
}

/** Serializes a `BoardSnapshot` into an ordered array for IndexedDB storage. */
export function serializeSnapshot(snapshot: BoardSnapshot): ObjectSignature[] {
  return Array.from(snapshot.values());
}

/** Rehydrates a `BoardSnapshot` from persisted `ObjectSignature` entries. */
export function deserializeSnapshot(entries: readonly ObjectSignature[]): BoardSnapshot {
  const snapshot: BoardSnapshot = new Map();
  for (const entry of entries) snapshot.set(entry.id, { ...entry });
  return snapshot;
}

function openCatchupDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE_NAME)) {
          req.result.createObjectStore(STORE_NAME, { keyPath: 'room' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function runIdbTx<T>(
  mode: IDBTransactionMode,
  exec: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | null> {
  return openCatchupDb().then((db) => {
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, mode);
        const req = exec(tx.objectStore(STORE_NAME));
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
        tx.oncomplete = () => db.close();
        tx.onerror = () => db.close();
      } catch {
        db.close();
        resolve(null);
      }
    });
  });
}

/** Saves an offline baseline snapshot for `room` into IndexedDB so reloads survive offline. */
export async function saveCatchupBaseline(
  room: string,
  snapshot: BoardSnapshot,
  offlineAt: number
): Promise<void> {
  if (!room) return;
  const payload: SerializedBaseline = {
    room,
    offlineAt,
    entries: serializeSnapshot(snapshot),
  };
  await runIdbTx('readwrite', (store) => store.put(payload));
}

/** Loads a stored offline baseline for `room` from IndexedDB, or returns `null`. */
export async function loadCatchupBaseline(
  room: string
): Promise<{ baseline: BoardSnapshot; offlineAt: number } | null> {
  if (!room) return null;
  const record = (await runIdbTx('readonly', (store) =>
    store.get(room)
  )) as SerializedBaseline | null;
  if (!record || !Array.isArray(record.entries)) return null;
  return {
    baseline: deserializeSnapshot(record.entries),
    offlineAt: typeof record.offlineAt === 'number' ? record.offlineAt : Date.now(),
  };
}

/** Removes any saved offline baseline for `room` from IndexedDB. */
export async function clearCatchupBaseline(room: string): Promise<void> {
  if (!room) return;
  await runIdbTx('readwrite', (store) => store.delete(room));
}
