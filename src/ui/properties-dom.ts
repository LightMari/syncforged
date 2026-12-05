import type { CanvasObjectSnapshot } from '../doc/schema.ts';
import { qs, qsButton, qsInput } from './dom.ts';
import { ICONS } from './icons.ts';

export const QUICK_SWATCHES = [
  '#FEF3C7',
  '#DBEAFE',
  '#DCFCE7',
  '#FCE7F3',
  '#2563EB',
  '#171717',
  '#FFFFFF',
];
const RECENT_COLORS_KEY = 'syncforge:recent-colors';

export function loadRecentColors(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_COLORS_KEY);
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(arr)
      ? arr
          .filter((c): c is string => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c))
          .slice(0, 6)
      : [];
  } catch {
    return [];
  }
}

export function pushRecentColor(hex: string): void {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return;
  const upper = hex.toUpperCase();
  const next = [upper, ...loadRecentColors().filter((c) => c.toUpperCase() !== upper)].slice(0, 6);
  try {
    localStorage.setItem(RECENT_COLORS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage error
  }
}

export function commonValue<T>(
  snaps: CanvasObjectSnapshot[],
  getter: (s: CanvasObjectSnapshot) => T
): T | 'mixed' {
  const firstSnap = snaps[0];
  if (!firstSnap) return 'mixed';
  const first = getter(firstSnap);
  for (let i = 1; i < snaps.length; i++) {
    const snap = snaps[i];
    if (snap && getter(snap) !== first) return 'mixed';
  }
  return first;
}

export function normalizeHex(raw: string): string | null {
  const s = raw.trim();
  if (s.toLowerCase() === 'none') return 'none';
  const withHash = s.startsWith('#') ? s : `#${s}`;
  if (/^#[0-9a-fA-F]{6}$/.test(withHash)) return withHash.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(withHash)) {
    const [, r, g, b] = withHash;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return null;
}

function buildStyleSectionsHtml(): string {
  return `
      <div class="sf-prop-section">
        <div class="sf-prop-label">Opacity</div>
        <div class="sf-prop-row">
          <input type="range" class="sf-range" min="0" max="100" step="1" data-field="opacity-range" aria-label="Opacity percentage slider" />
          <label class="sf-num-field sf-num-compact"><input type="number" min="0" max="100" step="1" data-field="opacity" aria-label="Opacity percentage" /><span>%</span></label>
        </div>
      </div>
      <div class="sf-prop-section" data-section="fill">
        <div class="sf-prop-label-row"><span class="sf-prop-label" data-role="fill-label">Fill</span><button type="button" class="sf-mini-btn" data-action="clear-fill">None</button></div>
        <div class="sf-color-row">
          <input type="color" class="sf-color-picker" data-field="fill-picker" aria-label="Fill color picker" />
          <input type="text" class="sf-prop-input sf-hex-input" data-field="fill" placeholder="#FEF3C7 or none" aria-label="Fill hex color" />
        </div>
        <div class="sf-mini-swatches" data-role="fill-swatches"></div>
      </div>
      <div class="sf-prop-section">
        <div class="sf-prop-label-row"><span class="sf-prop-label">Stroke</span><button type="button" class="sf-mini-btn" data-action="clear-stroke">None</button></div>
        <div class="sf-color-row">
          <input type="color" class="sf-color-picker" data-field="stroke-picker" aria-label="Stroke color picker" />
          <input type="text" class="sf-prop-input sf-hex-input" data-field="stroke" placeholder="#2563EB or none" aria-label="Stroke hex color" />
          <label class="sf-num-field sf-num-w"><input type="number" min="0" max="40" step="0.5" data-field="strokeWidth" aria-label="Stroke width" /></label>
        </div>
      </div>`;
}

function buildFooterSectionsHtml(): string {
  return `
      <div class="sf-prop-section" data-section="text" style="display:none">
        <div class="sf-prop-label">Typography</div>
        <div class="sf-prop-grid-2">
          <label class="sf-num-field"><span>Size</span><input type="number" min="8" max="160" step="1" data-field="fontSize" /></label>
          <select class="sf-prop-select" data-field="fontWeight" aria-label="Font weight"><option value="400">Regular</option><option value="500">Medium</option><option value="600">Semibold</option><option value="700">Bold</option></select>
        </div>
        <div class="sf-align-row"><button type="button" class="sf-align-btn" data-align="left">Left</button><button type="button" class="sf-align-btn" data-align="center">Center</button><button type="button" class="sf-align-btn" data-align="right">Right</button></div>
      </div>
      <div class="sf-prop-section" data-section="frame" style="display:none">
        <label class="sf-check-row"><input type="checkbox" data-field="clipContent" /><span>Clip content inside frame</span></label>
      </div>
      <div class="sf-prop-section" data-section="group" style="display:none">
        <div class="sf-prop-row"><button type="button" class="sf-proof-btn sf-proof-btn-accent" data-action="group" style="display:none">Group (Ctrl+G)</button><button type="button" class="sf-proof-btn" data-action="ungroup" style="display:none">Ungroup (Ctrl+Shift+G)</button></div>
      </div>
      <div class="sf-prop-section" data-section="align" style="display:none">
        <div class="sf-prop-label">Align &amp; Distribute</div>
        <div class="sf-align-grid">
          <button type="button" class="sf-align-btn" data-align-op="left" title="Align left" aria-label="Align left">${ICONS.alignLeft()}</button>
          <button type="button" class="sf-align-btn" data-align-op="center" title="Align center" aria-label="Align center">${ICONS.alignCenter()}</button>
          <button type="button" class="sf-align-btn" data-align-op="right" title="Align right" aria-label="Align right">${ICONS.alignRight()}</button>
          <button type="button" class="sf-align-btn" data-align-op="top" title="Align top" aria-label="Align top">${ICONS.alignTop()}</button>
          <button type="button" class="sf-align-btn" data-align-op="middle" title="Align middle" aria-label="Align middle">${ICONS.alignMiddle()}</button>
          <button type="button" class="sf-align-btn" data-align-op="bottom" title="Align bottom" aria-label="Align bottom">${ICONS.alignBottom()}</button>
          <button type="button" class="sf-align-btn" data-dist="x" title="Distribute horizontally" aria-label="Distribute horizontally">${ICONS.distX()}</button>
          <button type="button" class="sf-align-btn" data-dist="y" title="Distribute vertically" aria-label="Distribute vertically">${ICONS.distY()}</button>
        </div>
      </div>
      <div class="sf-prop-section" data-section="export">
        <div class="sf-prop-label">Export PNG</div>
        <div class="sf-prop-row"><button type="button" class="sf-proof-btn" data-export="1">Export 1× PNG</button><button type="button" class="sf-proof-btn" data-export="2">Export 2× PNG</button></div>
      </div>`;
}

export function buildPropertiesPanelHtml(): string {
  return `
    <div class="sf-panel-head"><span class="sf-panel-title">Properties</span><span class="sf-panel-badge" data-role="sel-badge">None</span></div>
    <div class="sf-panel-empty" data-role="empty">Select a layer or shape to edit layout, colors, and typography</div>
    <div class="sf-prop-body" data-role="body" style="display:none">
      <div class="sf-prop-section"><div class="sf-prop-row"><input type="text" class="sf-prop-input sf-prop-name" data-field="name" placeholder="Layer name" aria-label="Layer name" /></div></div>
      <div class="sf-prop-section">
        <div class="sf-prop-label">Layout</div>
        <div class="sf-prop-grid-2">
          <label class="sf-num-field"><span>X</span><input type="number" step="1" data-field="x" /></label>
          <label class="sf-num-field"><span>Y</span><input type="number" step="1" data-field="y" /></label>
          <label class="sf-num-field"><span>W</span><input type="number" min="12" step="1" data-field="w" /></label>
          <label class="sf-num-field"><span>H</span><input type="number" min="12" step="1" data-field="h" /></label>
          <label class="sf-num-field"><span>Rot°</span><input type="number" step="1" data-field="rotation" /></label>
          <label class="sf-num-field"><span>Rad</span><input type="number" min="0" step="1" data-field="radius" /></label>
        </div>
      </div>${buildStyleSectionsHtml()}${buildFooterSectionsHtml()}
    </div>
  `;
}

export function queryPropertiesDom(panel: HTMLElement) {
  return {
    badgeEl: qs(panel, '[data-role="sel-badge"]'),
    emptyEl: qs(panel, '[data-role="empty"]'),
    bodyEl: qs(panel, '[data-role="body"]'),
    fillSection: qs(panel, '[data-section="fill"]'),
    fillLabelEl: qs(panel, '[data-role="fill-label"]'),
    textSection: qs(panel, '[data-section="text"]'),
    frameSection: qs(panel, '[data-section="frame"]'),
    groupSection: qs(panel, '[data-section="group"]'),
    alignSection: qs(panel, '[data-section="align"]'),
    groupBtn: qsButton(panel, '[data-action="group"]'),
    ungroupBtn: qsButton(panel, '[data-action="ungroup"]'),
    clearFillBtn: qsButton(panel, '[data-action="clear-fill"]'),
    clearStrokeBtn: qsButton(panel, '[data-action="clear-stroke"]'),
    fillSwatchesEl: qs(panel, '[data-role="fill-swatches"]'),
    nameIn: qsInput(panel, '[data-field="name"]'),
    xIn: qsInput(panel, '[data-field="x"]'),
    yIn: qsInput(panel, '[data-field="y"]'),
    wIn: qsInput(panel, '[data-field="w"]'),
    hIn: qsInput(panel, '[data-field="h"]'),
    rotIn: qsInput(panel, '[data-field="rotation"]'),
    radIn: qsInput(panel, '[data-field="radius"]'),
    opRangeIn: qsInput(panel, '[data-field="opacity-range"]'),
    opIn: qsInput(panel, '[data-field="opacity"]'),
    fillPickerIn: qsInput(panel, '[data-field="fill-picker"]'),
    fillIn: qsInput(panel, '[data-field="fill"]'),
    strokePickerIn: qsInput(panel, '[data-field="stroke-picker"]'),
    strokeIn: qsInput(panel, '[data-field="stroke"]'),
    strokeWIn: qsInput(panel, '[data-field="strokeWidth"]'),
    fontSizeIn: qsInput(panel, '[data-field="fontSize"]'),
    fontWeightSel: qs<HTMLSelectElement>(panel, '[data-field="fontWeight"]'),
    clipCheck: qsInput(panel, '[data-field="clipContent"]'),
  };
}

export type PropertiesDom = ReturnType<typeof queryPropertiesDom>;
