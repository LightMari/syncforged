/**
 * Adaptive cached world grid drawing and pointer pan/zoom bindings for `CanvasApp`.
 */
import { Container, Graphics, type Application } from 'pixi.js';
import { GRID_SPACING, MAX_ZOOM, MIN_ZOOM } from '../constants.ts';
import { getThemeTokens } from '../tokens.ts';

export interface CachedGridState {
  root: Container;
  lines: Graphics;
  origin: Graphics;
  cacheKey: string;
  tilePeriod: number;
}

export function createCachedGridLayer(): CachedGridState {
  const root = new Container();
  const lines = new Graphics();
  const origin = new Graphics();
  root.addChild(lines, origin);
  return { root, lines, origin, cacheKey: '', tilePeriod: 128 };
}

function computeAdaptiveGridStep(zoom: number): number {
  let step = GRID_SPACING;
  while (step * zoom < 16) step *= 2;
  while (step * zoom > 96) step /= 2;
  return step;
}

function strokeTiledGrid(gfx: Graphics, spanW: number, spanH: number, stepScreen: number): void {
  for (let x = 0; x <= spanW; x += stepScreen) gfx.moveTo(x, 0).lineTo(x, spanH);
  for (let y = 0; y <= spanH; y += stepScreen) gfx.moveTo(0, y).lineTo(spanW, y);
}

function rebuildGridGeometry(
  grid: CachedGridState,
  width: number,
  height: number,
  screenStep: number
): void {
  const tokens = getThemeTokens();
  const majorStep = screenStep * 4;
  const period = majorStep >= 48 ? majorStep : screenStep;
  grid.tilePeriod = period;
  const spanW = width + period * 2;
  const spanH = height + period * 2;

  grid.lines.clear();
  strokeTiledGrid(grid.lines, spanW, spanH, screenStep);
  grid.lines.stroke({ color: tokens.gridMinorNum, width: 1, alpha: 0.7 });

  if (majorStep >= 48) {
    strokeTiledGrid(grid.lines, spanW, spanH, majorStep);
    grid.lines.stroke({ color: tokens.gridMajorNum, width: 1, alpha: 0.85 });
  }

  grid.origin.clear();
  grid.origin
    .moveTo(-10, 0)
    .lineTo(10, 0)
    .moveTo(0, -10)
    .lineTo(0, 10)
    .stroke({ color: tokens.gridOriginNum, width: 1, alpha: 0.9 });
}

/** Updates grid visibility and translates cached grid tiles O(1) on camera pan. */
export function drawCanvasGrid(
  grid: CachedGridState,
  app: Application,
  world: Container,
  visible: boolean
): void {
  grid.root.visible = visible;
  if (!visible) return;

  const width = app.screen.width;
  const height = app.screen.height;
  const zoom = world.scale.x;
  const camX = world.position.x;
  const camY = world.position.y;
  const tokens = getThemeTokens();
  const screenStep = computeAdaptiveGridStep(zoom) * zoom;
  const key = `${width}|${height}|${screenStep.toFixed(3)}|${tokens.gridMinorNum}`;

  if (key !== grid.cacheKey) {
    grid.cacheKey = key;
    rebuildGridGeometry(grid, width, height, screenStep);
  }

  const period = grid.tilePeriod;
  const offsetX = (((camX % period) + period) % period) - period;
  const offsetY = (((camY % period) + period) % period) - period;
  grid.lines.position.set(offsetX, offsetY);
  grid.origin.visible = camX >= -20 && camX <= width + 20 && camY >= -20 && camY <= height + 20;
  if (grid.origin.visible) grid.origin.position.set(camX, camY);
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable;
}

function handleWheelZoom(
  e: WheelEvent,
  app: Application,
  world: Container,
  onCameraUpdated: () => void
): void {
  e.preventDefault();
  const rect = app.canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const oldZoom = world.scale.x;
  const newZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, oldZoom * Math.exp(-e.deltaY * 0.0014)));
  if (Math.abs(newZoom - oldZoom) < 1e-6) return;
  const wx = (sx - world.position.x) / oldZoom;
  const wy = (sy - world.position.y) / oldZoom;
  world.scale.set(newZoom);
  world.position.set(sx - wx * newZoom, sy - wy * newZoom);
  onCameraUpdated();
}

function bindPanKeyHandlers(
  app: Application,
  state: { spaceDown: boolean; panning: boolean; panPointerId: number | null }
): () => void {
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.code !== 'Space' || isEditableTarget(e.target)) return;
    if (!state.spaceDown) {
      state.spaceDown = true;
      if (!state.panning) app.canvas.style.cursor = 'grab';
    }
    e.preventDefault();
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    if (e.code !== 'Space') return;
    state.spaceDown = false;
    if (!state.panning) app.canvas.style.cursor = '';
  };
  const onBlur = (): void => {
    state.spaceDown = false;
    state.panning = false;
    state.panPointerId = null;
    app.canvas.style.cursor = '';
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  return () => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
  };
}

export function bindCanvasCameraInput(
  app: Application,
  world: Container,
  onCameraUpdated: () => void
): { isSpacePressed: () => boolean; destroy: () => void } {
  const state = { spaceDown: false, panning: false, panPointerId: null as number | null };
  let lastX = 0;
  let lastY = 0;

  const onPointerDown = (e: PointerEvent): void => {
    const isMiddle = e.button === 1;
    const isSpacePan = e.button === 0 && state.spaceDown;
    if (!isMiddle && !isSpacePan) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    state.panning = true;
    state.panPointerId = e.pointerId;
    lastX = e.clientX;
    lastY = e.clientY;
    app.canvas.setPointerCapture(e.pointerId);
    app.canvas.style.cursor = 'grabbing';
  };
  const onPointerMove = (e: PointerEvent): void => {
    if (!state.panning || e.pointerId !== state.panPointerId) return;
    world.position.set(world.position.x + e.clientX - lastX, world.position.y + e.clientY - lastY);
    lastX = e.clientX;
    lastY = e.clientY;
    onCameraUpdated();
  };
  const onPointerUp = (e: PointerEvent): void => {
    if (!state.panning || e.pointerId !== state.panPointerId) return;
    state.panning = false;
    state.panPointerId = null;
    if (app.canvas.hasPointerCapture(e.pointerId)) app.canvas.releasePointerCapture(e.pointerId);
    app.canvas.style.cursor = state.spaceDown ? 'grab' : '';
  };
  const onWheel = (e: WheelEvent): void => handleWheelZoom(e, app, world, onCameraUpdated);

  const unbindKeys = bindPanKeyHandlers(app, state);
  app.canvas.addEventListener('pointerdown', onPointerDown, { capture: true });
  app.canvas.addEventListener('pointermove', onPointerMove);
  app.canvas.addEventListener('pointerup', onPointerUp);
  app.canvas.addEventListener('pointercancel', onPointerUp);
  app.canvas.addEventListener('wheel', onWheel, { passive: false });
  return {
    isSpacePressed: () => state.spaceDown,
    destroy: () => {
      unbindKeys();
      app.canvas.removeEventListener('pointerdown', onPointerDown, { capture: true });
      app.canvas.removeEventListener('pointermove', onPointerMove);
      app.canvas.removeEventListener('pointerup', onPointerUp);
      app.canvas.removeEventListener('pointercancel', onPointerUp);
      app.canvas.removeEventListener('wheel', onWheel);
    },
  };
}
