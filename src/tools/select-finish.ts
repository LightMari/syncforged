import { MIN_OBJECT_SIZE } from '../constants.ts';
import { moveObjects, resizeObject, updateObject } from '../doc/api.ts';
import { doc, localOrigin, objects } from '../doc/schema.ts';
import type { Bounds } from '../render/shapes/utils.ts';
import {
  autoReparentMovedObjects,
  computeResizedBox,
  selectInMarquee,
  type DragState,
} from './select-math.ts';
import { computeMoveSnap } from './snapping.ts';
import type { ToolContext } from './types.ts';

export function applyMultiResize(
  drag: Extract<DragState, { kind: 'resize-multi' }>,
  e: PointerEvent,
  worldX: number,
  worldY: number
): void {
  const nextBox = computeResizedBox({
    orig: drag.origBox,
    handle: drag.handle,
    dx: worldX - drag.startWorldX,
    dy: worldY - drag.startWorldY,
    keepAspect: e.shiftKey,
    fromCenter: e.altKey,
  });
  const sx = nextBox.w / Math.max(1, drag.origBox.w);
  const sy = nextBox.h / Math.max(1, drag.origBox.h);
  doc.transact(() => {
    for (const item of drag.items) {
      const map = objects.get(item.id);
      if (!map) continue;
      map.set('x', nextBox.x + (item.x - drag.origBox.x) * sx);
      map.set('y', nextBox.y + (item.y - drag.origBox.y) * sy);
      map.set('w', Math.max(MIN_OBJECT_SIZE, item.w * sx));
      map.set('h', Math.max(MIN_OBJECT_SIZE, item.h * sy));
    }
  }, localOrigin);
}

function finishMoveDrag(
  ctx: ToolContext,
  drag: Extract<DragState, { kind: 'move' }>,
  e: PointerEvent,
  world: { x: number; y: number }
): void {
  const rawDx = world.x - drag.startWorldX;
  const rawDy = world.y - drag.startWorldY;
  const candidate: Bounds = {
    x: drag.origBox.x + rawDx,
    y: drag.origBox.y + rawDy,
    w: drag.origBox.w,
    h: drag.origBox.h,
  };
  const snapped =
    e.ctrlKey || e.metaKey
      ? { dx: 0, dy: 0 }
      : computeMoveSnap(candidate, drag.snapTargets, 6 / ctx.canvasApp.getCamera().zoom);
  const stepDx = rawDx + snapped.dx - drag.appliedDx;
  const stepDy = rawDy + snapped.dy - drag.appliedDy;
  ctx.scene.clearOptimisticMove(drag.ids, false);
  if (Math.abs(stepDx) > 0.1 || Math.abs(stepDy) > 0.1) moveObjects(drag.ids, stepDx, stepDy);
  ctx.scene.clearOptimisticMove(drag.ids, true);
  autoReparentMovedObjects(drag.ids, ctx);
}

function finishMarqueeDrag(
  ctx: ToolContext,
  drag: Extract<DragState, { kind: 'marquee' }>,
  e: PointerEvent
): void {
  const rect = ctx.canvasApp.app.canvas.getBoundingClientRect();
  drag.curScreenX = e.clientX - rect.left;
  drag.curScreenY = e.clientY - rect.top;
  if (Math.hypot(drag.curScreenX - drag.startScreenX, drag.curScreenY - drag.startScreenY) < 4)
    return;
  const hits = selectInMarquee(ctx, {
    sx1: drag.startScreenX,
    sy1: drag.startScreenY,
    sx2: drag.curScreenX,
    sy2: drag.curScreenY,
  });
  ctx.setSelectedIds(drag.additive ? Array.from(new Set([...drag.baseIds, ...hits])) : hits);
}

export function finishActiveDrag(
  ctx: ToolContext,
  drag: DragState,
  e: PointerEvent,
  world: { x: number; y: number }
): void {
  if (drag.kind === 'marquee') finishMarqueeDrag(ctx, drag, e);
  else if (drag.kind === 'move') finishMoveDrag(ctx, drag, e, world);
  else if (drag.kind === 'resize-single') resizeObject(drag.id, drag.pendingBounds);
  else if (drag.kind === 'resize-multi') applyMultiResize(drag, e, world.x, world.y);
  else if (drag.kind === 'rotate') updateObject(drag.id, { rotation: drag.pendingDeg });
  else {
    const targetId = ctx.scene.hitTestShapeForSnap(world.x, world.y, drag.id) ?? undefined;
    if (drag.endpoint === 'arrow-start')
      updateObject(drag.id, { x: world.x, y: world.y, fromId: targetId });
    else updateObject(drag.id, { x2: world.x, y2: world.y, toId: targetId });
  }
}
