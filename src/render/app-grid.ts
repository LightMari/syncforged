/**
 * Adaptive world grid drawing and pointer pan/zoom bindings for `CanvasApp`.
 */
import type { Application, Container, Graphics } from 'pixi.js';
import { GRID_SPACING, MAX_ZOOM, MIN_ZOOM } from '../constants.ts';
import { getThemeTokens } from '../tokens.ts';

function computeAdaptiveGridStep(zoom: number): number {
  let step = GRID_SPACING;
  while (step * zoom < 16) step *= 2;
  while (step * zoom > 96) step /= 2;
  return step;
}

interface GridStrokeParams {
  gfx: Graphics;
  width: number;
  height: number;
  stepScreen: number;
  camX: number;
  camY: number;
}

function strokeGridLines(p: GridStrokeParams): void {
  const startX = ((p.camX % p.stepScreen) + p.stepScreen) % p.stepScreen;
  const startY = ((p.camY % p.stepScreen) + p.stepScreen) % p.stepScreen;
  for (let x = startX; x <= p.width; x += p.stepScreen) p.gfx.moveTo(x, 0).lineTo(x, p.height);
  for (let y = startY; y <= p.height; y += p.stepScreen) p.gfx.moveTo(0, y).lineTo(p.width, y);
}

/** Redraws minor grid lines, major grid lines, and origin crosshairs in screen coordinates. */
export function drawCanvasGrid(
  gridLayer: Graphics,
  app: Application,
  world: Container,
  visible: boolean
): void {
  gridLayer.clear();
  if (!visible) return;

  const width = app.screen.width;
  const height = app.screen.height;
  const zoom = world.scale.x;
  const camX = world.position.x;
  const camY = world.position.y;
  const tokens = getThemeTokens();
  const screenStep = computeAdaptiveGridStep(zoom) * zoom;

  strokeGridLines({ gfx: gridLayer, width, height, stepScreen: screenStep, camX, camY });
  gridLayer.stroke({ color: tokens.gridMinorNum, width: 1, alpha: 0.7 });

  const majorScreenStep = screenStep * 4;
  if (majorScreenStep >= 48) {
    strokeGridLines({ gfx: gridLayer, width, height, stepScreen: majorScreenStep, camX, camY });
    gridLayer.stroke({ color: tokens.gridMajorNum, width: 1, alpha: 0.85 });
  }

  if (camX >= -20 && camX <= width + 20 && camY >= -20 && camY <= height + 20) {
    gridLayer
      .moveTo(camX - 10, camY)
      .lineTo(camX + 10, camY)
      .moveTo(camX, camY - 10)
      .lineTo(camX, camY + 10)
      .stroke({ color: tokens.gridOriginNum, width: 1, alpha: 0.9 });
  }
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

function createPanHandlers(
  app: Application,
  world: Container,
  onCameraUpdated: () => void,
  state: { spaceDown: boolean; panning: boolean; panPointerId: number | null }
) {
  let lastPanX = 0;
  let lastPanY = 0;
  const onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 1 && !(e.button === 0 && state.spaceDown)) return;
    state.panning = true;
    state.panPointerId = e.pointerId;
    lastPanX = e.clientX;
    lastPanY = e.clientY;
    app.canvas.style.cursor = 'grabbing';
    app.canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
    e.stopPropagation();
  };
  const onPointerMove = (e: PointerEvent): void => {
    if (!state.panning || e.pointerId !== state.panPointerId) return;
    world.position.set(
      world.position.x + e.clientX - lastPanX,
      world.position.y + e.clientY - lastPanY
    );
    lastPanX = e.clientX;
    lastPanY = e.clientY;
    onCameraUpdated();
    e.stopPropagation();
  };
  const endPan = (e: PointerEvent): void => {
    if (!state.panning || e.pointerId !== state.panPointerId) return;
    state.panning = false;
    state.panPointerId = null;
    if (app.canvas.hasPointerCapture(e.pointerId)) app.canvas.releasePointerCapture(e.pointerId);
    app.canvas.style.cursor = state.spaceDown ? 'grab' : '';
    e.stopPropagation();
  };
  return { onPointerDown, onPointerMove, endPan };
}

/** Attaches Space+Drag, middle-mouse pan, and wheel zoom listeners to the Pixi canvas. */
export function bindCanvasCameraInput(
  app: Application,
  world: Container,
  onCameraUpdated: () => void
): { isSpacePressed: () => boolean; destroy: () => void } {
  const state = { spaceDown: false, panning: false, panPointerId: null as number | null };
  const { onPointerDown, onPointerMove, endPan } = createPanHandlers(
    app,
    world,
    onCameraUpdated,
    state
  );
  const onWheel = (e: WheelEvent): void => handleWheelZoom(e, app, world, onCameraUpdated);
  const onAuxClick = (e: MouseEvent): void => {
    if (e.button === 1) e.preventDefault();
  };

  const unbindKeys = bindPanKeyHandlers(app, state);
  app.canvas.addEventListener('pointerdown', onPointerDown, { capture: true });
  app.canvas.addEventListener('pointermove', onPointerMove, { capture: true });
  app.canvas.addEventListener('pointerup', endPan, { capture: true });
  app.canvas.addEventListener('pointercancel', endPan, { capture: true });
  app.canvas.addEventListener('wheel', onWheel, { passive: false });
  app.canvas.addEventListener('auxclick', onAuxClick);

  return {
    isSpacePressed: () => state.spaceDown || state.panning,
    destroy: () => {
      unbindKeys();
      app.canvas.removeEventListener('pointerdown', onPointerDown, { capture: true });
      app.canvas.removeEventListener('pointermove', onPointerMove, { capture: true });
      app.canvas.removeEventListener('pointerup', endPan, { capture: true });
      app.canvas.removeEventListener('pointercancel', endPan, { capture: true });
      app.canvas.removeEventListener('wheel', onWheel);
      app.canvas.removeEventListener('auxclick', onAuxClick);
    },
  };
}
