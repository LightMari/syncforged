import { IndexeddbPersistence } from 'y-indexeddb';
import { WebsocketProvider } from 'y-websocket';
import { Awareness } from 'y-protocols/awareness';
import { doc, localOrigin } from '../doc/schema.ts';
import type { ConnectionStatus } from '../ui/status-bar.ts';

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

export function resolveWsUrl(): string {
  const envUrl = (import.meta.env.VITE_WS_URL as string | undefined)?.trim();
  if (envUrl) {
    return envUrl
      .replace(/^https:\/\//i, 'wss://')
      .replace(/^http:\/\//i, 'ws://')
      .replace(/\/+$/, '');
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = window.location.hostname || 'localhost';
  return `${proto}//${host}:1234`;
}

export function createSyncProvider(room: string): SyncController {
  const wsUrl = resolveWsUrl();
  const cleanRoom = room.trim();

  if (!cleanRoom) {
    const awareness = new Awareness(doc);
    let manualOffline = false;
    const listeners = new Set<(status: ConnectionStatus, pendingEdits: number) => void>();

    function getStatus(): ConnectionStatus {
      return manualOffline ? 'offline' : 'local';
    }

    function emitLocalStatus(): void {
      const status = getStatus();
      for (const listener of listeners) {
        listener(status, 0);
      }
    }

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

  const idb = new IndexeddbPersistence(cleanRoom, doc);

  // disableBc keeps tabs isolated when testing manual "Go offline" in the same browser
  const wsProvider = new WebsocketProvider(wsUrl, cleanRoom, doc, {
    connect: true,
    disableBc: true,
  });

  let manualOffline = false;
  let pendingOfflineEdits = 0;
  let currentStatus: ConnectionStatus = 'syncing';
  const listeners = new Set<(status: ConnectionStatus, pendingEdits: number) => void>();

  function computeStatus(): ConnectionStatus {
    if (manualOffline) return 'offline';
    if (wsProvider.wsconnected && wsProvider.synced) return 'online';
    if (wsProvider.wsconnecting || (wsProvider.wsconnected && !wsProvider.synced)) return 'syncing';
    return 'offline';
  }

  function emitStatus(): void {
    currentStatus = computeStatus();
    if (currentStatus === 'online') {
      pendingOfflineEdits = 0;
    }
    for (const listener of listeners) {
      listener(currentStatus, pendingOfflineEdits);
    }
  }

  function onWsStatus(): void {
    emitStatus();
  }

  function onWsSync(isSynced: boolean): void {
    if (isSynced && !manualOffline && wsProvider.wsconnected) {
      pendingOfflineEdits = 0;
    }
    emitStatus();
  }

  function onDocUpdate(_update: Uint8Array, origin: unknown): void {
    if (origin === localOrigin && computeStatus() !== 'online') {
      pendingOfflineEdits += 1;
      emitStatus();
    }
  }

  wsProvider.on('status', onWsStatus);
  wsProvider.on('sync', onWsSync);
  doc.on('update', onDocUpdate);

  const whenLocalReady = idb.whenSynced.then(() => undefined);

  function goOffline(): void {
    if (manualOffline) return;
    manualOffline = true;
    wsProvider.disconnect();
    emitStatus();
  }

  function goOnline(): void {
    if (!manualOffline && wsProvider.shouldConnect) return;
    manualOffline = false;
    wsProvider.connect();
    emitStatus();
  }

  emitStatus();

  return {
    room: cleanRoom,
    wsUrl,
    idb,
    wsProvider,
    awareness: wsProvider.awareness,
    whenLocalReady,
    getStatus: () => currentStatus,
    isManuallyOffline: () => manualOffline,
    getPendingOfflineEdits: () => pendingOfflineEdits,
    goOffline,
    goOnline,
    onStatusChange(listener) {
      listeners.add(listener);
      listener(currentStatus, pendingOfflineEdits);
      return () => listeners.delete(listener);
    },
    destroy() {
      wsProvider.off('status', onWsStatus);
      wsProvider.off('sync', onWsSync);
      doc.off('update', onDocUpdate);
      wsProvider.destroy();
      void idb.destroy();
    },
  };
}
