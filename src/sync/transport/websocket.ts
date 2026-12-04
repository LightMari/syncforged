/** Raw WebSocket client transport for connecting to a LAN host server. */
import { createTransportEmitter, type Transport } from './types.ts';

/** Connection options for `createWebSocketTransport`. */
export interface WebSocketTransportOptions {
  wsUrl: string;
  room: string;
  label?: string;
  reconnect?: boolean;
}

function wireSocketEvents(opts: {
  socket: WebSocket;
  url: string;
  emitter: ReturnType<typeof createTransportEmitter>;
  onOpen: () => void;
  onClose: () => void;
}): void {
  const { socket, url, emitter, onOpen, onClose } = opts;
  socket.onopen = onOpen;
  socket.onmessage = (ev) => {
    const data =
      ev.data instanceof ArrayBuffer
        ? new Uint8Array(ev.data)
        : new Uint8Array(ev.data as ArrayBufferLike);
    emitter.emitMessage(data);
  };
  socket.onerror = () => {
    emitter.emitError(
      `Unable to reach host at ${url}. Devices must share a hotspot/Wi-Fi; guest networks may block device-to-device traffic.`
    );
  };
  socket.onclose = onClose;
}

function createReconnectController(
  url: string,
  allowReconnect: boolean,
  emitter: ReturnType<typeof createTransportEmitter>,
  onOpenChange: (ws: WebSocket | null) => void
): { connect: () => void; close: () => void } {
  let closedByUser = false;
  let reconnectTimer: number | null = null;
  let attempts = 0;

  const schedule = (): void => {
    if (closedByUser || reconnectTimer !== null || !allowReconnect) return;
    attempts++;
    const delay = Math.min(4000, 400 * Math.pow(1.5, Math.min(attempts, 6)));
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  };

  function connect(): void {
    if (closedByUser) return;
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
      socket.binaryType = 'arraybuffer';
    } catch (err) {
      emitter.emitError(
        `Cannot connect to ${url}: ${err instanceof Error ? err.message : String(err)}`
      );
      schedule();
      return;
    }
    onOpenChange(socket);
    wireSocketEvents({
      socket,
      url,
      emitter,
      onOpen: () => {
        attempts = 0;
        emitter.emitOpen();
      },
      onClose: () => {
        onOpenChange(null);
        emitter.emitClose();
        schedule();
      },
    });
  }

  return {
    connect,
    close() {
      closedByUser = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    },
  };
}

/** Opens a binary WebSocket transport to `opts.wsUrl/opts.room` with exponential backoff. */
export function createWebSocketTransport(opts: WebSocketTransportOptions): Transport {
  const base = opts.wsUrl.replace(/\/+$/, '');
  const url = `${base}/${encodeURIComponent(opts.room)}`;
  const id = `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const emitter = createTransportEmitter();
  let ws: WebSocket | null = null;

  const ctrl = createReconnectController(url, opts.reconnect !== false, emitter, (next) => {
    ws = next;
  });
  ctrl.connect();

  return {
    id,
    label: opts.label ?? `LAN Host (${base})`,
    isOpen: () => Boolean(ws && ws.readyState === WebSocket.OPEN),
    send(data: Uint8Array) {
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(new Uint8Array(data));
    },
    onMessage: emitter.onMessage,
    onOpen: (cb) => emitter.onOpen(cb, Boolean(ws && ws.readyState === WebSocket.OPEN)),
    onClose: emitter.onClose,
    onError: emitter.onError,
    close() {
      ctrl.close();
      ws?.close();
      ws = null;
    },
  };
}
