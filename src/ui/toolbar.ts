import type { UndoController } from '../doc/undo.ts';
import type { ToolManager } from '../tools/manager.ts';
import type { ToolId } from '../tools/types.ts';
import { ICONS } from './icons.ts';

interface ToolDef {
  id: ToolId;
  label: string;
  shortcut: string;
  svg: () => string;
}

const TOOLS: ToolDef[] = [
  { id: 'select', label: 'Select', shortcut: 'V', svg: ICONS.select },
  { id: 'frame', label: 'Frame', shortcut: 'F', svg: ICONS.frame },
  { id: 'note', label: 'Note', shortcut: 'N', svg: ICONS.note },
  { id: 'rect', label: 'Rect', shortcut: 'R', svg: ICONS.rect },
  { id: 'ellipse', label: 'Ellipse', shortcut: 'O', svg: ICONS.ellipse },
  { id: 'line', label: 'Line', shortcut: 'L', svg: ICONS.line },
  { id: 'arrow', label: 'Arrow', shortcut: 'A', svg: ICONS.arrow },
  { id: 'text', label: 'Text', shortcut: 'T', svg: ICONS.text },
  { id: 'pen', label: 'Pen', shortcut: 'P', svg: ICONS.pen },
  { id: 'delete', label: 'Delete', shortcut: 'X', svg: ICONS.delete },
];

export interface ToolbarHandle {
  element: HTMLElement;
  destroy(): void;
}

function buildUndoControls(dock: HTMLElement, undo: UndoController): () => void {
  const divider = document.createElement('div');
  divider.className = 'sf-dock-divider';
  const undoGroup = document.createElement('div');
  undoGroup.className = 'sf-undo-group';

  const mkBtn = (action: 'undo' | 'redo', label: string, title: string, icon: string) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sf-icon-btn';
    btn.dataset.action = action;
    btn.title = title;
    btn.setAttribute('aria-label', label);
    btn.innerHTML = icon;
    btn.addEventListener('click', () => (action === 'undo' ? undo.undo() : undo.redo()));
    return btn;
  };

  const undoBtn = mkBtn('undo', 'Undo', 'Undo my last edit (Ctrl/Cmd+Z)', ICONS.undo());
  const redoBtn = mkBtn('redo', 'Redo', 'Redo my last edit (Ctrl/Cmd+Shift+Z)', ICONS.redo());
  undoGroup.append(undoBtn, redoBtn);
  dock.append(divider, undoGroup);

  return undo.onStackChange(() => {
    undoBtn.disabled = !undo.canUndo();
    redoBtn.disabled = !undo.canRedo();
  });
}

function resolveNextToolbarIndex(key: string, idx: number, len: number): number | null {
  if (key === 'ArrowRight') return (idx + 1) % len;
  if (key === 'ArrowLeft') return (idx - 1 + len) % len;
  if (key === 'Home') return 0;
  if (key === 'End') return len - 1;
  return null;
}

function bindRovingTabindex(dock: HTMLElement): void {
  dock.addEventListener('keydown', (e) => {
    if (!(e.target instanceof HTMLButtonElement)) return;
    const items = Array.from(dock.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
    const idx = items.indexOf(e.target);
    const nextIdx =
      idx >= 0 && items.length > 0 ? resolveNextToolbarIndex(e.key, idx, items.length) : null;
    if (nextIdx === null) return;
    e.preventDefault();
    const nextBtn = items[nextIdx];
    if (!nextBtn) return;
    for (const item of items) item.tabIndex = item === nextBtn ? 0 : -1;
    nextBtn.focus();
  });
}

export function createToolbar(
  host: HTMLElement,
  toolManager: ToolManager,
  undo?: UndoController
): ToolbarHandle {
  const dock = document.createElement('div');
  dock.className = 'sf-dock';
  dock.setAttribute('role', 'toolbar');
  dock.setAttribute('aria-label', 'Canvas tools');

  const toolGroup = document.createElement('div');
  toolGroup.className = 'sf-tool-group';
  dock.appendChild(toolGroup);

  const buttons = new Map<ToolId, HTMLButtonElement>();
  for (const def of TOOLS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sf-tool-btn';
    btn.dataset.tool = def.id;
    btn.title = `${def.label} (${def.shortcut})`;
    btn.setAttribute('aria-label', `${def.label} (${def.shortcut})`);
    btn.innerHTML = `<span class="sf-tool-icon">${def.svg()}</span><span class="sf-tool-label">${def.label}</span><kbd class="sf-kbd">${def.shortcut}</kbd>`;
    btn.addEventListener('click', () => toolManager.setActiveTool(def.id));
    toolGroup.appendChild(btn);
    buttons.set(def.id, btn);
  }

  const syncActive = (active: ToolId): void => {
    for (const [id, btn] of buttons.entries()) {
      const isActive = id === active;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      btn.tabIndex = isActive ? 0 : -1;
    }
  };
  syncActive(toolManager.getActiveTool());
  const unsub = toolManager.onToolChange(syncActive);
  const unsubUndo = undo ? buildUndoControls(dock, undo) : undefined;
  for (const b of dock.querySelectorAll<HTMLButtonElement>('.sf-undo-group button'))
    b.tabIndex = -1;
  bindRovingTabindex(dock);
  host.appendChild(dock);

  return {
    element: dock,
    destroy: () => {
      unsub();
      unsubUndo?.();
      dock.remove();
    },
  };
}
