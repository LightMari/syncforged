import type * as Y from 'yjs';
import {
  objects,
  order,
  readObjectSnapshot,
  type CanvasObjectSnapshot,
  type ShapeType,
} from '../doc/schema.ts';
import { getOrderedObjectIds } from '../doc/api.ts';
import type { CanvasApp } from './app.ts';
import { createNoteView } from './shapes/note.ts';
import { createRectView } from './shapes/rect.ts';
import { createEllipseView } from './shapes/ellipse.ts';
import { createArrowView, resolveArrowEndpoints } from './shapes/arrow.ts';
import { createStrokeView } from './shapes/stroke.ts';
import type { Bounds, ShapeView } from './shapes/utils.ts';
import { applyViewportCulling, type CullingStats } from './culling.ts';

interface ViewEntry {
  type: ShapeType;
  view: ShapeView;
  snap: CanvasObjectSnapshot;
  container: ShapeView['container'];
  bounds: Bounds;
}

export interface SceneController {
  syncNow(): void;
  hitTest(worldX: number, worldY: number, tolerance?: number): string | null;
  hitTestShapeForSnap(worldX: number, worldY: number, excludeId?: string): string | null;
  getObjectBounds(id: string): Bounds | null;
  getCullingStats(): CullingStats;
  setEditingNoteId(id: string | null): void;
  onAfterSync(listener: () => void): () => void;
  getObjectCount(): number;
  destroy(): void;
}

function createViewForType(type: ShapeType): ShapeView {
  switch (type) {
    case 'note':
      return createNoteView();
    case 'rect':
      return createRectView();
    case 'ellipse':
      return createEllipseView();
    case 'arrow':
      return createArrowView();
    case 'stroke':
      return createStrokeView();
  }
}

function pointToSegmentDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

export function createSceneController(canvasApp: CanvasApp): SceneController {
  const views = new Map<string, ViewEntry>();
  const dirtyIds = new Set<string>();
  const removedIds = new Set<string>();
  const afterSyncListeners = new Set<() => void>();

  let orderDirty = true;
  let editingNoteId: string | null = null;
  let lastCullingStats: CullingStats = { total: 0, visible: 0 };

  function computeSnapshotBounds(snap: CanvasObjectSnapshot): Bounds {
    if (snap.type === 'arrow') {
      const { x1, y1, x2, y2 } = resolveArrowEndpoints(snap, resolveEndpointBounds);
      return {
        x: Math.min(x1, x2) - 16,
        y: Math.min(y1, y2) - 16,
        w: Math.max(32, Math.abs(x2 - x1) + 32),
        h: Math.max(32, Math.abs(y2 - y1) + 32),
      };
    }
    return { x: snap.x, y: snap.y, w: snap.w, h: snap.h };
  }

  function runCulling(): void {
    lastCullingStats = applyViewportCulling(canvasApp, views.values());
  }

  const unsubCamCull = canvasApp.onCameraChange(runCulling);

  function resolveEndpointBounds(id: string): Bounds | undefined {
    const map = objects.get(id);
    if (!map) return undefined;
    const snap = readObjectSnapshot(map);
    if (snap.type === 'arrow') return undefined;
    return { x: snap.x, y: snap.y, w: snap.w, h: snap.h };
  }

  function markDependentArrowsDirty(targetId: string): void {
    for (const [id, entry] of views.entries()) {
      if (entry.type === 'arrow' && (entry.snap.fromId === targetId || entry.snap.toId === targetId)) {
        dirtyIds.add(id);
      }
    }
  }

  // Seed initial objects if doc already has state (e.g., before persistence is wired)
  for (const id of objects.keys()) {
    dirtyIds.add(id);
  }

  function handleObjectsDeep(events: Y.YEvent<Y.AbstractType<unknown>>[]): void {
    for (const event of events) {
      if (event.target === objects) {
        const keyMap = event.changes.keys;
        for (const [id, change] of keyMap.entries()) {
          if (change.action === 'delete') {
            dirtyIds.delete(id);
            removedIds.add(id);
          } else {
            removedIds.delete(id);
            dirtyIds.add(id);
            orderDirty = true;
          }
          markDependentArrowsDirty(id);
        }
      } else if (event.path.length > 0 && typeof event.path[0] === 'string') {
        const id = event.path[0];
        if (objects.has(id)) {
          dirtyIds.add(id);
          markDependentArrowsDirty(id);
        }
      }
    }
  }

  function handleOrderChange(): void {
    orderDirty = true;
  }

  objects.observeDeep(handleObjectsDeep);
  order.observe(handleOrderChange);

  function syncNow(): void {
    if (dirtyIds.size === 0 && removedIds.size === 0 && !orderDirty) {
      return;
    }

    for (const id of removedIds) {
      const existing = views.get(id);
      if (existing) {
        canvasApp.sceneLayer.removeChild(existing.view.container);
        existing.view.destroy();
        views.delete(id);
      }
    }
    removedIds.clear();

    for (const id of dirtyIds) {
      const map = objects.get(id);
      if (!map) continue;
      const snap = readObjectSnapshot(map);
      let entry = views.get(id);

      if (!entry || entry.type !== snap.type) {
        if (entry) {
          canvasApp.sceneLayer.removeChild(entry.view.container);
          entry.view.destroy();
        }
        const view = createViewForType(snap.type);
        if (snap.type === 'note' && view.setEditing) {
          view.setEditing(id === editingNoteId);
        }
        canvasApp.sceneLayer.addChild(view.container);
        entry = {
          type: snap.type,
          view,
          snap,
          container: view.container,
          bounds: computeSnapshotBounds(snap),
        };
        views.set(id, entry);
        orderDirty = true;
      } else {
        entry.snap = snap;
        entry.bounds = computeSnapshotBounds(snap);
      }

      entry.view.update(snap, resolveEndpointBounds);
    }
    dirtyIds.clear();

    if (orderDirty) {
      const orderedIds = getOrderedObjectIds();
      let childIdx = 0;
      for (const id of orderedIds) {
        const entry = views.get(id);
        if (!entry) continue;
        const currentIdx = canvasApp.sceneLayer.children.indexOf(entry.view.container);
        if (currentIdx !== -1 && currentIdx !== childIdx) {
          canvasApp.sceneLayer.setChildIndex(entry.view.container, childIdx);
        }
        childIdx++;
      }
      orderDirty = false;
    }

    runCulling();

    for (const listener of afterSyncListeners) {
      listener();
    }
  }

  const tickCallback = (): void => {
    syncNow();
  };
  canvasApp.app.ticker.add(tickCallback);

  function getObjectBounds(id: string): Bounds | null {
    const map = objects.get(id);
    if (!map) return null;
    const snap = readObjectSnapshot(map);
    if (snap.type === 'arrow') {
      const { x1, y1, x2, y2 } = resolveArrowEndpoints(snap, resolveEndpointBounds);
      const minX = Math.min(x1, x2);
      const minY = Math.min(y1, y2);
      return {
        x: minX,
        y: minY,
        w: Math.max(12, Math.abs(x2 - x1)),
        h: Math.max(12, Math.abs(y2 - y1)),
      };
    }
    return { x: snap.x, y: snap.y, w: snap.w, h: snap.h };
  }

  function hitTest(worldX: number, worldY: number, tolerance = 8): string | null {
    const orderedIds = getOrderedObjectIds();
    for (let i = orderedIds.length - 1; i >= 0; i--) {
      const id = orderedIds[i];
      const map = objects.get(id);
      if (!map) continue;
      const snap = readObjectSnapshot(map);

      if (snap.type === 'arrow') {
        const { x1, y1, x2, y2 } = resolveArrowEndpoints(snap, resolveEndpointBounds);
        if (pointToSegmentDistance(worldX, worldY, x1, y1, x2, y2) <= tolerance + 4) {
          return id;
        }
        continue;
      }

      if (snap.type === 'ellipse') {
        const rx = snap.w / 2 + tolerance;
        const ry = snap.h / 2 + tolerance;
        const cx = snap.x + snap.w / 2;
        const cy = snap.y + snap.h / 2;
        const norm = ((worldX - cx) / rx) ** 2 + ((worldY - cy) / ry) ** 2;
        if (norm <= 1) return id;
        continue;
      }

      if (snap.type === 'stroke') {
        const pts = snap.points ?? [];
        if (
          worldX < snap.x - tolerance ||
          worldX > snap.x + snap.w + tolerance ||
          worldY < snap.y - tolerance ||
          worldY > snap.y + snap.h + tolerance
        ) {
          continue;
        }
        if (pts.length >= 4) {
          let maxDx = 0;
          let maxDy = 0;
          for (let j = 0; j < pts.length; j += 2) {
            if (pts[j] > maxDx) maxDx = pts[j];
            if (pts[j + 1] > maxDy) maxDy = pts[j + 1];
          }
          const scaleX = maxDx > 1 ? snap.w / maxDx : 1;
          const scaleY = maxDy > 1 ? snap.h / maxDy : 1;
          for (let j = 0; j < pts.length - 2; j += 2) {
            const x1 = snap.x + pts[j] * scaleX;
            const y1 = snap.y + pts[j + 1] * scaleY;
            const x2 = snap.x + pts[j + 2] * scaleX;
            const y2 = snap.y + pts[j + 3] * scaleY;
            if (pointToSegmentDistance(worldX, worldY, x1, y1, x2, y2) <= tolerance + 3) {
              return id;
            }
          }
        } else {
          return id;
        }
        continue;
      }

      // note & rect
      if (
        worldX >= snap.x - tolerance &&
        worldX <= snap.x + snap.w + tolerance &&
        worldY >= snap.y - tolerance &&
        worldY <= snap.y + snap.h + tolerance
      ) {
        return id;
      }
    }
    return null;
  }

  function hitTestShapeForSnap(worldX: number, worldY: number, excludeId?: string): string | null {
    const orderedIds = getOrderedObjectIds();
    for (let i = orderedIds.length - 1; i >= 0; i--) {
      const id = orderedIds[i];
      if (id === excludeId) continue;
      const map = objects.get(id);
      if (!map) continue;
      const snap = readObjectSnapshot(map);
      if (snap.type === 'arrow' || snap.type === 'stroke') continue;
      if (
        worldX >= snap.x - 10 &&
        worldX <= snap.x + snap.w + 10 &&
        worldY >= snap.y - 10 &&
        worldY <= snap.y + snap.h + 10
      ) {
        return id;
      }
    }
    return null;
  }

  function setEditingNoteId(id: string | null): void {
    if (editingNoteId && editingNoteId !== id) {
      const prevEntry = views.get(editingNoteId);
      if (prevEntry?.view.setEditing) {
        prevEntry.view.setEditing(false);
      }
    }
    editingNoteId = id;
    if (id) {
      const nextEntry = views.get(id);
      if (nextEntry?.view.setEditing) {
        nextEntry.view.setEditing(true);
      }
    }
  }

  return {
    syncNow,
    hitTest,
    hitTestShapeForSnap,
    getObjectBounds,
    getCullingStats: () => lastCullingStats,
    setEditingNoteId,
    onAfterSync(listener) {
      afterSyncListeners.add(listener);
      return () => afterSyncListeners.delete(listener);
    },
    getObjectCount: () => views.size,
    destroy() {
      unsubCamCull();
      canvasApp.app.ticker.remove(tickCallback);
      objects.unobserveDeep(handleObjectsDeep);
      order.unobserve(handleOrderChange);
      for (const entry of views.values()) {
        canvasApp.sceneLayer.removeChild(entry.view.container);
        entry.view.destroy();
      }
      views.clear();
    },
  };
}
