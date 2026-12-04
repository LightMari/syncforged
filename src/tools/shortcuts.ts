/**
 * Keyboard shortcut dispatch and clipboard helpers for `ToolManager`.
 */
import { ZOOM_STEP_FACTOR } from '../constants.ts';
import {
  bringForward,
  bringToFront,
  deleteObjects,
  duplicateObjects,
  getDescendants,
  getObjectSnapshot,
  getOrderedObjectIds,
  groupObjects,
  moveObjects,
  pasteObjects,
  sendBackward,
  sendToBack,
  ungroupObject,
} from '../doc/api.ts';
import { objects, readObjectSnapshot, type CanvasObjectSnapshot } from '../doc/schema.ts';
import type { CanvasApp } from '../render/app.ts';
import type { SceneController } from '../render/scene.ts';
import type { ToolId } from './types.ts';

export interface ShortcutHost {
  canvasApp: CanvasApp;
  scene: SceneController;
  getSelectedIds(): string[];
  setSelectedIds(ids: string[]): void;
  setActiveTool(tool: ToolId): void;
  getUserName(): string;
}

const TOOL_HOTKEYS: Record<string, ToolId> = {
  v: 'select',
  '1': 'select',
  f: 'frame',
  n: 'note',
  '2': 'note',
  r: 'rect',
  '3': 'rect',
  o: 'ellipse',
  '4': 'ellipse',
  l: 'line',
  a: 'arrow',
  '5': 'arrow',
  t: 'text',
  p: 'pen',
  '6': 'pen',
  x: 'delete',
  '7': 'delete',
};

const ARROW_NUDGE: Record<string, { dx: number; dy: number }> = {
  ArrowLeft: { dx: -1, dy: 0 },
  ArrowRight: { dx: 1, dy: 0 },
  ArrowUp: { dx: 0, dy: -1 },
  ArrowDown: { dx: 0, dy: 1 },
};

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || target.isContentEditable;
}

function collectCopySnapshots(ids: string[]): CanvasObjectSnapshot[] {
  const allIds = new Set<string>(ids);
  for (const d of getDescendants(ids)) allIds.add(d);
  const ordered = getOrderedObjectIds().filter((id) => allIds.has(id));
  return ordered
    .map((id) => getObjectSnapshot(id))
    .filter((s): s is CanvasObjectSnapshot => Boolean(s));
}

function computeBoardBounds(
  scene: SceneController
): { x: number; y: number; w: number; h: number } | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let found = false;
  for (const id of getOrderedObjectIds()) {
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

async function copySelection(
  host: ShortcutHost,
  setLocalClip: (s: CanvasObjectSnapshot[]) => void
): Promise<void> {
  const selectedIds = host.getSelectedIds();
  if (selectedIds.length === 0) return;
  const snaps = collectCopySnapshots(selectedIds);
  setLocalClip(snaps);
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    await navigator.clipboard
      .writeText(JSON.stringify({ syncforgeClipboard: true, items: snaps }))
      .catch(() => undefined);
  }
}

async function pasteSelection(
  host: ShortcutHost,
  getLocalClip: () => CanvasObjectSnapshot[]
): Promise<void> {
  let snaps = getLocalClip();
  if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
    try {
      const parsed = JSON.parse(await navigator.clipboard.readText()) as {
        syncforgeClipboard?: boolean;
        items?: CanvasObjectSnapshot[];
      };
      if (parsed?.syncforgeClipboard && Array.isArray(parsed.items) && parsed.items.length > 0) {
        snaps = parsed.items;
      }
    } catch {
      // Fallback to in-memory clipboard
    }
  }
  if (snaps.length === 0) return;
  const newRoots = pasteObjects(snaps, 24, host.getUserName());
  if (newRoots.length > 0) {
    host.scene.syncNow();
    host.setSelectedIds(newRoots);
  }
}

function handleSelectAll(host: ShortcutHost): void {
  const selectable: string[] = [];
  for (const id of getOrderedObjectIds()) {
    const map = objects.get(id);
    if (!map) continue;
    const snap = readObjectSnapshot(map);
    if (snap.visible && !snap.locked && snap.type !== 'group' && !snap.parentId)
      selectable.push(id);
  }
  host.setSelectedIds(selectable);
}

function handleGroupShortcut(host: ShortcutHost, shiftKey: boolean): void {
  const selectedIds = host.getSelectedIds();
  if (shiftKey) {
    const released = selectedIds
      .filter((id) => getObjectSnapshot(id)?.type === 'group')
      .flatMap((id) => ungroupObject(id));
    if (released.length > 0) host.setSelectedIds(released);
  } else if (selectedIds.length >= 2) {
    const gid = groupObjects(selectedIds, host.getUserName());
    if (gid) host.setSelectedIds([gid]);
  }
}

function handleZOrderShortcut(host: ShortcutHost, dir: 'front' | 'back', extreme: boolean): void {
  for (const id of host.getSelectedIds()) {
    if (dir === 'front') {
      if (extreme) bringToFront(id);
      else bringForward(id);
    } else if (extreme) {
      sendToBack(id);
    } else {
      sendBackward(id);
    }
  }
}

function handleModShortcut(
  e: KeyboardEvent,
  host: ShortcutHost,
  clipboard: { get: () => CanvasObjectSnapshot[]; set: (s: CanvasObjectSnapshot[]) => void }
): void {
  const key = e.key.toLowerCase();
  if (key === 'z' || key === 'y') return;
  if (key === 'd') {
    e.preventDefault();
    const sel = host.getSelectedIds();
    if (sel.length > 0) {
      const dupes = duplicateObjects(sel, 24, host.getUserName());
      host.scene.syncNow();
      host.setSelectedIds(dupes);
    }
  } else if (key === 'c') {
    e.preventDefault();
    void copySelection(host, clipboard.set);
  } else if (key === 'v') {
    e.preventDefault();
    void pasteSelection(host, clipboard.get);
  } else if (key === 'a') {
    e.preventDefault();
    handleSelectAll(host);
  } else if (key === 'g') {
    e.preventDefault();
    handleGroupShortcut(host, e.shiftKey);
  } else {
    handleModViewOrOrderShortcut(e, host);
  }
}

function handleModViewOrOrderShortcut(e: KeyboardEvent, host: ShortcutHost): void {
  if (e.key === ']' || e.code === 'BracketRight') {
    e.preventDefault();
    handleZOrderShortcut(host, 'front', e.shiftKey);
  } else if (e.key === '[' || e.code === 'BracketLeft') {
    e.preventDefault();
    handleZOrderShortcut(host, 'back', e.shiftKey);
  } else if (e.key === "'" || e.code === 'Quote') {
    e.preventDefault();
    host.canvasApp.toggleGrid();
  } else if (e.key === '=' || e.key === '+') {
    e.preventDefault();
    host.canvasApp.zoomBy(ZOOM_STEP_FACTOR);
  } else if (e.key === '-') {
    e.preventDefault();
    host.canvasApp.zoomBy(1 / ZOOM_STEP_FACTOR);
  }
}

function handlePlainKeyShortcut(e: KeyboardEvent, host: ShortcutHost): void {
  if (e.shiftKey && e.code === 'Digit1') {
    e.preventDefault();
    host.canvasApp.zoomToFit(computeBoardBounds(host.scene));
    return;
  }
  if (e.shiftKey && e.code === 'Digit0') {
    e.preventDefault();
    host.canvasApp.resetCamera();
    return;
  }
  const toolMatch = TOOL_HOTKEYS[e.key.toLowerCase()];
  if (toolMatch) {
    host.setActiveTool(toolMatch);
    return;
  }
  const nudge = ARROW_NUDGE[e.key];
  if (nudge) {
    const sel = host.getSelectedIds();
    if (sel.length > 0) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      moveObjects(sel, nudge.dx * step, nudge.dy * step);
    }
    return;
  }
  handleDeleteOrEscape(e.key, host);
}

function handleDeleteOrEscape(key: string, host: ShortcutHost): void {
  if (key === 'Delete' || key === 'Backspace') {
    const sel = host.getSelectedIds();
    if (sel.length > 0) {
      host.setSelectedIds([]);
      deleteObjects(sel);
    }
  } else if (key === 'Escape') {
    host.setSelectedIds([]);
    host.setActiveTool('select');
  } else if (key === '=' || key === '+') {
    host.canvasApp.zoomBy(ZOOM_STEP_FACTOR);
  } else if (key === '-') {
    host.canvasApp.zoomBy(1 / ZOOM_STEP_FACTOR);
  }
}

/** Binds global canvas keyboard shortcuts (tools, clipboard, z-order, nudge, zoom). */
export function bindToolKeyboardShortcuts(host: ShortcutHost): () => void {
  let inMemoryClipboard: CanvasObjectSnapshot[] = [];
  const clipboard = {
    get: () => inMemoryClipboard,
    set: (s: CanvasObjectSnapshot[]) => {
      inMemoryClipboard = s;
    },
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (isEditableTarget(e.target)) return;
    if (e.ctrlKey || e.metaKey) handleModShortcut(e, host, clipboard);
    else if (!e.altKey) handlePlainKeyShortcut(e, host);
  };

  window.addEventListener('keydown', onKeyDown, { capture: true });
  return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
}
