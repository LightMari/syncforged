import { Container } from 'pixi.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createObject, getObjectSnapshot, updateObject } from '../src/doc/api.ts';
import { doc, objects, order } from '../src/doc/schema.ts';
import type { CanvasApp } from '../src/render/app.ts';
import { applyViewportCulling, getViewportWorldBounds } from '../src/render/culling.ts';
import { getContrastInk, parseHexColor } from '../src/render/shapes/utils.ts';
import {
  autoReparentMovedObjects,
  computeMultiBounds,
  computeResizedBox,
  resolveBoundsForSnap,
  resolveGroupAncestor,
  rotatePoint,
  selectInMarquee,
} from '../src/tools/select-math.ts';
import { collectViewportSnapTargets, computeMoveSnap } from '../src/tools/snapping.ts';
import type { ToolContext } from '../src/tools/types.ts';

function resetBoard(): void {
  doc.transact(() => {
    objects.clear();
    if (order.length > 0) order.delete(0, order.length);
  });
}

function makeFakeCanvasApp(width = 1000, height = 800, zoom = 2, panX = 100, panY = 50): CanvasApp {
  return {
    app: { screen: { width, height } },
    screenToWorld: (sx: number, sy: number) => ({
      x: (sx - panX) / zoom,
      y: (sy - panY) / zoom,
    }),
  } as unknown as CanvasApp;
}

function makeFakeToolCtx(canvasApp: CanvasApp): ToolContext {
  const selected = new Set<string>();
  return {
    canvasApp,
    scene: {
      getObjectBounds: (id: string) => {
        const s = getObjectSnapshot(id);
        return s ? { x: s.x, y: s.y, w: s.w, h: s.h } : null;
      },
      hitTestFrameAt: (wx: number, wy: number, excludeIds: Set<string>) => {
        for (const [id, map] of objects.entries()) {
          if (excludeIds.has(id)) continue;
          if (map.get('type') !== 'frame') continue;
          const x = Number(map.get('x'));
          const y = Number(map.get('y'));
          const w = Number(map.get('w'));
          const h = Number(map.get('h'));
          if (wx >= x && wx <= x + w && wy >= y && wy <= y + h) return id;
        }
        return null;
      },
    } as unknown as ToolContext['scene'],
    getSelectedIds: () => Array.from(selected),
    setSelection: vi.fn(),
    getActiveColor: () => '#2563EB',
    getUserName: () => 'Tester',
    setTool: vi.fn(),
    openNoteEditor: vi.fn(),
  } as unknown as ToolContext;
}

describe('Culling, snapping, select-math, and color utilities', () => {
  beforeEach(() => {
    resetBoard();
  });

  it('computes viewport bounds and toggles container visibility accurately', () => {
    const app = makeFakeCanvasApp(800, 600, 1, 0, 0);
    const vp = getViewportWorldBounds(app, 48);
    expect(vp).toEqual({ x: -48, y: -48, w: 896, h: 696 });

    const insideContainer = new Container();
    const outsideContainer = new Container();
    const stats = applyViewportCulling(
      app,
      [
        { container: insideContainer, bounds: { x: 100, y: 100, w: 120, h: 80 } },
        { container: outsideContainer, bounds: { x: 2000, y: 2000, w: 100, h: 100 } },
      ],
      48
    );

    expect(stats).toEqual({ total: 2, visible: 1 });
    expect(insideContainer.visible).toBe(true);
    expect(outsideContainer.visible).toBe(false);
  });

  it('collects viewport snap targets and computes x/y guides', () => {
    const app = makeFakeCanvasApp(1200, 900, 1, 0, 0);
    const targetId = createObject({
      type: 'rect',
      x: 200,
      y: 200,
      w: 100,
      h: 80,
      color: '#2563EB',
    });
    const skippedGroup = createObject({
      type: 'group',
      x: 200,
      y: 200,
      w: 100,
      h: 80,
      color: '#2563EB',
    });
    const offscreen = createObject({
      type: 'rect',
      x: 5000,
      y: 5000,
      w: 100,
      h: 80,
      color: '#2563EB',
    });

    const targets = collectViewportSnapTargets(app, new Set(['other']));
    expect(targets.map((t) => t.id)).toEqual([targetId]);
    expect(targets.find((t) => t.id === skippedGroup)).toBeUndefined();
    expect(targets.find((t) => t.id === offscreen)).toBeUndefined();

    const snapped = computeMoveSnap({ x: 203, y: 197, w: 80, h: 60 }, targets, 8);
    expect(snapped.dx).toBe(-3);
    expect(snapped.dy).toBe(3);
    expect(snapped.guides).toHaveLength(2);

    const far = computeMoveSnap({ x: 800, y: 800, w: 40, h: 40 }, targets, 8);
    expect(far).toEqual({ dx: 0, dy: 0, guides: [] });
  });

  it('handles rotation, resize corners/aspect/center, marquee, group ancestors, and auto-reparent', () => {
    const app = makeFakeCanvasApp(1000, 800, 1, 0, 0);
    const ctx = makeFakeToolCtx(app);

    expect(rotatePoint({ x: 10, y: 0 }, { x: 0, y: 0 }, 0)).toEqual({ x: 10, y: 0 });
    const rot90 = rotatePoint({ x: 10, y: 0 }, { x: 0, y: 0 }, 90);
    expect(rot90.x).toBeCloseTo(0, 5);
    expect(rot90.y).toBeCloseTo(10, 5);

    const frameId = createObject({ type: 'frame', x: 100, y: 100, w: 400, h: 400, color: '#FFF' });
    const groupId = createObject({ type: 'group', x: 120, y: 120, w: 100, h: 80, color: '#FFF' });
    const r1 = createObject({
      type: 'rect',
      x: 130,
      y: 130,
      w: 80,
      h: 60,
      color: '#2563EB',
      parentId: groupId,
    });
    const arrow = createObject({ type: 'arrow', x: 0, y: 0, w: 50, h: 20, color: '#111' });

    expect(resolveBoundsForSnap(arrow)).toBeUndefined();
    expect(resolveBoundsForSnap(r1)).toEqual({ x: 130, y: 130, w: 80, h: 60 });
    expect(resolveGroupAncestor(r1)).toBe(groupId);

    expect(computeMultiBounds(['missing'], ctx)).toBeNull();
    expect(computeMultiBounds([r1, frameId], ctx)).toEqual({ x: 100, y: 100, w: 400, h: 400 });

    const resizedNW = computeResizedBox({
      orig: { x: 100, y: 100, w: 80, h: 40 },
      handle: 'nw',
      dx: -20,
      dy: -10,
      keepAspect: true,
      fromCenter: false,
    });
    expect(resizedNW.w).toBe(100);
    expect(resizedNW.h).toBe(50);

    const resizedSCenter = computeResizedBox({
      orig: { x: 100, y: 100, w: 80, h: 40 },
      handle: 's',
      dx: 0,
      dy: 20,
      keepAspect: true,
      fromCenter: true,
    });
    expect(resizedSCenter.h).toBe(80);
    expect(resizedSCenter.w).toBe(160);

    expect(selectInMarquee(ctx, { sx1: 110, sy1: 110, sx2: 230, sy2: 230 })).toContain(groupId);

    updateObject(r1, { parentId: null });
    autoReparentMovedObjects([r1, arrow], ctx);
    expect(getObjectSnapshot(r1)?.parentId).toBe(frameId);
  });

  it('parses valid and fallback hex colors and contrast ink', () => {
    expect(parseHexColor('#2563eb')).toBe(0x2563eb);
    expect(parseHexColor('bad', 0x123456)).toBe(0x123456);
    expect(getContrastInk('#FFFFFF')).toBe(0x171717);
    expect(getContrastInk('#111827')).toBe(0xfafafa);
    expect(getContrastInk('invalid')).toBe(0x171717);
  });
});
