import { doc, objects, order, readNumber } from '../doc/schema.ts';

export interface RemoteSimulator {
  isRunning(): boolean;
  start(clientCount?: number, updatesPerSec?: number): void;
  stop(): void;
  toggle(): boolean;
  destroy(): void;
}

export function createRemoteSimulator(onChange?: (running: boolean) => void): RemoteSimulator {
  let timerId = 0;
  let running = false;
  let tick = 0;

  const stepBatch = (clientCount: number, batchSize: number): void => {
    const len = order.length;
    if (len === 0) return;
    for (let b = 0; b < batchSize; b++) {
      const peerIdx = (tick + b) % clientCount;
      const id = order.get((tick + b * 7) % len);
      const map = id ? objects.get(id) : undefined;
      if (!map) continue;
      const angle = (tick + peerIdx) * 0.35;
      const origin = { user: `sim-${peerIdx}` };
      doc.transact(() => {
        const x = readNumber(map, 'x', 0);
        const y = readNumber(map, 'y', 0);
        map.set('x', Math.round((x + Math.cos(angle) * 6) * 10) / 10);
        map.set('y', Math.round((y + Math.sin(angle) * 6) * 10) / 10);
      }, origin);
    }
    tick += batchSize;
  };

  const stop = (): void => {
    if (!running) return;
    running = false;
    if (timerId) window.clearInterval(timerId);
    timerId = 0;
    onChange?.(false);
  };

  const start = (clientCount = 10, updatesPerSec = 15): void => {
    stop();
    running = true;
    const totalPerSec = Math.max(10, clientCount * updatesPerSec);
    const intervalMs = 33; // ~30 Hz scheduler emitting batches cleanly
    const batchSize = Math.max(1, Math.round((totalPerSec * intervalMs) / 1000));
    timerId = window.setInterval(() => stepBatch(clientCount, batchSize), intervalMs);
    onChange?.(true);
  };

  return {
    isRunning: () => running,
    start,
    stop,
    toggle: () => {
      if (running) stop();
      else start();
      return running;
    },
    destroy: stop,
  };
}
