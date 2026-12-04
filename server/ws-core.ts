import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import type { WebSocket } from 'ws';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
const MESSAGE_QUERY_AWARENESS = 3;
const PERSIST_DEBOUNCE_MS = 500;

interface RoomState {
  name: string;
  doc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  conns: Map<WebSocket, Set<number>>;
  persistTimer?: ReturnType<typeof setTimeout>;
}

/** Room hub interface returned by `createRoomHub`. */
export interface RoomHub {
  setupWSConnection(conn: WebSocket, req: http.IncomingMessage): void;
  getActiveRooms(): Array<{ name: string; users: number }>;
  flushAll(): void;
}

function sendBinary(conn: WebSocket, payload: Uint8Array): void {
  if (conn.readyState !== conn.OPEN) return;
  try {
    conn.send(payload, (err) => {
      if (err) conn.close();
    });
  } catch {
    conn.close();
  }
}

function broadcastToRoom(room: RoomState, payload: Uint8Array, exclude?: WebSocket): void {
  for (const conn of room.conns.keys()) {
    if (conn !== exclude) sendBinary(conn, payload);
  }
}

function toUint8Array(data: Buffer | ArrayBuffer | Buffer[]): Uint8Array {
  if (Array.isArray(data)) return Buffer.concat(data);
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

function sendInitialSync(room: RoomState, conn: WebSocket): void {
  const syncEncoder = encoding.createEncoder();
  encoding.writeVarUint(syncEncoder, MESSAGE_SYNC);
  syncProtocol.writeSyncStep1(syncEncoder, room.doc);
  sendBinary(conn, encoding.toUint8Array(syncEncoder));

  const awarenessStates = room.awareness.getStates();
  if (awarenessStates.size === 0) return;

  const awEncoder = encoding.createEncoder();
  encoding.writeVarUint(awEncoder, MESSAGE_AWARENESS);
  encoding.writeVarUint8Array(
    awEncoder,
    awarenessProtocol.encodeAwarenessUpdate(room.awareness, Array.from(awarenessStates.keys()))
  );
  sendBinary(conn, encoding.toUint8Array(awEncoder));
}

function handleIncomingMessage(room: RoomState, conn: WebSocket, buf: Uint8Array): void {
  const decoder = decoding.createDecoder(buf);
  const encoder = encoding.createEncoder();
  const messageType = decoding.readVarUint(decoder);

  if (messageType === MESSAGE_SYNC) {
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    syncProtocol.readSyncMessage(decoder, encoder, room.doc, conn);
    if (encoding.length(encoder) > 1) {
      sendBinary(conn, encoding.toUint8Array(encoder));
    }
    return;
  }

  if (messageType === MESSAGE_AWARENESS) {
    awarenessProtocol.applyAwarenessUpdate(
      room.awareness,
      decoding.readVarUint8Array(decoder),
      conn
    );
    return;
  }

  if (messageType === MESSAGE_QUERY_AWARENESS) {
    const states = Array.from(room.awareness.getStates().keys());
    if (states.length === 0) return;
    encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
    encoding.writeVarUint8Array(
      encoder,
      awarenessProtocol.encodeAwarenessUpdate(room.awareness, states)
    );
    sendBinary(conn, encoding.toUint8Array(encoder));
  }
}

function persistenceFilePath(persistenceDir: string, roomName: string): string {
  const safe = roomName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'default';
  return path.join(persistenceDir, `${safe}.yjs`);
}

function flushRoomToDisk(persistenceDir: string, room: RoomState): void {
  if (!persistenceDir) return;
  fs.mkdirSync(persistenceDir, { recursive: true });
  fs.writeFileSync(persistenceFilePath(persistenceDir, room.name), Y.encodeStateAsUpdate(room.doc));
}

function clearPersistTimer(room: RoomState): void {
  if (!room.persistTimer) return;
  clearTimeout(room.persistTimer);
  room.persistTimer = undefined;
}

function scheduleRoomPersist(persistenceDir: string, room: RoomState): void {
  if (!persistenceDir) return;
  clearPersistTimer(room);
  room.persistTimer = setTimeout(() => {
    room.persistTimer = undefined;
    try {
      flushRoomToDisk(persistenceDir, room);
    } catch (err) {
      console.error(`[server] Failed to persist room "${room.name}":`, err);
    }
  }, PERSIST_DEBOUNCE_MS);
}

function loadPersistedRoom(persistenceDir: string, doc: Y.Doc, roomName: string): void {
  if (!persistenceDir) return;
  const file = persistenceFilePath(persistenceDir, roomName);
  if (!fs.existsSync(file)) return;
  try {
    const data = fs.readFileSync(file);
    if (data.byteLength > 0) Y.applyUpdate(doc, new Uint8Array(data));
  } catch (err) {
    console.error(`[server] Failed to load persisted room "${roomName}":`, err);
  }
}

function attachRoomListeners(room: RoomState, persistenceDir: string): void {
  room.doc.on('update', (update: Uint8Array, origin: unknown) => {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    syncProtocol.writeUpdate(encoder, update);
    const exclude = room.conns.has(origin as WebSocket) ? (origin as WebSocket) : undefined;
    broadcastToRoom(room, encoding.toUint8Array(encoder), exclude);
    scheduleRoomPersist(persistenceDir, room);
  });

  room.awareness.on(
    'update',
    (
      { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown
    ) => {
      const tracked = origin ? room.conns.get(origin as WebSocket) : undefined;
      if (tracked) {
        for (const id of added) tracked.add(id);
        for (const id of updated) tracked.add(id);
        for (const id of removed) tracked.delete(id);
      }
      const changed = added.concat(updated, removed);
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        encoder,
        awarenessProtocol.encodeAwarenessUpdate(room.awareness, changed)
      );
      broadcastToRoom(room, encoding.toUint8Array(encoder));
    }
  );
}

/** Creates an in-memory + optionally disk-persisted Yjs room hub for WebSocket clients. */
export function createRoomHub(persistenceDir = ''): RoomHub {
  const rooms = new Map<string, RoomState>();

  function getOrCreateRoom(roomName: string): RoomState {
    const existing = rooms.get(roomName);
    if (existing) return existing;

    const doc = new Y.Doc();
    const awareness = new awarenessProtocol.Awareness(doc);
    awareness.setLocalState(null);
    loadPersistedRoom(persistenceDir, doc, roomName);

    const room: RoomState = { name: roomName, doc, awareness, conns: new Map() };
    attachRoomListeners(room, persistenceDir);
    rooms.set(roomName, room);
    return room;
  }

  function setupWSConnection(conn: WebSocket, req: http.IncomingMessage): void {
    const rawUrl = req.url ?? '/';
    const roomName =
      decodeURIComponent((rawUrl.split('?')[0] ?? '/').replace(/^\/+/, '')) || 'demo';
    const room = getOrCreateRoom(roomName);
    room.conns.set(conn, new Set<number>());

    conn.on('message', (data: Buffer | ArrayBuffer | Buffer[]) => {
      handleIncomingMessage(room, conn, toUint8Array(data));
    });

    conn.on('close', () => {
      const controlledIds = room.conns.get(conn);
      room.conns.delete(conn);
      if (controlledIds && controlledIds.size > 0) {
        awarenessProtocol.removeAwarenessStates(room.awareness, Array.from(controlledIds), null);
      }
      if (room.conns.size === 0 && persistenceDir) {
        clearPersistTimer(room);
        flushRoomToDisk(persistenceDir, room);
      }
    });

    sendInitialSync(room, conn);
  }

  function getActiveRooms(): Array<{ name: string; users: number }> {
    return Array.from(rooms.values())
      .filter((r) => r.conns.size > 0)
      .map((r) => ({ name: r.name, users: r.conns.size }))
      .sort((a, b) => b.users - a.users || a.name.localeCompare(b.name));
  }

  function flushAll(): void {
    for (const room of rooms.values()) {
      clearPersistTimer(room);
      flushRoomToDisk(persistenceDir, room);
    }
  }

  return { setupWSConnection, getActiveRooms, flushAll };
}
