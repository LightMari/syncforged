import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import { WebSocket } from 'ws';
import * as Y from 'yjs';

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;
const MSG_QUERY_AWARENESS = 3;

interface CliOpts {
  url: string;
  room: string;
  clients: number;
  rate: number;
  durationSec: number;
}

function parseCli(): CliOpts {
  const args = process.argv.slice(2);
  const read = (flag: string, fallback: string): string => {
    const prefix = `${flag}=`;
    const found = args.find((a) => a.startsWith(prefix));
    return found ? found.slice(prefix.length) : fallback;
  };
  return {
    url: read('--url', process.env.LOAD_WS_URL ?? 'ws://127.0.0.1:1234').replace(/\/+$/, ''),
    room: read('--room', process.env.LOAD_ROOM ?? 'perf-room'),
    clients: Math.max(1, Number.parseInt(read('--clients', process.env.LOAD_CLIENTS ?? '10'), 10)),
    rate: Math.max(1, Number.parseInt(read('--rate', process.env.LOAD_RATE ?? '15'), 10)),
    durationSec: Math.max(
      1,
      Number.parseInt(read('--duration', process.env.LOAD_DURATION ?? '30'), 10)
    ),
  };
}

function encodeSyncUpdate(update: Uint8Array): Uint8Array {
  const enc = encoding.createEncoder();
  encoding.writeVarUint(enc, MSG_SYNC);
  syncProtocol.writeUpdate(enc, update);
  return encoding.toUint8Array(enc);
}

function encodeAwareness(awareness: awarenessProtocol.Awareness, ids: number[]): Uint8Array {
  const enc = encoding.createEncoder();
  encoding.writeVarUint(enc, MSG_AWARENESS);
  encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(awareness, ids));
  return encoding.toUint8Array(enc);
}

interface SimClient {
  sendStep(): void;
  close(): void;
}

function createSimClient(opts: CliOpts, index: number): Promise<SimClient> {
  const doc = new Y.Doc();
  const objects = doc.getMap('objects') as Y.Map<Y.Map<unknown>>;
  const order = doc.getArray<string>('order');
  const awareness = new awarenessProtocol.Awareness(doc);
  const origin = { simClient: index };
  const name = `Bot-${index + 1}`;
  awareness.setLocalState({ user: { name, color: '#2563EB' }, cursor: { x: 0, y: 0 } });

  const ws = new WebSocket(`${opts.url}/${encodeURIComponent(opts.room)}`);
  ws.binaryType = 'arraybuffer';

  doc.on('update', (update: Uint8Array, uOrigin: unknown) => {
    if (uOrigin === origin && ws.readyState === WebSocket.OPEN) {
      ws.send(encodeSyncUpdate(update));
    }
  });
  awareness.on('update', (_diff: unknown, aOrigin: unknown) => {
    if (aOrigin !== 'remote' && ws.readyState === WebSocket.OPEN) {
      ws.send(encodeAwareness(awareness, [doc.clientID]));
    }
  });

  ws.on('message', (raw: ArrayBuffer) => {
    const data = new Uint8Array(raw);
    if (data.byteLength === 0) return;
    const dec = decoding.createDecoder(data);
    const kind = decoding.readVarUint(dec);
    if (kind === MSG_SYNC) {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.readSyncMessage(dec, enc, doc, 'remote');
      if (encoding.length(enc) > 1 && ws.readyState === WebSocket.OPEN) {
        ws.send(encoding.toUint8Array(enc));
      }
    } else if (kind === MSG_AWARENESS) {
      awarenessProtocol.applyAwarenessUpdate(awareness, decoding.readVarUint8Array(dec), 'remote');
    } else if (kind === MSG_QUERY_AWARENESS && ws.readyState === WebSocket.OPEN) {
      ws.send(encodeAwareness(awareness, [doc.clientID]));
    }
  });

  let step = index * 17;
  return new Promise((resolve, reject) => {
    ws.once('error', reject);
    ws.once('open', () => {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.writeSyncStep1(enc, doc);
      ws.send(encoding.toUint8Array(enc));
      ws.send(encodeAwareness(awareness, [doc.clientID]));

      resolve({
        sendStep() {
          if (ws.readyState !== WebSocket.OPEN) return;
          step++;
          const angle = step * 0.28;
          const len = order.length;
          if (len > 0) {
            const id = order.get((index * 31 + step) % len);
            const map = objects.get(id);
            if (map) {
              doc.transact(() => {
                const x = Number(map.get('x') ?? 0);
                const y = Number(map.get('y') ?? 0);
                map.set('x', Math.round((x + Math.cos(angle) * 5) * 10) / 10);
                map.set('y', Math.round((y + Math.sin(angle) * 5) * 10) / 10);
              }, origin);
            }
          }
          awareness.setLocalStateField('cursor', {
            x: Math.round(Math.cos(angle) * 320),
            y: Math.round(Math.sin(angle) * 220),
          });
        },
        close() {
          awareness.destroy();
          doc.destroy();
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)
            ws.close();
        },
      });
    });
  });
}

async function main(): Promise<void> {
  const opts = parseCli();
  const clients = await Promise.all(
    Array.from({ length: opts.clients }, (_, idx) => createSimClient(opts, idx))
  );
  console.log(
    `[loadtest] Connected ${clients.length} clients to ${opts.url}/${opts.room} @ ${opts.rate} updates/s/client`
  );

  const intervalMs = Math.max(16, Math.round(1000 / opts.rate));
  const timer = setInterval(() => {
    for (const c of clients) c.sendStep();
  }, intervalMs);

  const shutdown = (): void => {
    clearInterval(timer);
    for (const c of clients) c.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  setTimeout(shutdown, opts.durationSec * 1000);
}

void main().catch((err: unknown) => {
  console.error('[loadtest] Failed:', err);
  process.exit(1);
});
