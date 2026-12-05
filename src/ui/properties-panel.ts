import type * as Y from 'yjs';
import { getObjectSnapshot, updateObjects } from '../doc/api.ts';
import { objects, type CanvasObjectSnapshot } from '../doc/schema.ts';
import type { CanvasApp } from '../render/app.ts';
import type { SceneController } from '../render/scene.ts';
import type { ToolManager } from '../tools/manager.ts';
import { bindPropertiesEvents } from './properties-bindings.ts';
import {
  buildPropertiesPanelHtml,
  commonValue,
  loadRecentColors,
  pushRecentColor,
  queryPropertiesDom,
  QUICK_SWATCHES,
  type PropertiesDom,
} from './properties-dom.ts';

export interface PropertiesPanelHandle {
  refresh(): void;
  destroy(): void;
}

function setInputVal(input: HTMLInputElement, val: string | number | 'mixed', round = false): void {
  if (document.activeElement === input) return;
  if (val === 'mixed') {
    input.value = '';
    input.placeholder = 'Mixed';
    return;
  }
  input.placeholder = '';
  input.value = typeof val === 'number' ? String(round ? Math.round(val * 10) / 10 : val) : val;
}

function syncTypographySection(
  panel: HTMLElement,
  dom: PropertiesDom,
  snaps: CanvasObjectSnapshot[]
): void {
  const textSnaps = snaps.filter((s) => s.type === 'note' || s.type === 'text');
  dom.textSection.style.display = textSnaps.length > 0 ? 'block' : 'none';
  if (textSnaps.length === 0) return;
  setInputVal(
    dom.fontSizeIn,
    commonValue(textSnaps, (s) => s.fontSize),
    true
  );
  const fw = commonValue(textSnaps, (s) => s.fontWeight);
  if (fw !== 'mixed' && document.activeElement !== dom.fontWeightSel) dom.fontWeightSel.value = fw;
  const align = commonValue(textSnaps, (s) => s.textAlign);
  for (const btn of panel.querySelectorAll<HTMLButtonElement>('[data-align]')) {
    btn.classList.toggle('is-active', align !== 'mixed' && btn.dataset.align === align);
  }
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function syncAppearanceToDom(dom: PropertiesDom, snaps: CanvasObjectSnapshot[]): void {
  const op = commonValue(snaps, (s) => Math.round(s.opacity * 100));
  setInputVal(dom.opIn, op);
  if (op !== 'mixed' && document.activeElement !== dom.opRangeIn) dom.opRangeIn.value = String(op);

  const fillVal = commonValue(snaps, (s) => s.fill);
  setInputVal(dom.fillIn, fillVal);
  if (fillVal !== 'mixed' && HEX_RE.test(fillVal)) dom.fillPickerIn.value = fillVal;
  dom.fillLabelEl.textContent = snaps.every((s) => s.type === 'text') ? 'Text color' : 'Fill';

  const strokeVal = commonValue(snaps, (s) => s.stroke);
  setInputVal(dom.strokeIn, strokeVal);
  if (strokeVal !== 'mixed' && HEX_RE.test(strokeVal)) dom.strokePickerIn.value = strokeVal;
  setInputVal(
    dom.strokeWIn,
    commonValue(snaps, (s) => s.strokeWidth),
    true
  );
  dom.fillSection.style.display = snaps.every((s) => s.type === 'image') ? 'none' : 'block';
}

function syncSectionsToDom(
  panel: HTMLElement,
  dom: PropertiesDom,
  snaps: CanvasObjectSnapshot[]
): void {
  syncTypographySection(panel, dom, snaps);
  const frameSnaps = snaps.filter((s) => s.type === 'frame');
  dom.frameSection.style.display = frameSnaps.length > 0 ? 'block' : 'none';
  if (frameSnaps.length > 0) {
    const clip = commonValue(frameSnaps, (s) => s.clipContent);
    dom.clipCheck.indeterminate = clip === 'mixed';
    if (clip !== 'mixed') dom.clipCheck.checked = clip;
  }
  const canGroup = snaps.length >= 2;
  const canUngroup = snaps.some((s) => s.type === 'group');
  dom.groupSection.style.display = canGroup || canUngroup ? 'block' : 'none';
  dom.alignSection.style.display = canGroup ? 'block' : 'none';
  dom.groupBtn.style.display = canGroup ? 'block' : 'none';
  dom.ungroupBtn.style.display = canUngroup ? 'block' : 'none';
}

function syncSelectionToDom(
  panel: HTMLElement,
  dom: PropertiesDom,
  snaps: CanvasObjectSnapshot[]
): void {
  const first = snaps[0];
  if (!first) {
    dom.badgeEl.textContent = 'None';
    dom.emptyEl.style.display = 'block';
    dom.bodyEl.style.display = 'none';
    return;
  }
  dom.emptyEl.style.display = 'none';
  dom.bodyEl.style.display = 'block';
  dom.badgeEl.textContent = snaps.length === 1 ? first.type : `${snaps.length} items`;

  setInputVal(
    dom.nameIn,
    commonValue(snaps, (s) => s.name)
  );
  setInputVal(
    dom.xIn,
    commonValue(snaps, (s) => s.x),
    true
  );
  setInputVal(
    dom.yIn,
    commonValue(snaps, (s) => s.y),
    true
  );
  setInputVal(
    dom.wIn,
    commonValue(snaps, (s) => s.w),
    true
  );
  setInputVal(
    dom.hIn,
    commonValue(snaps, (s) => s.h),
    true
  );
  setInputVal(
    dom.rotIn,
    commonValue(snaps, (s) => s.rotation),
    true
  );
  setInputVal(
    dom.radIn,
    commonValue(snaps, (s) => s.radius),
    true
  );

  syncAppearanceToDom(dom, snaps);
  syncSectionsToDom(panel, dom, snaps);
}

function eventTouchesSelection(
  ev: Y.YEvent<Y.AbstractType<unknown>>,
  selected: ReadonlySet<string>
): boolean {
  if (ev.target === objects) {
    for (const key of ev.changes.keys.keys()) if (selected.has(key)) return true;
    return false;
  }
  const head = ev.path[0];
  return typeof head === 'string' && selected.has(head);
}

export function createPropertiesPanel(
  host: HTMLElement,
  toolManager: ToolManager,
  canvasApp?: CanvasApp,
  scene?: SceneController
): PropertiesPanelHandle {
  const panel = document.createElement('aside');
  panel.className = 'sf-inspector sf-right-panel';
  panel.dataset.role = 'properties-panel';
  panel.setAttribute('aria-label', 'Properties');
  panel.innerHTML = buildPropertiesPanelHtml();
  host.appendChild(panel);
  const dom = queryPropertiesDom(panel);

  const renderSwatches = (): void => {
    dom.fillSwatchesEl.innerHTML = '';
    for (const hex of new Set([...QUICK_SWATCHES, ...loadRecentColors()])) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sf-mini-swatch';
      btn.style.backgroundColor = hex;
      btn.title = hex;
      btn.setAttribute('aria-label', `Fill color ${hex}`);
      btn.addEventListener('click', () => {
        const ids = toolManager.getSelectedIds();
        if (ids.length === 0) return;
        pushRecentColor(hex);
        updateObjects(ids, { fill: hex, color: hex });
        renderSwatches();
      });
      dom.fillSwatchesEl.appendChild(btn);
    }
  };

  const refresh = (): void => {
    const snaps = toolManager
      .getSelectedIds()
      .map((id) => getObjectSnapshot(id))
      .filter((s): s is CanvasObjectSnapshot => Boolean(s));
    syncSelectionToDom(panel, dom, snaps);
  };

  bindPropertiesEvents({ panel, dom, toolManager, refresh, renderSwatches, canvasApp, scene });
  const onObjectsDeep = (events: Y.YEvent<Y.AbstractType<unknown>>[]): void => {
    const selected = new Set(toolManager.getSelectedIds());
    if (selected.size > 0 && events.some((ev) => eventTouchesSelection(ev, selected))) refresh();
  };
  objects.observeDeep(onObjectsDeep);
  const unsubSel = toolManager.onSelectionChange(refresh);
  renderSwatches();
  refresh();

  return {
    refresh,
    destroy: () => (objects.unobserveDeep(onObjectsDeep), unsubSel(), panel.remove()),
  };
}
