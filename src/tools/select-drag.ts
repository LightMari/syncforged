/**
 * Drag lifecycle handlers (move, resize, rotate, connector handles, marquee) for select tool.
 */
import {
  getDescendants,
  getObjectSnapshot,
  moveObjects,
  resizeObject,
  updateObject,
} from '../doc/api.ts';
import type { CanvasObjectSnapshot } from '../doc/schema.ts';
import { resolveArrowEndpoints } from '../render/shapes/arrow.ts';
import type { Bounds } from '../render/shapes/utils.ts';
import { applyMultiResize } from './select-finish.ts';
import {
  computeMultiBounds,
  computeResizedBox,
  resolveBoundsForSnap,
  SELECT_THROTTLE_MS,
  selectInMarquee,
  type DragState,
  type HandleKind,
} from './select-math.ts';
import { collectViewportSnapTargets, computeMoveSnap, type SnapGuide } from './snapping.ts';
import type { ToolContext } from './types.ts';

function startSingleHandleDrag(
  id: string,
  handle: HandleKind,
  world: { x: number; y: number }
): DragState | null {
  const snap = getObjectSnapshot(id);
  if (!snap || snap.locked) return null;
  if (handle === 'arrow-start' || handle === 'arrow-end') {
    const ep = resolveArrowEndpoints(snap, resolveBoundsForSnap);
    return {
      kind: 'arrow-handle',
      id,
      endpoint: handle,
      lastSentAt: 0,
      pendingX: handle === 'arrow-start' ? ep.x1 : ep.x2,
      pendingY: handle === 'arrow-start' ? ep.y1 : ep.y2,
    };
  }
  if (handle === 'rotate') {
    const cx = snap.x + snap.w / 2;
    const cy = snap.y + snap.h / 2;
    return {
      kind: 'rotate',
      id,
      cx,
      cy,
      startAngleRad: Math.atan2(world.y - cy, world.x - cx),
      origRotationDeg: snap.rotation,
      lastSentAt: 0,
      pendingDeg: snap.rotation,
    };
  }
  return {
    kind: 'resize-single',
    id,
    handle,
    startWorldX: world.x,
    startWorldY: world.y,
    origBox: { x: snap.x, y: snap.y, w: snap.w, h: snap.h },
    lastSentAt: 0,
    pendingBounds: { x: snap.x, y: snap.y, w: snap.w, h: snap.h },
  };
}

export function startHandleDrag(
  ctx: ToolContext,
  handle: HandleKind,
  world: { x: number; y: number }
): DragState | null {
  const selectedIds = ctx.getSelectedIds();
  if (selectedIds.length === 1 && selectedIds[0]) {
    return startSingleHandleDrag(selectedIds[0], handle, world);
  }
  if (handle === 'rotate' || handle === 'arrow-start' || handle === 'arrow-end') return null;
  const box = computeMultiBounds(selectedIds, ctx);
  if (!box) return null;
  const items = selectedIds
    .map((id) => getObjectSnapshot(id))
    .filter((s): s is CanvasObjectSnapshot => Boolean(s && !s.locked))
    .map((s) => ({ id: s.id, x: s.x, y: s.y, w: s.w, h: s.h }));
  if (items.length === 0) return null;
  return {
    kind: 'resize-multi',
    items,
    handle,
    startWorldX: world.x,
    startWorldY: world.y,
    origBox: box,
    lastSentAt: 0,
  };
}

export function startMoveDrag(
  ctx: ToolContext,
  activeIds: string[],
  worldX: number,
  worldY: number
): DragState {
  const origBox = computeMultiBounds(activeIds, ctx) ?? { x: worldX, y: worldY, w: 0, h: 0 };
  const exclude = new Set<string>(activeIds);
  for (const d of getDescendants(activeIds)) exclude.add(d);
  return {
    kind: 'move',
    ids: activeIds,
    startWorldX: worldX,
    startWorldY: worldY,
    appliedDx: 0,
    appliedDy: 0,
    origBox,
    snapTargets: collectViewportSnapTargets(ctx.canvasApp, exclude),
    lastSentAt: 0,
  };
}

function stepMoveDrag(
  ctx: ToolContext,
  drag: Extract<DragState, { kind: 'move' }>,
  e: PointerEvent,
  world: { x: number; y: number }
): { guides: SnapGuide[]; redraw: boolean } {
  const rawDx = world.x - drag.startWorldX;
  const rawDy = world.y - drag.startWorldY;
  const candidateBox: Bounds = {
    x: drag.origBox.x + rawDx,
    y: drag.origBox.y + rawDy,
    w: drag.origBox.w,
    h: drag.origBox.h,
  };
  const threshold = 6 / ctx.canvasApp.getCamera().zoom;
  const snapped =
    e.ctrlKey || e.metaKey
      ? { dx: 0, dy: 0, guides: [] }
      : computeMoveSnap(candidateBox, drag.snapTargets, threshold);
  const targetDx = rawDx + snapped.dx;
  const targetDy = rawDy + snapped.dy;
  ctx.scene.setOptimisticMove(drag.ids, targetDx, targetDy);

  const now = performance.now();
  if (now - drag.lastSentAt < SELECT_THROTTLE_MS) return { guides: snapped.guides, redraw: true };

  drag.lastSentAt = now;
  const stepDx = targetDx - drag.appliedDx;
  const stepDy = targetDy - drag.appliedDy;
  if (Math.abs(stepDx) > 0.05 || Math.abs(stepDy) > 0.05) {
    drag.appliedDx = targetDx;
    drag.appliedDy = targetDy;
    moveObjects(drag.ids, stepDx, stepDy);
  }
  return { guides: snapped.guides, redraw: true };
}

export function stepActiveDrag(
  ctx: ToolContext,
  drag: DragState,
  e: PointerEvent,
  world: { x: number; y: number }
): { guides: SnapGuide[]; redraw: boolean } {
  const now = performance.now();
  if (drag.kind === 'marquee') {
    const rect = ctx.canvasApp.app.canvas.getBoundingClientRect();
    drag.curScreenX = e.clientX - rect.left;
    drag.curScreenY = e.clientY - rect.top;
    const hits = selectInMarquee(ctx, {
      sx1: drag.startScreenX,
      sy1: drag.startScreenY,
      sx2: drag.curScreenX,
      sy2: drag.curScreenY,
    });
    ctx.setSelectedIds(drag.additive ? Array.from(new Set([...drag.baseIds, ...hits])) : hits);
    return { guides: [], redraw: true };
  }
  if (drag.kind === 'move') return stepMoveDrag(ctx, drag, e, world);
  if (drag.kind === 'resize-single') {
    drag.pendingBounds = computeResizedBox({
      orig: drag.origBox,
      handle: drag.handle,
      dx: world.x - drag.startWorldX,
      dy: world.y - drag.startWorldY,
      keepAspect: e.shiftKey,
      fromCenter: e.altKey,
    });
    if (now - drag.lastSentAt >= SELECT_THROTTLE_MS) {
      drag.lastSentAt = now;
      resizeObject(drag.id, drag.pendingBounds);
    }
    return { guides: [], redraw: false };
  }
  if (drag.kind === 'resize-multi') {
    if (now - drag.lastSentAt >= SELECT_THROTTLE_MS) {
      drag.lastSentAt = now;
      applyMultiResize(drag, e, world.x, world.y);
    }
    return { guides: [], redraw: false };
  }
  stepRotateOrArrowDrag(drag, e, world, now);
  return { guides: [], redraw: false };
}

function stepRotateOrArrowDrag(
  drag: Extract<DragState, { kind: 'rotate' | 'arrow-handle' }>,
  e: PointerEvent,
  world: { x: number; y: number },
  now: number
): void {
  if (drag.kind === 'rotate') {
    const raw =
      drag.origRotationDeg +
      ((Math.atan2(world.y - drag.cy, world.x - drag.cx) - drag.startAngleRad) * 180) / Math.PI;
    const deg = e.shiftKey ? Math.round(raw / 15) * 15 : Math.round(raw * 10) / 10;
    drag.pendingDeg = ((deg % 360) + 360) % 360;
    if (now - drag.lastSentAt >= SELECT_THROTTLE_MS) {
      drag.lastSentAt = now;
      updateObject(drag.id, { rotation: drag.pendingDeg });
    }
    return;
  }
  drag.pendingX = world.x;
  drag.pendingY = world.y;
  if (now - drag.lastSentAt >= SELECT_THROTTLE_MS) {
    drag.lastSentAt = now;
    if (drag.endpoint === 'arrow-start')
      updateObject(drag.id, { x: world.x, y: world.y, fromId: undefined });
    else updateObject(drag.id, { x2: world.x, y2: world.y, toId: undefined });
  }
}
