import type { CanvasApp } from '../render/app.ts';
import type { SceneController } from '../render/scene.ts';
import { createArrowTool } from './arrow.ts';
import { createDeleteTool } from './delete.ts';
import { createEllipseTool } from './ellipse.ts';
import { createFrameTool } from './frame.ts';
import { createLineTool } from './line.ts';
import { createNoteTool } from './note.ts';
import { createPenTool } from './pen.ts';
import { createRectTool } from './rect.ts';
import { createSelectTool } from './select.ts';
import { bindToolKeyboardShortcuts } from './shortcuts.ts';
import { createTextTool } from './text.ts';
import type { ToolContext, ToolHandler, ToolId } from './types.ts';

export interface ToolManager {
  getActiveTool(): ToolId;
  setActiveTool(tool: ToolId): void;
  getActiveColor(): string;
  setActiveColor(color: string): void;
  getSelectedId(): string | null;
  setSelectedId(id: string | null): void;
  getSelectedIds(): string[];
  setSelectedIds(ids: string[]): void;
  toggleSelectedId(id: string): void;
  onToolChange(listener: (tool: ToolId) => void): () => void;
  onColorChange(listener: (color: string) => void): () => void;
  onSelectionChange(listener: (ids: string[]) => void): () => void;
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

function buildToolMap(ctx: ToolContext): Record<ToolId, ToolHandler> {
  return {
    select: createSelectTool(ctx),
    frame: createFrameTool(ctx),
    note: createNoteTool(ctx),
    rect: createRectTool(ctx),
    ellipse: createEllipseTool(ctx),
    line: createLineTool(ctx),
    arrow: createArrowTool(ctx),
    text: createTextTool(ctx),
    pen: createPenTool(ctx),
    delete: createDeleteTool(ctx),
  };
}

function createPointerDispatch(opts: {
  canvasApp: CanvasApp;
  closeNoteEditor: () => void;
  getTool: () => ToolHandler;
}): () => void {
  let activePointerId: number | null = null;
  const toWorld = (e: PointerEvent): { x: number; y: number } => {
    const rect = opts.canvasApp.app.canvas.getBoundingClientRect();
    return opts.canvasApp.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
  };
  const onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || opts.canvasApp.isSpacePressed()) return;
    opts.closeNoteEditor();
    activePointerId = e.pointerId;
    if (!opts.canvasApp.app.canvas.hasPointerCapture(e.pointerId)) {
      opts.canvasApp.app.canvas.setPointerCapture(e.pointerId);
    }
    const pt = toWorld(e);
    opts.getTool().onPointerDown(e, pt.x, pt.y);
  };
  const onPointerMove = (e: PointerEvent): void => {
    if (opts.canvasApp.isSpacePressed()) return;
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    const pt = toWorld(e);
    opts.getTool().onPointerMove(e, pt.x, pt.y);
  };
  const onPointerUp = (e: PointerEvent): void => {
    if (activePointerId !== e.pointerId) return;
    activePointerId = null;
    if (opts.canvasApp.app.canvas.hasPointerCapture(e.pointerId)) {
      opts.canvasApp.app.canvas.releasePointerCapture(e.pointerId);
    }
    const pt = toWorld(e);
    opts.getTool().onPointerUp(e, pt.x, pt.y);
  };
  const canvas = opts.canvasApp.app.canvas;
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  return () => {
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
  };
}

function wireToolSubscriptions(opts: {
  canvasApp: CanvasApp;
  scene: SceneController;
  getSelectedIds: () => string[];
  setSelectedIds: (ids: string[]) => void;
  refreshOverlay: () => void;
}): () => void {
  const unsubCam = opts.canvasApp.onCameraChange(opts.refreshOverlay);
  const unsubScene = opts.scene.onAfterSync(() => {
    const sel = opts.getSelectedIds();
    const alive = sel.filter((id) => Boolean(opts.scene.getObjectBounds(id)));
    if (alive.length !== sel.length) opts.setSelectedIds(alive);
    else opts.refreshOverlay();
  });
  return () => {
    unsubCam();
    unsubScene();
  };
}

function createSelectionAndToolState(deps: ToolManagerDeps) {
  let activeToolId: ToolId = 'select';
  let activeColor = deps.initialColor;
  let selectedIds: string[] = [];
  const toolListeners = new Set<(tool: ToolId) => void>();
  const colorListeners = new Set<(color: string) => void>();
  const selectionListeners = new Set<(ids: string[]) => void>();
  let toolsMap: Record<ToolId, ToolHandler> | null = null;

  const setSelectedIds = (ids: string[]): void => {
    const deduped = Array.from(new Set(ids));
    if (deduped.length === selectedIds.length && deduped.every((v, idx) => v === selectedIds[idx]))
      return;
    selectedIds = deduped;
    toolsMap?.select.refreshOverlay?.();
    for (const listener of selectionListeners) listener(selectedIds);
  };
  const setActiveTool = (tool: ToolId): void => {
    if (tool === activeToolId || !toolsMap) return;
    toolsMap[activeToolId].onDeactivate?.();
    activeToolId = tool;
    if (tool !== 'select') deps.closeNoteEditor();
    toolsMap[activeToolId].onActivate?.();
    if (!deps.canvasApp.isSpacePressed())
      deps.canvasApp.app.canvas.style.cursor = toolsMap[activeToolId].cursor;
    for (const listener of toolListeners) listener(tool);
  };

  return {
    bindTools: (map: Record<ToolId, ToolHandler>) => {
      toolsMap = map;
      if (!deps.canvasApp.isSpacePressed())
        deps.canvasApp.app.canvas.style.cursor = map[activeToolId].cursor;
    },
    getActiveTool: () => activeToolId,
    setActiveTool,
    getActiveColor: () => activeColor,
    setActiveColor: (c: string) => ((activeColor = c), colorListeners.forEach((l) => l(c))),
    getSelectedId: () => selectedIds[0] ?? null,
    setSelectedId: (id: string | null) => setSelectedIds(id ? [id] : []),
    getSelectedIds: () => selectedIds,
    setSelectedIds,
    toggleSelectedId: (id: string) =>
      setSelectedIds(
        selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]
      ),
    onToolChange: (l: (tool: ToolId) => void) => (
      toolListeners.add(l),
      () => toolListeners.delete(l)
    ),
    onColorChange: (l: (color: string) => void) => (
      colorListeners.add(l),
      () => colorListeners.delete(l)
    ),
    onSelectionChange: (l: (ids: string[]) => void) => (
      selectionListeners.add(l),
      () => selectionListeners.delete(l)
    ),
  };
}

export function createToolManager(deps: ToolManagerDeps): ToolManager {
  const state = createSelectionAndToolState(deps);
  const tools = buildToolMap({
    canvasApp: deps.canvasApp,
    scene: deps.scene,
    getActiveColor: state.getActiveColor,
    setActiveColor: state.setActiveColor,
    getSelectedId: state.getSelectedId,
    setSelectedId: state.setSelectedId,
    getSelectedIds: state.getSelectedIds,
    setSelectedIds: state.setSelectedIds,
    toggleSelectedId: state.toggleSelectedId,
    getActiveTool: state.getActiveTool,
    setActiveTool: state.setActiveTool,
    openNoteEditor: deps.openNoteEditor,
    closeNoteEditor: deps.closeNoteEditor,
    getUserName: deps.getUserName,
  });
  state.bindTools(tools);

  const unsubSync = wireToolSubscriptions({
    canvasApp: deps.canvasApp,
    scene: deps.scene,
    getSelectedIds: state.getSelectedIds,
    setSelectedIds: state.setSelectedIds,
    refreshOverlay: () => tools.select.refreshOverlay?.(),
  });
  const unbindPointer = createPointerDispatch({
    canvasApp: deps.canvasApp,
    closeNoteEditor: deps.closeNoteEditor,
    getTool: () => tools[state.getActiveTool()],
  });
  const unbindKeys = bindToolKeyboardShortcuts({
    canvasApp: deps.canvasApp,
    scene: deps.scene,
    getSelectedIds: state.getSelectedIds,
    setSelectedIds: state.setSelectedIds,
    setActiveTool: state.setActiveTool,
    getUserName: deps.getUserName,
  });

  return {
    ...state,
    destroy: () => {
      unsubSync();
      unbindPointer();
      unbindKeys();
      for (const tool of Object.values(tools)) tool.onDeactivate?.();
    },
  };
}
