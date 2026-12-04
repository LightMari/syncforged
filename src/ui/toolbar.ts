import type { UndoController } from '../doc/undo.ts';
import type { ToolManager } from '../tools/manager.ts';
import type { ToolId } from '../tools/types.ts';

interface ToolDef {
  id: ToolId;
  label: string;
  shortcut: string;
  svg: string;
}

const TOOLS: ToolDef[] = [
  {
    id: 'select',
    label: 'Select',
    shortcut: 'V',
    svg: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3l14 9-6 2-3 6-5-17z"/></svg>',
  },
  {
    id: 'frame',
    label: 'Frame',
    shortcut: 'F',
    svg: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="3" x2="6" y2="21"/><line x1="18" y1="3" x2="18" y2="21"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/></svg>',
  },
  {
    id: 'note',
    label: 'Note',
    shortcut: 'N',
    svg: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10l6-6V5a2 2 0 0 0-2-2z"/><path d="M15 21v-6h6"/></svg>',
  },
  {
    id: 'rect',
    label: 'Rect',
    shortcut: 'R',
    svg: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="14" rx="2"/></svg>',
  },
  {
    id: 'ellipse',
    label: 'Ellipse',
    shortcut: 'O',
    svg: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="12" rx="9" ry="7"/></svg>',
  },
  {
    id: 'line',
    label: 'Line',
    shortcut: 'L',
    svg: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="19" x2="19" y2="5"/></svg>',
  },
  {
    id: 'arrow',
    label: 'Arrow',
    shortcut: 'A',
    svg: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="19" x2="19" y2="5"/><polyline points="10 5 19 5 19 14"/></svg>',
  },
  {
    id: 'text',
    label: 'Text',
    shortcut: 'T',
    svg: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/></svg>',
  },
  {
    id: 'pen',
    label: 'Pen',
    shortcut: 'P',
    svg: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>',
  },
  {
    id: 'delete',
    label: 'Delete',
    shortcut: 'X',
    svg: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>',
  },
];

export interface ToolbarHandle {
  element: HTMLElement;
  destroy(): void;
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
    btn.innerHTML = `<span class="sf-tool-icon">${def.svg}</span><span class="sf-tool-label">${def.label}</span><kbd class="sf-kbd">${def.shortcut}</kbd>`;
    btn.addEventListener('click', () => {
      toolManager.setActiveTool(def.id);
    });
    toolGroup.appendChild(btn);
    buttons.set(def.id, btn);
  }

  function syncActive(active: ToolId): void {
    for (const [id, btn] of buttons.entries()) {
      const isActive = id === active;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    }
  }

  syncActive(toolManager.getActiveTool());
  const unsub = toolManager.onToolChange(syncActive);

  let unsubUndo: (() => void) | undefined;
  if (undo) {
    const divider = document.createElement('div');
    divider.className = 'sf-dock-divider';

    const undoGroup = document.createElement('div');
    undoGroup.className = 'sf-undo-group';

    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'sf-icon-btn';
    undoBtn.dataset.action = 'undo';
    undoBtn.title = 'Undo my last edit (Ctrl/Cmd+Z)';
    undoBtn.setAttribute('aria-label', 'Undo');
    undoBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11"/></svg>';
    undoBtn.addEventListener('click', () => undo.undo());

    const redoBtn = document.createElement('button');
    redoBtn.type = 'button';
    redoBtn.className = 'sf-icon-btn';
    redoBtn.dataset.action = 'redo';
    redoBtn.title = 'Redo my last edit (Ctrl/Cmd+Shift+Z)';
    redoBtn.setAttribute('aria-label', 'Redo');
    redoBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 14l5-5-5-5"/><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5v0A5.5 5.5 0 0 0 9.5 20H13"/></svg>';
    redoBtn.addEventListener('click', () => undo.redo());

    undoGroup.appendChild(undoBtn);
    undoGroup.appendChild(redoBtn);
    dock.appendChild(divider);
    dock.appendChild(undoGroup);

    unsubUndo = undo.onStackChange(() => {
      undoBtn.disabled = !undo.canUndo();
      redoBtn.disabled = !undo.canRedo();
    });
  }

  host.appendChild(dock);

  return {
    element: dock,
    destroy() {
      unsub();
      unsubUndo?.();
      dock.remove();
    },
  };
}
