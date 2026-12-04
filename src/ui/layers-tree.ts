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
  entry.el.style.top = `${index * LAYER_ROW_HEIGHT}px`;
  entry.el.style.paddingLeft = `${8 + row.depth * 14}px`;
  entry.el.classList.toggle('is-selected', isSelected);
  entry.el.classList.toggle('is-hidden-layer', !row.snap.visible);
  entry.el.classList.toggle('is-locked-layer', row.snap.locked);

  entry.chevronBtn.innerHTML = row.hasChildren
    ? row.collapsed
      ? ICONS.chevronRight(14)
      : ICONS.chevronDown(14)
    : '';
  entry.chevronBtn.style.visibility = row.hasChildren ? 'visible' : 'hidden';

  entry.glyphEl.innerHTML = SHAPE_ICONS[row.snap.type]();
  if (editingLayerId !== row.id) entry.nameEl.textContent = row.snap.name;
  entry.lockBtn.innerHTML = row.snap.locked ? ICONS.lock() : ICONS.unlock();
  entry.lockBtn.classList.toggle('is-on', row.snap.locked);
  entry.eyeBtn.innerHTML = row.snap.visible ? ICONS.eye() : ICONS.eyeOff();
  entry.eyeBtn.classList.toggle('is-on', !row.snap.visible);
}
