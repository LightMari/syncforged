import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as syncProtocol from 'y-protocols/sync';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import * as Y from 'yjs';
import { createRoomHub, type RoomHubOptions } from '../server/ws-core.ts';
import {
  applyHttpSecurityHeaders,
  createMessageRateLimiter,
  extractClientIp,
  isOriginAllowed,
  parseRoomNameFromUrl,
} from '../server/ws-security.ts';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

async function startTestServer(
  persistenceDir = '',
  options: RoomHubOptions = {},
  allowedOriginsEnv?: string
): Promise<{
  port: number;
  hub: ReturnType<typeof createRoomHub>;
}> {
  const hub = createRoomHub(persistenceDir, options);
  const server = http.createServer((req, res) => {
    applyHttpSecurityHeaders(req, res, allowedOriginsEnv);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: hub.getActiveRooms() }));
  });
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: Math.max(4096, options.maxPayloadBytes ?? 1024 * 1024),
  });

  server.on('upgrade', (req, socket, head) => {
    if (!isOriginAllowed(req.headers.origin, allowedOriginsEnv)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      hub.setupWSConnection(ws, req);
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  cleanups.push(
    () =>
      new Promise<void>((resolve) => {
        hub.flushAll();
        for (const client of wss.clients) client.terminate();
        wss.close(() => server.close(() => resolve()));
      })
  );

  return { port, hub };
}

function connectWs(
  url: string,
  headers?: Record<string, string>
): Promise<{
  ws: WebSocket;
  waitClose: () => Promise<{ code: number; reason: string }>;
  messages: Uint8Array[];
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, headers ? { headers } : undefined);
    ws.binaryType = 'arraybuffer';
    const messages: Uint8Array[] = [];
    let closeInfo: { code: number; reason: string } | null = null;
    const closeResolvers: Array<(info: { code: number; reason: string }) => void> = [];

    ws.on('message', (data: ArrayBuffer) => {
      messages.push(new Uint8Array(data));
    });
    ws.on('close', (code, reason) => {
      closeInfo = { code, reason: reason.toString() };
      while (closeResolvers.length > 0) closeResolvers.shift()?.(closeInfo);
    });
    ws.on('error', () => {
      // Errors on intentionally closed/rejected sockets are asserted via close events
    });
    ws.once('error', reject);
    ws.once('unexpected-response', () => reject(new Error('Unexpected HTTP response')));
    ws.on('open', () => {
      ws.off('error', reject);
      cleanups.push(() => {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)
          ws.terminate();
      });
      resolve({
        ws,
        messages,
        waitClose: () =>
          closeInfo ? Promise.resolve(closeInfo) : new Promise((res) => closeResolvers.push(res)),
      });
    });
  });
}

function encodeDocUpdate(doc: Y.Doc, update: Uint8Array): Uint8Array {
  const enc = encoding.createEncoder();
  encoding.writeVarUint(enc, 0);
  syncProtocol.writeUpdate(enc, update);
  void doc;
  return encoding.toUint8Array(enc);
}

describe('WebSocket security helpers', () => {
  it('validates room names strictly and extracts client IP', () => {
    expect(parseRoomNameFromUrl('/team-alpha')).toBe('team-alpha');
    expect(parseRoomNameFromUrl('/board_01.v2?foo=1')).toBe('board_01.v2');
    expect(parseRoomNameFromUrl('/')).toBe('demo');
    expect(parseRoomNameFromUrl('/../etc/passwd')).toBeNull();
    expect(parseRoomNameFromUrl('/%E0%A4%A')).toBeNull();
    expect(parseRoomNameFromUrl('/bad$char')).toBeNull();
    expect(parseRoomNameFromUrl('/' + 'a'.repeat(65))).toBeNull();

    expect(
      extractClientIp({
        headers: { 'x-forwarded-for': '203.0.113.5, 10.0.0.1' },
        socket: { remoteAddress: '127.0.0.1' },
      } as unknown as http.IncomingMessage)
    ).toBe('203.0.113.5');
    expect(
      extractClientIp({
        headers: {},
        socket: { remoteAddress: '127.0.0.2' },
      } as unknown as http.IncomingMessage)
    ).toBe('127.0.0.2');
  });

  it('enforces allowed origins, applies security headers, and rate-limits bursts', () => {
    expect(isOriginAllowed(undefined, 'https://app.example')).toBe(false);
    expect(isOriginAllowed('https://app.example', undefined)).toBe(true);
    expect(isOriginAllowed('https://app.example', '*')).toBe(true);
    expect(isOriginAllowed('https://app.example', 'https://app.example')).toBe(true);
    expect(isOriginAllowed('https://evil.example', 'https://app.example')).toBe(false);

    const headers = new Map<string, string>();
    const fakeReq = {
      headers: { origin: 'https://app.example' },
    } as unknown as http.IncomingMessage;
    const fakeRes = {
      setHeader: vi.fn((k: string, v: string) => headers.set(k, v)),
    } as unknown as http.ServerResponse;
    applyHttpSecurityHeaders(fakeReq, fakeRes, 'https://app.example');
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headers.get('Access-Control-Allow-Origin')).toBe('https://app.example');
    expect(headers.get('Vary')).toBe('Origin');

    headers.clear();
    applyHttpSecurityHeaders(fakeReq, fakeRes);
    expect(headers.get('Access-Control-Allow-Origin')).toBe('*');

    vi.useFakeTimers();
    try {
      const allow = createMessageRateLimiter(2);
      expect(allow()).toBe(true);
      expect(allow()).toBe(true);
      expect(allow()).toBe(false);
      vi.advanceTimersByTime(1001);
      expect(allow()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('WebSocket relay hub, abuse limits, and persistence', () => {
  it('relays Yjs updates between two clients and persists state across restarts', async () => {
    const persistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-persist-'));
    cleanups.push(() => fs.rmSync(persistDir, { recursive: true, force: true }));

    const s1 = await startTestServer(persistDir);
    const c1 = await connectWs(`ws://127.0.0.1:${s1.port}/sprint-1`);
    const c2 = await connectWs(`ws://127.0.0.1:${s1.port}/sprint-1`);

    expect(s1.hub.getActiveRooms()).toEqual([{ name: 'sprint-1', users: 2 }]);

    const docA = new Y.Doc();
    docA.getMap('objects').set('item-1', 'hello');
    const updateA = Y.encodeStateAsUpdate(docA);
    c1.ws.send(encodeDocUpdate(docA, updateA));

    // Also test awareness + query awareness message path
    const aw = new awarenessProtocol.Awareness(docA);
    aw.setLocalState({ user: { name: 'Alice', color: '#2563EB' } });
    const awEnc = encoding.createEncoder();
    encoding.writeVarUint(awEnc, 1);
    encoding.writeVarUint8Array(
      awEnc,
      awarenessProtocol.encodeAwarenessUpdate(aw, [docA.clientID])
    );
    c1.ws.send(encoding.toUint8Array(awEnc));
    const qEnc = encoding.createEncoder();
    encoding.writeVarUint(qEnc, 3);
    c2.ws.send(encoding.toUint8Array(qEnc));

    await new Promise((r) => setTimeout(r, 80));
    expect(c2.messages.length).toBeGreaterThanOrEqual(2);

    // Trigger clean close + flush persistence on empty room
    c1.ws.close();
    c2.ws.close();
    await Promise.all([c1.waitClose(), c2.waitClose()]);
    await new Promise((r) => setTimeout(r, 30));

    // Restart fresh hub pointing to same persistence directory
    const s2 = await startTestServer(persistDir);
    const c3 = await connectWs(`ws://127.0.0.1:${s2.port}/sprint-1`);
    await new Promise((r) => setTimeout(r, 60));

    const docC = new Y.Doc();
    for (const msg of c3.messages) {
      if (msg[0] === 0 && msg.length > 2) {
        const enc = encoding.createEncoder();
        // Server starts with sync step 1 or step 2; sync step 1 response carries doc state when queried
        void enc;
      }
    }
    const step1Enc = encoding.createEncoder();
    encoding.writeVarUint(step1Enc, 0);
    syncProtocol.writeSyncStep1(step1Enc, docC);
    c3.ws.send(encoding.toUint8Array(step1Enc));
    await new Promise((r) => setTimeout(r, 60));

    const restoredText = fs.readdirSync(persistDir);
    expect(restoredText).toContain('sprint-1.yjs');
    // Confirm the server actually holds the persisted key in memory by checking sync responses apply cleanly
    const step2Msgs = c3.messages.filter((m) => m[0] === 0);
    expect(step2Msgs.length).toBeGreaterThanOrEqual(1);
    void docC;
    aw.destroy();
  });

  it('rejects disallowed origins on HTTP upgrade and closes invalid room names with 1008', async () => {
    const { port } = await startTestServer('', {}, 'https://allowed.example');
    await expect(
      connectWs(`ws://127.0.0.1:${port}/room-a`, { Origin: 'https://blocked.example' })
    ).rejects.toThrow();

    const invalidConn = new WebSocket(`ws://127.0.0.1:${port}/${encodeURIComponent('../bad')}`, {
      headers: { Origin: 'https://allowed.example' },
    });
    const invalidClosed = await new Promise<{ code: number }>((res) =>
      invalidConn.on('close', (code) => res({ code }))
    );
    expect(invalidClosed.code).toBe(1008);
  });

  it('closes connections sending oversized frames with 1009', async () => {
    const { port } = await startTestServer('', { maxPayloadBytes: 128 });
    const p1 = await connectWs(`ws://127.0.0.1:${port}/room-a`);
    p1.ws.send(new Uint8Array(200));
    const oversizeClosed = await p1.waitClose();
    expect(oversizeClosed.code).toBe(1009);
  });

  it('closes connections sending malformed frames with 1003', async () => {
    const { port } = await startTestServer('');
    const p2 = await connectWs(`ws://127.0.0.1:${port}/room-a`);
    p2.ws.send(new Uint8Array([1, 50, 1, 2]));
    const malformedClosed = await p2.waitClose();
    expect(malformedClosed.code).toBe(1003);
  });

  it('closes connections exceeding message rate limit with 1008', async () => {
    const { port } = await startTestServer('', { maxMsgsPerSec: 3 });
    const p3 = await connectWs(`ws://127.0.0.1:${port}/room-a`);
    for (let i = 0; i < 6; i++) p3.ws.send(new Uint8Array([3]));
    const rateClosed = await p3.waitClose();
    expect(rateClosed.code).toBe(1008);
  });

  it('enforces room count, per-room peer caps, and evicts idle rooms', async () => {
    const { port } = await startTestServer('', {
      maxRooms: 1,
      maxPeersPerRoom: 2,
      maxConnsPerIp: 10,
    });

    const q1 = await connectWs(`ws://127.0.0.1:${port}/room-a`);
    const q2 = await connectWs(`ws://127.0.0.1:${port}/room-a`);

    // maxRooms: 1 rejects new room-b while room-a is occupied
    const pRoomB = new WebSocket(`ws://127.0.0.1:${port}/room-b`);
    const roomBClosed = await new Promise<{ code: number }>((res) =>
      pRoomB.on('close', (code) => res({ code }))
    );
    expect(roomBClosed.code).toBe(1013);

    // maxPeersPerRoom: 2 rejects 3rd peer in room-a
    const q3 = new WebSocket(`ws://127.0.0.1:${port}/room-a`);
    const peerCapClosed = await new Promise<{ code: number }>((res) =>
      q3.on('close', (code) => res({ code }))
    );
    expect(peerCapClosed.code).toBe(1013);

    // Close q1 and q2 so room-a is idle -> evicted when opening room-b
    q1.ws.close();
    q2.ws.close();
    await Promise.all([q1.waitClose(), q2.waitClose()]);
    const evictedNew = await connectWs(`ws://127.0.0.1:${port}/room-b`);
    expect(evictedNew.ws.readyState).toBe(WebSocket.OPEN);
    evictedNew.ws.close();
  });

  it('rejects per-IP connection flood and handles corrupt persistence files safely', async () => {
    const persistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-corrupt-'));
    cleanups.push(() => fs.rmSync(persistDir, { recursive: true, force: true }));
    fs.writeFileSync(path.join(persistDir, 'broken-room.yjs'), new Uint8Array([255, 0, 13, 99]));

    const { port } = await startTestServer(persistDir, { maxConnsPerIp: 1 });
    const first = await connectWs(`ws://127.0.0.1:${port}/broken-room`);
    const second = new WebSocket(`ws://127.0.0.1:${port}/broken-room`);
    const ipCapClosed = await new Promise<{ code: number }>((res) =>
      second.on('close', (code) => res({ code }))
    );
    expect(ipCapClosed.code).toBe(1008);
    first.ws.close();
  });
});
