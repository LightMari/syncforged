/**
 * Internal view reconciliation, frame nesting, z-order sorting, and Yjs hook wiring for SceneController.
 */
import type { Container } from 'pixi.js';
import type * as Y from 'yjs';
import { getOrderedObjectIds } from '../doc/api.ts';
import {
  objects,
  order,
  readObjectSnapshot,
  type CanvasObjectSnapshot,
  type ShapeType,
} from '../doc/schema.ts';
import type { CanvasApp } from './app.ts';
import { computeSnapshotBounds, resolveEndpointBounds } from './scene-hit.ts';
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

export interface SceneSyncBuckets {
  views: Map<string, ViewEntry>;
  dirtyIds: Set<string>;
  removedIds: Set<string>;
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

function markDependents(
  views: Map<string, ViewEntry>,
  dirtyIds: Set<string>,
  targetId: string
): void {
  for (const [id, entry] of views.entries()) {
    const conn = entry.type === 'arrow' || entry.type === 'line';
    if (
      (conn && (entry.snap.fromId === targetId || entry.snap.toId === targetId)) ||
      entry.snap.parentId === targetId
    ) {
      dirtyIds.add(id);
    }
  }
}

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

export function syncFrameMounting(views: Map<string, ViewEntry>, sceneLayer: Container): boolean {
  let reordered = false;
  for (const entry of views.values()) {
    const frameId = entry.type === 'frame' ? null : resolveFrameAncestorId(views, entry.snap);
    const frameEntry = frameId ? views.get(frameId) : undefined;
    const targetParent =
      frameEntry?.type === 'frame'
        ? (frameEntry.view as FrameShapeView).childrenContainer
        : sceneLayer;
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
  }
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

export function upsertDirtyViews(
  views: Map<string, ViewEntry>,
  dirtyIds: Set<string>,
  sceneLayer: Container,
  editingNoteId: string | null
): boolean {
  let added = false;
  const dirtyList = Array.from(dirtyIds).sort(
    (a, b) =>
      (objects.get(a)?.get('type') === 'frame' ? 0 : 1) -
      (objects.get(b)?.get('type') === 'frame' ? 0 : 1)
  );
  for (const id of dirtyList) {
    const map = objects.get(id);
    if (!map) continue;
    const snap = readObjectSnapshot(map);
    let entry = views.get(id);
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
      views.set(id, entry);
      added = true;
    } else {
      entry.snap = snap;
      entry.bounds = computeSnapshotBounds(snap);
    }
    entry.view.update(snap, resolveEndpointBounds);
  }
  return added;
}

export function removeDestroyedViews(views: Map<string, ViewEntry>, removedIds: Set<string>): void {
  for (const id of removedIds) {
    const existing = views.get(id);
    if (!existing) continue;
    existing.container.parent?.removeChild(existing.container);
    existing.view.destroy();
    views.delete(id);
  }
  removedIds.clear();
}

function applyObjectsKeyChanges(
  changes: Map<string, { action: string }>,
  b: SceneSyncBuckets
): boolean {
  let added = false;
  for (const [id, ch] of changes.entries()) {
    if (ch.action === 'delete') {
      b.dirtyIds.delete(id);
      b.removedIds.add(id);
    } else {
      b.removedIds.delete(id);
      b.dirtyIds.add(id);
      added = true;
    }
    markDependents(b.views, b.dirtyIds, id);
  }
  return added;
}

function processObjectsDeepEvents(
  events: Y.YEvent<Y.AbstractType<unknown>>[],
  b: SceneSyncBuckets
): boolean {
  let added = false;
  for (const ev of events) {
    if (ev.target === objects) {
      if (applyObjectsKeyChanges(ev.changes.keys, b)) added = true;
    } else if (typeof ev.path[0] === 'string' && objects.has(ev.path[0])) {
      b.dirtyIds.add(ev.path[0]);
      markDependents(b.views, b.dirtyIds, ev.path[0]);
    }
  }
  return added;
}

export function wireSceneHooks(
  canvasApp: CanvasApp,
  b: SceneSyncBuckets,
  cbs: { markOrderDirty: () => void; syncNow: () => void; runCulling: () => void }
): () => void {
  const onObjectsDeep = (events: Y.YEvent<Y.AbstractType<unknown>>[]): void => {
    if (processObjectsDeepEvents(events, b)) cbs.markOrderDirty();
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
