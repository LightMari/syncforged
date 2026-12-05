/**
 * Lightweight 2-second outline pulse on Pixi `overlayLayer` for changed catch-up objects.
 */
import { Graphics } from 'pixi.js';
import { getThemeTokens } from '../tokens.ts';
import type { CanvasApp } from './app.ts';
import type { SceneController } from './scene.ts';
import type { Bounds } from './shapes/utils.ts';

export interface HighlightPulse {
  fitAndPulse(ids: readonly string[]): void;
  stop(): void;
  destroy(): void;
}

const PULSE_DURATION_MS = 2000;

function collectUnionBounds(scene: SceneController, ids: readonly string[]): Bounds | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let found = false;

  for (const id of ids) {
    const b = scene.getObjectBounds(id);
    if (!b) continue;
    found = true;
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  return found ? { x: minX, y: minY, w: maxX - minX, h: maxY - minY } : null;
}

function drawHighlightBoxes(
  gfx: Graphics,
  canvasApp: CanvasApp,
  scene: SceneController,
  ids: readonly string[]
): void {
  gfx.clear();
  if (ids.length === 0) return;
  const accent = getThemeTokens().selectionNum;
  for (const id of ids) {
    const b = scene.getObjectBounds(id);
    if (!b) continue;
    const tl = canvasApp.worldToScreen(b.x, b.y);
    const br = canvasApp.worldToScreen(b.x + b.w, b.y + b.h);
    const left = Math.min(tl.x, br.x) - 4;
    const top = Math.min(tl.y, br.y) - 4;
    const width = Math.max(8, Math.abs(br.x - tl.x) + 8);
    const height = Math.max(8, Math.abs(br.y - tl.y) + 8);
    gfx.roundRect(left, top, width, height, 6);
  }
  gfx.stroke({ color: accent, width: 2.5, alpha: 0.95 });
}

export function createHighlightPulse(canvasApp: CanvasApp, scene: SceneController): HighlightPulse {
  const gfx = new Graphics();
  gfx.visible = false;
  canvasApp.overlayLayer.addChild(gfx);

  let activeIds: string[] = [];
  let startedAt = 0;

  const stop = (): void => {
    activeIds = [];
    gfx.clear();
    gfx.visible = false;
  };

  const onTick = (): void => {
    if (!gfx.visible || activeIds.length === 0) return;
    const elapsed = performance.now() - startedAt;
    if (elapsed >= PULSE_DURATION_MS) return stop();
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    gfx.alpha = reduce ? 0.92 : 0.45 + 0.55 * Math.abs(Math.cos((elapsed / 320) * Math.PI));
  };

  const unsubCam = canvasApp.onCameraChange(() => {
    if (gfx.visible && activeIds.length > 0) drawHighlightBoxes(gfx, canvasApp, scene, activeIds);
  });
  canvasApp.app.ticker.add(onTick);

  return {
    fitAndPulse(ids: readonly string[]): void {
      const targetIds = ids.filter((id) => scene.getObjectBounds(id) !== null);
      if (targetIds.length === 0) return;
      const bounds = collectUnionBounds(scene, targetIds);
      if (bounds) canvasApp.zoomToFit(bounds);
      activeIds = targetIds;
      startedAt = performance.now();
      gfx.visible = true;
      gfx.alpha = 1;
      drawHighlightBoxes(gfx, canvasApp, scene, activeIds);
    },
    stop,
    destroy(): void {
      stop();
      unsubCam();
      canvasApp.app.ticker.remove(onTick);
      gfx.destroy();
    },
  };
}
