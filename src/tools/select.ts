/**
 * Select, move, resize, rotate, connector-edit, and marquee selection tool.
 */
import { Graphics } from 'pixi.js';
import { bringToFront, getObjectSnapshot } from '../doc/api.ts';
import { stopUndoCapture } from '../doc/undo.ts';
import { startHandleDrag, startMoveDrag, stepActiveDrag } from './select-drag.ts';
import { finishActiveDrag } from './select-finish.ts';
import { resolveGroupAncestor, type DragState, type HandleKind } from './select-math.ts';
import { getHandleScreenPositions, renderSelectOverlay } from './select-overlay.ts';
import type { SnapGuide } from './snapping.ts';
import type { ToolContext, ToolHandler } from './types.ts';

function hitTestHandle(ctx: ToolContext, screenX: number, screenY: number): HandleKind | null {
  for (const h of getHandleScreenPositions(ctx)) {
    if (Math.abs(screenX - h.sx) <= 9 && Math.abs(screenY - h.sy) <= 9) return h.kind;
  }
  return null;
}

function handleHitSelection(opts: {
  ctx: ToolContext;
  e: PointerEvent;
  world: { x: number; y: number };
  rawHitId: string;
  state: { lastClickId: string | null; lastClickTime: number };
}): DragState | null {
  const { ctx, e, world, rawHitId, state } = opts;
  const now = performance.now();
  const isDoubleClick = state.lastClickId === rawHitId && now - state.lastClickTime < 350;
  state.lastClickId = rawHitId;
  state.lastClickTime = now;

  const rawSnap = getObjectSnapshot(rawHitId);
  if (isDoubleClick && rawSnap && (rawSnap.type === 'note' || rawSnap.type === 'text')) {
    ctx.setSelectedIds([rawHitId]);
    ctx.openNoteEditor(rawHitId);
    return null;
  }

  const targetId = resolveGroupAncestor(rawHitId);
  if (e.shiftKey) {
    ctx.toggleSelectedId(targetId);
    return null;
  }
  const prevSel = ctx.getSelectedIds();
  if (!prevSel.includes(targetId)) {
    ctx.setSelectedIds([targetId]);
    if (prevSel.length <= 1) bringToFront(targetId);
  }
  const activeIds = ctx
    .getSelectedIds()
    .filter((id) => Boolean(getObjectSnapshot(id) && !getObjectSnapshot(id)?.locked));
  if (activeIds.length === 0) return null;
  stopUndoCapture();
  return startMoveDrag(ctx, activeIds, world.x, world.y);
}

function beginSelectPointerDown(
  ctx: ToolContext,
  e: PointerEvent,
  world: { x: number; y: number },
  state: { lastClickId: string | null; lastClickTime: number }
): { drag: DragState | null; skipRefresh?: boolean } {
  const rect = ctx.canvasApp.app.canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const handle = hitTestHandle(ctx, sx, sy);
  if (handle && ctx.getSelectedIds().length > 0) {
    stopUndoCapture();
    return { drag: startHandleDrag(ctx, handle, world), skipRefresh: true };
  }
  const rawHitId = ctx.scene.hitTest(world.x, world.y);
  if (!rawHitId) {
    if (!e.shiftKey) ctx.setSelectedIds([]);
    return {
      drag: {
        kind: 'marquee',
        startScreenX: sx,
        startScreenY: sy,
        curScreenX: sx,
        curScreenY: sy,
        additive: e.shiftKey,
        baseIds: [...ctx.getSelectedIds()],
      },
    };
  }
  return { drag: handleHitSelection({ ctx, e, world, rawHitId, state }) };
}

export function createSelectTool(ctx: ToolContext): ToolHandler {
  const overlay = new Graphics();
  ctx.canvasApp.overlayLayer.addChild(overlay);
  let drag: DragState | null = null;
  let activeGuides: SnapGuide[] = [];
  const clickState = { lastClickId: null as string | null, lastClickTime: 0 };
  const refreshOverlay = (): void => renderSelectOverlay(overlay, ctx, drag, activeGuides);

  return {
    id: 'select',
    cursor: 'default',
    onActivate: refreshOverlay,
    onDeactivate: () => ((drag = null), (activeGuides = []), overlay.clear()),
    refreshOverlay,
    onPointerDown: (e, wx, wy) => {
      const res = beginSelectPointerDown(ctx, e, { x: wx, y: wy }, clickState);
      drag = res.drag;
      if (!res.skipRefresh) refreshOverlay();
    },
    onPointerMove: (e, wx, wy) => {
      if (!drag) return;
      const res = stepActiveDrag(ctx, drag, e, { x: wx, y: wy });
      activeGuides = res.guides;
      if (res.redraw) refreshOverlay();
    },
    onPointerUp: (e, wx, wy) => {
      if (!drag) return;
      finishActiveDrag(ctx, drag, e, { x: wx, y: wy });
      drag = null;
      activeGuides = [];
      stopUndoCapture();
      refreshOverlay();
    },
  };
}
