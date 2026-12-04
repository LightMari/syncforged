import { deleteObject } from '../doc/api.ts';
import type { CanvasApp } from '../render/app.ts';
import type { SceneController } from '../render/scene.ts';
import { createArrowTool } from './arrow.ts';
import { createDeleteTool } from './delete.ts';
import { createEllipseTool } from './ellipse.ts';
import { createNoteTool } from './note.ts';
import { createPenTool } from './pen.ts';
import { createRectTool } from './rect.ts';
import { createSelectTool } from './select.ts';
import type { ToolContext, ToolHandler, ToolId } from './types.ts';

export interface ToolManager {
  getActiveTool(): ToolId;
  setActiveTool(tool: ToolId): void;
  getActiveColor(): string;
  setActiveColor(color: string): void;
  getSelectedId(): string | null;
  setSelectedId(id: string | null): void;
  onToolChange(listener: (tool: ToolId) => void): () => void;
  onColorChange(listener: (color: string) => void): () => void;
  onSelectionChange(listener: (id: string | null) => void): () => void;
  destroy(): void;
}

export interface ToolManagerDeps {
  canvasApp: CanvasApp;
  scene: SceneController;
  initialColor: string;
  getUserName(): string;
  openNoteEditor(id: string): void;
  closeNoteEditor(): void;
}

export function createToolManager(deps: ToolManagerDeps): ToolManager {
  const { canvasApp, scene } = deps;

  let activeToolId: ToolId = 'select';
  let activeColor = deps.initialColor;
  let selectedId: string | null = null;
  let activePointerId: number | null = null;

  const toolListeners = new Set<(tool: ToolId) => void>();
  const colorListeners = new Set<(color: string) => void>();
  const selectionListeners = new Set<(id: string | null) => void>();

  const ctx: ToolContext = {
    canvasApp,
    scene,
    getActiveColor: () => activeColor,
    setActiveColor,
    getSelectedId: () => selectedId,
    setSelectedId,
    getActiveTool: () => activeToolId,
    setActiveTool,
    openNoteEditor: deps.openNoteEditor,
    closeNoteEditor: deps.closeNoteEditor,
    getUserName: deps.getUserName,
  };

  const tools: Record<ToolId, ToolHandler> = {
    select: createSelectTool(ctx),
    note: createNoteTool(ctx),
    rect: createRectTool(ctx),
    ellipse: createEllipseTool(ctx),
    arrow: createArrowTool(ctx),
    pen: createPenTool(ctx),
    delete: createDeleteTool(ctx),
  };

  function applyCursor(): void {
    if (!canvasApp.isSpacePressed()) {
      canvasApp.app.canvas.style.cursor = tools[activeToolId].cursor;
    }
  }

  function setActiveTool(tool: ToolId): void {
    if (tool === activeToolId) return;
    tools[activeToolId].onDeactivate?.();
    activeToolId = tool;
    activePointerId = null;
    if (tool !== 'select') {
      deps.closeNoteEditor();
    }
    tools[activeToolId].onActivate?.();
    applyCursor();
    for (const listener of toolListeners) {
      listener(tool);
    }
  }

  function setActiveColor(color: string): void {
    activeColor = color;
    for (const listener of colorListeners) {
      listener(color);
    }
  }

  function setSelectedId(id: string | null): void {
    if (id === selectedId) return;
    selectedId = id;
    tools.select.refreshOverlay?.();
    for (const listener of selectionListeners) {
      listener(id);
    }
  }

  function canvasWorldCoords(e: PointerEvent): { x: number; y: number } {
    const rect = canvasApp.app.canvas.getBoundingClientRect();
    return canvasApp.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
  }

  function onPointerDown(e: PointerEvent): void {
    if (e.button !== 0 || canvasApp.isSpacePressed()) return;
    deps.closeNoteEditor();
    activePointerId = e.pointerId;
    if (!canvasApp.app.canvas.hasPointerCapture(e.pointerId)) {
      canvasApp.app.canvas.setPointerCapture(e.pointerId);
    }
    const pt = canvasWorldCoords(e);
    tools[activeToolId].onPointerDown(e, pt.x, pt.y);
  }

  function onPointerMove(e: PointerEvent): void {
    if (canvasApp.isSpacePressed()) return;
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    const pt = canvasWorldCoords(e);
    tools[activeToolId].onPointerMove(e, pt.x, pt.y);
  }

  function onPointerUp(e: PointerEvent): void {
    if (activePointerId !== e.pointerId) return;
    activePointerId = null;
    if (canvasApp.app.canvas.hasPointerCapture(e.pointerId)) {
      canvasApp.app.canvas.releasePointerCapture(e.pointerId);
    }
    const pt = canvasWorldCoords(e);
    tools[activeToolId].onPointerUp(e, pt.x, pt.y);
  }

  function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'TEXTAREA' || tag === 'INPUT' || target.isContentEditable;
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (isEditableTarget(e.target)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const key = e.key.toLowerCase();
    if (key === 'v' || key === '1') setActiveTool('select');
    else if (key === 'n' || key === '2') setActiveTool('note');
    else if (key === 'r' || key === '3') setActiveTool('rect');
    else if (key === 'o' || key === '4') setActiveTool('ellipse');
    else if (key === 'a' || key === '5') setActiveTool('arrow');
    else if (key === 'p' || key === '6') setActiveTool('pen');
    else if (key === 'x' || key === '7') setActiveTool('delete');
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (selectedId) {
        const toDelete = selectedId;
        setSelectedId(null);
        deleteObject(toDelete);
      }
    } else if (e.key === 'Escape') {
      setSelectedId(null);
      setActiveTool('select');
    }
  }

  const unsubCamera = canvasApp.onCameraChange(() => {
    tools.select.refreshOverlay?.();
  });

  const unsubScene = scene.onAfterSync(() => {
    if (selectedId && !scene.getObjectBounds(selectedId)) {
      setSelectedId(null);
    } else {
      tools.select.refreshOverlay?.();
    }
  });

  canvasApp.app.canvas.addEventListener('pointerdown', onPointerDown);
  canvasApp.app.canvas.addEventListener('pointermove', onPointerMove);
  canvasApp.app.canvas.addEventListener('pointerup', onPointerUp);
  canvasApp.app.canvas.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKeyDown);

  applyCursor();

  return {
    getActiveTool: () => activeToolId,
    setActiveTool,
    getActiveColor: () => activeColor,
    setActiveColor,
    getSelectedId: () => selectedId,
    setSelectedId,
    onToolChange(listener) {
      toolListeners.add(listener);
      return () => toolListeners.delete(listener);
    },
    onColorChange(listener) {
      colorListeners.add(listener);
      return () => colorListeners.delete(listener);
    },
    onSelectionChange(listener) {
      selectionListeners.add(listener);
      return () => selectionListeners.delete(listener);
    },
    destroy() {
      unsubCamera();
      unsubScene();
      canvasApp.app.canvas.removeEventListener('pointerdown', onPointerDown);
      canvasApp.app.canvas.removeEventListener('pointermove', onPointerMove);
      canvasApp.app.canvas.removeEventListener('pointerup', onPointerUp);
      canvasApp.app.canvas.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      for (const tool of Object.values(tools)) {
        tool.onDeactivate?.();
      }
    },
  };
}
