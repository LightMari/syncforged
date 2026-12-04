import { Graphics } from 'pixi.js';
import {
  bringToFront,
  getObjectSnapshot,
  moveObject,
  resizeObject,
  updateObject,
} from '../doc/api.ts';
import { stopUndoCapture } from '../doc/undo.ts';
import { resolveArrowEndpoints } from '../render/shapes/arrow.ts';
import type { Bounds } from '../render/shapes/utils.ts';
import type { ToolContext, ToolHandler } from './types.ts';

type HandleKind = 'nw' | 'ne' | 'sw' | 'se' | 'arrow-start' | 'arrow-end';

type DragState =
  | {
      kind: 'move';
      id: string;
      startWorldX: number;
      startWorldY: number;
      origX: number;
      origY: number;
      lastSentAt: number;
      pendingX: number;
      pendingY: number;
    }
  | {
      kind: 'resize';
      id: string;
      handle: 'nw' | 'ne' | 'sw' | 'se';
      startWorldX: number;
      startWorldY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
      lastSentAt: number;
      pendingBounds: Bounds;
    }
  | {
      kind: 'arrow-handle';
      id: string;
      endpoint: 'arrow-start' | 'arrow-end';
      lastSentAt: number;
      pendingX: number;
      pendingY: number;
    };

const THROTTLE_MS = 32;
const MIN_SIZE = 24;
const HANDLE_HALF = 5;

export function createSelectTool(ctx: ToolContext): ToolHandler {
  const overlay = new Graphics();
  ctx.canvasApp.overlayLayer.addChild(overlay);

  let drag: DragState | null = null;
  let lastClickId: string | null = null;
  let lastClickTime = 0;

  function resolveBoundsForSnap(id: string): Bounds | undefined {
    const snap = getObjectSnapshot(id);
    if (!snap || snap.type === 'arrow') return undefined;
    return { x: snap.x, y: snap.y, w: snap.w, h: snap.h };
  }

  function getHandleScreenPositions(id: string): Array<{ kind: HandleKind; sx: number; sy: number }> {
    const snap = getObjectSnapshot(id);
    if (!snap) return [];

    if (snap.type === 'arrow') {
      const ep = resolveArrowEndpoints(snap, resolveBoundsForSnap);
      const p1 = ctx.canvasApp.worldToScreen(ep.x1, ep.y1);
      const p2 = ctx.canvasApp.worldToScreen(ep.x2, ep.y2);
      return [
        { kind: 'arrow-start', sx: p1.x, sy: p1.y },
        { kind: 'arrow-end', sx: p2.x, sy: p2.y },
      ];
    }

    const tl = ctx.canvasApp.worldToScreen(snap.x, snap.y);
    const br = ctx.canvasApp.worldToScreen(snap.x + snap.w, snap.y + snap.h);
    return [
      { kind: 'nw', sx: tl.x, sy: tl.y },
      { kind: 'ne', sx: br.x, sy: tl.y },
      { kind: 'sw', sx: tl.x, sy: br.y },
      { kind: 'se', sx: br.x, sy: br.y },
    ];
  }

  function hitTestHandle(screenX: number, screenY: number): HandleKind | null {
    const selectedId = ctx.getSelectedId();
    if (!selectedId) return null;

    const handles = getHandleScreenPositions(selectedId);
    for (const h of handles) {
      if (Math.abs(screenX - h.sx) <= 9 && Math.abs(screenY - h.sy) <= 9) {
        return h.kind;
      }
    }
    return null;
  }

  function refreshOverlay(): void {
    overlay.clear();
    if (ctx.getActiveTool() !== 'select') return;

    const selectedId = ctx.getSelectedId();
    if (!selectedId) return;

    const snap = getObjectSnapshot(selectedId);
    if (!snap) return;

    if (snap.type === 'arrow') {
      const ep = resolveArrowEndpoints(snap, resolveBoundsForSnap);
      const p1 = ctx.canvasApp.worldToScreen(ep.x1, ep.y1);
      const p2 = ctx.canvasApp.worldToScreen(ep.x2, ep.y2);

      overlay
        .moveTo(p1.x, p1.y)
        .lineTo(p2.x, p2.y)
        .stroke({ color: 0x7da9ff, width: 1.5, alpha: 0.75 });

      for (const p of [p1, p2]) {
        overlay
          .circle(p.x, p.y, HANDLE_HALF + 1)
          .fill({ color: 0xffffff })
          .stroke({ color: 0x3b82f6, width: 2 });
      }
      return;
    }

    const tl = ctx.canvasApp.worldToScreen(snap.x, snap.y);
    const br = ctx.canvasApp.worldToScreen(snap.x + snap.w, snap.y + snap.h);
    const x = tl.x - 4;
    const y = tl.y - 4;
    const w = Math.max(8, br.x - tl.x + 8);
    const h = Math.max(8, br.y - tl.y + 8);

    overlay.rect(x, y, w, h).stroke({ color: 0x7da9ff, width: 1.75, alpha: 0.95 });

    const corners = [
      { cx: tl.x, cy: tl.y },
      { cx: br.x, cy: tl.y },
      { cx: tl.x, cy: br.y },
      { cx: br.x, cy: br.y },
    ];
    for (const c of corners) {
      overlay
        .rect(c.cx - HANDLE_HALF, c.cy - HANDLE_HALF, HANDLE_HALF * 2, HANDLE_HALF * 2)
        .fill({ color: 0xffffff })
        .stroke({ color: 0x3b82f6, width: 1.75 });
    }
  }

  return {
    id: 'select',
    cursor: 'default',
    onActivate() {
      refreshOverlay();
    },
    onDeactivate() {
      drag = null;
      overlay.clear();
    },
    refreshOverlay,
    onPointerDown(e: PointerEvent, worldX: number, worldY: number) {
      const rect = ctx.canvasApp.app.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      const handle = hitTestHandle(sx, sy);
      const selectedId = ctx.getSelectedId();

      if (handle && selectedId) {
        const snap = getObjectSnapshot(selectedId);
        if (!snap) return;

        if (handle === 'arrow-start' || handle === 'arrow-end') {
          stopUndoCapture();
          const ep = resolveArrowEndpoints(snap, resolveBoundsForSnap);
          drag = {
            kind: 'arrow-handle',
            id: selectedId,
            endpoint: handle,
            lastSentAt: 0,
            pendingX: handle === 'arrow-start' ? ep.x1 : ep.x2,
            pendingY: handle === 'arrow-start' ? ep.y1 : ep.y2,
          };
          return;
        }

        stopUndoCapture();
        drag = {
          kind: 'resize',
          id: selectedId,
          handle,
          startWorldX: worldX,
          startWorldY: worldY,
          origX: snap.x,
          origY: snap.y,
          origW: snap.w,
          origH: snap.h,
          lastSentAt: 0,
          pendingBounds: { x: snap.x, y: snap.y, w: snap.w, h: snap.h },
        };
        return;
      }

      const hitId = ctx.scene.hitTest(worldX, worldY);
      if (!hitId) {
        ctx.setSelectedId(null);
        refreshOverlay();
        return;
      }

      const now = performance.now();
      const isDoubleClick = lastClickId === hitId && now - lastClickTime < 350;
      lastClickId = hitId;
      lastClickTime = now;

      ctx.setSelectedId(hitId);
      const snap = getObjectSnapshot(hitId);
      if (!snap) return;

      if (isDoubleClick && snap.type === 'note') {
        ctx.openNoteEditor(hitId);
        return;
      }

      stopUndoCapture();
      bringToFront(hitId);
      drag = {
        kind: 'move',
        id: hitId,
        startWorldX: worldX,
        startWorldY: worldY,
        origX: snap.x,
        origY: snap.y,
        lastSentAt: 0,
        pendingX: snap.x,
        pendingY: snap.y,
      };
      refreshOverlay();
    },
    onPointerMove(_e: PointerEvent, worldX: number, worldY: number) {
      if (!drag) return;
      const now = performance.now();

      if (drag.kind === 'move') {
        drag.pendingX = drag.origX + (worldX - drag.startWorldX);
        drag.pendingY = drag.origY + (worldY - drag.startWorldY);
        if (now - drag.lastSentAt >= THROTTLE_MS) {
          drag.lastSentAt = now;
          moveObject(drag.id, drag.pendingX, drag.pendingY);
        }
        return;
      }

      if (drag.kind === 'resize') {
        const dx = worldX - drag.startWorldX;
        const dy = worldY - drag.startWorldY;
        let nextX = drag.origX;
        let nextY = drag.origY;
        let nextW = drag.origW;
        let nextH = drag.origH;

        if (drag.handle === 'se') {
          nextW = Math.max(MIN_SIZE, drag.origW + dx);
          nextH = Math.max(MIN_SIZE, drag.origH + dy);
        } else if (drag.handle === 'sw') {
          nextW = Math.max(MIN_SIZE, drag.origW - dx);
          nextX = drag.origX + (drag.origW - nextW);
          nextH = Math.max(MIN_SIZE, drag.origH + dy);
        } else if (drag.handle === 'ne') {
          nextW = Math.max(MIN_SIZE, drag.origW + dx);
          nextH = Math.max(MIN_SIZE, drag.origH - dy);
          nextY = drag.origY + (drag.origH - nextH);
        } else if (drag.handle === 'nw') {
          nextW = Math.max(MIN_SIZE, drag.origW - dx);
          nextX = drag.origX + (drag.origW - nextW);
          nextH = Math.max(MIN_SIZE, drag.origH - dy);
          nextY = drag.origY + (drag.origH - nextH);
        }

        drag.pendingBounds = { x: nextX, y: nextY, w: nextW, h: nextH };
        if (now - drag.lastSentAt >= THROTTLE_MS) {
          drag.lastSentAt = now;
          resizeObject(drag.id, nextX, nextY, nextW, nextH);
        }
        return;
      }

      if (drag.kind === 'arrow-handle') {
        drag.pendingX = worldX;
        drag.pendingY = worldY;
        if (now - drag.lastSentAt >= THROTTLE_MS) {
          drag.lastSentAt = now;
          if (drag.endpoint === 'arrow-start') {
            updateObject(drag.id, { x: worldX, y: worldY, fromId: undefined });
          } else {
            updateObject(drag.id, { x2: worldX, y2: worldY, toId: undefined });
          }
        }
      }
    },
    onPointerUp(_e: PointerEvent, worldX: number, worldY: number) {
      if (!drag) return;

      if (drag.kind === 'move') {
        const finalX = drag.origX + (worldX - drag.startWorldX);
        const finalY = drag.origY + (worldY - drag.startWorldY);
        if (Math.abs(finalX - drag.origX) > 0.25 || Math.abs(finalY - drag.origY) > 0.25) {
          moveObject(drag.id, finalX, finalY);
        }
      } else if (drag.kind === 'resize') {
        const { x, y, w, h } = drag.pendingBounds;
        resizeObject(drag.id, x, y, w, h);
      } else if (drag.kind === 'arrow-handle') {
        const targetId = ctx.scene.hitTestShapeForSnap(worldX, worldY, drag.id) ?? undefined;
        if (drag.endpoint === 'arrow-start') {
          updateObject(drag.id, { x: worldX, y: worldY, fromId: targetId });
        } else {
          updateObject(drag.id, { x2: worldX, y2: worldY, toId: targetId });
        }
      }

      drag = null;
      stopUndoCapture();
      refreshOverlay();
    },
  };
}
