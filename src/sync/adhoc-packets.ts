/**
 * Wire encoding helpers for Ad Hoc Yjs sync and awareness messages.
 */
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import type { Transport } from './transport/types.ts';

export const MESSAGE_SYNC = 0;
export const MESSAGE_AWARENESS = 1;
export const MESSAGE_QUERY_AWARENESS = 3;

export function sendSyncStep1(doc: Y.Doc, transport: Transport): void {
  if (!transport.isOpen()) return;
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_SYNC);
  syncProtocol.writeSyncStep1(encoder, doc);
  transport.send(encoding.toUint8Array(encoder));
}

export function sendFullAwareness(
  awareness: awarenessProtocol.Awareness,
  transport: Transport
): void {
  if (!transport.isOpen()) return;
  const states = Array.from(awareness.getStates().keys());
  if (states.length === 0) return;
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
  encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(awareness, states));
  transport.send(encoding.toUint8Array(encoder));
}

export function sendQueryAwareness(transport: Transport): void {
  if (!transport.isOpen()) return;
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_QUERY_AWARENESS);
  transport.send(encoding.toUint8Array(encoder));
}

export function buildSyncPayload(update: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_SYNC);
  syncProtocol.writeUpdate(encoder, update);
  return encoding.toUint8Array(encoder);
}

export function trackAwarenessIds(
  controlled: Set<number>,
  localId: number,
  diff: { added: number[]; updated: number[]; removed: number[] }
): void {
  for (const cid of diff.added) if (cid !== localId) controlled.add(cid);
  for (const cid of diff.updated) if (cid !== localId) controlled.add(cid);
  for (const cid of diff.removed) controlled.delete(cid);
}

export function buildAwarenessPayload(
  awareness: awarenessProtocol.Awareness,
  changed: number[]
): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
  encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(awareness, changed));
  return encoding.toUint8Array(encoder);
}
