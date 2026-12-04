/** Shared transport types and listener registry helper for Ad Hoc links. */

export type SyncMode = 'cloud' | 'local-tabs' | 'host' | 'adhoc-p2p' | 'offline';

/** Bidirectional binary transport abstraction used by AdhocProvider. */
export interface Transport {
  readonly id: string;
  readonly label: string;
  isOpen(): boolean;
  send(data: Uint8Array): void;
  onMessage(cb: (data: Uint8Array) => void): () => void;
  onOpen(cb: () => void): () => void;
  onClose(cb: () => void): () => void;
  onError(cb: (message: string) => void): () => void;
  close(): void;
}

/** Shared event emitter helper for transport implementations. */
export interface TransportEmitter {
  onMessage(cb: (data: Uint8Array) => void): () => void;
  onOpen(cb: () => void, openNow?: boolean): () => void;
  onClose(cb: () => void): () => void;
  onError(cb: (message: string) => void): () => void;
  emitMessage(data: Uint8Array): void;
  emitOpen(): void;
  emitClose(): void;
  emitError(message: string): void;
}

/** Creates a reusable listener registry for `Transport` message/open/close/error hooks. */
export function createTransportEmitter(): TransportEmitter {
  const msgListeners = new Set<(data: Uint8Array) => void>();
  const openListeners = new Set<() => void>();
  const closeListeners = new Set<() => void>();
  const errListeners = new Set<(message: string) => void>();

  return {
    onMessage(cb) {
      msgListeners.add(cb);
      return () => msgListeners.delete(cb);
    },
    onOpen(cb, openNow = false) {
      openListeners.add(cb);
      if (openNow) cb();
      return () => openListeners.delete(cb);
    },
    onClose(cb) {
      closeListeners.add(cb);
      return () => closeListeners.delete(cb);
    },
    onError(cb) {
      errListeners.add(cb);
      return () => errListeners.delete(cb);
    },
    emitMessage: (data) => msgListeners.forEach((cb) => cb(data)),
    emitOpen: () => openListeners.forEach((cb) => cb()),
    emitClose: () => closeListeners.forEach((cb) => cb()),
    emitError: (msg) => errListeners.forEach((cb) => cb(msg)),
  };
}
