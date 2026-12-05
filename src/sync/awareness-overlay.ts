/**
 * PixiJS overlay rendering for remote user cursors and remote selection outlines.
 */
import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { CanvasApp } from '../render/app.ts';
import type { SceneController } from '../render/scene.ts';
import { getContrastInk, parseHexColor } from '../render/shapes/utils.ts';

/** Decoded presence record for an online or local collaborator. */
export interface AwarenessUser {
  clientId: number;
  name: string;
  color: string;
  cursor: { x: number; y: number } | null;
  selection: string[];
  isLocal: boolean;
}

interface RemoteCursorView {
  container: Container;
  pointer: Graphics;
  pill: Graphics;
  label: Text;
  prevName: string;
  prevColor: string;
  worldX: number;
  worldY: number;
  targetX: number;
  targetY: number;
}

/** Screen-space overlay controller for remote collaborator cursors and selection tags. */
export interface AwarenessOverlay {
  repositionCursors(users: AwarenessUser[]): void;
  syncCursors(users: AwarenessUser[]): void;
  drawSelections(users: AwarenessUser[]): void;
  destroy(): void;
}

function createSelectionTag(overlay: Container): { bg: Graphics; text: Text } {
  const bg = new Graphics();
  const text = new Text({
    text: '',
    style: new TextStyle({
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      fontSize: 11,
      fontWeight: '600',
      fill: 0xffffff,
    }),
  });
  overlay.addChild(bg, text);
  return { bg, text };
}

function createCursorView(name: string, worldX: number, worldY: number): RemoteCursorView {
  const container = new Container();
  const pointer = new Graphics();
  const pill = new Graphics();
  const label = new Text({
    text: name,
    style: new TextStyle({
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      fontSize: 12,
      fontWeight: '500',
      fill: 0xffffff,
    }),
  });
  label.position.set(18, 17);
  container.addChild(pointer, pill, label);
  return {
    container,
    pointer,
    pill,
    label,
    prevName: '',
    prevColor: '',
    worldX,
    worldY,
    targetX: worldX,
    targetY: worldY,
  };
}

function paintCursorBadge(view: RemoteCursorView, name: string, colorHex: string): void {
  view.prevName = name;
  view.prevColor = colorHex;
  const colorNum = parseHexColor(colorHex, 0x2563eb);
  view.pointer.clear();
  view.pointer
    .poly([0, 0, 15, 7, 7, 15], true)
    .fill({ color: colorNum })
    .stroke({ color: 0xffffff, width: 1.5 });
  view.label.text = name;
  view.label.style.fill = getContrastInk(colorHex);
  view.pill.clear();
  view.pill
    .roundRect(12, 14, Math.max(36, view.label.width + 14), 22, 999)
    .fill({ color: colorNum })
    .stroke({ color: 0xffffff, width: 1.5 });
}

interface OverlayLayers {
  canvasApp: CanvasApp;
  scene?: SceneController;
  selectionOverlay: Container;
  selectionGfx: Graphics;
  selectionTagPool: Array<{ bg: Graphics; text: Text }>;
  cursorLayer: Container;
  cursorViews: Map<number, RemoteCursorView>;
}

function drawSelectionsForUser(
  layers: OverlayLayers,
  user: AwarenessUser,
  startIdx: number
): number {
  if (!layers.scene) return startIdx;
  let tagIdx = startIdx;
  const colorNum = parseHexColor(user.color, 0x2563eb);
  const inkNum = getContrastInk(user.color);

  for (const objId of user.selection) {
    const b = layers.scene.getObjectBounds(objId);
    if (!b) continue;
    const tl = layers.canvasApp.worldToScreen(b.x, b.y);
    const br = layers.canvasApp.worldToScreen(b.x + b.w, b.y + b.h);
    layers.selectionGfx
      .rect(tl.x - 2, tl.y - 2, Math.max(8, br.x - tl.x) + 4, Math.max(8, br.y - tl.y) + 4)
      .stroke({ color: colorNum, width: 2, alpha: 0.9 });

    const tag = layers.selectionTagPool[tagIdx] ?? createSelectionTag(layers.selectionOverlay);
    if (!layers.selectionTagPool[tagIdx]) layers.selectionTagPool.push(tag);
    tagIdx++;
    tag.text.text = user.name;
    tag.text.style.fill = inkNum;
    tag.text.position.set(tl.x + 2, tl.y - 19);
    tag.text.visible = true;
    tag.bg.clear();
    tag.bg.roundRect(tl.x - 2, tl.y - 21, Math.max(24, tag.text.width + 10), 17, 4).fill({
      color: colorNum,
      alpha: 0.95,
    });
    tag.bg.visible = true;
  }
  return tagIdx;
}

function syncCursorViews(layers: OverlayLayers, users: AwarenessUser[]): void {
  const activeIds = new Set<number>();
  for (const user of users) {
    if (user.isLocal || !user.cursor) continue;
    activeIds.add(user.clientId);
    let view = layers.cursorViews.get(user.clientId);
    if (!view) {
      view = createCursorView(user.name, user.cursor.x, user.cursor.y);
      layers.cursorLayer.addChild(view.container);
      layers.cursorViews.set(user.clientId, view);
    }
    view.targetX = user.cursor.x;
    view.targetY = user.cursor.y;
    if (view.prevName !== user.name || view.prevColor !== user.color) {
      paintCursorBadge(view, user.name, user.color);
    }
  }
  for (const [id, view] of layers.cursorViews.entries()) {
    if (!activeIds.has(id)) {
      layers.cursorLayer.removeChild(view.container);
      view.container.destroy({ children: true });
      layers.cursorViews.delete(id);
    }
  }
}

function tickCursorViews(layers: OverlayLayers, canvasApp: CanvasApp): void {
  for (const view of layers.cursorViews.values()) {
    const dx = view.targetX - view.worldX;
    const dy = view.targetY - view.worldY;
    if (Math.abs(dx) < 0.15 && Math.abs(dy) < 0.15) {
      if (dx === 0 && dy === 0) continue;
      view.worldX = view.targetX;
      view.worldY = view.targetY;
    } else {
      view.worldX += dx * 0.35;
      view.worldY += dy * 0.35;
    }
    const screen = canvasApp.worldToScreen(view.worldX, view.worldY);
    view.container.position.set(screen.x, screen.y);
  }
}

/** Creates the remote cursor and selection overlay layers mounted on `canvasApp.overlayLayer`. */
export function createAwarenessOverlay(
  canvasApp: CanvasApp,
  scene?: SceneController
): AwarenessOverlay {
  const layers: OverlayLayers = {
    canvasApp,
    scene,
    selectionOverlay: new Container(),
    selectionGfx: new Graphics(),
    selectionTagPool: [],
    cursorLayer: new Container(),
    cursorViews: new Map(),
  };
  layers.selectionOverlay.addChild(layers.selectionGfx);
  canvasApp.overlayLayer.addChild(layers.selectionOverlay, layers.cursorLayer);

  const drawSelections = (users: AwarenessUser[]): void => {
    layers.selectionGfx.clear();
    for (const tag of layers.selectionTagPool) {
      tag.bg.visible = false;
      tag.text.visible = false;
    }
    if (!scene) return;
    let tagIdx = 0;
    for (const user of users) {
      if (!user.isLocal && user.selection.length > 0) {
        tagIdx = drawSelectionsForUser(layers, user, tagIdx);
      }
    }
  };

  const repositionCursors = (users: AwarenessUser[]): void => {
    for (const view of layers.cursorViews.values()) {
      const screen = canvasApp.worldToScreen(view.worldX, view.worldY);
      view.container.position.set(screen.x, screen.y);
    }
    drawSelections(users);
  };
  const stepCursorInterpolation = (): void => tickCursorViews(layers, canvasApp);
  canvasApp.app.ticker.add(stepCursorInterpolation);

  return {
    repositionCursors,
    syncCursors: (users) => {
      syncCursorViews(layers, users);
      repositionCursors(users);
    },
    drawSelections,
    destroy() {
      canvasApp.app.ticker.remove(stepCursorInterpolation);
      for (const view of layers.cursorViews.values()) view.container.destroy({ children: true });
      layers.cursorViews.clear();
      canvasApp.overlayLayer.removeChild(layers.selectionOverlay, layers.cursorLayer);
      layers.selectionOverlay.destroy({ children: true });
      layers.cursorLayer.destroy({ children: true });
    },
  };
}
