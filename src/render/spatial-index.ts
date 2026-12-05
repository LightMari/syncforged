/**
 * Lightweight 2D grid spatial index for O(visible) viewport culling and point hit-testing.
 */
import type { Bounds } from './shapes/utils.ts';

const CELL_SIZE = 512;
type Span = [number, number, number, number];

export interface SpatialIndex {
  upsert(id: string, bounds: Bounds): void;
  remove(id: string): void;
  queryRect(bounds: Bounds, out: Set<string>): void;
  queryPoint(x: number, y: number, out: Set<string>): void;
  clear(): void;
}

const cellCoord = (val: number): number => Math.floor(val / CELL_SIZE);
const cellKey = (cx: number, cy: number): number => ((cx + 32768) << 16) ^ (cy + 32768);

function spanFromBounds(b: Bounds): Span {
  return [
    cellCoord(b.x),
    cellCoord(b.y),
    cellCoord(b.x + Math.max(1, b.w)),
    cellCoord(b.y + Math.max(1, b.h)),
  ];
}

function toggleSingleCell(
  cells: Map<number, Set<string>>,
  key: number,
  id: string,
  add: boolean
): void {
  let bucket = cells.get(key);
  if (add) {
    if (!bucket) cells.set(key, (bucket = new Set()));
    bucket.add(id);
    return;
  }
  if (!bucket) return;
  bucket.delete(id);
  if (bucket.size === 0) cells.delete(key);
}

function toggleSpanCells(
  cells: Map<number, Set<string>>,
  id: string,
  span: Span,
  add: boolean
): void {
  const [x0, y0, x1, y1] = span;
  for (let cx = x0; cx <= x1; cx++) {
    for (let cy = y0; cy <= y1; cy++) {
      toggleSingleCell(cells, cellKey(cx, cy), id, add);
    }
  }
}

function collectColumnIds(
  cells: Map<number, Set<string>>,
  cx: number,
  ySpan: [number, number],
  out: Set<string>
): void {
  const [y0, y1] = ySpan;
  for (let cy = y0; cy <= y1; cy++) {
    const bucket = cells.get(cellKey(cx, cy));
    if (!bucket) continue;
    for (const id of bucket) out.add(id);
  }
}

export function createSpatialIndex(): SpatialIndex {
  const cells = new Map<number, Set<string>>();
  const itemSpan = new Map<string, Span>();

  return {
    upsert(id: string, bounds: Bounds) {
      const next = spanFromBounds(bounds);
      const prev = itemSpan.get(id);
      if (prev) {
        if (
          prev[0] === next[0] &&
          prev[1] === next[1] &&
          prev[2] === next[2] &&
          prev[3] === next[3]
        )
          return;
        toggleSpanCells(cells, id, prev, false);
      }
      itemSpan.set(id, next);
      toggleSpanCells(cells, id, next, true);
    },
    remove(id: string) {
      const prev = itemSpan.get(id);
      if (!prev) return;
      toggleSpanCells(cells, id, prev, false);
      itemSpan.delete(id);
    },
    queryRect(bounds: Bounds, out: Set<string>) {
      out.clear();
      const [x0, y0, x1, y1] = spanFromBounds(bounds);
      for (let cx = x0; cx <= x1; cx++) {
        collectColumnIds(cells, cx, [y0, y1], out);
      }
    },
    queryPoint(x: number, y: number, out: Set<string>) {
      out.clear();
      const bucket = cells.get(cellKey(cellCoord(x), cellCoord(y)));
      if (bucket) for (const id of bucket) out.add(id);
    },
    clear: () => (cells.clear(), itemSpan.clear()),
  };
}
