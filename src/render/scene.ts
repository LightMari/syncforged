/**
 * Yjs -> PixiJS scene graph reconciler with O(changes) dirty tracking, optimistic local drags, and viewport culling.
 */
import type { Container } from 'pixi.js';
import { getDescendants } from '../doc/api.ts';
import { objects } from '../doc/schema.ts';
import type { CanvasApp } from './app.ts';
import { getViewportWorldBounds, type CullingStats } from './culling.ts';
import {
  getObjectBounds,
  hitTest,
  hitTestFrameAt,
  hitTestShapeForSnap,
  isHiddenInHierarchy,
} from './scene-hit.ts';
import {
  applyZOrder,
  createReverseDeps,
  removeDestroyedViews,
  syncDirtyFrameMounting,
  upsertDirtyViews,
  wireSceneHooks,
  type SceneSyncBuckets,
  type ViewEntry,
} from './scene-reconcile.ts';
import type { Bounds } from './shapes/utils.ts';

export interface SceneController {
  syncNow(): void;
  setOptimisticMove(ids: string[], dx: number, dy: number): void;
  clearOptimisticMove(ids: string[], forceRefresh?: boolean): void;
  hitTest(worldX: number, worldY: number, tolerance?: number): string | null;
  hitTestShapeForSnap(worldX: number, worldY: number, excludeId?: string): string | null;
  hitTestFrameAt(worldX: number, worldY: number, excludeIds?: Set<string>): string | null;
  getObjectBounds(id: string): Bounds | null;
  getViewContainer(id: string): Container | null;
  getCullingStats(): CullingStats;
  setEditingNoteId(id: string | null): void;
  onAfterSync(listener: () => void): () => void;
  getObjectCount(): number;
  destroy(): void;
}

function cullSceneViews(canvasApp: CanvasApp, views: Map<string, ViewEntry>): CullingStats {
  const vp = getViewportWorldBounds(canvasApp, 48);
  const vpRight = vp.x + vp.w;
  const vpBottom = vp.y + vp.h;
  let total = 0;
  let visible = 0;
  for (const entry of views.values()) {
    if (isHiddenInHierarchy(entry.snap)) {
      if (entry.container.visible) entry.container.visible = false;
      continue;
    }
    total++;
    const b = entry.bounds;
    const isVis = b.x + b.w >= vp.x && b.x <= vpRight && b.y + b.h >= vp.y && b.y <= vpBottom;
    if (entry.container.visible !== isVis) entry.container.visible = isVis;
    if (isVis) visible++;
  }
  return { total, visible };
}

function flushSceneChanges(
  canvasApp: CanvasApp,
  buckets: SceneSyncBuckets,
  editingNoteId: string | null,
  orderDirty: boolean
): { orderDirty: boolean; culling: CullingStats } {
  let nextOrderDirty = orderDirty;
  removeDestroyedViews(buckets);
  if (upsertDirtyViews(buckets, canvasApp.sceneLayer, editingNoteId)) nextOrderDirty = true;
  if (syncDirtyFrameMounting(buckets, canvasApp.sceneLayer)) nextOrderDirty = true;
  if (nextOrderDirty) {
    applyZOrder(buckets.views);
    nextOrderDirty = false;
  }
  return { orderDirty: nextOrderDirty, culling: cullSceneViews(canvasApp, buckets.views) };
}

function applyOptimisticShift(
  buckets: SceneSyncBuckets,
  ids: string[],
  dx: number,
  dy: number
): void {
  if (ids.length === 0) return;
  const allIds = new Set<string>(ids);
  for (const d of getDescendants(ids)) allIds.add(d);
  for (const id of allIds) {
    buckets.optimisticIds.add(id);
    const entry = buckets.views.get(id);
    if (!entry) continue;
    const w = Math.max(12, entry.snap.w);
    const h = Math.max(12, entry.snap.h);
    const frameOffset = entry.mountedParentId
      ? buckets.views.get(entry.mountedParentId)?.snap
      : null;
    const baseX = frameOffset ? entry.snap.x - frameOffset.x : entry.snap.x;
    const baseY = frameOffset ? entry.snap.y - frameOffset.y : entry.snap.y;
    entry.container.position.set(baseX + dx + w / 2, baseY + dy + h / 2);
  }
}

function createSceneOps(
  canvasApp: CanvasApp,
  buckets: SceneSyncBuckets,
  state: { orderDirty: boolean; editingNoteId: string | null; lastCulling: CullingStats },
  afterSyncListeners: Set<() => void>
) {
  const syncNow = (): void => {
    const hasWork =
      buckets.dirtyIds.size > 0 ||
      buckets.removedIds.size > 0 ||
      buckets.mountDirtyIds.size > 0 ||
      state.orderDirty;
    if (!hasWork) return;
    const res = flushSceneChanges(canvasApp, buckets, state.editingNoteId, state.orderDirty);
    state.orderDirty = res.orderDirty;
    state.lastCulling = res.culling;
    for (const listener of afterSyncListeners) listener();
  };
  return {
    syncNow,
    setOptimisticMove: (ids: string[], dx: number, dy: number) =>
      applyOptimisticShift(buckets, ids, dx, dy),
    clearOptimisticMove: (ids: string[], forceRefresh = true) => {
      const allIds = new Set<string>(ids);
      for (const d of getDescendants(ids)) allIds.add(d);
      for (const id of allIds) {
        buckets.optimisticIds.delete(id);
        if (forceRefresh && objects.has(id)) buckets.dirtyIds.add(id);
      }
      if (forceRefresh) syncNow();
    },
  };
}

/** Creates the PixiJS scene reconciler synced with the board Y.Doc. */
export function createSceneController(canvasApp: CanvasApp): SceneController {
  const buckets: SceneSyncBuckets = {
    views: new Map<string, ViewEntry>(),
    dirtyIds: new Set<string>(objects.keys()),
    removedIds: new Set<string>(),
    mountDirtyIds: new Set<string>(objects.keys()),
    optimisticIds: new Set<string>(),
    deps: createReverseDeps(),
  };
  const afterSyncListeners = new Set<() => void>();
  const state = {
    orderDirty: true,
    editingNoteId: null as string | null,
    lastCulling: { total: 0, visible: 0 } as CullingStats,
  };
  const ops = createSceneOps(canvasApp, buckets, state, afterSyncListeners);
  const unbindHooks = wireSceneHooks(canvasApp, buckets, {
    markOrderDirty: () => (state.orderDirty = true),
    syncNow: ops.syncNow,
    runCulling: () => (state.lastCulling = cullSceneViews(canvasApp, buckets.views)),
  });

  return {
    syncNow: ops.syncNow,
    setOptimisticMove: ops.setOptimisticMove,
    clearOptimisticMove: ops.clearOptimisticMove,
    hitTest,
    hitTestShapeForSnap,
    hitTestFrameAt,
    getObjectBounds,
    getViewContainer: (id) => buckets.views.get(id)?.container ?? null,
    getCullingStats: () => state.lastCulling,
    setEditingNoteId(id) {
      if (state.editingNoteId) buckets.views.get(state.editingNoteId)?.view.setEditing?.(false);
      state.editingNoteId = id;
      if (id) buckets.views.get(id)?.view.setEditing?.(true);
    },
    onAfterSync: (l) => (afterSyncListeners.add(l), () => afterSyncListeners.delete(l)),
    getObjectCount: () => objects.size,
    destroy: () => (
      unbindHooks(),
      buckets.views.forEach((e) => e.view.destroy()),
      buckets.views.clear()
    ),
  };
}
