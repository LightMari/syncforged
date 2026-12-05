/**
 * Multi-transport Ad Hoc Yjs & Awareness relay hub (`BroadcastChannel`, LAN WS, WebRTC).
 */
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import type { SyncMode, Transport } from './transport/types.ts';
import { takeBoardSnapshot, type BoardSnapshot, type CatchupCycle } from './catchup-snapshots.ts';
import {
  MESSAGE_AWARENESS,
  MESSAGE_QUERY_AWARENESS,
  MESSAGE_SYNC,
  buildAwarenessPayload,
  buildSyncPayload,
  sendFullAwareness,
  sendQueryAwareness,
  sendSyncStep1,
  trackAwarenessIds,
} from './adhoc-packets.ts';

/** Status descriptor for a single connected Ad Hoc transport. */
interface AdhocPeerInfo {
  id: string;
  label: string;
  connected: boolean;
}

/** Snapshot of Ad Hoc relay mode, peer list, and last error string. */
export interface AdhocState {
  mode: SyncMode;
  peers: AdhocPeerInfo[];
  connectedCount: number;
  lastError: string | null;
}

interface AttachedTransport {
  transport: Transport;
  originToken: { readonly transportId: string };
  controlledAwarenessIds: Set<number>;
  synced: boolean;
  repliedStep1: boolean;
  joinBaseline?: BoardSnapshot;
  unsubs: Array<() => void>;
}

/** Relay controller binding local `Y.Doc` + `Awareness` to dynamic `Transport` links. */
export interface AdhocProvider {
  getState(): AdhocState;
  setMode(mode: SyncMode): void;
  addTransport(transport: Transport): void;
  removeTransport(id: string): void;
  clearTransports(): void;
  clearError(): void;
  onStateChange(listener: (state: AdhocState) => void): () => void;
  onCatchupReady(listener: (cycle: CatchupCycle) => void): () => void;
  destroy(): void;
}

interface RelayContext {
  doc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  attached: Map<string, AttachedTransport>;
  emitState: () => void;
  emitCatchup: (cycle: CatchupCycle) => void;
  setError: (msg: string | null) => void;
}

function releaseAwareness(awareness: awarenessProtocol.Awareness, entry: AttachedTransport): void {
  if (entry.controlledAwarenessIds.size === 0) return;
  awarenessProtocol.removeAwarenessStates(
    awareness,
    Array.from(entry.controlledAwarenessIds),
    entry.originToken
  );
  entry.controlledAwarenessIds.clear();
}

function handleSyncProtocol(
  ctx: RelayContext,
  entry: AttachedTransport,
  decoder: decoding.Decoder
): void {
  if (!entry.synced && !entry.joinBaseline) entry.joinBaseline = takeBoardSnapshot(ctx.doc);
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_SYNC);
  const syncMsgType = syncProtocol.readSyncMessage(decoder, encoder, ctx.doc, entry.originToken);
  if (encoding.length(encoder) > 1) entry.transport.send(encoding.toUint8Array(encoder));
  if (syncMsgType === syncProtocol.messageYjsSyncStep1 && !entry.synced && !entry.repliedStep1) {
    entry.repliedStep1 = true;
    sendSyncStep1(ctx.doc, entry.transport);
    sendFullAwareness(ctx.awareness, entry.transport);
  } else if (syncMsgType === syncProtocol.messageYjsSyncStep2 && !entry.synced) {
    entry.synced = true;
    const base = entry.joinBaseline;
    entry.joinBaseline = undefined;
    if (base) {
      const now = Date.now();
      ctx.emitCatchup({
        source: 'adhoc',
        baseline: base,
        preMerge: base,
        merged: takeBoardSnapshot(ctx.doc),
        offlineAt: now,
        reconnectedAt: now,
      });
    }
    ctx.emitState();
  }
}

function handleTransportMessage(
  ctx: RelayContext,
  entry: AttachedTransport,
  raw: Uint8Array
): void {
  if (raw.byteLength === 0) return;
  const decoder = decoding.createDecoder(raw);
  const messageType = decoding.readVarUint(decoder);
  if (messageType === MESSAGE_SYNC) {
    handleSyncProtocol(ctx, entry, decoder);
  } else if (messageType === MESSAGE_AWARENESS) {
    awarenessProtocol.applyAwarenessUpdate(
      ctx.awareness,
      decoding.readVarUint8Array(decoder),
      entry.originToken
    );
  } else if (messageType === MESSAGE_QUERY_AWARENESS) {
    sendFullAwareness(ctx.awareness, entry.transport);
  }
}

function bindTransportLifecycle(ctx: RelayContext, transport: Transport): AttachedTransport {
  const entry: AttachedTransport = {
    transport,
    originToken: { transportId: transport.id },
    controlledAwarenessIds: new Set<number>(),
    synced: false,
    repliedStep1: false,
    unsubs: [],
  };
  const onOpen = (): void => {
    ctx.setError(null);
    sendSyncStep1(ctx.doc, entry.transport);
    sendFullAwareness(ctx.awareness, entry.transport);
    sendQueryAwareness(entry.transport);
    ctx.emitState();
  };
  entry.unsubs.push(
    transport.onOpen(onOpen),
    transport.onClose(() => {
      entry.synced = false;
      entry.repliedStep1 = false;
      releaseAwareness(ctx.awareness, entry);
      ctx.emitState();
    }),
    transport.onMessage((data) => handleTransportMessage(ctx, entry, data)),
    transport.onError((msg) => {
      ctx.setError(msg);
      ctx.emitState();
    })
  );
  ctx.attached.set(transport.id, entry);
  if (transport.isOpen()) onOpen();
  else ctx.emitState();
  return entry;
}

function attachRelaySubscriptions(ctx: RelayContext): () => void {
  const broadcastExcept = (origin: unknown, payload: Uint8Array): void => {
    for (const entry of ctx.attached.values()) {
      if (origin !== entry.originToken && entry.transport.isOpen()) entry.transport.send(payload);
    }
  };
  const onDocUpdate = (update: Uint8Array, origin: unknown): void => {
    if (ctx.attached.size > 0) broadcastExcept(origin, buildSyncPayload(update));
  };
  const onAwarenessUpdate = (
    diff: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown
  ): void => {
    for (const entry of ctx.attached.values()) {
      if (origin === entry.originToken) {
        trackAwarenessIds(entry.controlledAwarenessIds, ctx.doc.clientID, diff);
        break;
      }
    }
    const changed = diff.added.concat(diff.updated, diff.removed);
    if (ctx.attached.size > 0 && changed.length > 0)
      broadcastExcept(origin, buildAwarenessPayload(ctx.awareness, changed));
  };
  ctx.doc.on('update', onDocUpdate);
  ctx.awareness.on('update', onAwarenessUpdate);
  return () => {
    ctx.doc.off('update', onDocUpdate);
    ctx.awareness.off('update', onAwarenessUpdate);
  };
}

function buildAdhocState(
  attached: Map<string, AttachedTransport>,
  mode: SyncMode,
  lastError: string | null
): AdhocState {
  const peers: AdhocPeerInfo[] = [];
  let connectedCount = 0;
  for (const entry of attached.values()) {
    const open = entry.transport.isOpen();
    if (open) connectedCount++;
    peers.push({ id: entry.transport.id, label: entry.transport.label, connected: open });
  }
  return { mode, peers, connectedCount, lastError };
}

function buildAdhocMethods(opts: {
  ctx: RelayContext;
  getState: () => AdhocState;
  setModeVal: (m: SyncMode) => void;
  clearErr: () => void;
  stateListeners: Set<(s: AdhocState) => void>;
}) {
  const { ctx, getState, setModeVal, clearErr, stateListeners } = opts;
  const removeTransport = (id: string): void => {
    const entry = ctx.attached.get(id);
    if (!entry) return;
    ctx.attached.delete(id);
    for (const unsub of entry.unsubs) unsub();
    releaseAwareness(ctx.awareness, entry);
    entry.transport.close();
    ctx.emitState();
  };
  return {
    getState,
    removeTransport,
    setMode: (mode: SyncMode) => {
      setModeVal(mode);
      ctx.emitState();
    },
    addTransport: (transport: Transport) => {
      if (ctx.attached.has(transport.id)) removeTransport(transport.id);
      bindTransportLifecycle(ctx, transport);
    },
    clearTransports: () => {
      for (const id of Array.from(ctx.attached.keys())) removeTransport(id);
      clearErr();
      ctx.emitState();
    },
    clearError: () => {
      clearErr();
      ctx.emitState();
    },
    onStateChange: (listener: (state: AdhocState) => void) => {
      stateListeners.add(listener);
      listener(getState());
      return () => stateListeners.delete(listener);
    },
  };
}

/** Attaches an Ad Hoc transport relay to `doc` and `awareness`. */
export function createAdhocProvider(
  doc: Y.Doc,
  awareness: awarenessProtocol.Awareness
): AdhocProvider {
  const attached = new Map<string, AttachedTransport>();
  const stateListeners = new Set<(state: AdhocState) => void>();
  const catchupListeners = new Set<(cycle: CatchupCycle) => void>();
  let currentMode: SyncMode = 'offline';
  let lastError: string | null = null;
  const getState = (): AdhocState => buildAdhocState(attached, currentMode, lastError);
  const emitState = (): void => {
    const snapshot = getState();
    for (const listener of stateListeners) listener(snapshot);
  };
  const emitCatchup = (cycle: CatchupCycle): void => {
    for (const listener of catchupListeners) listener(cycle);
  };
  const ctx: RelayContext = {
    doc,
    awareness,
    attached,
    emitState,
    emitCatchup,
    setError: (m) => (lastError = m),
  };
  const unbindDoc = attachRelaySubscriptions(ctx);
  const methods = buildAdhocMethods({
    ctx,
    getState,
    setModeVal: (m) => (currentMode = m),
    clearErr: () => (lastError = null),
    stateListeners,
  });
  return {
    ...methods,
    onCatchupReady: (listener: (cycle: CatchupCycle) => void) => {
      catchupListeners.add(listener);
      return () => catchupListeners.delete(listener);
    },
    destroy: () => {
      unbindDoc();
      for (const id of Array.from(attached.keys())) methods.removeTransport(id);
    },
  };
}
