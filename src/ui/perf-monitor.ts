export interface PerfMetrics {
  fps: number;
  avgFrameMs: number;
  p95FrameMs: number;
  p99FrameMs: number;
  maxFrameMs: number;
  longTaskCount: number;
  remoteUpdatesPerSec: number;
  samples: number;
  qualityTier: string;
}

export interface PerfMonitor {
  start(): void;
  recordRemoteUpdate(): void;
  reset(): void;
  setQualityTier(label: string): void;
  getMetrics(): PerfMetrics;
  destroy(): void;
}

const WINDOW_SIZE = 180;
const RATE_WINDOW_SIZE = 512;

function percentileFromSorted(sorted: Float64Array, len: number, q: number): number {
  if (len <= 0) return 0;
  const idx = Math.min(len - 1, Math.max(0, Math.ceil(len * q) - 1));
  return sorted[idx] ?? 0;
}

function attachLongTaskObserver(onLongTask: () => void): PerformanceObserver | null {
  if (typeof PerformanceObserver === 'undefined') return null;
  try {
    const supported = PerformanceObserver.supportedEntryTypes ?? [];
    if (!supported.includes('longtask')) return null;
    const obs = new PerformanceObserver((list) => {
      for (let i = 0; i < list.getEntries().length; i++) onLongTask();
    });
    obs.observe({ type: 'longtask', buffered: false });
    return obs;
  } catch {
    return null;
  }
}

function computeFrameStats(
  frameBuf: Float64Array,
  sortScratch: Float64Array,
  frameCount: number
): { fps: number; avg: number; p95: number; p99: number; max: number } {
  if (frameCount === 0) return { fps: 0, avg: 0, p95: 0, p99: 0, max: 0 };
  let sum = 0;
  let max = 0;
  for (let i = 0; i < frameCount; i++) {
    const val = frameBuf[i] ?? 0;
    sortScratch[i] = val;
    sum += val;
    if (val > max) max = val;
  }
  sortScratch.subarray(0, frameCount).sort();
  const avg = sum / frameCount;
  return {
    fps: avg > 0 ? Math.round((1000 / avg) * 10) / 10 : 0,
    avg: Math.round(avg * 100) / 100,
    p95: Math.round(percentileFromSorted(sortScratch, frameCount, 0.95) * 100) / 100,
    p99: Math.round(percentileFromSorted(sortScratch, frameCount, 0.99) * 100) / 100,
    max: Math.round(max * 100) / 100,
  };
}

function countRecentEvents(ring: Float64Array, filled: number, now: number): number {
  const cutoff = now - 1000;
  let count = 0;
  for (let i = 0; i < filled; i++) {
    if ((ring[i] ?? 0) >= cutoff) count++;
  }
  return count;
}

function createPerfState() {
  return {
    frameBuf: new Float64Array(WINDOW_SIZE),
    sortScratch: new Float64Array(WINDOW_SIZE),
    remoteTimestamps: new Float64Array(RATE_WINDOW_SIZE),
    frameCursor: 0,
    frameCount: 0,
    remoteCursor: 0,
    remoteFilled: 0,
    longTaskCount: 0,
    qualityTier: 'Normal',
    rafId: 0,
    running: false,
    lastFrameAt: 0,
    observer: null as PerformanceObserver | null,
  };
}

export function createPerfMonitor(): PerfMonitor {
  const s = createPerfState();
  const loop = (now: number): void => {
    if (!s.running) return;
    if (s.lastFrameAt > 0 && now - s.lastFrameAt > 0 && now - s.lastFrameAt < 2500) {
      s.frameBuf[s.frameCursor] = now - s.lastFrameAt;
      s.frameCursor = (s.frameCursor + 1) % WINDOW_SIZE;
      if (s.frameCount < WINDOW_SIZE) s.frameCount++;
    }
    s.lastFrameAt = now;
    s.rafId = window.requestAnimationFrame(loop);
  };

  return {
    start() {
      if (s.running || typeof window === 'undefined') return;
      s.running = true;
      s.lastFrameAt = 0;
      s.observer = attachLongTaskObserver(() => s.longTaskCount++);
      s.rafId = window.requestAnimationFrame(loop);
    },
    recordRemoteUpdate() {
      if (typeof performance === 'undefined') return;
      s.remoteTimestamps[s.remoteCursor] = performance.now();
      s.remoteCursor = (s.remoteCursor + 1) % RATE_WINDOW_SIZE;
      if (s.remoteFilled < RATE_WINDOW_SIZE) s.remoteFilled++;
    },
    reset: () =>
      (s.frameCursor =
        s.frameCount =
        s.remoteCursor =
        s.remoteFilled =
        s.longTaskCount =
        s.lastFrameAt =
          0),
    setQualityTier: (label) => (s.qualityTier = label),
    getMetrics(): PerfMetrics {
      const now = typeof performance !== 'undefined' ? performance.now() : 0;
      const stats = computeFrameStats(s.frameBuf, s.sortScratch, s.frameCount);
      return {
        fps: stats.fps,
        avgFrameMs: stats.avg,
        p95FrameMs: stats.p95,
        p99FrameMs: stats.p99,
        maxFrameMs: stats.max,
        longTaskCount: s.longTaskCount,
        remoteUpdatesPerSec: countRecentEvents(s.remoteTimestamps, s.remoteFilled, now),
        samples: s.frameCount,
        qualityTier: s.qualityTier,
      };
    },
    destroy() {
      s.running = false;
      if (s.rafId) window.cancelAnimationFrame(s.rafId);
      s.rafId = 0;
      s.observer?.disconnect();
      s.observer = null;
    },
  };
}
