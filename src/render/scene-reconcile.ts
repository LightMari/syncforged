/**
 * Internal view reconciliation, O(changes) dependency tracking, frame nesting, and Yjs hook wiring.
 */
import type { Container } from 'pixi.js';
import type * as Y from 'yjs';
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
  applyZOrderToViews,
  createReverseDeps,
  queueDependentsFromIndex,
  resolveFrameAncestorId,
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
  lerpTargetX?: number;
  lerpTargetY?: number;
  lerpActive?: boolean;
}

export { createReverseDeps };

export interface SceneSyncBuckets {
  views: Map<string, ViewEntry>;
  dirtyIds: Set<string>;
  removedIds: Set<string>;
  mountDirtyIds: Set<string>;
  optimisticIds: Set<string>;
  lerpingIds: Set<string>;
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

function offsetEntryToFrame(entry: ViewEntry, frameEntry: ViewEntry): void {
  entry.container.position.set(
    entry.container.position.x - frameEntry.snap.x,
    entry.container.position.y - frameEntry.snap.y
  );
  if (entry.lerpActive && entry.lerpTargetX !== undefined) entry.lerpTargetX -= frameEntry.snap.x;
  if (entry.lerpActive && entry.lerpTargetY !== undefined) entry.lerpTargetY -= frameEntry.snap.y;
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
  if (frameId && frameEntry) offsetEntryToFrame(entry, frameEntry);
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

export const applyZOrder = applyZOrderToViews;

function applyLerpOrSnap(opts: {
  b: SceneSyncBuckets;
  entry: ViewEntry;
  id: string;
  canLerp: boolean;
  prevX: number;
  prevY: number;
}): void {
  const { b, entry, id, canLerp, prevX, prevY } = opts;
  if (!canLerp) {
    entry.lerpActive = false;
    b.lerpingIds.delete(id);
    return;
  }
  entry.lerpTargetX = entry.container.position.x;
  entry.lerpTargetY = entry.container.position.y;
  entry.container.position.set(prevX, prevY);
  entry.lerpActive = true;
  b.lerpingIds.add(id);
}

function createOrReuseEntry(
  b: SceneSyncBuckets,
  snap: CanvasObjectSnapshot,
  sceneLayer: Container,
  editingNoteId: string | null
): { entry: ViewEntry; added: boolean; canLerp: boolean; prevX: number; prevY: number } {
  const existing = b.views.get(snap.id);
  if (!existing || existing.type !== snap.type) {
    if (existing) {
      existing.container.parent?.removeChild(existing.container);
      existing.view.destroy();
    }
    const view = VIEW_FACTORIES[snap.type]();
    if ((snap.type === 'note' || snap.type === 'text') && view.setEditing)
      view.setEditing(snap.id === editingNoteId);
    sceneLayer.addChild(view.container);
    const entry: ViewEntry = {
      type: snap.type,
      view,
      snap,
      container: view.container,
      bounds: computeSnapshotBounds(snap),
      mountedParentId: null,
    };
    b.views.set(snap.id, entry);
    return { entry, added: true, canLerp: false, prevX: 0, prevY: 0 };
  }
  const prevX = existing.container.position.x;
  const prevY = existing.container.position.y;
  const dist = Math.hypot(snap.x - existing.snap.x, snap.y - existing.snap.y);
  const canLerp = dist > 0.5 && dist < 420;
  existing.snap = snap;
  existing.bounds = computeSnapshotBounds(snap);
  return { entry: existing, added: false, canLerp, prevX, prevY };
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
  const { entry, added, canLerp, prevX, prevY } = createOrReuseEntry(
    b,
    snap,
    sceneLayer,
    editingNoteId
  );
  updateReverseDeps(b.deps, snap, id);
  b.spatial.upsert(id, entry.bounds);
  entry.view.update(snap, resolveEndpointBounds);
  applyLerpOrSnap({ b, entry, id, canLerp, prevX, prevY });
  b.mountDirtyIds.add(id);
  return added;
}

const MAX_CHUNK_SIZE = 120;

export function upsertDirtyViews(
  b: SceneSyncBuckets,
  sceneLayer: Container,
  editingNoteId: string | null,
  forceAll = false
): boolean {
  if (b.dirtyIds.size === 0) return false;
  let added = false;
  const all = Array.from(b.dirtyIds);
  const count = forceAll || all.length <= 150 ? all.length : MAX_CHUNK_SIZE;
  const dirtyList =
    count <= 1
      ? all.slice(0, count)
      : all
          .slice(0, count)
          .sort(
            (a, c) =>
              (objects.get(a)?.get('type') === 'frame' ? 0 : 1) -
              (objects.get(c)?.get('type') === 'frame' ? 0 : 1)
          );
  for (const id of dirtyList) {
    b.dirtyIds.delete(id);
    if (upsertSingleView(b, id, sceneLayer, editingNoteId)) added = true;
  }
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
    b.lerpingIds.delete(id);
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
