import http from 'node:http';
import { WebSocketServer } from 'ws';
import { MAX_WS_PAYLOAD_BYTES } from '../src/constants.js';
import { createRoomHub } from './ws-core.js';
import { applyHttpSecurityHeaders, isOriginAllowed } from './ws-security.js';

const parsedPort = Number.parseInt(process.env.PORT ?? '1234', 10);
const PORT = Number.isFinite(parsedPort) ? parsedPort : 1234;
const HOST = process.env.HOST ?? '0.0.0.0';
const PERSISTENCE_DIR = process.env.YPERSISTENCE?.trim() || '';
const ALLOWED_ORIGINS = process.env.ALLOWED_ORIGINS;

const hub = createRoomHub(PERSISTENCE_DIR, { maxPayloadBytes: MAX_WS_PAYLOAD_BYTES });
export const setupWSConnection = hub.setupWSConnection;

const server = http.createServer((req, res) => {
  applyHttpSecurityHeaders(req, res, ALLOWED_ORIGINS);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const reqPath = (req.url ?? '/').split('?')[0];
  if (reqPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('ok');
    return;
  }
  if (reqPath === '/rooms') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ rooms: hub.getActiveRooms() }));
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('SyncForge y-websocket server ok\n');
});

const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_WS_PAYLOAD_BYTES });
wss.on('connection', hub.setupWSConnection);

server.on('upgrade', (req, socket, head) => {
  if (!isOriginAllowed(req.headers.origin, ALLOWED_ORIGINS)) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

function shutdown(): void {
  hub.flushAll();
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, HOST, () => {
  const persistNote = PERSISTENCE_DIR ? ` (persistence: ${PERSISTENCE_DIR})` : '';
  console.log(`[syncforge-ws] listening on ws://${HOST}:${PORT}${persistNote}`);
});
