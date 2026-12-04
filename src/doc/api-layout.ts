/**
 * Alignment and distribution layout operations for selected canvas objects.
 */
import {
  doc,
  localOrigin,
  objects,
  readObjectSnapshot,
  type CanvasObjectSnapshot,
} from './schema.ts';
import { getDescendants, shiftMapBy } from './api-hierarchy.ts';

/** Supported horizontal and vertical alignment operations. */
export type AlignMode = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

interface BoxBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function readSnapshots(ids: string[]): CanvasObjectSnapshot[] {
  const snaps: CanvasObjectSnapshot[] = [];
  for (const id of ids) {
    const m = objects.get(id);
    if (m) snaps.push(readObjectSnapshot(m));
  }
  return snaps;
}

function computeSnapsBounds(snaps: CanvasObjectSnapshot[]): BoxBounds {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const s of snaps) {
    minX = Math.min(minX, s.x);
    minY = Math.min(minY, s.y);
    maxX = Math.max(maxX, s.x + s.w);
    maxY = Math.max(maxY, s.y + s.h);
  }
  return { minX, minY, maxX, maxY };
}

function shiftWithDescendants(id: string, dx: number, dy: number): void {
  if (dx === 0 && dy === 0) return;
  const map = objects.get(id);
  if (map) shiftMapBy(map, dx, dy);
  for (const descId of getDescendants([id])) {
    const dm = objects.get(descId);
    if (dm) shiftMapBy(dm, dx, dy);
  }
}

function alignDelta(
  snap: CanvasObjectSnapshot,
  mode: AlignMode,
  bounds: BoxBounds
): { dx: number; dy: number } {
  const midX = (bounds.minX + bounds.maxX) / 2;
  const midY = (bounds.minY + bounds.maxY) / 2;
  switch (mode) {
    case 'left':
      return { dx: bounds.minX - snap.x, dy: 0 };
    case 'center':
      return { dx: midX - (snap.x + snap.w / 2), dy: 0 };
    case 'right':
      return { dx: bounds.maxX - (snap.x + snap.w), dy: 0 };
    case 'top':
      return { dx: 0, dy: bounds.minY - snap.y };
    case 'middle':
      return { dx: 0, dy: midY - (snap.y + snap.h / 2) };
    case 'bottom':
      return { dx: 0, dy: bounds.maxY - (snap.y + snap.h) };
  }
}

/** Aligns two or more selected objects along an edge or center axis. */
export function alignObjects(ids: string[], mode: AlignMode): void {
  const snaps = readSnapshots(ids);
  if (snaps.length < 2) return;
  const bounds = computeSnapsBounds(snaps);

  doc.transact(() => {
    for (const snap of snaps) {
      const { dx, dy } = alignDelta(snap, mode, bounds);
      shiftWithDescendants(snap.id, dx, dy);
    }
  }, localOrigin);
}

/** Distributes three or more objects evenly along the `x` or `y` axis. */
export function distributeObjects(ids: string[], axis: 'x' | 'y'): void {
  const snaps = readSnapshots(ids);
  if (snaps.length < 3) return;

  snaps.sort((a, b) => (axis === 'x' ? a.x - b.x : a.y - b.y));
  const first = snaps[0];
  const last = snaps[snaps.length - 1];
  if (!first || !last) return;

  const totalSpan = axis === 'x' ? last.x + last.w - first.x : last.y + last.h - first.y;
  const sumSizes = snaps.reduce((acc, s) => acc + (axis === 'x' ? s.w : s.h), 0);
  const gap = (totalSpan - sumSizes) / (snaps.length - 1);

  doc.transact(() => {
    let cursor = axis === 'x' ? first.x + first.w + gap : first.y + first.h + gap;
    for (let i = 1; i < snaps.length - 1; i++) {
      const snap = snaps[i];
      if (!snap) continue;
      const dx = axis === 'x' ? cursor - snap.x : 0;
      const dy = axis === 'y' ? cursor - snap.y : 0;
      shiftWithDescendants(snap.id, dx, dy);
      cursor += (axis === 'x' ? snap.w : snap.h) + gap;
    }
  }, localOrigin);
}
