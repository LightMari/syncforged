import { getObjectSnapshot, reorderObject, updateObject } from '../doc/api.ts';
import { objects, order } from '../doc/schema.ts';
import type { ToolManager } from '../tools/manager.ts';
import { qs } from './dom.ts';
import { announceLive } from './live-region.ts';
import {
  buildFlatLayerTree,
  buildLayerRowParts,
  handleLayerRowKeydown,
  hasStructuralLayerChange,
  LAYER_ROW_HEIGHT,
  patchLayerRow,
  type FlatLayerRow,
  type LayerRowEntry,
} from './layers-tree.ts';

export interface LayersPanelHandle {
  refresh(): void;
  destroy(): void;
}

interface RowCallbacks {
  collapsedSet: Set<string>;
  toolManager: ToolManager;
  getFlatRows: () => FlatLayerRow[];
  getDraggedId: () => string | null;
  setDraggedId: (id: string | null) => void;
  onRefresh: () => void;
  onStartRename: (id: string) => void;
}

function wireRowDrag(el: HTMLDivElement, id: string, cb: RowCallbacks): void {
  el.addEventListener('dragstart', (e) => {
    cb.setDraggedId(id);
    el.classList.add('is-dragging');
    e.dataTransfer?.setData('text/plain', id);
  });
  el.addEventListener('dragend', () => {
    cb.setDraggedId(null);
    el.classList.remove('is-dragging', 'drop-above', 'drop-below');
  });
  el.addEventListener('dragover', (e) => {
    const dragged = cb.getDraggedId();
    if (!dragged || dragged === id) return;
    e.preventDefault();
    const isTop =
      e.clientY - el.getBoundingClientRect().top < el.getBoundingClientRect().height / 2;
    el.classList.toggle('drop-above', isTop);
    el.classList.toggle('drop-below', !isTop);
  });
  el.addEventListener('dragleave', () => el.classList.remove('drop-above', 'drop-below'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    el.classList.remove('drop-above', 'drop-below');
    const srcId = cb.getDraggedId() ?? e.dataTransfer?.getData('text/plain') ?? '';
    cb.setDraggedId(null);
    if (!srcId || srcId === id) return;
    const rows = cb.getFlatRows();
    const target = rows.find((r) => r.id === id);
    if (!target) return;
    const rect = el.getBoundingClientRect();
    const above = e.clientY - rect.top < rect.height / 2;
    const desired = above ? target.orderIndex + 1 : target.orderIndex;
    const src = rows.find((r) => r.id === srcId);
    reorderObject(srcId, src && src.orderIndex < desired ? desired - 1 : desired);
  });
}

function wireRowKeyboard(el: HTMLDivElement, id: string, cb: RowCallbacks): void {
  el.addEventListener('keydown', (e) => {
    handleLayerRowKeydown({
      e,
      el,
      rows: cb.getFlatRows(),
      id,
      onSelect: (additive) => {
        cb.toolManager.setActiveTool('select');
        if (additive) cb.toolManager.toggleSelectedId(id);
        else cb.toolManager.setSelectedIds([id]);
      },
      onReorder: (orderIndex, name) => {
        reorderObject(id, orderIndex);
        announceLive(`Reordered ${name}`);
      },
    });
  });
}

function createRowElement(id: string, cb: RowCallbacks): LayerRowEntry {
  const entry = buildLayerRowParts(id);
  entry.chevronBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (cb.collapsedSet.has(id)) cb.collapsedSet.delete(id);
    else cb.collapsedSet.add(id);
    cb.onRefresh();
  });
  entry.el.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('button, input')) return;
    cb.toolManager.setActiveTool('select');
    if (e.shiftKey || e.ctrlKey || e.metaKey) cb.toolManager.toggleSelectedId(id);
    else cb.toolManager.setSelectedIds([id]);
  });
  entry.nameEl.addEventListener('dblclick', (e) => (e.stopPropagation(), cb.onStartRename(id)));
  entry.lockBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const snap = getObjectSnapshot(id);
    if (snap) updateObject(id, { locked: !snap.locked });
  });
  entry.eyeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const snap = getObjectSnapshot(id);
    if (snap) updateObject(id, { visible: !snap.visible });
  });
  wireRowKeyboard(entry.el, id, cb);
  wireRowDrag(entry.el, id, cb);
  return entry;
}

function beginInlineRename(
  id: string,
  entry: LayerRowEntry,
  setEditingId: (id: string | null) => void
): void {
  const snap = getObjectSnapshot(id);
  if (!snap) return;
  setEditingId(id);
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'sf-layer-rename-input';
  input.setAttribute('aria-label', 'Rename layer');
  input.value = snap.name;
  entry.nameEl.style.display = 'none';
  entry.el.insertBefore(input, entry.lockBtn);
  input.focus();
  input.select();

  let finished = false;
  const commit = (save: boolean): void => {
    if (finished) return;
    finished = true;
    setEditingId(null);
    const nextName = input.value.trim();
    input.remove();
    entry.nameEl.style.display = '';
    if (save && nextName && nextName !== snap.name) updateObject(id, { name: nextName });
  };
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      commit(true);
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      commit(false);
    }
  });
  input.addEventListener('blur', () => commit(true));
}

function buildPanelElement(host: HTMLElement) {
  const panel = document.createElement('aside');
  panel.className = 'sf-inspector sf-left-panel';
  panel.dataset.role = 'layers-panel';
  panel.setAttribute('aria-label', 'Layers');
  panel.innerHTML = `<div class="sf-panel-head"><span class="sf-panel-title">Layers</span><span class="sf-panel-badge" data-role="layer-count">0</span></div><div class="sf-layers-scroll" data-role="scroll"><div class="sf-layers-spacer" data-role="spacer" role="tree" aria-label="Canvas layers"></div></div>`;
  host.appendChild(panel);
  return {
    panel,
    countBadge: qs(panel, '[data-role="layer-count"]'),
    scrollEl: qs(panel, '[data-role="scroll"]'),
    spacerEl: qs(panel, '[data-role="spacer"]'),
  };
}

function detachUnusedRows(
  rowCache: Map<string, LayerRowEntry>,
  mountedIds: ReadonlySet<string>,
  spacerEl: HTMLElement
): void {
  for (const [id, entry] of rowCache.entries()) {
    if (mountedIds.has(id)) continue;
    if (entry.el.parentElement === spacerEl) entry.el.remove();
    if (!objects.has(id)) rowCache.delete(id);
  }
}

function renderVisibleLayerWindow(opts: {
  flatRows: FlatLayerRow[];
  countBadge: HTMLElement;
  scrollEl: HTMLElement;
  spacerEl: HTMLElement;
  viewHeight: number;
  prevTotal: { count: number };
  toolManager: ToolManager;
  rowCache: Map<string, LayerRowEntry>;
  rowCb: RowCallbacks;
  editingLayerId: string | null;
}): void {
  const {
    flatRows,
    countBadge,
    scrollEl,
    spacerEl,
    viewHeight,
    prevTotal,
    toolManager,
    rowCache,
    rowCb,
    editingLayerId,
  } = opts;
  const total = flatRows.length;
  const scrollTop = scrollEl.scrollTop;
  const startIdx = Math.max(0, Math.floor(scrollTop / LAYER_ROW_HEIGHT) - 6);
  const endIdx = Math.min(total, Math.ceil((scrollTop + viewHeight) / LAYER_ROW_HEIGHT) + 6);
  if (prevTotal.count !== total) {
    prevTotal.count = total;
    countBadge.textContent = String(total);
    spacerEl.style.height = `${total * LAYER_ROW_HEIGHT}px`;
  }
  const selected = new Set(toolManager.getSelectedIds());
  const mountedIds = new Set<string>();
  for (let i = startIdx; i < endIdx; i++) {
    const row = flatRows[i];
    if (!row) continue;
    mountedIds.add(row.id);
    const entry = rowCache.get(row.id) ?? createRowElement(row.id, rowCb);
    rowCache.set(row.id, entry);
    patchLayerRow({ entry, row, index: i, isSelected: selected.has(row.id), editingLayerId });
    if (entry.el.parentElement !== spacerEl) spacerEl.appendChild(entry.el);
  }
  detachUnusedRows(rowCache, mountedIds, spacerEl);
}

function bindLayerListeners(opts: {
  scrollEl: HTMLElement;
  renderVisibleWindow: () => void;
  refresh: () => void;
  toolManager: ToolManager;
}): () => void {
  const { scrollEl, renderVisibleWindow, refresh, toolManager } = opts;
  let rafScheduled = false;
  const scheduleRefresh = (): void => {
    if (rafScheduled) return;
    rafScheduled = true;
    requestAnimationFrame(() => ((rafScheduled = false), refresh()));
  };
  const onObjectsDeep = (events: Parameters<typeof hasStructuralLayerChange>[0]): void => {
    if (hasStructuralLayerChange(events)) scheduleRefresh();
  };
  scrollEl.addEventListener('scroll', renderVisibleWindow, { passive: true });
  objects.observeDeep(onObjectsDeep);
  order.observe(scheduleRefresh);
  const unsubSel = toolManager.onSelectionChange(renderVisibleWindow);
  return () => (
    scrollEl.removeEventListener('scroll', renderVisibleWindow),
    objects.unobserveDeep(onObjectsDeep),
    order.unobserve(scheduleRefresh),
    unsubSel()
  );
}

export function createLayersPanel(host: HTMLElement, toolManager: ToolManager): LayersPanelHandle {
  const { panel, countBadge, scrollEl, spacerEl } = buildPanelElement(host);
  const collapsedSet = new Set<string>();
  const rowCache = new Map<string, LayerRowEntry>();
  const prevTotal = { count: -1 };
  let viewHeight = 420;
  let flatRows: FlatLayerRow[] = [];
  let editingLayerId: string | null = null;
  let draggedLayerId: string | null = null;
  const resizeObs = new ResizeObserver((entries) => {
    const h = entries[0]?.contentRect.height;
    if (h && h > 0) viewHeight = h;
  });
  resizeObs.observe(scrollEl);
  const renderVisibleWindow = (): void =>
    renderVisibleLayerWindow({
      flatRows,
      countBadge,
      scrollEl,
      spacerEl,
      viewHeight,
      prevTotal,
      toolManager,
      rowCache,
      rowCb,
      editingLayerId,
    });
  const refresh = (): void => (
    (flatRows = buildFlatLayerTree(collapsedSet)),
    renderVisibleWindow()
  );
  const rowCb: RowCallbacks = {
    collapsedSet,
    toolManager,
    getFlatRows: () => flatRows,
    getDraggedId: () => draggedLayerId,
    setDraggedId: (v) => (draggedLayerId = v),
    onRefresh: refresh,
    onStartRename: (id) => {
      const e = rowCache.get(id);
      if (e) beginInlineRename(id, e, (v) => (editingLayerId = v));
    },
  };
  const unbind = bindLayerListeners({ scrollEl, renderVisibleWindow, refresh, toolManager });
  refresh();
  return { refresh, destroy: () => (resizeObs.disconnect(), unbind(), panel.remove()) };
}
