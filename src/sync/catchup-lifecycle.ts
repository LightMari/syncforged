/**
 * Coordinates snapshot capture across offline, reconnect, and sync transitions.
 */
import * as Y from 'yjs';
import {
  clearCatchupBaseline,
  loadCatchupBaseline,
  saveCatchupBaseline,
  takeBoardSnapshot,
  type BoardSnapshot,
  type CatchupCycle,
} from './catchup-snapshots.ts';

export interface CatchupLifecycle {
  initFromIdb(): Promise<void>;
  captureBaselineIfNeeded(): void;
  capturePreMerge(): void;
  lockPreMergeOnRemoteTx(): void;
  completeSyncedMerge(): Promise<CatchupCycle | null>;
  onCatchupReady(listener: (cycle: CatchupCycle) => void): () => void;
  hasActiveBaseline(): boolean;
  clearPending(): void;
}

interface LifecycleState {
  baseline: BoardSnapshot | null;
  preMerge: BoardSnapshot | null;
  offlineAt: number;
  remoteStarted: boolean;
  initPromise: Promise<void> | null;
}

function emitCompletedCycle(
  room: string,
  targetDoc: Y.Doc,
  state: LifecycleState,
  listeners: Set<(cycle: CatchupCycle) => void>
): CatchupCycle | null {
  if (state.baseline === null) return null;
  const cycle: CatchupCycle = {
    source: 'reconnect',
    baseline: state.baseline,
    preMerge: state.preMerge ?? state.baseline,
    merged: takeBoardSnapshot(targetDoc),
    offlineAt: state.offlineAt,
    reconnectedAt: Date.now(),
  };
  state.baseline = null;
  state.preMerge = null;
  state.offlineAt = 0;
  state.remoteStarted = false;
  void clearCatchupBaseline(room);
  for (const listener of listeners) listener(cycle);
  return cycle;
}

export function createCatchupLifecycle(room: string, targetDoc: Y.Doc): CatchupLifecycle {
  const s: LifecycleState = {
    baseline: null,
    preMerge: null,
    offlineAt: 0,
    remoteStarted: false,
    initPromise: null,
  };
  const listeners = new Set<(cycle: CatchupCycle) => void>();

  return {
    initFromIdb(): Promise<void> {
      if (s.initPromise) return s.initPromise;
      s.initPromise = loadCatchupBaseline(room).then((saved) => {
        if (!saved || s.baseline !== null) return;
        s.baseline = saved.baseline;
        s.offlineAt = saved.offlineAt;
        s.remoteStarted = false;
      });
      return s.initPromise;
    },
    captureBaselineIfNeeded() {
      if (s.baseline !== null) return;
      s.baseline = takeBoardSnapshot(targetDoc);
      s.offlineAt = Date.now();
      s.preMerge = null;
      s.remoteStarted = false;
      if (room) void saveCatchupBaseline(room, s.baseline, s.offlineAt);
    },
    capturePreMerge() {
      if (s.baseline !== null && !s.remoteStarted) s.preMerge = takeBoardSnapshot(targetDoc);
    },
    lockPreMergeOnRemoteTx() {
      if (s.baseline === null || s.remoteStarted) return;
      s.preMerge = takeBoardSnapshot(targetDoc);
      s.remoteStarted = true;
    },
    async completeSyncedMerge() {
      if (s.initPromise) await s.initPromise;
      return emitCompletedCycle(room, targetDoc, s, listeners);
    },
    onCatchupReady: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    hasActiveBaseline: () => s.baseline !== null,
    clearPending() {
      s.baseline = null;
      s.preMerge = null;
      s.offlineAt = 0;
      s.remoteStarted = false;
      void clearCatchupBaseline(room);
    },
  };
}
