import type * as Y from 'yjs';
import { getOrderedObjectIds } from '../doc/api.ts';
import {
  objects,
  readObjectSnapshot,
  type CanvasObjectSnapshot,
  type ShapeType,
} from '../doc/schema.ts';
import { ICONS } from './icons.ts';

export interface FlatLayerRow {
  id: string;
  snap: CanvasObjectSnapshot;
  depth: number;
  hasChildren: boolean;
  collapsed: boolean;
  orderIndex: number;
}

export interface LayerRowEntry {
  el: HTMLDivElement;
  sig: string;
  chevronBtn: HTMLButtonElement;
  glyphEl: HTMLSpanElement;
  nameEl: HTMLSpanElement;
  lockBtn: HTMLButtonElement;
  eyeBtn: HTMLButtonElement;
}

export const LAYER_ROW_HEIGHT = 32;

const SHAPE_ICONS: Record<ShapeType, () => string> = {
  frame: () => ICONS.frame(),
  group: () => ICONS.group(),
  note: () => ICONS.note(),
  rect: () => ICONS.rect(),
  ellipse: () => ICONS.ellipse(),
  line: () => ICONS.line(),
  arrow: () => ICONS.arrow(),
  text: () => ICONS.text(),
  stroke: () => ICONS.pen(),
  image: () => ICONS.image(),
};

function addOrderedSnapshots(
  orderedIds: string[],
  orderIndexMap: Map<string, number>,
  snapMap: Map<string, CanvasObjectSnapshot>
): void {
  for (let i = 0; i < orderedIds.length; i++) {
    const id = orderedIds[i];
    const map = id ? objects.get(id) : undefined;
    if (!id || !map) continue;
    orderIndexMap.set(id, i);
    snapMap.set(id, readObjectSnapshot(map));
  }
}

function collectSnapshots(): {
  orderedIds: string[];
  orderIndexMap: Map<string, number>;
  snapMap: Map<string, CanvasObjectSnapshot>;
  childrenMap: Map<string | null, string[]>;
} {
  const orderedIds = getOrderedObjectIds();
  const orderIndexMap = new Map<string, number>();
  const snapMap = new Map<string, CanvasObjectSnapshot>();
  const childrenMap = new Map<string | null, string[]>();
  addOrderedSnapshots(orderedIds, orderIndexMap, snapMap);

  for (let i = orderedIds.length - 1; i >= 0; i--) {
    const id = orderedIds[i];
    const snap = id ? snapMap.get(id) : undefined;
    if (!id || !snap) continue;
    const validParent =
      snap.parentId && snap.parentId !== id && snapMap.has(snap.parentId) ? snap.parentId : null;
    const list = childrenMap.get(validParent) ?? [];
    list.push(id);
    childrenMap.set(validParent, list);
  }
  return { orderedIds, orderIndexMap, snapMap, childrenMap };
}

export function buildFlatLayerTree(collapsedSet: ReadonlySet<string>): FlatLayerRow[] {
  const { orderedIds, orderIndexMap, snapMap, childrenMap } = collectSnapshots();
  const out: FlatLayerRow[] = [];
  const visited = new Set<string>();

  const walk = (parentId: string | null, depth: number): void => {
    const ids = childrenMap.get(parentId);
    if (!ids) return;
    for (const id of ids) {
      if (visited.has(id)) continue;
      visited.add(id);
      const snap = snapMap.get(id);
      if (!snap) continue;
      const kids = childrenMap.get(id);
      const hasChildren = Boolean(kids && kids.length > 0);
      const collapsed = collapsedSet.has(id);
      out.push({ id, snap, depth, hasChildren, collapsed, orderIndex: orderIndexMap.get(id) ?? 0 });
      if (hasChildren && !collapsed) walk(id, depth + 1);
    }
  };

  walk(null, 0);
  for (let i = orderedIds.length - 1; i >= 0; i--) {
    const id = orderedIds[i];
    if (!id || visited.has(id)) continue;
    const snap = snapMap.get(id);
    if (snap)
      out.push({
        id,
        snap,
        depth: 0,
        hasChildren: false,
        collapsed: false,
        orderIndex: orderIndexMap.get(id) ?? 0,
      });
  }
  return out;
}

export function buildLayerRowParts(id: string): LayerRowEntry {
  const el = document.createElement('div');
  el.className = 'sf-layer-row';
  el.dataset.layerId = id;
  el.setAttribute('role', 'treeitem');
  el.setAttribute('aria-selected', 'false');
  el.draggable = true;

  const chevronBtn = document.createElement('button');
  chevronBtn.type = 'button';
  chevronBtn.className = 'sf-layer-chevron';
  chevronBtn.setAttribute('aria-label', 'Toggle children');

  const glyphEl = document.createElement('span');
  glyphEl.className = 'sf-layer-glyph';
  const nameEl = document.createElement('span');
  nameEl.className = 'sf-layer-name';

  const lockBtn = document.createElement('button');
  lockBtn.type = 'button';
  lockBtn.className = 'sf-layer-act';
  lockBtn.dataset.action = 'lock';
  lockBtn.title = 'Lock / Unlock';

  const eyeBtn = document.createElement('button');
  eyeBtn.type = 'button';
  eyeBtn.className = 'sf-layer-act';
  eyeBtn.dataset.action = 'visible';
  eyeBtn.title = 'Show / Hide';

  el.append(chevronBtn, glyphEl, nameEl, lockBtn, eyeBtn);
  return { el, sig: '', chevronBtn, glyphEl, nameEl, lockBtn, eyeBtn };
}

function patchToggleButton(opts: {
  btn: HTMLButtonElement;
  active: boolean;
  icon: string;
  label: string;
}): void {
  const { btn, active, icon, label } = opts;
  btn.innerHTML = icon;
  btn.classList.toggle('is-on', active);
  btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  btn.setAttribute('aria-label', label);
}

function patchRowActions(entry: LayerRowEntry, row: FlatLayerRow): void {
  const chevronIcon = row.collapsed ? ICONS.chevronRight(14) : ICONS.chevronDown(14);
  entry.chevronBtn.innerHTML = row.hasChildren ? chevronIcon : '';
  entry.chevronBtn.style.visibility = row.hasChildren ? 'visible' : 'hidden';
  entry.chevronBtn.setAttribute('aria-expanded', row.collapsed ? 'false' : 'true');

  patchToggleButton({
    btn: entry.lockBtn,
    active: row.snap.locked,
    icon: row.snap.locked ? ICONS.lock() : ICONS.unlock(),
    label: `${row.snap.locked ? 'Unlock' : 'Lock'} ${row.snap.name}`,
  });
  patchToggleButton({
    btn: entry.eyeBtn,
    active: !row.snap.visible,
    icon: row.snap.visible ? ICONS.eye() : ICONS.eyeOff(),
    label: `${row.snap.visible ? 'Hide' : 'Show'} ${row.snap.name}`,
  });
}

export function patchLayerRow(opts: {
  entry: LayerRowEntry;
  row: FlatLayerRow;
  index: number;
  isSelected: boolean;
  editingLayerId: string | null;
}): void {
  const { entry, row, index, isSelected, editingLayerId } = opts;
  const sig = `${index}|${row.depth}|${row.snap.type}|${row.snap.name}|${row.snap.visible}|${row.snap.locked}|${isSelected}|${row.hasChildren}|${row.collapsed}`;
  if (entry.sig === sig) return;
  entry.sig = sig;
  entry.el.setAttribute('aria-level', String(row.depth + 1));
  entry.el.setAttribute('aria-selected', isSelected ? 'true' : 'false');
  entry.el.setAttribute('aria-label', row.snap.name);
  entry.el.tabIndex = isSelected || index === 0 ? 0 : -1;
  if (row.hasChildren) entry.el.setAttribute('aria-expanded', row.collapsed ? 'false' : 'true');
  else entry.el.removeAttribute('aria-expanded');
  entry.el.style.top = `${index * LAYER_ROW_HEIGHT}px`;
  entry.el.style.paddingLeft = `${8 + row.depth * 14}px`;
  entry.el.classList.toggle('is-selected', isSelected);
  entry.el.classList.toggle('is-hidden-layer', !row.snap.visible);
  entry.el.classList.toggle('is-locked-layer', row.snap.locked);
  entry.glyphEl.innerHTML = SHAPE_ICONS[row.snap.type]();
  if (editingLayerId !== row.id) entry.nameEl.textContent = row.snap.name;
  patchRowActions(entry, row);
}

const LAYER_ARROW_DELTA: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };

function handleLayerArrowKey(opts: {
  e: KeyboardEvent;
  el: HTMLElement;
  rows: FlatLayerRow[];
  idx: number;
  onReorder: (orderIndex: number, name: string) => void;
}): void {
  const { e, el, rows, idx, onReorder } = opts;
  const delta = LAYER_ARROW_DELTA[e.key];
  const cur = rows[idx];
  if (!delta || !cur) return;
  e.preventDefault();
  if (e.altKey) return void onReorder(cur.orderIndex - delta, cur.snap.name);
  const next = rows[idx + delta];
  if (next) el.parentElement?.querySelector<HTMLElement>(`[data-layer-id="${next.id}"]`)?.focus();
}

export function handleLayerRowKeydown(opts: {
  e: KeyboardEvent;
  el: HTMLElement;
  rows: FlatLayerRow[];
  id: string;
  onSelect: (additive: boolean) => void;
  onReorder: (orderIndex: number, name: string) => void;
}): void {
  const { e, el, rows, id, onSelect, onReorder } = opts;
  if (e.target !== el) return;
  const idx = rows.findIndex((r) => r.id === id);
  if (idx === -1) return;
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    return void onSelect(e.shiftKey);
  }
  handleLayerArrowKey({ e, el, rows, idx, onReorder });
}

const STRUCTURAL_KEYS = new Set(['type', 'name', 'visible', 'locked', 'parentId']);

export function hasStructuralLayerChange(events: Y.YEvent<Y.AbstractType<unknown>>[]): boolean {
  for (const ev of events) {
    if (ev.target === objects) return true;
    for (const key of ev.changes.keys.keys()) {
      if (STRUCTURAL_KEYS.has(key)) return true;
    }
  }
  return false;
}
