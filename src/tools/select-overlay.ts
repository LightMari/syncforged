/**
 * Selection handles, marquee, and snap guide overlay rendering for the select tool.
 */
import type { Graphics } from 'pixi.js';
import { getObjectSnapshot } from '../doc/api.ts';
import type { CanvasObjectSnapshot } from '../doc/schema.ts';
import { resolveArrowEndpoints } from '../render/shapes/arrow.ts';
import type { Bounds } from '../render/shapes/utils.ts';
import { getThemeTokens } from '../tokens.ts';
import {
  computeMultiBounds,
  resolveBoundsForSnap,
  rotatePoint,
  type DragState,
  type HandleKind,
  type ResizeHandleKind,
} from './select-math.ts';
import type { SnapGuide } from './snapping.ts';
import type { ToolContext } from './types.ts';

const HANDLE_HALF = 4.5;
const ROTATE_OFFSET_PX = 24;

interface ScreenHandle {
  kind: HandleKind;
  sx: number;
  sy: number;
}

function getBoxHandleScreenPositions(
  ctx: ToolContext,
  box: Bounds,
  rotationDeg: number
): ScreenHandle[] {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const pts: Array<{ kind: ResizeHandleKind; wx: number; wy: number }> = [
    { kind: 'nw', wx: box.x, wy: box.y },
    { kind: 'n', wx: cx, wy: box.y },
    { kind: 'ne', wx: box.x + box.w, wy: box.y },
    { kind: 'e', wx: box.x + box.w, wy: cy },
    { kind: 'se', wx: box.x + box.w, wy: box.y + box.h },
    { kind: 's', wx: cx, wy: box.y + box.h },
    { kind: 'sw', wx: box.x, wy: box.y + box.h },
    { kind: 'w', wx: box.x, wy: cy },
  ];

  const out: ScreenHandle[] = pts.map((p) => {
    const rp = rotatePoint({ x: p.wx, y: p.wy }, { x: cx, y: cy }, rotationDeg);
    const sp = ctx.canvasApp.worldToScreen(rp.x, rp.y);
    return { kind: p.kind, sx: sp.x, sy: sp.y };
  });

  const topMid = out.find((h) => h.kind === 'n');
  if (topMid) {
    const rad = (rotationDeg * Math.PI) / 180;
    out.push({
      kind: 'rotate',
      sx: topMid.sx + Math.sin(rad) * ROTATE_OFFSET_PX,
      sy: topMid.sy - Math.cos(rad) * ROTATE_OFFSET_PX,
    });
  }
  return out;
}

export function getHandleScreenPositions(ctx: ToolContext): ScreenHandle[] {
  const ids = ctx.getSelectedIds();
  if (ids.length === 0) return [];
  if (ids.length === 1) {
    const snap = ids[0] ? getObjectSnapshot(ids[0]) : undefined;
    if (!snap) return [];
    if (snap.type === 'arrow' || snap.type === 'line') {
      const ep = resolveArrowEndpoints(snap, resolveBoundsForSnap);
      const p1 = ctx.canvasApp.worldToScreen(ep.x1, ep.y1);
      const p2 = ctx.canvasApp.worldToScreen(ep.x2, ep.y2);
      return [
        { kind: 'arrow-start', sx: p1.x, sy: p1.y },
        { kind: 'arrow-end', sx: p2.x, sy: p2.y },
      ];
    }
    return getBoxHandleScreenPositions(
      ctx,
      { x: snap.x, y: snap.y, w: snap.w, h: snap.h },
      snap.rotation
    );
  }
  const box = computeMultiBounds(ids, ctx);
  return box ? getBoxHandleScreenPositions(ctx, box, 0).filter((h) => h.kind !== 'rotate') : [];
}

function drawSnapGuides(overlay: Graphics, ctx: ToolContext, guides: SnapGuide[]): void {
  const guideColor = getThemeTokens().snapGuideNum;
  for (const g of guides) {
    const p1 =
      g.axis === 'x'
        ? ctx.canvasApp.worldToScreen(g.pos, g.start)
        : ctx.canvasApp.worldToScreen(g.start, g.pos);
    const p2 =
      g.axis === 'x'
        ? ctx.canvasApp.worldToScreen(g.pos, g.end)
        : ctx.canvasApp.worldToScreen(g.end, g.pos);
    overlay
      .moveTo(p1.x, p1.y)
      .lineTo(p2.x, p2.y)
      .stroke({ color: guideColor, width: 1, alpha: 0.9 });
  }
}

function drawConnectorSelection(
  overlay: Graphics,
  ctx: ToolContext,
  snap: CanvasObjectSnapshot
): void {
  const theme = getThemeTokens();
  const ep = resolveArrowEndpoints(snap, resolveBoundsForSnap);
  const p1 = ctx.canvasApp.worldToScreen(ep.x1, ep.y1);
  const p2 = ctx.canvasApp.worldToScreen(ep.x2, ep.y2);
  overlay
    .moveTo(p1.x, p1.y)
    .lineTo(p2.x, p2.y)
    .stroke({ color: theme.selectionNum, width: 1.5, alpha: 0.75 });
  for (const p of [p1, p2]) {
    overlay
      .circle(p.x, p.y, HANDLE_HALF + 1)
      .fill({ color: theme.handleFillNum })
      .stroke({ color: theme.selectionNum, width: 1.5 });
  }
}

function drawHandles(overlay: Graphics, handles: ScreenHandle[]): void {
  const theme = getThemeTokens();
  for (const h of handles) {
    if (h.kind === 'rotate') {
      overlay
        .circle(h.sx, h.sy, HANDLE_HALF)
        .fill({ color: theme.selectionNum })
        .stroke({ color: theme.handleFillNum, width: 1.5 });
    } else {
      overlay
        .rect(h.sx - HANDLE_HALF, h.sy - HANDLE_HALF, HANDLE_HALF * 2, HANDLE_HALF * 2)
        .fill({ color: theme.handleFillNum })
        .stroke({ color: theme.selectionNum, width: 1.5 });
    }
  }
}

function drawSingleBoxSelection(
  overlay: Graphics,
  ctx: ToolContext,
  snap: CanvasObjectSnapshot
): void {
  if (snap.type === 'arrow' || snap.type === 'line') {
    drawConnectorSelection(overlay, ctx, snap);
    return;
  }
  const theme = getThemeTokens();
  const handles = getBoxHandleScreenPositions(
    ctx,
    { x: snap.x, y: snap.y, w: snap.w, h: snap.h },
    snap.rotation
  );
  const byKind = new Map(handles.map((h) => [h.kind, h]));
  const nw = byKind.get('nw');
  const ne = byKind.get('ne');
  const se = byKind.get('se');
  const sw = byKind.get('sw');
  const n = byKind.get('n');
  const rot = byKind.get('rotate');
  if (nw && ne && se && sw) {
    overlay
      .poly([nw.sx, nw.sy, ne.sx, ne.sy, se.sx, se.sy, sw.sx, sw.sy], true)
      .stroke({ color: theme.selectionNum, width: 1.5, alpha: 0.95 });
  }
  if (n && rot) {
    overlay
      .moveTo(n.sx, n.sy)
      .lineTo(rot.sx, rot.sy)
      .stroke({ color: theme.selectionNum, width: 1, alpha: 0.9 });
  }
  drawHandles(overlay, handles);
}

function drawMultiSelection(overlay: Graphics, ctx: ToolContext, ids: string[]): void {
  const theme = getThemeTokens();
  for (const id of ids) {
    const b = ctx.scene.getObjectBounds(id);
    if (!b) continue;
    const tl = ctx.canvasApp.worldToScreen(b.x, b.y);
    const br = ctx.canvasApp.worldToScreen(b.x + b.w, b.y + b.h);
    overlay
      .rect(tl.x, tl.y, Math.max(4, br.x - tl.x), Math.max(4, br.y - tl.y))
      .stroke({ color: theme.selectionNum, width: 1, alpha: 0.45 });
  }
  const box = computeMultiBounds(ids, ctx);
  if (!box) return;
  const handles = getBoxHandleScreenPositions(ctx, box, 0).filter((h) => h.kind !== 'rotate');
  const nw = handles.find((h) => h.kind === 'nw');
  const se = handles.find((h) => h.kind === 'se');
  if (nw && se) {
    overlay
      .rect(nw.sx, nw.sy, Math.max(4, se.sx - nw.sx), Math.max(4, se.sy - nw.sy))
      .stroke({ color: theme.selectionNum, width: 1.5, alpha: 0.95 });
  }
  drawHandles(overlay, handles);
}

/** Clears and redraws selection outlines, handles, marquee rect, and alignment guides. */
export function renderSelectOverlay(
  overlay: Graphics,
  ctx: ToolContext,
  drag: DragState | null,
  activeGuides: SnapGuide[]
): void {
  const theme = getThemeTokens();
  overlay.clear();
  if (ctx.getActiveTool() !== 'select') return;

  if (drag?.kind === 'marquee') {
    overlay
      .rect(
        Math.min(drag.startScreenX, drag.curScreenX),
        Math.min(drag.startScreenY, drag.curScreenY),
        Math.abs(drag.curScreenX - drag.startScreenX),
        Math.abs(drag.curScreenY - drag.startScreenY)
      )
      .fill({ color: theme.selectionNum, alpha: theme.selectionFillAlpha })
      .stroke({ color: theme.selectionNum, width: 1, alpha: 0.95 });
  }

  const ids = ctx.getSelectedIds();
  if (ids.length === 0) return;
  if (ids.length === 1) {
    const snap = ids[0] ? getObjectSnapshot(ids[0]) : undefined;
    if (snap) drawSingleBoxSelection(overlay, ctx, snap);
  } else {
    drawMultiSelection(overlay, ctx, ids);
  }
  drawSnapGuides(overlay, ctx, activeGuides);
}
