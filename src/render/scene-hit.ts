/**
 * Pure geometry hit-testing, hierarchy visibility/lock checks, and bounds resolution.
 */
import { SNAP_TOLERANCE_PX } from '../constants.ts';
import { getOrderedObjectIds } from '../doc/api.ts';
import { objects, readObjectSnapshot, type CanvasObjectSnapshot } from '../doc/schema.ts';
import { resolveArrowEndpoints } from './shapes/arrow.ts';
import type { Bounds } from './shapes/utils.ts';

function pointToSegmentDistance(
  pt: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number }
): number {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(pt.x - p1.x, pt.y - p1.y);
  const t = Math.max(0, Math.min(1, ((pt.x - p1.x) * dx + (pt.y - p1.y) * dy) / lenSq));
  return Math.hypot(pt.x - (p1.x + t * dx), pt.y - (p1.y + t * dy));
}

function toLocalRotatedPoint(
  wx: number,
  wy: number,
  snap: CanvasObjectSnapshot
): { x: number; y: number } {
  if (!snap.rotation) return { x: wx, y: wy };
  const cx = snap.x + snap.w / 2;
  const cy = snap.y + snap.h / 2;
  const rad = (-snap.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = wx - cx;
  const dy = wy - cy;
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

/** Resolves endpoint bounds of non-connector objects for arrow snap geometry. */
export function resolveEndpointBounds(id: string): Bounds | undefined {
  const map = objects.get(id);
  if (!map) return undefined;
  const snap = readObjectSnapshot(map);
  if (snap.type === 'arrow' || snap.type === 'line') return undefined;
  return { x: snap.x, y: snap.y, w: snap.w, h: snap.h };
}

/** Computes axis-aligned bounds for culling and selection boxes. */
export function computeSnapshotBounds(snap: CanvasObjectSnapshot, minPad = 16): Bounds {
  if (snap.type === 'arrow' || snap.type === 'line') {
    const { x1, y1, x2, y2 } = resolveArrowEndpoints(snap, resolveEndpointBounds);
    return {
      x: Math.min(x1, x2) - minPad,
      y: Math.min(y1, y2) - minPad,
      w: Math.max(minPad * 2, Math.abs(x2 - x1) + minPad * 2),
      h: Math.max(minPad * 2, Math.abs(y2 - y1) + minPad * 2),
    };
  }
  return { x: snap.x, y: snap.y, w: snap.w, h: snap.h };
}

/** Computes tight selection bounds for `id` (without extra culling padding). */
export function getObjectBounds(id: string): Bounds | null {
  const map = objects.get(id);
  if (!map) return null;
  const snap = readObjectSnapshot(map);
  if (snap.type === 'arrow' || snap.type === 'line') {
    const { x1, y1, x2, y2 } = resolveArrowEndpoints(snap, resolveEndpointBounds);
    return {
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      w: Math.max(12, Math.abs(x2 - x1)),
      h: Math.max(12, Math.abs(y2 - y1)),
    };
  }
  return { x: snap.x, y: snap.y, w: snap.w, h: snap.h };
}

function checkAncestorFlag(snap: CanvasObjectSnapshot, key: 'visible' | 'locked'): boolean {
  const isFlagged = (s: CanvasObjectSnapshot): boolean =>
    key === 'visible' ? !s.visible : s.locked;
  if (isFlagged(snap)) return true;
  let cursor = snap.parentId;
  const seen = new Set<string>([snap.id]);
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const pMap = objects.get(cursor);
    if (!pMap) break;
    const pSnap = readObjectSnapshot(pMap);
    if (isFlagged(pSnap)) return true;
    cursor = pSnap.parentId;
  }
  return false;
}

/** Returns true when `snap` or any ancestor is hidden. */
export const isHiddenInHierarchy = (snap: CanvasObjectSnapshot): boolean =>
  checkAncestorFlag(snap, 'visible');

const isLockedInHierarchy = (snap: CanvasObjectSnapshot): boolean =>
  checkAncestorFlag(snap, 'locked');

function computeStrokeScale(pts: number[], w: number, h: number): { sx: number; sy: number } {
  let maxDx = 0;
  let maxDy = 0;
  for (let j = 0; j < pts.length; j += 2) {
    maxDx = Math.max(maxDx, pts[j] ?? 0);
    maxDy = Math.max(maxDy, pts[j + 1] ?? 0);
  }
  return { sx: maxDx > 1 ? w / maxDx : 1, sy: maxDy > 1 ? h / maxDy : 1 };
}

function insideBox(snap: CanvasObjectSnapshot, pt: { x: number; y: number }, tol: number): boolean {
  return (
    pt.x >= snap.x - tol &&
    pt.x <= snap.x + snap.w + tol &&
    pt.y >= snap.y - tol &&
    pt.y <= snap.y + snap.h + tol
  );
}

function hitTestStroke(
  snap: CanvasObjectSnapshot,
  pt: { x: number; y: number },
  tol: number
): boolean {
  if (!insideBox(snap, pt, tol)) return false;
  const pts = snap.points ?? [];
  if (pts.length < 4) return true;

  const { sx, sy } = computeStrokeScale(pts, snap.w, snap.h);
  for (let j = 0; j < pts.length - 2; j += 2) {
    const p1 = { x: snap.x + (pts[j] ?? 0) * sx, y: snap.y + (pts[j + 1] ?? 0) * sy };
    const p2 = { x: snap.x + (pts[j + 2] ?? 0) * sx, y: snap.y + (pts[j + 3] ?? 0) * sy };
    if (pointToSegmentDistance(pt, p1, p2) <= tol + 3) return true;
  }
  return false;
}

function hitTestEllipse(
  snap: CanvasObjectSnapshot,
  pt: { x: number; y: number },
  tol: number
): boolean {
  const rx = snap.w / 2 + tol;
  const ry = snap.h / 2 + tol;
  return (
    ((pt.x - (snap.x + snap.w / 2)) / rx) ** 2 + ((pt.y - (snap.y + snap.h / 2)) / ry) ** 2 <= 1
  );
}

function inFrameHeader(snap: CanvasObjectSnapshot, pt: { x: number; y: number }): boolean {
  return (
    pt.x >= snap.x &&
    pt.x <= snap.x + Math.min(snap.w, 180) &&
    pt.y >= snap.y - 24 &&
    pt.y <= snap.y
  );
}

function hitTestSingle(snap: CanvasObjectSnapshot, wx: number, wy: number, tol: number): boolean {
  if (snap.type === 'group') return false;
  if (snap.type === 'arrow' || snap.type === 'line') {
    const { x1, y1, x2, y2 } = resolveArrowEndpoints(snap, resolveEndpointBounds);
    return pointToSegmentDistance({ x: wx, y: wy }, { x: x1, y: y1 }, { x: x2, y: y2 }) <= tol + 4;
  }
  const pt = toLocalRotatedPoint(wx, wy, snap);
  if (snap.type === 'ellipse') return hitTestEllipse(snap, pt, tol);
  if (snap.type === 'stroke') return hitTestStroke(snap, pt, tol);
  if (snap.type === 'frame' && inFrameHeader(snap, pt)) return true;
  return insideBox(snap, pt, tol);
}

function scanHitPass(opts: {
  orderedIds: string[];
  candidates?: ReadonlySet<string>;
  wx: number;
  wy: number;
  tol: number;
  wantFrames: boolean;
}): string | null {
  for (let i = opts.orderedIds.length - 1; i >= 0; i--) {
    const id = opts.orderedIds[i];
    if (!id || (opts.candidates && !opts.candidates.has(id))) continue;
    const map = objects.get(id);
    if (!map) continue;
    const snap = readObjectSnapshot(map);
    if ((snap.type === 'frame') !== opts.wantFrames) continue;
    if (
      !isHiddenInHierarchy(snap) &&
      !isLockedInHierarchy(snap) &&
      hitTestSingle(snap, opts.wx, opts.wy, opts.tol)
    ) {
      return id;
    }
  }
  return null;
}

/** Hit-tests interactive objects at `(worldX, worldY)`, prioritizing frame children over frames. */
export function hitTest(
  worldX: number,
  worldY: number,
  tolerance = SNAP_TOLERANCE_PX,
  candidates?: ReadonlySet<string>
): string | null {
  if (candidates && candidates.size === 0) return null;
  const orderedIds = getOrderedObjectIds();
  return (
    scanHitPass({
      orderedIds,
      candidates,
      wx: worldX,
      wy: worldY,
      tol: tolerance,
      wantFrames: false,
    }) ??
    scanHitPass({
      orderedIds,
      candidates,
      wx: worldX,
      wy: worldY,
      tol: tolerance,
      wantFrames: true,
    })
  );
}

const NON_SNAP_TYPES = new Set(['arrow', 'line', 'stroke', 'group']);

function isEligibleSnapCandidate(snap: CanvasObjectSnapshot, wx: number, wy: number): boolean {
  if (NON_SNAP_TYPES.has(snap.type) || isHiddenInHierarchy(snap)) return false;
  return (
    wx >= snap.x - 10 &&
    wx <= snap.x + snap.w + 10 &&
    wy >= snap.y - 10 &&
    wy <= snap.y + snap.h + 10
  );
}

/** Hit-tests nearby shapes when snapping arrow/line connector endpoints. */
export function hitTestShapeForSnap(
  worldX: number,
  worldY: number,
  excludeId?: string,
  candidates?: ReadonlySet<string>
): string | null {
  if (candidates && candidates.size === 0) return null;
  const orderedIds = getOrderedObjectIds();
  for (let i = orderedIds.length - 1; i >= 0; i--) {
    const id = orderedIds[i];
    if (!id || id === excludeId || (candidates && !candidates.has(id))) continue;
    const map = objects.get(id);
    if (map && isEligibleSnapCandidate(readObjectSnapshot(map), worldX, worldY)) return id;
  }
  return null;
}

function isEligibleFrameTarget(snap: CanvasObjectSnapshot, wx: number, wy: number): boolean {
  if (snap.type !== 'frame' || isHiddenInHierarchy(snap) || isLockedInHierarchy(snap)) return false;
  return wx >= snap.x && wx <= snap.x + snap.w && wy >= snap.y && wy <= snap.y + snap.h;
}

function isFrameCandidateEligible(
  id: string | undefined,
  excludeIds: Set<string> | undefined,
  candidates: ReadonlySet<string> | undefined
): id is string {
  return Boolean(id && !excludeIds?.has(id) && (!candidates || candidates.has(id)));
}

/** Returns the topmost unlocked visible frame containing `(worldX, worldY)`, if any. */
export function hitTestFrameAt(
  worldX: number,
  worldY: number,
  excludeIds?: Set<string>,
  candidates?: ReadonlySet<string>
): string | null {
  if (candidates && candidates.size === 0) return null;
  const orderedIds = getOrderedObjectIds();
  for (let i = orderedIds.length - 1; i >= 0; i--) {
    const id = orderedIds[i];
    if (!isFrameCandidateEligible(id, excludeIds, candidates)) continue;
    const map = objects.get(id);
    if (map && isEligibleFrameTarget(readObjectSnapshot(map), worldX, worldY)) return id;
  }
  return null;
}
