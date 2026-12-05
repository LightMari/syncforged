/**
 * PixiJS v8 application bootstrap, world camera transforms, and layer hierarchy.
 */
import { Application, BitmapFont, Container } from 'pixi.js';
import { MAX_ZOOM, MIN_ZOOM } from '../constants.ts';
import { getThemeTokens } from '../tokens.ts';
import {
  bindCanvasCameraInput,
  createCachedGridLayer,
  drawCanvasGrid,
  type CachedGridState,
} from './app-grid.ts';

interface CameraState {
  x: number;
  y: number;
  zoom: number;
}

interface Point {
  x: number;
  y: number;
}

export interface CanvasApp {
  app: Application;
  world: Container;
  sceneLayer: Container;
  previewLayer: Container;
  overlayLayer: Container;
  getCamera(): CameraState;
  setCamera(x: number, y: number, zoom: number): void;
  resetCamera(): void;
  zoomBy(factor: number): void;
  zoomToFit(bounds: { x: number; y: number; w: number; h: number } | null): void;
  toggleGrid(): boolean;
  isGridVisible(): boolean;
  screenToWorld(screenX: number, screenY: number): Point;
  worldToScreen(worldX: number, worldY: number): Point;
  isSpacePressed(): boolean;
  onCameraChange(listener: (cam: CameraState) => void): () => void;
  destroy(): void;
}

function computeFitCamera(
  app: Application,
  bounds: { x: number; y: number; w: number; h: number } | null
): CameraState {
  if (!bounds || bounds.w <= 0 || bounds.h <= 0) {
    return { x: app.screen.width * 0.5, y: app.screen.height * 0.5, zoom: 1 };
  }
  const availW = Math.max(200, app.screen.width - 240);
  const availH = Math.max(200, app.screen.height - 240);
  const zoom = Math.min(1.5, Math.max(MIN_ZOOM, Math.min(availW / bounds.w, availH / bounds.h)));
  return {
    x: app.screen.width * 0.5 - (bounds.x + bounds.w / 2) * zoom,
    y: app.screen.height * 0.5 - (bounds.y + bounds.h / 2) * zoom,
    zoom,
  };
}

let bitmapFontInstalled = false;

function ensureSharedBitmapFont(): void {
  if (bitmapFontInstalled) return;
  bitmapFontInstalled = true;
  BitmapFont.install({
    name: 'SyncForgeUI',
    style: {
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      fontSize: 28,
      fontWeight: '500',
      fill: '#ffffff',
    },
  });
}

async function initPixiStage(host: HTMLElement): Promise<{
  app: Application;
  gridLayer: CachedGridState;
  world: Container;
  sceneLayer: Container;
  previewLayer: Container;
  overlayLayer: Container;
}> {
  const app = new Application();
  await app.init({
    resizeTo: host,
    background: getThemeTokens().bgCanvas,
    antialias: false,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    autoDensity: true,
  });
  ensureSharedBitmapFont();
  app.canvas.style.display = 'block';
  app.canvas.style.width = '100%';
  app.canvas.style.height = '100%';
  host.appendChild(app.canvas);

  const gridLayer = createCachedGridLayer();
  const world = new Container({ isRenderGroup: true });
  const sceneLayer = new Container();
  const previewLayer = new Container();
  const overlayLayer = new Container();
  world.addChild(sceneLayer, previewLayer);
  app.stage.addChild(gridLayer.root, world, overlayLayer);
  world.position.set(host.clientWidth * 0.5, host.clientHeight * 0.5);
  return { app, gridLayer, world, sceneLayer, previewLayer, overlayLayer };
}

function buildCameraApi(
  app: Application,
  world: Container,
  redraw: () => void,
  cameraListeners: Set<(cam: CameraState) => void>
) {
  const getCamera = (): CameraState => ({
    x: world.position.x,
    y: world.position.y,
    zoom: world.scale.x,
  });
  const emitCamera = (): void => {
    redraw();
    const cam = getCamera();
    for (const listener of cameraListeners) listener(cam);
  };
  const setCamera = (x: number, y: number, zoom: number): void => {
    world.position.set(x, y);
    world.scale.set(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)));
    emitCamera();
  };
  const zoomBy = (factor: number): void => {
    const cx = app.screen.width * 0.5;
    const cy = app.screen.height * 0.5;
    const oldZoom = world.scale.x;
    const newZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, oldZoom * factor));
    setCamera(
      cx - ((cx - world.position.x) / oldZoom) * newZoom,
      cy - ((cy - world.position.y) / oldZoom) * newZoom,
      newZoom
    );
  };
  return { getCamera, emitCamera, setCamera, zoomBy };
}

function observeThemeRedraw(app: Application, redraw: () => void): () => void {
  const obs = new MutationObserver(() => {
    app.renderer.background.color = getThemeTokens().bgCanvas;
    redraw();
  });
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => obs.disconnect();
}

/** Initializes the PixiJS `Application`, world stage layers, and pan/zoom controls. */
export async function createCanvasApp(host: HTMLElement): Promise<CanvasApp> {
  const { app, gridLayer, world, sceneLayer, previewLayer, overlayLayer } =
    await initPixiStage(host);
  const cameraListeners = new Set<(cam: CameraState) => void>();
  let gridVisible = true;
  const redraw = (): void => drawCanvasGrid(gridLayer, app, world, gridVisible);
  const { getCamera, emitCamera, setCamera, zoomBy } = buildCameraApi(
    app,
    world,
    redraw,
    cameraListeners
  );

  const resizeObserver = new ResizeObserver(redraw);
  resizeObserver.observe(host);
  const unbindTheme = observeThemeRedraw(app, redraw);
  const input = bindCanvasCameraInput(app, world, emitCamera);
  redraw();

  return {
    app,
    world,
    sceneLayer,
    previewLayer,
    overlayLayer,
    getCamera,
    setCamera,
    resetCamera: () => setCamera(app.screen.width * 0.5, app.screen.height * 0.5, 1),
    zoomBy,
    zoomToFit: (bounds) => {
      const next = computeFitCamera(app, bounds);
      setCamera(next.x, next.y, next.zoom);
    },
    toggleGrid: () => ((gridVisible = !gridVisible), redraw(), gridVisible),
    isGridVisible: () => gridVisible,
    screenToWorld: (sx, sy) => ({
      x: (sx - world.position.x) / world.scale.x,
      y: (sy - world.position.y) / world.scale.y,
    }),
    worldToScreen: (wx, wy) => ({
      x: wx * world.scale.x + world.position.x,
      y: wy * world.scale.y + world.position.y,
    }),
    isSpacePressed: input.isSpacePressed,
    onCameraChange: (listener) => (
      cameraListeners.add(listener),
      () => cameraListeners.delete(listener)
    ),
    destroy: () => (
      unbindTheme(),
      resizeObserver.disconnect(),
      input.destroy(),
      app.destroy(true, { children: true })
    ),
  };
}
