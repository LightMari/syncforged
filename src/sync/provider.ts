/**
 * Yjs document persistence (IndexedDB) and WebSocket sync controller.
 */
import { IndexeddbPersistence } from 'y-indexeddb';
import { WebsocketProvider } from 'y-websocket';
import { Awareness } from 'y-protocols/awareness';
import { DEFAULT_WS_PORT } from '../constants.ts';
import { doc, localOrigin } from '../doc/schema.ts';
import type { ConnectionStatus } from '../ui/status-bar.ts';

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

function wireRemoteSyncEvents(
  wsProvider: WebsocketProvider,
  getManualOffline: () => boolean,
  setPending: (fn: (n: number) => number) => void,
  emitStatus: () => void
): () => void {
  const onWsSync = (isSynced: boolean): void => {
    if (isSynced && !getManualOffline() && wsProvider.wsconnected) setPending(() => 0);
    emitStatus();
  };
  const onDocUpdate = (_update: Uint8Array, origin: unknown): void => {
    if (origin === localOrigin && computeWsStatus(wsProvider, getManualOffline()) !== 'online') {
      setPending((n) => n + 1);
      emitStatus();
    }
  };
  wsProvider.on('status', emitStatus);
  wsProvider.on('sync', onWsSync);
  doc.on('update', onDocUpdate);
  return () => {
    wsProvider.off('status', emitStatus);
    wsProvider.off('sync', onWsSync);
    doc.off('update', onDocUpdate);
  };
}

function buildSyncHandle(opts: {
  room: string;
  wsUrl: string;
  idb: IndexeddbPersistence;
  wsProvider: WebsocketProvider;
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
  const {
    room,
    wsUrl,
    idb,
    wsProvider,
    getState,
    setManualOffline,
    listeners,
    emitStatus,
    unbind,
  } = opts;
  return {
    room,
    wsUrl,
    idb,
    wsProvider,
    awareness: wsProvider.awareness,
    whenLocalReady: idb.whenSynced.then(() => undefined),
    getStatus: () => getState().currentStatus,
    isManuallyOffline: () => getState().manualOffline,
    getPendingOfflineEdits: () => getState().pendingOfflineEdits,
    goOffline() {
      if (getState().manualOffline) return;
      setManualOffline(true);
      wsProvider.disconnect();
      emitStatus();
    },
    goOnline() {
      if (!getState().manualOffline && wsProvider.shouldConnect) return;
      setManualOffline(false);
      wsProvider.connect();
      emitStatus();
    },
    onStatusChange: (listener) => {
      const s = getState();
      listeners.add(listener);
      listener(s.currentStatus, s.pendingOfflineEdits);
      return () => listeners.delete(listener);
    },
    destroy: () => (unbind(), wsProvider.destroy(), void idb.destroy()),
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
  const unbind = wireRemoteSyncEvents(
    wsProvider,
    () => state.manualOffline,
    (fn) => {
      state.pendingOfflineEdits = fn(state.pendingOfflineEdits);
    },
    emitStatus
  );
  emitStatus();
  return buildSyncHandle({
    room: cleanRoom,
    wsUrl,
    idb,
    wsProvider,
    getState: () => state,
    setManualOffline: (offline) => {
      state.manualOffline = offline;
    },
    listeners,
    emitStatus,
    unbind,
  });
}
