import {
  alignObjects,
  distributeObjects,
  getObjectSnapshot,
  groupObjects,
  ungroupObject,
  updateObject,
  updateObjects,
  type AlignMode,
} from '../doc/api.ts';
import type { TextAlign } from '../doc/schema.ts';
import type { CanvasApp } from '../render/app.ts';
import type { SceneController } from '../render/scene.ts';
import type { ToolManager } from '../tools/manager.ts';
import { normalizeHex, pushRecentColor, type PropertiesDom } from './properties-dom.ts';

type NumericPropKey = 'x' | 'y' | 'w' | 'h' | 'rotation' | 'radius' | 'strokeWidth' | 'fontSize';

function bindNumericFields(
  dom: PropertiesDom,
  toolManager: ToolManager,
  refresh: () => void
): void {
  const fields: Array<[HTMLInputElement, NumericPropKey]> = [
    [dom.xIn, 'x'],
    [dom.yIn, 'y'],
    [dom.wIn, 'w'],
    [dom.hIn, 'h'],
    [dom.rotIn, 'rotation'],
    [dom.radIn, 'radius'],
    [dom.strokeWIn, 'strokeWidth'],
    [dom.fontSizeIn, 'fontSize'],
  ];
  for (const [input, key] of fields) {
    input.addEventListener('change', () => {
      const ids = toolManager.getSelectedIds();
      if (ids.length === 0) return;
      const val = Number.parseFloat(input.value);
      if (!Number.isFinite(val)) return void refresh();
      if (key === 'w' || key === 'h') updateObjects(ids, { [key]: Math.max(12, val) });
      else if (key === 'rotation') updateObjects(ids, { rotation: ((val % 360) + 360) % 360 });
      else updateObjects(ids, { [key]: val });
    });
  }
}

function bindColorControls(
  dom: PropertiesDom,
  toolManager: ToolManager,
  refresh: () => void,
  renderSwatches: () => void
): void {
  dom.fillPickerIn.addEventListener('input', () => {
    const ids = toolManager.getSelectedIds();
    if (ids.length === 0) return;
    const hex = dom.fillPickerIn.value.toUpperCase();
    dom.fillIn.value = hex;
    pushRecentColor(hex);
    updateObjects(ids, { fill: hex, color: hex });
    renderSwatches();
  });
  dom.fillIn.addEventListener('change', () => {
    const ids = toolManager.getSelectedIds();
    if (ids.length === 0) return;
    const norm = normalizeHex(dom.fillIn.value);
    if (!norm) return void refresh();
    if (norm !== 'none') pushRecentColor(norm);
    updateObjects(ids, norm === 'none' ? { fill: 'none' } : { fill: norm, color: norm });
    renderSwatches();
  });
  dom.clearFillBtn.addEventListener('click', () => {
    const ids = toolManager.getSelectedIds();
    if (ids.length > 0) updateObjects(ids, { fill: 'none' });
  });
  dom.strokePickerIn.addEventListener('input', () => {
    const ids = toolManager.getSelectedIds();
    if (ids.length === 0) return;
    const hex = dom.strokePickerIn.value.toUpperCase();
    dom.strokeIn.value = hex;
    for (const id of ids) {
      const s = getObjectSnapshot(id);
      if (s) updateObject(id, { stroke: hex, strokeWidth: s.strokeWidth > 0 ? s.strokeWidth : 2 });
    }
  });
  dom.strokeIn.addEventListener('change', () => {
    const ids = toolManager.getSelectedIds();
    if (ids.length === 0) return;
    const norm = normalizeHex(dom.strokeIn.value);
    if (!norm) return void refresh();
    updateObjects(ids, { stroke: norm });
  });
  dom.clearStrokeBtn.addEventListener('click', () => {
    const ids = toolManager.getSelectedIds();
    if (ids.length > 0) updateObjects(ids, { stroke: 'none' });
  });
}

export interface PropBindingOpts {
  panel: HTMLElement;
  dom: PropertiesDom;
  toolManager: ToolManager;
  refresh: () => void;
  renderSwatches: () => void;
  canvasApp?: CanvasApp;
  scene?: SceneController;
}

function bindGroupAlignExport(opts: PropBindingOpts): void {
  const { panel, dom, toolManager, canvasApp, scene } = opts;
  dom.groupBtn.addEventListener('click', () => {
    const gid = groupObjects(toolManager.getSelectedIds());
    if (gid) toolManager.setSelectedIds([gid]);
  });
  dom.ungroupBtn.addEventListener('click', () => {
    const released = toolManager
      .getSelectedIds()
      .flatMap((id) => (getObjectSnapshot(id)?.type === 'group' ? ungroupObject(id) : []));
    if (released.length > 0) toolManager.setSelectedIds(released);
  });
  for (const btn of panel.querySelectorAll<HTMLButtonElement>('[data-align-op]')) {
    btn.addEventListener('click', () =>
      alignObjects(toolManager.getSelectedIds(), btn.dataset.alignOp as AlignMode)
    );
  }
  for (const btn of panel.querySelectorAll<HTMLButtonElement>('[data-dist]')) {
    btn.addEventListener('click', () =>
      distributeObjects(toolManager.getSelectedIds(), btn.dataset.dist as 'x' | 'y')
    );
  }
  for (const btn of panel.querySelectorAll<HTMLButtonElement>('[data-export]')) {
    btn.addEventListener('click', () => {
      if (!canvasApp || !scene) return;
      const resolution = Number.parseInt(btn.dataset.export ?? '1', 10) || 1;
      const ids = toolManager.getSelectedIds();
      const singleId = ids.length === 1 ? ids[0] : undefined;
      const target =
        (singleId ? scene.getViewContainer(singleId) : undefined) ?? canvasApp.sceneLayer;
      void canvasApp.app.renderer.extract.base64({ target, resolution }).then((dataUrl) => {
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `syncforge-${resolution}x.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      });
    });
  }
}

export function bindPropertiesEvents(opts: PropBindingOpts): void {
  const { panel, dom, toolManager, refresh, renderSwatches } = opts;
  dom.nameIn.addEventListener('change', () => {
    const ids = toolManager.getSelectedIds();
    const val = dom.nameIn.value.trim();
    if (ids.length > 0 && val) updateObjects(ids, { name: val });
  });
  bindNumericFields(dom, toolManager, refresh);
  dom.opRangeIn.addEventListener('input', () => {
    const ids = toolManager.getSelectedIds();
    const pct = Number.parseFloat(dom.opRangeIn.value);
    if (ids.length > 0 && Number.isFinite(pct)) {
      dom.opIn.value = String(Math.round(pct));
      updateObjects(ids, { opacity: pct / 100 });
    }
  });
  dom.opIn.addEventListener('change', () => {
    const ids = toolManager.getSelectedIds();
    const pct = Number.parseFloat(dom.opIn.value);
    if (ids.length > 0 && Number.isFinite(pct))
      updateObjects(ids, { opacity: Math.min(100, Math.max(0, pct)) / 100 });
  });
  bindColorControls(dom, toolManager, refresh, renderSwatches);
  dom.fontWeightSel.addEventListener('change', () => {
    const ids = toolManager.getSelectedIds();
    if (ids.length > 0) updateObjects(ids, { fontWeight: dom.fontWeightSel.value });
  });
  for (const btn of panel.querySelectorAll<HTMLButtonElement>('[data-align]')) {
    btn.addEventListener('click', () => {
      const ids = toolManager.getSelectedIds();
      if (ids.length > 0) updateObjects(ids, { textAlign: btn.dataset.align as TextAlign });
    });
  }
  dom.clipCheck.addEventListener('change', () => {
    const ids = toolManager
      .getSelectedIds()
      .filter((id) => getObjectSnapshot(id)?.type === 'frame');
    if (ids.length > 0) updateObjects(ids, { clipContent: dom.clipCheck.checked });
  });
  bindGroupAlignExport(opts);
}
