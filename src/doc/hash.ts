/**
 * Deterministic canonical JSON serialization and 64-bit FNV-1a board hashing.
 */
import * as Y from 'yjs';
import { doc, type YObjectMap } from './schema.ts';

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  const record = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(record).sort()) {
    const entry = record[key];
    if (entry !== undefined) {
      sorted[key] = canonicalize(entry);
    }
  }
  return sorted;
}

function serializeDocObjects(targetDoc: Y.Doc = doc): string {
  const objectsMap = targetDoc.getMap('objects') as Y.Map<YObjectMap>;
  const raw = objectsMap.toJSON() as Record<string, unknown>;
  return JSON.stringify(canonicalize(raw));
}

/**
 * Computes a deterministic 16-character hex 64-bit FNV-1a hash over canonicalized `objects` JSON.
 */
export function computeDocHashFull(targetDoc: Y.Doc = doc): string {
  const serialized = serializeDocObjects(targetDoc);
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;

  for (let i = 0; i < serialized.length; i++) {
    hash ^= BigInt(serialized.charCodeAt(i));
    hash = (hash * prime) & mask;
  }

  return hash.toString(16).padStart(16, '0');
}

/** Returns the 8-character short prefix of `computeDocHashFull` for UI badges. */
export function computeDocHash(targetDoc: Y.Doc = doc): string {
  return computeDocHashFull(targetDoc).slice(0, 8);
}
