/**
 * Internal view reconciliation, O(changes) dependency tracking, frame nesting, and Yjs hook wiring.
 */
import type { Container } from 'pixi.js';
import type * as Y from 'yjs';
import { getOrderedObjectIds } from '../doc/api.ts';
import {
  localOrigin,
  objects,
  order,
  readObjectSnapshot,
  type CanvasObjectSnapshot,
  type ShapeType,
} from '../doc/schema.ts';
import type { CanvasApp } from './app.ts';
import {
  createReverseDeps,
  queueDependentsFromIndex,
  updateReverseDeps,
  type ReverseDeps,
} from './scene-deps.ts';
import { computeSnapshotBounds, resolveEndpointBounds } from './scene-hit.ts';
import type { SpatialIndex } from './spatial-index.ts';
import { createArrowView } from './shapes/arrow.ts';
import { createEllipseView } from './shapes/ellipse.ts';
import { createFrameView, type FrameShapeView } from './shapes/frame.ts';
import { createGroupView } from './shapes/group.ts';
import { createImageView } from './shapes/image.ts';
import { createLineView } from './shapes/line.ts';
import { createNoteView } from './shapes/note.ts';
import { createRectView } from './shapes/rect.ts';
import { createStrokeView } from './shapes/stroke.ts';
import { createTextView } from './shapes/text.ts';
import type { Bounds, ShapeView } from './shapes/utils.ts';

export interface ViewEntry {
  type: ShapeType;
  view: ShapeView;
  snap: CanvasObjectSnapshot;
  container: Container;
  bounds: Bounds;
  mountedParentId: string | null;
}

export { createReverseDeps };

export interface SceneSyncBuckets {
  views: Map<string, ViewEntry>;
  dirtyIds: Set<string>;
  removedIds: Set<string>;
  mountDirtyIds: Set<string>;
  optimisticIds: Set<string>;
  deps: ReverseDeps;
  spatial: SpatialIndex;
}

const VIEW_FACTORIES: Record<ShapeType, () => ShapeView> = {
  note: createNoteView,
  rect: createRectView,
  ellipse: createEllipseView,
  arrow: () => createArrowView(true),
  line: createLineView,
  stroke: createStrokeView,
  frame: createFrameView,
  text: createTextView,
  group: createGroupView,
  image: createImageView,
};

function resolveFrameAncestorId(
  views: Map<string, ViewEntry>,
  snap: CanvasObjectSnapshot
): string | null {
  let cursor = snap.parentId;
  const seen = new Set<string>([snap.id]);
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const entry = views.get(cursor);
    if (!entry) return null;
    if (entry.type === 'frame') return cursor;
    cursor = entry.snap.parentId;
  }
  return null;
}

function mountSingleEntry(
  views: Map<string, ViewEntry>,
  entry: ViewEntry,
  sceneLayer: Container
): boolean {
  const frameId = entry.type === 'frame' ? null : resolveFrameAncestorId(views, entry.snap);
  const frameEntry = frameId ? views.get(frameId) : undefined;
  const targetParent =
    frameEntry?.type === 'frame'
      ? (frameEntry.view as FrameShapeView).childrenContainer
      : sceneLayer;
  let reordered = false;
  if (entry.container.parent !== targetParent) {
    entry.container.parent?.removeChild(entry.container);
    targetParent.addChild(entry.container);
    entry.mountedParentId = frameId;
    reordered = true;
  }
  if (frameId && frameEntry) {
    entry.container.position.set(
      entry.container.position.x - frameEntry.snap.x,
      entry.container.position.y - frameEntry.snap.y
    );
  }
  return reordered;
}

export function syncDirtyFrameMounting(b: SceneSyncBuckets, sceneLayer: Container): boolean {
  if (b.mountDirtyIds.size === 0) return false;
  let reordered = false;
  for (const id of b.mountDirtyIds) {
    const entry = b.views.get(id);
    if (entry && mountSingleEntry(b.views, entry, sceneLayer)) reordered = true;
  }
  b.mountDirtyIds.clear();
  return reordered;
}

export function applyZOrder(views: Map<string, ViewEntry>): void {
  const parentIndices = new Map<Container, number>();
  for (const id of getOrderedObjectIds()) {
    const entry = views.get(id);
    const parent = entry?.container.parent;
    if (!entry || !parent) continue;
    const nextIdx = parentIndices.get(parent) ?? 0;
    const curIdx = parent.children.indexOf(entry.container);
    if (curIdx !== -1 && curIdx !== nextIdx) parent.setChildIndex(entry.container, nextIdx);
    parentIndices.set(parent, nextIdx + 1);
  }
}

function upsertSingleView(
  b: SceneSyncBuckets,
  id: string,
  sceneLayer: Container,
  editingNoteId: string | null
): boolean {
  const map = objects.get(id);
  if (!map) return false;
  const snap = readObjectSnapshot(map);
  let entry = b.views.get(id);
  let added = false;

  if (!entry || entry.type !== snap.type) {
    if (entry) {
      entry.container.parent?.removeChild(entry.container);
      entry.view.destroy();
    }
    const view = VIEW_FACTORIES[snap.type]();
    if ((snap.type === 'note' || snap.type === 'text') && view.setEditing)
      view.setEditing(id === editingNoteId);
    sceneLayer.addChild(view.container);
    entry = {
      type: snap.type,
      view,
      snap,
      container: view.container,
      bounds: computeSnapshotBounds(snap),
      mountedParentId: null,
    };
    b.views.set(id, entry);
    added = true;
  } else {
    entry.snap = snap;
    entry.bounds = computeSnapshotBounds(snap);
  }

  updateReverseDeps(b.deps, snap, id);
  b.spatial.upsert(id, entry.bounds);
  entry.view.update(snap, resolveEndpointBounds);
  b.mountDirtyIds.add(id);
  return added;
}

export function upsertDirtyViews(
  b: SceneSyncBuckets,
  sceneLayer: Container,
  editingNoteId: string | null
): boolean {
  if (b.dirtyIds.size === 0) return false;
  let added = false;
  const dirtyList =
    b.dirtyIds.size <= 1
      ? Array.from(b.dirtyIds)
      : Array.from(b.dirtyIds).sort(
          (a, c) =>
            (objects.get(a)?.get('type') === 'frame' ? 0 : 1) -
            (objects.get(c)?.get('type') === 'frame' ? 0 : 1)
        );
  for (const id of dirtyList) {
    if (upsertSingleView(b, id, sceneLayer, editingNoteId)) added = true;
  }
  b.dirtyIds.clear();
  return added;
}

export function removeDestroyedViews(b: SceneSyncBuckets): void {
  if (b.removedIds.size === 0) return;
  for (const id of b.removedIds) {
    const existing = b.views.get(id);
    if (existing) {
      existing.container.parent?.removeChild(existing.container);
      existing.view.destroy();
      b.views.delete(id);
    }
    updateReverseDeps(b.deps, null, id);
    b.spatial.remove(id);
    b.mountDirtyIds.delete(id);
  }
  b.removedIds.clear();
}

function applyObjectsKeyChanges(
  changes: Map<string, { action: string }>,
  b: SceneSyncBuckets,
  skipOptimistic: boolean
): boolean {
  let added = false;
  for (const [id, ch] of changes.entries()) {
    if (skipOptimistic && b.optimisticIds.has(id)) continue;
    if (ch.action === 'delete') {
      b.dirtyIds.delete(id);
      b.removedIds.add(id);
    } else {
      b.removedIds.delete(id);
      b.dirtyIds.add(id);
      b.mountDirtyIds.add(id);
      added = true;
    }
    queueDependentsFromIndex(b.deps, b.dirtyIds, b.mountDirtyIds, id);
  }
  return added;
}

function processObjectsDeepEvents(
  events: Y.YEvent<Y.AbstractType<unknown>>[],
  b: SceneSyncBuckets,
  isLocalOrigin: boolean
): boolean {
  let added = false;
  for (const ev of events) {
    if (ev.target === objects) {
      if (applyObjectsKeyChanges(ev.changes.keys, b, isLocalOrigin)) added = true;
      continue;
    }
    const id = ev.path[0];
    if (typeof id !== 'string' || !objects.has(id)) continue;
    if (isLocalOrigin && b.optimisticIds.has(id)) continue;
    b.dirtyIds.add(id);
    b.mountDirtyIds.add(id);
    queueDependentsFromIndex(b.deps, b.dirtyIds, b.mountDirtyIds, id);
  }
  return added;
}

export function wireSceneHooks(
  canvasApp: CanvasApp,
  b: SceneSyncBuckets,
  cbs: { markOrderDirty: () => void; syncNow: () => void; runCulling: () => void }
): () => void {
  const onObjectsDeep = (events: Y.YEvent<Y.AbstractType<unknown>>[], tx: Y.Transaction): void => {
    if (processObjectsDeepEvents(events, b, tx.origin === localOrigin)) cbs.markOrderDirty();
  };
  const onOrderChange = (): void => cbs.markOrderDirty();
  const tickCallback = (): void => cbs.syncNow();
  const unsubCamCull = canvasApp.onCameraChange(cbs.runCulling);
  objects.observeDeep(onObjectsDeep);
  order.observe(onOrderChange);
  canvasApp.app.ticker.add(tickCallback);
  return () => {
    unsubCamCull();
    canvasApp.app.ticker.remove(tickCallback);
    objects.unobserveDeep(onObjectsDeep);
    order.unobserve(onOrderChange);
  };
}
