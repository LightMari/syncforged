/**
 * Yjs -> PixiJS scene graph reconciler with dirty tracking, frame nesting, and viewport culling.
 */
import type { Container } from 'pixi.js';
import { objects } from '../doc/schema.ts';
import type { CanvasApp } from './app.ts';
import { applyViewportCulling, type CullingStats } from './culling.ts';
import {
  getObjectBounds,
  hitTest,
  hitTestFrameAt,
  hitTestShapeForSnap,
  isHiddenInHierarchy,
} from './scene-hit.ts';
import {
  applyZOrder,
  removeDestroyedViews,
  syncFrameMounting,
  upsertDirtyViews,
  wireSceneHooks,
  type ViewEntry,
} from './scene-reconcile.ts';
import type { Bounds } from './shapes/utils.ts';

export interface SceneController {
  syncNow(): void;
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
  const visibleItems: Array<{ container: Container; bounds: Bounds }> = [];
  for (const entry of views.values()) {
    if (isHiddenInHierarchy(entry.snap)) entry.container.visible = false;
    else visibleItems.push(entry);
  }
  return applyViewportCulling(canvasApp, visibleItems);
}

function flushSceneChanges(opts: {
  canvasApp: CanvasApp;
  views: Map<string, ViewEntry>;
  dirtyIds: Set<string>;
  removedIds: Set<string>;
  editingNoteId: string | null;
  orderDirty: boolean;
}): { orderDirty: boolean; culling: CullingStats } {
  let { orderDirty } = opts;
  removeDestroyedViews(opts.views, opts.removedIds);
  if (upsertDirtyViews(opts.views, opts.dirtyIds, opts.canvasApp.sceneLayer, opts.editingNoteId))
    orderDirty = true;
  opts.dirtyIds.clear();
  if (syncFrameMounting(opts.views, opts.canvasApp.sceneLayer)) orderDirty = true;
  if (orderDirty) {
    applyZOrder(opts.views);
    orderDirty = false;
  }
  return { orderDirty, culling: cullSceneViews(opts.canvasApp, opts.views) };
}

function buildSceneApi(opts: {
  views: Map<string, ViewEntry>;
  syncNow: () => void;
  getCullingStats: () => CullingStats;
  getEditingNoteId: () => string | null;
  setEditingId: (id: string | null) => void;
  afterSyncListeners: Set<() => void>;
  unbindHooks: () => void;
}): SceneController {
  const {
    views,
    syncNow,
    getCullingStats,
    getEditingNoteId,
    setEditingId,
    afterSyncListeners,
    unbindHooks,
  } = opts;
  return {
    syncNow,
    hitTest,
    hitTestShapeForSnap,
    hitTestFrameAt,
    getObjectBounds,
    getViewContainer: (id) => views.get(id)?.container ?? null,
    getCullingStats,
    setEditingNoteId(id) {
      const prev = getEditingNoteId();
      if (prev) views.get(prev)?.view.setEditing?.(false);
      setEditingId(id);
      if (id) views.get(id)?.view.setEditing?.(true);
    },
    onAfterSync: (l) => (afterSyncListeners.add(l), () => afterSyncListeners.delete(l)),
    getObjectCount: () => objects.size,
    destroy: () => (unbindHooks(), views.forEach((e) => e.view.destroy()), views.clear()),
  };
}

/** Creates the PixiJS scene reconciler synced with the board Y.Doc. */
export function createSceneController(canvasApp: CanvasApp): SceneController {
  const views = new Map<string, ViewEntry>();
  const dirtyIds = new Set<string>(objects.keys());
  const removedIds = new Set<string>();
  const afterSyncListeners = new Set<() => void>();
  let orderDirty = true;
  let editingNoteId: string | null = null;
  let lastCullingStats: CullingStats = { total: 0, visible: 0 };

  const syncNow = (): void => {
    if (dirtyIds.size === 0 && removedIds.size === 0 && !orderDirty) return;
    const res = flushSceneChanges({
      canvasApp,
      views,
      dirtyIds,
      removedIds,
      editingNoteId,
      orderDirty,
    });
    orderDirty = res.orderDirty;
    lastCullingStats = res.culling;
    for (const listener of afterSyncListeners) listener();
  };

  const unbindHooks = wireSceneHooks(
    canvasApp,
    { views, dirtyIds, removedIds },
    {
      markOrderDirty: () => (orderDirty = true),
      syncNow,
      runCulling: () => (lastCullingStats = cullSceneViews(canvasApp, views)),
    }
  );
  return buildSceneApi({
    views,
    syncNow,
    getCullingStats: () => lastCullingStats,
    getEditingNoteId: () => editingNoteId,
    setEditingId: (id) => (editingNoteId = id),
    afterSyncListeners,
    unbindHooks,
  });
}
