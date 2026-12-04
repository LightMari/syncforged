/**
 * Pure geometry math, group resolution, marquee hit-testing, and auto-reparenting for select tool.
 */
import {
  getDescendants,
  getObjectSnapshot,
  getOrderedObjectIds,
  reparentObject,
} from '../doc/api.ts';
import { objects, readObjectSnapshot } from '../doc/schema.ts';
import type { Bounds } from '../render/shapes/utils.ts';
import type { SnapTarget } from './snapping.ts';
import type { ToolContext } from './types.ts';

export type ResizeHandleKind = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export type HandleKind = ResizeHandleKind | 'rotate' | 'arrow-start' | 'arrow-end';

export type DragState =
  | {
      kind: 'move';
      ids: string[];
      startWorldX: number;
      startWorldY: number;
      appliedDx: number;
      appliedDy: number;
      origBox: Bounds;
      snapTargets: SnapTarget[];
      lastSentAt: number;
    }
  | {
      kind: 'resize-single';
      id: string;
      handle: ResizeHandleKind;
      startWorldX: number;
      startWorldY: number;
      origBox: Bounds;
      lastSentAt: number;
      pendingBounds: Bounds;
    }
  | {
      kind: 'resize-multi';
      items: Array<{ id: string; x: number; y: number; w: number; h: number }>;
      handle: ResizeHandleKind;
      startWorldX: number;
      startWorldY: number;
      origBox: Bounds;
      lastSentAt: number;
    }
  | {
      kind: 'rotate';
      id: string;
      cx: number;
      cy: number;
      startAngleRad: number;
      origRotationDeg: number;
      lastSentAt: number;
      pendingDeg: number;
    }
  | {
      kind: 'arrow-handle';
      id: string;
      endpoint: 'arrow-start' | 'arrow-end';
      lastSentAt: number;
      pendingX: number;
      pendingY: number;
    }
  | {
      kind: 'marquee';
      startScreenX: number;
      startScreenY: number;
      curScreenX: number;
      curScreenY: number;
      additive: boolean;
      baseIds: string[];
    };

export const SELECT_THROTTLE_MS = 32;
export const SELECT_MIN_SIZE = 16;

export function rotatePoint(
  pt: { x: number; y: number },
  center: { x: number; y: number },
  deg: number
): { x: number; y: number } {
  if (!deg) return pt;
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = pt.x - center.x;
  const dy = pt.y - center.y;
  return { x: center.x + dx * cos - dy * sin, y: center.y + dx * sin + dy * cos };
}

export function resolveBoundsForSnap(id: string): Bounds | undefined {
  const snap = getObjectSnapshot(id);
  if (!snap || snap.type === 'arrow' || snap.type === 'line') return undefined;
  return { x: snap.x, y: snap.y, w: snap.w, h: snap.h };
}

export function resolveGroupAncestor(id: string): string {
  let cur = id;
  const seen = new Set<string>([id]);
  let snap = getObjectSnapshot(cur);
  while (snap?.parentId && !seen.has(snap.parentId)) {
    seen.add(snap.parentId);
    const parentSnap = getObjectSnapshot(snap.parentId);
    if (!parentSnap || parentSnap.type !== 'group' || parentSnap.locked || !parentSnap.visible)
      break;
    cur = parentSnap.id;
    snap = parentSnap;
  }
  return cur;
}

export function computeMultiBounds(ids: string[], ctx: ToolContext): Bounds | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let found = false;
  for (const id of ids) {
    const b = ctx.scene.getObjectBounds(id);
    if (!b) continue;
    found = true;
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  return found
    ? { x: minX, y: minY, w: Math.max(12, maxX - minX), h: Math.max(12, maxY - minY) }
    : null;
}

export interface ResizeDeltaInput {
  orig: Bounds;
  handle: ResizeHandleKind;
  dx: number;
  dy: number;
  keepAspect: boolean;
  fromCenter: boolean;
}

function resizeAxis(
  origStart: number,
  origSize: number,
  delta: number,
  flags: { hasPositive: boolean; hasNegative: boolean; fromCenter: boolean }
): { start: number; size: number } {
  const factor = flags.fromCenter ? 2 : 1;
  if (flags.hasPositive) {
    const size = Math.max(SELECT_MIN_SIZE, origSize + delta * factor);
    return { start: flags.fromCenter ? origStart + (origSize - size) / 2 : origStart, size };
  }
  if (flags.hasNegative) {
    const size = Math.max(SELECT_MIN_SIZE, origSize - delta * factor);
    return {
      start: flags.fromCenter ? origStart + (origSize - size) / 2 : origStart + (origSize - size),
      size,
    };
  }
  return { start: origStart, size: origSize };
}

export function computeResizedBox(p: ResizeDeltaInput): Bounds {
  const { orig, handle, dx, dy, keepAspect, fromCenter } = p;
  const hasW = handle.includes('w');
  const hasE = handle.includes('e');
  const hasN = handle.includes('n');
  const hasS = handle.includes('s');

  const rx = resizeAxis(orig.x, orig.w, dx, { hasPositive: hasE, hasNegative: hasW, fromCenter });
  const ry = resizeAxis(orig.y, orig.h, dy, { hasPositive: hasS, hasNegative: hasN, fromCenter });
  let { start: x, size: w } = rx;
  let { start: y, size: h } = ry;

  if (keepAspect && orig.h > 0) {
    const ratio = orig.w / orig.h;
    if (hasE || hasW) {
      h = Math.max(SELECT_MIN_SIZE, w / ratio);
      if (fromCenter) y = orig.y + (orig.h - h) / 2;
      else if (hasN) y = orig.y + (orig.h - h);
    } else {
      w = Math.max(SELECT_MIN_SIZE, h * ratio);
      if (fromCenter) x = orig.x + (orig.w - w) / 2;
    }
  }
  return { x, y, w, h };
}

function getMarqueeCandidateBounds(id: string, ctx: ToolContext): Bounds | null {
  const map = objects.get(id);
  if (!map) return null;
  const snap = readObjectSnapshot(map);
  if (!snap.visible || snap.locked || snap.type === 'group') return null;
  return ctx.scene.getObjectBounds(id);
}

export function selectInMarquee(
  ctx: ToolContext,
  marquee: { sx1: number; sy1: number; sx2: number; sy2: number }
): string[] {
  const w1 = ctx.canvasApp.screenToWorld(
    Math.min(marquee.sx1, marquee.sx2),
    Math.min(marquee.sy1, marquee.sy2)
  );
  const w2 = ctx.canvasApp.screenToWorld(
    Math.max(marquee.sx1, marquee.sx2),
    Math.max(marquee.sy1, marquee.sy2)
  );
  const hits: string[] = [];
  for (const id of getOrderedObjectIds()) {
    const b = getMarqueeCandidateBounds(id, ctx);
    if (!b || b.x + b.w < w1.x || b.x > w2.x || b.y + b.h < w1.y || b.y > w2.y) continue;
    const resolved = resolveGroupAncestor(id);
    if (!hits.includes(resolved)) hits.push(resolved);
  }
  return hits;
}

const SKIP_REPARENT_TYPES = new Set(['frame', 'arrow', 'line']);

export function autoReparentMovedObjects(ids: string[], ctx: ToolContext): void {
  const movingAll = new Set<string>(ids);
  for (const d of getDescendants(ids)) movingAll.add(d);

  for (const id of ids) {
    const snap = getObjectSnapshot(id);
    if (!snap || SKIP_REPARENT_TYPES.has(snap.type)) continue;
    if (snap.parentId && getObjectSnapshot(snap.parentId)?.type === 'group') continue;
    const targetFrame = ctx.scene.hitTestFrameAt(
      snap.x + snap.w / 2,
      snap.y + snap.h / 2,
      movingAll
    );
    if ((snap.parentId ?? null) !== targetFrame) reparentObject(id, targetFrame);
  }
}
