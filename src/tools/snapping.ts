import { getOrderedObjectIds } from '../doc/api.ts';
import { objects, readObjectSnapshot, type CanvasObjectSnapshot } from '../doc/schema.ts';
import type { CanvasApp } from '../render/app.ts';
import { getViewportWorldBounds } from '../render/culling.ts';
import type { Bounds } from '../render/shapes/utils.ts';

export interface SnapTarget {
  id: string;
  xLines: number[];
  yLines: number[];
  bounds: Bounds;
}

export interface SnapGuide {
  axis: 'x' | 'y';
  pos: number;
  start: number;
  end: number;
}

export interface SnapMoveResult {
  dx: number;
  dy: number;
  guides: SnapGuide[];
}

const SKIP_SNAP_TYPES = new Set(['group', 'arrow', 'line']);

function isTargetInViewport(snap: CanvasObjectSnapshot, vp: Bounds): boolean {
  if (!snap.visible || SKIP_SNAP_TYPES.has(snap.type)) return false;
  return (
    snap.x + snap.w >= vp.x &&
    snap.x <= vp.x + vp.w &&
    snap.y + snap.h >= vp.y &&
    snap.y <= vp.y + vp.h
  );
}

export function collectViewportSnapTargets(
  canvasApp: CanvasApp,
  excludeIds: Set<string>
): SnapTarget[] {
  const vp = getViewportWorldBounds(canvasApp, 160);
  const targets: SnapTarget[] = [];
  for (const id of getOrderedObjectIds()) {
    if (excludeIds.has(id)) continue;
    const map = objects.get(id);
    if (!map) continue;
    const snap = readObjectSnapshot(map);
    if (!isTargetInViewport(snap, vp)) continue;
    targets.push({
      id,
      xLines: [snap.x, snap.x + snap.w / 2, snap.x + snap.w],
      yLines: [snap.y, snap.y + snap.h / 2, snap.y + snap.h],
      bounds: { x: snap.x, y: snap.y, w: snap.w, h: snap.h },
    });
  }
  return targets;
}

interface AxisSnapMatch {
  delta: number;
  dist: number;
  line: number | null;
  target: SnapTarget | null;
}

function matchTargetAxis(
  myLines: number[],
  targetLines: number[],
  target: SnapTarget,
  best: AxisSnapMatch
): AxisSnapMatch {
  let current = best;
  for (const myVal of myLines) {
    for (const targetVal of targetLines) {
      const dist = Math.abs(targetVal - myVal);
      if (dist < current.dist) {
        current = { delta: targetVal - myVal, dist, line: targetVal, target };
      }
    }
  }
  return current;
}

function findBestAxisSnap(
  myLines: number[],
  targets: SnapTarget[],
  axis: 'xLines' | 'yLines',
  limit: number
): AxisSnapMatch {
  let best: AxisSnapMatch = { delta: 0, dist: limit + 0.001, line: null, target: null };
  for (const target of targets) {
    best = matchTargetAxis(myLines, target[axis], target, best);
  }
  return best;
}

export function computeMoveSnap(
  movingBox: Bounds,
  targets: SnapTarget[],
  thresholdWorld: number
): SnapMoveResult {
  const myX = [movingBox.x, movingBox.x + movingBox.w / 2, movingBox.x + movingBox.w];
  const myY = [movingBox.y, movingBox.y + movingBox.h / 2, movingBox.y + movingBox.h];
  const bestX = findBestAxisSnap(myX, targets, 'xLines', thresholdWorld);
  const bestY = findBestAxisSnap(myY, targets, 'yLines', thresholdWorld);

  const guides: SnapGuide[] = [];
  const snappedY = movingBox.y + (bestY.line !== null ? bestY.delta : 0);
  const snappedX = movingBox.x + (bestX.line !== null ? bestX.delta : 0);

  if (bestX.line !== null && bestX.target) {
    guides.push({
      axis: 'x',
      pos: bestX.line,
      start: Math.min(snappedY, bestX.target.bounds.y) - 16,
      end: Math.max(snappedY + movingBox.h, bestX.target.bounds.y + bestX.target.bounds.h) + 16,
    });
  }
  if (bestY.line !== null && bestY.target) {
    guides.push({
      axis: 'y',
      pos: bestY.line,
      start: Math.min(snappedX, bestY.target.bounds.x) - 16,
      end: Math.max(snappedX + movingBox.w, bestY.target.bounds.x + bestY.target.bounds.w) + 16,
    });
  }

  return {
    dx: bestX.line !== null ? bestX.delta : 0,
    dy: bestY.line !== null ? bestY.delta : 0,
    guides,
  };
}
