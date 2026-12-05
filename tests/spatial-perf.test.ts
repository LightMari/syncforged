import type * as Y from 'yjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createObject, updateObject } from '../src/doc/api.ts';
import { doc, objects, order } from '../src/doc/schema.ts';
import type { CanvasApp } from '../src/render/app.ts';
import type { SceneController } from '../src/render/scene.ts';
import { createSpatialIndex } from '../src/render/spatial-index.ts';
import { simplifyStrokePoints } from '../src/tools/pen.ts';
import { hasStructuralLayerChange } from '../src/ui/layers-tree.ts';
import type { PerfMetrics } from '../src/ui/perf-monitor.ts';
import { createQualityGovernor, type QualityTier } from '../src/ui/quality-governor.ts';

function resetDoc(): void {
  doc.transact(() => {
    objects.clear();
    if (order.length > 0) order.delete(0, order.length);
  });
}

function makeMetrics(avgFrameMs: number, samples = 30): PerfMetrics {
  return {
    fps: avgFrameMs > 0 ? 1000 / avgFrameMs : 0,
    avgFrameMs,
    p95FrameMs: avgFrameMs,
    p99FrameMs: avgFrameMs,
    maxFrameMs: avgFrameMs,
    longTaskCount: avgFrameMs > 50 ? 5 : 0,
    remoteUpdatesPerSec: 0,
    samples,
    qualityTier: 'Normal',
  };
}

describe('Spatial index, layer filter, RDP stroke simplify, and quality governor', () => {
  beforeEach(() => resetDoc());

  it('indexes, updates, queries rectangles and points, removes, and clears cells', () => {
    const idx = createSpatialIndex();
    idx.upsert('a', { x: 10, y: 10, w: 100, h: 100 });
    idx.upsert('b', { x: 2000, y: 2000, w: 200, h: 200 });

    const out = new Set<string>();
    idx.queryRect({ x: 0, y: 0, w: 600, h: 600 }, out);
    expect([...out]).toEqual(['a']);

    // Moving 'a' within the same 512px cell keeps membership; moving across cells updates bucket
    idx.upsert('a', { x: 20, y: 20, w: 100, h: 100 });
    idx.upsert('a', { x: 2100, y: 2100, w: 50, h: 50 });
    idx.queryRect({ x: 0, y: 0, w: 600, h: 600 }, out);
    expect(out.size).toBe(0);

    idx.queryPoint(2110, 2110, out);
    expect(out.has('a')).toBe(true);
    expect(out.has('b')).toBe(true);

    idx.remove('a');
    idx.queryPoint(2110, 2110, out);
    expect([...out]).toEqual(['b']);

    idx.clear();
    idx.queryRect({ x: -1000, y: -1000, w: 5000, h: 5000 }, out);
    expect(out.size).toBe(0);
  });

  it('ignores position-only Yjs events and detects structural layer updates', () => {
    const results: boolean[] = [];
    const listener = (events: Y.YEvent<Y.AbstractType<unknown>>[]): void => {
      results.push(hasStructuralLayerChange(events));
    };
    objects.observeDeep(listener);
    try {
      const id = createObject({ type: 'rect', x: 0, y: 0, w: 100, h: 100, createdBy: 'Tester' });
      updateObject(id, { x: 250, y: 350, w: 120, h: 90 });
      updateObject(id, { name: 'Moved Card' });
      updateObject(id, { locked: true });
      expect(results).toEqual([true, false, true, true]);
    } finally {
      objects.unobserveDeep(listener);
    }
  });

  it('simplifies dense collinear points while preserving corners and short strokes', () => {
    expect(simplifyStrokePoints([10, 20])).toEqual([10, 20]);
    expect(simplifyStrokePoints([0, 0, 100, 100])).toEqual([0, 0, 100, 100]);

    // 20 collinear points along y = x -> collapses to endpoints
    const line: number[] = [];
    for (let i = 0; i < 20; i++) line.push(i * 10, i * 10);
    expect(simplifyStrokePoints(line, 1.25)).toEqual([0, 0, 190, 190]);

    // L-bend keeps the corner at (100, 0)
    const corner = [0, 0, 50, 0.1, 100, 0, 100, 50, 100, 100];
    const simplified = simplifyStrokePoints(corner, 1.25);
    expect(simplified).toEqual([0, 0, 100, 0, 100, 100]);
  });

  it('transitions quality governor between Normal, Balanced, Turbo, and back on recovery', () => {
    const resize = vi.fn();
    const renderer = { resolution: 2, resize };
    const canvasApp = {
      app: { screen: { width: 1280, height: 800 }, renderer },
    } as unknown as CanvasApp;
    const setLodDetailEnabled = vi.fn();
    const scene = { setLodDetailEnabled, getObjectCount: () => 500 } as unknown as SceneController;
    const seenTiers: QualityTier[] = [];

    const gov = createQualityGovernor({
      canvasApp,
      scene,
      onTierChange: (tier) => seenTiers.push(tier),
    });

    expect(gov.getTier()).toBe('Normal');
    expect(gov.evaluate(makeMetrics(60, 4))).toBe('Normal');

    // First slow tick warms hysteresis; second switches to Balanced (>24ms, <=42ms)
    expect(gov.evaluate(makeMetrics(30))).toBe('Normal');
    expect(gov.evaluate(makeMetrics(30))).toBe('Balanced');
    expect(setLodDetailEnabled).toHaveBeenLastCalledWith(true);
    expect(resize).toHaveBeenLastCalledWith(1280, 800, 1);

    // Very slow tick triggers Turbo (>42ms) and drops LOD detail on large boards (>=250)
    expect(gov.evaluate(makeMetrics(55))).toBe('Turbo');
    expect(setLodDetailEnabled).toHaveBeenLastCalledWith(false);

    // Four consecutive fast ticks (<15ms) restore Normal
    for (let i = 0; i < 3; i++) expect(gov.evaluate(makeMetrics(10))).toBe('Turbo');
    expect(gov.evaluate(makeMetrics(10))).toBe('Normal');
    expect(setLodDetailEnabled).toHaveBeenLastCalledWith(true);
    expect(seenTiers).toEqual(['Balanced', 'Turbo', 'Normal']);
  });
});
