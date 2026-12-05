/**
 * Yjs document persistence (IndexedDB) and WebSocket sync controller.
 */
import { IndexeddbPersistence } from 'y-indexeddb';
import { WebsocketProvider } from 'y-websocket';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { DEFAULT_WS_PORT } from '../constants.ts';
import { doc, localOrigin } from '../doc/schema.ts';
import type { ConnectionStatus } from '../ui/status-bar.ts';
import { createCatchupLifecycle, type CatchupLifecycle } from './catchup-lifecycle.ts';
import type { CatchupCycle } from './catchup-snapshots.ts';

/** Active sync lifecycle controller backed by IndexedDB + WebSocket (or local-only mode). */
export interface SyncController {
  room: string;
  wsUrl: string;
  idb: IndexeddbPersistence | null;
  wsProvider: WebsocketProvider | null;
  awareness: Awareness;
  whenLocalReady: Promise<void>;
  getStatus(): ConnectionStatus;
  isManuallyOffline(): boolean;
  getPendingOfflineEdits(): number;
  goOffline(): void;
  goOnline(): void;
  onStatusChange(listener: (status: ConnectionStatus, pendingEdits: number) => void): () => void;
  onCatchupReady(listener: (cycle: CatchupCycle) => void): () => void;
  destroy(): void;
}

/** Resolves the WebSocket server URL from `VITE_WS_URL` or defaults to the current host port `1234`. */
function resolveWsUrl(): string {
  const envUrl = (import.meta.env.VITE_WS_URL as string | undefined)?.trim();
  if (envUrl) {
    return envUrl
      .replace(/^https:\/\//i, 'wss://')
      .replace(/^http:\/\//i, 'ws://')
      .replace(/\/+$/, '');
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = window.location.hostname || 'localhost';
  return `${proto}//${host}:${DEFAULT_WS_PORT}`;
}

function createLocalEmptySyncController(wsUrl: string): SyncController {
  const awareness = new Awareness(doc);
  let manualOffline = false;
  const listeners = new Set<(status: ConnectionStatus, pendingEdits: number) => void>();

  const getStatus = (): ConnectionStatus => (manualOffline ? 'offline' : 'local');
  const emitLocalStatus = (): void => {
    const status = getStatus();
    for (const listener of listeners) listener(status, 0);
  };

  return {
    room: '',
    wsUrl,
    idb: null,
    wsProvider: null,
    awareness,
    whenLocalReady: Promise.resolve(),
    getStatus,
    isManuallyOffline: () => manualOffline,
    getPendingOfflineEdits: () => 0,
    goOffline() {
      manualOffline = true;
      emitLocalStatus();
    },
    goOnline() {
      manualOffline = false;
      emitLocalStatus();
    },
    onStatusChange(listener) {
      listeners.add(listener);
      listener(getStatus(), 0);
      return () => listeners.delete(listener);
    },
    onCatchupReady: () => () => undefined,
    destroy() {
      awareness.destroy();
    },
  };
}

function computeWsStatus(wsProvider: WebsocketProvider, manualOffline: boolean): ConnectionStatus {
  if (manualOffline) return 'offline';
  if (wsProvider.wsconnected && wsProvider.synced) return 'online';
  if (wsProvider.wsconnecting || (wsProvider.wsconnected && !wsProvider.synced)) return 'syncing';
  return 'offline';
}

interface WireRemoteOpts {
  wsProvider: WebsocketProvider;
  catchup: CatchupLifecycle;
  getManualOffline: () => boolean;
  isLocalReady: () => boolean;
  setPending: (fn: (n: number) => number) => void;
  emitStatus: () => void;
}

function wireRemoteSyncEvents(opts: WireRemoteOpts): () => void {
  const { wsProvider, catchup, getManualOffline, isLocalReady, setPending, emitStatus } = opts;
  const onWsStatus = (event: { status: string }): void => {
    if (event.status === 'disconnected' && isLocalReady()) catchup.captureBaselineIfNeeded();
    if (event.status === 'connecting' && isLocalReady() && !wsProvider.synced) {
      catchup.capturePreMerge();
    }
    emitStatus();
  };
  const onWsSync = (isSynced: boolean): void => {
    if (isSynced && !getManualOffline() && wsProvider.wsconnected) {
      setPending(() => 0);
      void catchup.completeSyncedMerge();
    }
    emitStatus();
  };
  const onBeforeTx = (tr: Y.Transaction): void => {
    if (tr.origin === wsProvider) catchup.lockPreMergeOnRemoteTx();
  };
  const onDocUpdate = (_update: Uint8Array, origin: unknown): void => {
    if (origin === localOrigin && computeWsStatus(wsProvider, getManualOffline()) !== 'online') {
      setPending((n) => n + 1);
      emitStatus();
    }
  };
  wsProvider.on('status', onWsStatus);
  wsProvider.on('sync', onWsSync);
  doc.on('beforeTransaction', onBeforeTx);
  doc.on('update', onDocUpdate);
  return () => {
    wsProvider.off('status', onWsStatus);
    wsProvider.off('sync', onWsSync);
    doc.off('beforeTransaction', onBeforeTx);
    doc.off('update', onDocUpdate);
  };
}

function buildSyncHandle(opts: {
  room: string;
  wsUrl: string;
  idb: IndexeddbPersistence;
  wsProvider: WebsocketProvider;
  catchup: CatchupLifecycle;
  whenLocalReady: Promise<void>;
  getState: () => {
    manualOffline: boolean;
    pendingOfflineEdits: number;
    currentStatus: ConnectionStatus;
  };
  setManualOffline: (offline: boolean) => void;
  listeners: Set<(status: ConnectionStatus, pendingEdits: number) => void>;
  emitStatus: () => void;
  unbind: () => void;
}): SyncController {
  return {
    room: opts.room,
    wsUrl: opts.wsUrl,
    idb: opts.idb,
    wsProvider: opts.wsProvider,
    awareness: opts.wsProvider.awareness,
    whenLocalReady: opts.whenLocalReady,
    getStatus: () => opts.getState().currentStatus,
    isManuallyOffline: () => opts.getState().manualOffline,
    getPendingOfflineEdits: () => opts.getState().pendingOfflineEdits,
    goOffline() {
      if (opts.getState().manualOffline) return;
      opts.catchup.captureBaselineIfNeeded();
      opts.setManualOffline(true);
      opts.wsProvider.disconnect();
      opts.emitStatus();
    },
    goOnline() {
      if (!opts.getState().manualOffline && opts.wsProvider.shouldConnect) return;
      opts.catchup.capturePreMerge();
      opts.setManualOffline(false);
      opts.wsProvider.connect();
      opts.emitStatus();
    },
    onStatusChange: (listener) => {
      const s = opts.getState();
      opts.listeners.add(listener);
      listener(s.currentStatus, s.pendingOfflineEdits);
      return () => opts.listeners.delete(listener);
    },
    onCatchupReady: (listener) => opts.catchup.onCatchupReady(listener),
    destroy: () => (opts.unbind(), opts.wsProvider.destroy(), void opts.idb.destroy()),
  };
}

/** Initializes IndexedDB + WebSocket sync for `room`, or isolated local mode when `room` is blank. */
export function createSyncProvider(room: string): SyncController {
  const wsUrl = resolveWsUrl();
  const cleanRoom = room.trim();
  if (!cleanRoom) return createLocalEmptySyncController(wsUrl);

  const idb = new IndexeddbPersistence(cleanRoom, doc);
  const wsProvider = new WebsocketProvider(wsUrl, cleanRoom, doc, {
    connect: true,
    disableBc: true,
  });
  const state = {
    manualOffline: false,
    pendingOfflineEdits: 0,
    currentStatus: 'syncing' as ConnectionStatus,
  };
  const listeners = new Set<(status: ConnectionStatus, pendingEdits: number) => void>();

  const emitStatus = (): void => {
    state.currentStatus = computeWsStatus(wsProvider, state.manualOffline);
    if (state.currentStatus === 'online') state.pendingOfflineEdits = 0;
    for (const listener of listeners) listener(state.currentStatus, state.pendingOfflineEdits);
  };
  const catchup = createCatchupLifecycle(cleanRoom, doc);
  let localReady = false;
  const whenLocalReady = idb.whenSynced.then(async () => {
    await catchup.initFromIdb();
    localReady = true;
    if (!wsProvider.wsconnected && !wsProvider.synced) {
      if (catchup.hasActiveBaseline()) catchup.capturePreMerge();
      else catchup.captureBaselineIfNeeded();
    }
  });
  const unbind = wireRemoteSyncEvents({
    wsProvider,
    catchup,
    getManualOffline: () => state.manualOffline,
    isLocalReady: () => localReady,
    setPending: (fn) => {
      state.pendingOfflineEdits = fn(state.pendingOfflineEdits);
    },
    emitStatus,
  });
  emitStatus();
  return buildSyncHandle({
    room: cleanRoom,
    wsUrl,
    idb,
    wsProvider,
    catchup,
    whenLocalReady,
    getState: () => state,
    setManualOffline: (offline) => {
      state.manualOffline = offline;
    },
    listeners,
    emitStatus,
    unbind,
  });
}
