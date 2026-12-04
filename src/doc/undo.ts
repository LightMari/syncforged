/**
 * Per-user Yjs UndoManager wrapper and global undo/redo keyboard shortcuts.
 */
import * as Y from 'yjs';
import { UNDO_CAPTURE_TIMEOUT_MS } from '../constants.ts';
import { localOrigin, objects, order, type LocalOrigin, type YObjectMap } from './schema.ts';

/** Controller for per-user undo/redo stacks and change subscriptions. */
export interface UndoController {
  manager: Y.UndoManager;
  undo(): boolean;
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  stopCapturing(): void;
  onStackChange(listener: () => void): () => void;
  destroy(): void;
}

/** Creates an isolated `UndoController` tracking only transactions tagged with `origin`. */
export function createBoardUndoManager(
  objectsMap: Y.Map<YObjectMap>,
  orderArr: Y.Array<string>,
  origin: LocalOrigin | object
): UndoController {
  const manager = new Y.UndoManager([objectsMap, orderArr], {
    trackedOrigins: new Set([origin]),
    captureTimeout: UNDO_CAPTURE_TIMEOUT_MS,
  });

  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of listeners) {
      listener();
    }
  };

  manager.on('stack-item-added', notify);
  manager.on('stack-item-popped', notify);
  manager.on('stack-cleared', notify);

  return {
    manager,
    undo() {
      if (manager.undoStack.length === 0) return false;
      manager.undo();
      return true;
    },
    redo() {
      if (manager.redoStack.length === 0) return false;
      manager.redo();
      return true;
    },
    canUndo: () => manager.undoStack.length > 0,
    canRedo: () => manager.redoStack.length > 0,
    stopCapturing: () => manager.stopCapturing(),
    onStackChange(listener) {
      listeners.add(listener);
      listener();
      return () => listeners.delete(listener);
    },
    destroy() {
      manager.off('stack-item-added', notify);
      manager.off('stack-item-popped', notify);
      manager.off('stack-cleared', notify);
      manager.destroy();
    },
  };
}

/** Default singleton undo controller for the active local board session. */
export const undoController: UndoController = createBoardUndoManager(objects, order, localOrigin);

/** Flushes the current undo capture window so the next edit creates a distinct undo step. */
export function stopUndoCapture(): void {
  undoController.stopCapturing();
}

function shouldHandleUndoShortcut(target: EventTarget | null): boolean {
  if (target instanceof HTMLInputElement) return false;
  if (!(target instanceof HTMLElement)) return true;

  // For note textarea, intercept Ctrl/Cmd+Z so Y.UndoManager handles CRDT text undo cleanly
  const isNoteEditor =
    target instanceof HTMLTextAreaElement && target.classList.contains('sf-note-editor');
  if (isNoteEditor) return true;

  return target.tagName !== 'TEXTAREA' && !target.isContentEditable;
}

function resolveUndoAction(e: KeyboardEvent): 'undo' | 'redo' | null {
  const key = e.key.toLowerCase();
  if (key === 'z' && !e.shiftKey) return 'undo';
  if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) return 'redo';
  return null;
}

/** Binds `Ctrl/Cmd+Z` and `Ctrl/Cmd+Shift+Z` / `Ctrl/Cmd+Y` globally in capture phase. */
export function bindUndoShortcuts(controller: UndoController = undoController): () => void {
  function onKeyDown(e: KeyboardEvent): void {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (!shouldHandleUndoShortcut(e.target)) return;

    const action = resolveUndoAction(e);
    if (!action) return;
    e.preventDefault();
    if (action === 'undo') controller.undo();
    else controller.redo();
  }

  window.addEventListener('keydown', onKeyDown, { capture: true });
  return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
}
