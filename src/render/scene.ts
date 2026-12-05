/**
 * Yjs -> PixiJS scene graph reconciler with O(changes) dirty tracking, spatial index culling, and zoom LOD.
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
import { createSpatialIndex } from './spatial-index.ts';

export interface SceneController {
  syncNow(forceAll?: boolean): void;
  setOptimisticMove(ids: string[], dx: number, dy: number): void;
  clearOptimisticMove(ids: string[], forceRefresh?: boolean): void;
  setLodDetailEnabled(enabled: boolean): void;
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

interface CullBuffers {
  activeVisible: Set<string>;
  scratchVisible: Set<string>;
  detailVisible: boolean;
}

function syncEntryLodAndVis(entry: ViewEntry, vis: boolean, detail: boolean): void {
  if (entry.container.visible !== vis) entry.container.visible = vis;
  if (vis) entry.view.setDetailVisible?.(detail);
}

function isEntryInViewport(
  entry: ViewEntry,
  vp: Bounds,
  vpRight: number,
  vpBottom: number
): boolean {
  if (isHiddenInHierarchy(entry.snap)) return false;
  const b = entry.bounds;
  return b.x + b.w >= vp.x && b.x <= vpRight && b.y + b.h >= vp.y && b.y <= vpBottom;
}

function cullSceneViews(
  canvasApp: CanvasApp,
  buckets: SceneSyncBuckets,
  cullBuf: CullBuffers
): CullingStats {
  const vp = getViewportWorldBounds(canvasApp, 48);
  const vpRight = vp.x + vp.w;
  const vpBottom = vp.y + vp.h;
  const showDetail = cullBuf.detailVisible && canvasApp.getCamera().zoom >= 0.4;
  buckets.spatial.queryRect(vp, cullBuf.scratchVisible);

  for (const prevId of cullBuf.activeVisible) {
    if (cullBuf.scratchVisible.has(prevId)) continue;
    const e = buckets.views.get(prevId);
    if (e && e.container.visible) e.container.visible = false;
  }

  let visible = 0;
  for (const id of cullBuf.scratchVisible) {
    const entry = buckets.views.get(id);
    const isVis = entry ? isEntryInViewport(entry, vp, vpRight, vpBottom) : false;
    if (entry) syncEntryLodAndVis(entry, isVis, showDetail);
    if (isVis) visible++;
    else cullBuf.scratchVisible.delete(id);
  }

  const prev = cullBuf.activeVisible;
  cullBuf.activeVisible = cullBuf.scratchVisible;
  cullBuf.scratchVisible = prev;
  cullBuf.scratchVisible.clear();
  return { total: buckets.views.size, visible };
}

function flushSceneChanges(opts: {
  canvasApp: CanvasApp;
  buckets: SceneSyncBuckets;
  cullBuf: CullBuffers;
  editingNoteId: string | null;
  orderDirty: boolean;
  forceAll?: boolean;
}): { orderDirty: boolean; culling: CullingStats } {
  const { canvasApp, buckets, cullBuf, editingNoteId, forceAll } = opts;
  let nextOrderDirty = opts.orderDirty;
  removeDestroyedViews(buckets);
  if (upsertDirtyViews(buckets, canvasApp.sceneLayer, editingNoteId, forceAll))
    nextOrderDirty = true;
  if (syncDirtyFrameMounting(buckets, canvasApp.sceneLayer)) nextOrderDirty = true;
  if (nextOrderDirty) {
    applyZOrder(buckets.views);
    nextOrderDirty = false;
  }
  return { orderDirty: nextOrderDirty, culling: cullSceneViews(canvasApp, buckets, cullBuf) };
}

function stepSingleLerp(id: string, entry: ViewEntry | undefined, buckets: SceneSyncBuckets): void {
  const stopLerp = (): void => {
    if (entry) entry.lerpActive = false;
    buckets.lerpingIds.delete(id);
  };
  if (
    !entry ||
    !entry.lerpActive ||
    entry.lerpTargetX === undefined ||
    entry.lerpTargetY === undefined ||
    buckets.optimisticIds.has(id)
  ) {
    return stopLerp();
  }
  const dx = entry.lerpTargetX - entry.container.position.x;
  const dy = entry.lerpTargetY - entry.container.position.y;
  if (Math.abs(dx) < 0.25 && Math.abs(dy) < 0.25) {
    entry.container.position.set(entry.lerpTargetX, entry.lerpTargetY);
    return stopLerp();
  }
  entry.container.position.set(
    entry.container.position.x + dx * 0.38,
    entry.container.position.y + dy * 0.38
  );
}

function stepRemoteInterpolations(buckets: SceneSyncBuckets): void {
  if (buckets.lerpingIds.size === 0) return;
  for (const id of buckets.lerpingIds) stepSingleLerp(id, buckets.views.get(id), buckets);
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
  cullBuf: CullBuffers,
  state: {
    orderDirty: boolean;
    editingNoteId: string | null;
    lastCulling: CullingStats;
    listeners: Set<() => void>;
  }
) {
  const syncNow = (forceAll = false): void => {
    const hasWork =
      buckets.dirtyIds.size > 0 ||
      buckets.removedIds.size > 0 ||
      buckets.mountDirtyIds.size > 0 ||
      state.orderDirty;
    if (!hasWork) {
      stepRemoteInterpolations(buckets);
      return;
    }
    const res = flushSceneChanges({
      canvasApp,
      buckets,
      cullBuf,
      editingNoteId: state.editingNoteId,
      orderDirty: state.orderDirty,
      forceAll,
    });
    state.orderDirty = res.orderDirty;
    state.lastCulling = res.culling;
    stepRemoteInterpolations(buckets);
    for (const listener of state.listeners) listener();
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

function createInitialBuckets(): SceneSyncBuckets {
  return {
    views: new Map<string, ViewEntry>(),
    dirtyIds: new Set<string>(objects.keys()),
    removedIds: new Set<string>(),
    mountDirtyIds: new Set<string>(objects.keys()),
    optimisticIds: new Set<string>(),
    lerpingIds: new Set<string>(),
    deps: createReverseDeps(),
    spatial: createSpatialIndex(),
  };
}

function observeThemeRefresh(
  buckets: SceneSyncBuckets,
  syncNow: (forceAll?: boolean) => void
): () => void {
  if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') {
    return () => undefined;
  }
  const obs = new MutationObserver(() => {
    for (const id of buckets.views.keys()) buckets.dirtyIds.add(id);
    syncNow(true);
  });
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => obs.disconnect();
}

/** Creates the PixiJS scene reconciler synced with the board Y.Doc. */
export function createSceneController(canvasApp: CanvasApp): SceneController {
  const buckets = createInitialBuckets();
  const cullBuf: CullBuffers = {
    activeVisible: new Set<string>(),
    scratchVisible: new Set<string>(),
    detailVisible: true,
  };
  const hitScratch = new Set<string>();
  const state = {
    orderDirty: true,
    editingNoteId: null as string | null,
    lastCulling: { total: 0, visible: 0 } as CullingStats,
    listeners: new Set<() => void>(),
  };
  const ops = createSceneOps(canvasApp, buckets, cullBuf, state);
  const runCulling = (): void => {
    state.lastCulling = cullSceneViews(canvasApp, buckets, cullBuf);
  };
  const unbindHooks = wireSceneHooks(canvasApp, buckets, {
    markOrderDirty: () => (state.orderDirty = true),
    syncNow: ops.syncNow,
    runCulling,
  });
  const unbindTheme = observeThemeRefresh(buckets, ops.syncNow);

  const qHits = (wx: number, wy: number, pad: number): Set<string> => {
    buckets.spatial.queryRect({ x: wx - pad, y: wy - pad, w: pad * 2, h: pad * 2 }, hitScratch);
    return hitScratch;
  };
  return {
    syncNow: ops.syncNow,
    setOptimisticMove: ops.setOptimisticMove,
    clearOptimisticMove: ops.clearOptimisticMove,
    setLodDetailEnabled: (enabled) => {
      if (cullBuf.detailVisible !== enabled) {
        cullBuf.detailVisible = enabled;
        runCulling();
      }
    },
    hitTest: (wx, wy, tol) => hitTest(wx, wy, tol, qHits(wx, wy, (tol ?? 8) + 24)),
    hitTestShapeForSnap: (wx, wy, ex) => hitTestShapeForSnap(wx, wy, ex, qHits(wx, wy, 24)),
    hitTestFrameAt: (wx, wy, ex) => hitTestFrameAt(wx, wy, ex, qHits(wx, wy, 4)),
    getObjectBounds,
    getViewContainer: (id) => buckets.views.get(id)?.container ?? null,
    getCullingStats: () => state.lastCulling,
    setEditingNoteId(id) {
      if (state.editingNoteId) buckets.views.get(state.editingNoteId)?.view.setEditing?.(false);
      state.editingNoteId = id;
      if (id) buckets.views.get(id)?.view.setEditing?.(true);
    },
    onAfterSync: (l) => (state.listeners.add(l), () => state.listeners.delete(l)),
    getObjectCount: () => objects.size,
    destroy: () => (
      unbindTheme(),
      unbindHooks(),
      buckets.spatial.clear(),
      buckets.views.forEach((e) => e.view.destroy()),
      buckets.views.clear()
    ),
  };
}
