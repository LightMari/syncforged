/**
 * Accessible "While you were offline" catch-up card anchored below the top bar.
 */
import type { CanvasApp } from '../render/app.ts';
import { createHighlightPulse, type HighlightPulse } from '../render/highlight-pulse.ts';
import type { SceneController } from '../render/scene.ts';
import { diffSnapshots } from '../sync/catchup-diff.ts';
import type { CatchupCycle } from '../sync/catchup-snapshots.ts';
import {
  buildCatchupSummary,
  type CatchupDetailItem,
  type CatchupSummary,
} from '../sync/catchup-summary.ts';
import type { ToolManager } from '../tools/manager.ts';
import { qs, qsButton } from './dom.ts';
import { ICONS } from './icons.ts';

export interface CatchupCardDeps {
  host: HTMLElement;
  canvasApp: CanvasApp;
  scene: SceneController;
  toolManager: ToolManager;
  getUserName: () => string;
}

export interface CatchupCardHandle {
  presentCycle(cycle: CatchupCycle): void;
  dismiss(): void;
  isVisible(): boolean;
  destroy(): void;
}

interface CardDom {
  root: HTMLElement;
  heading: HTMLElement;
  linesEl: HTMLElement;
  showBtn: HTMLButtonElement;
  prevBtn: HTMLButtonElement;
  nextBtn: HTMLButtonElement;
  counterEl: HTMLElement;
  detailsBtn: HTMLButtonElement;
  detailsList: HTMLElement;
  dismissBtn: HTMLButtonElement;
  closeIconBtn: HTMLButtonElement;
}

interface CardState {
  summary: CatchupSummary | null;
  focusIds: string[];
  focusIdx: number;
  detailsOpen: boolean;
  destroyed: boolean;
  idleId: number | null;
}

function buildCardDom(host: HTMLElement): CardDom {
  const root = document.createElement('aside');
  root.className = 'sf-catchup-card';
  root.dataset.role = 'catchup-card';
  root.setAttribute('role', 'region');
  root.setAttribute('aria-labelledby', 'sf-catchup-heading');
  root.hidden = true;
  root.innerHTML = `
    <div class="sf-catchup-header">
      <h2 id="sf-catchup-heading" class="sf-catchup-heading"></h2>
      <button type="button" class="sf-catchup-close" data-role="close-x" aria-label="Dismiss catch-up summary">
        ${ICONS.close()}
      </button>
    </div>
    <ul class="sf-catchup-lines" aria-live="polite" aria-atomic="true"></ul>
    <div class="sf-catchup-actions">
      <button type="button" class="sf-catchup-btn sf-catchup-primary" data-role="show">Show changes</button>
      <div class="sf-catchup-stepper" data-role="stepper">
        <button type="button" class="sf-catchup-btn" data-role="prev" aria-label="Previous changed object">Previous</button>
        <span class="sf-catchup-counter" data-role="counter"></span>
        <button type="button" class="sf-catchup-btn" data-role="next" aria-label="Next changed object">Next</button>
      </div>
      <button type="button" class="sf-catchup-btn" data-role="details-toggle" aria-expanded="false" aria-controls="sf-catchup-details-list">Details</button>
      <button type="button" class="sf-catchup-btn" data-role="dismiss">Dismiss</button>
    </div>
    <ul id="sf-catchup-details-list" class="sf-catchup-details" hidden></ul>
  `;
  host.appendChild(root);

  return {
    root,
    heading: qs(root, '#sf-catchup-heading'),
    linesEl: qs(root, '.sf-catchup-lines'),
    showBtn: qsButton(root, '[data-role="show"]'),
    prevBtn: qsButton(root, '[data-role="prev"]'),
    nextBtn: qsButton(root, '[data-role="next"]'),
    counterEl: qs(root, '[data-role="counter"]'),
    detailsBtn: qsButton(root, '[data-role="details-toggle"]'),
    detailsList: qs(root, '#sf-catchup-details-list'),
    dismissBtn: qsButton(root, '[data-role="dismiss"]'),
    closeIconBtn: qsButton(root, '[data-role="close-x"]'),
  };
}

function populateLines(linesEl: HTMLElement, lines: readonly string[]): void {
  linesEl.textContent = '';
  for (const line of lines) {
    const li = document.createElement('li');
    li.textContent = line;
    linesEl.appendChild(li);
  }
}

function populateDetails(
  listEl: HTMLElement,
  details: readonly CatchupDetailItem[],
  onSelect: (item: CatchupDetailItem) => void
): void {
  listEl.textContent = '';
  for (const item of details) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sf-catchup-detail-btn';
    btn.disabled = !item.endedOnBoard;

    const nameSpan = document.createElement('span');
    nameSpan.className = 'sf-catchup-detail-name';
    nameSpan.textContent = item.label;

    const metaSpan = document.createElement('span');
    metaSpan.className = 'sf-catchup-detail-meta';
    metaSpan.textContent =
      item.actor === 'merged' ? item.summary : `${item.summary} (${item.actor})`;

    btn.append(nameSpan, metaSpan);
    if (item.endedOnBoard) {
      btn.addEventListener('click', () => onSelect(item));
    }
    li.appendChild(btn);
    listEl.appendChild(li);
  }
}

function syncStepperUi(dom: CardDom, state: CardState): void {
  const count = state.focusIds.length;
  dom.showBtn.disabled = count === 0;
  dom.prevBtn.disabled = count <= 1;
  dom.nextBtn.disabled = count <= 1;
  if (count === 0) {
    dom.counterEl.textContent = '0 / 0';
  } else if (state.focusIdx < 0) {
    dom.counterEl.textContent = `${count} items`;
  } else {
    dom.counterEl.textContent = `${state.focusIdx + 1} / ${count}`;
  }
}

function scheduleDiffWork(cycle: CatchupCycle, state: CardState, run: () => void): void {
  const large = cycle.baseline.size > 500 || cycle.merged.size > 500;
  if (!large) return run();
  if (typeof window.requestIdleCallback === 'function') {
    state.idleId = window.requestIdleCallback(() => {
      state.idleId = null;
      if (!state.destroyed) run();
    });
    return;
  }
  state.idleId = window.setTimeout(() => {
    state.idleId = null;
    if (!state.destroyed) run();
  }, 16);
}

function cancelScheduledWork(state: CardState): void {
  if (state.idleId === null) return;
  if (typeof window.cancelIdleCallback === 'function') {
    window.cancelIdleCallback(state.idleId);
  } else {
    window.clearTimeout(state.idleId);
  }
  state.idleId = null;
}

function wireCardEvents(opts: {
  dom: CardDom;
  state: CardState;
  deps: CatchupCardDeps;
  pulse: HighlightPulse;
  focusSingle: (id: string) => void;
  dismiss: () => void;
}): () => void {
  const { dom, state, focusSingle, dismiss, pulse } = opts;

  const stepBy = (delta: number): void => {
    const len = state.focusIds.length;
    if (len === 0) return;
    state.focusIdx =
      state.focusIdx < 0 ? (delta > 0 ? 0 : len - 1) : (state.focusIdx + delta + len) % len;
    const targetId = state.focusIds[state.focusIdx];
    syncStepperUi(dom, state);
    if (targetId) focusSingle(targetId);
  };

  dom.showBtn.addEventListener('click', () => {
    if (state.focusIds.length > 0) pulse.fitAndPulse(state.focusIds);
  });
  dom.prevBtn.addEventListener('click', () => stepBy(-1));
  dom.nextBtn.addEventListener('click', () => stepBy(1));
  dom.detailsBtn.addEventListener('click', () => {
    state.detailsOpen = !state.detailsOpen;
    dom.detailsBtn.setAttribute('aria-expanded', state.detailsOpen ? 'true' : 'false');
    dom.detailsList.hidden = !state.detailsOpen;
  });
  dom.dismissBtn.addEventListener('click', dismiss);
  dom.closeIconBtn.addEventListener('click', dismiss);

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && !dom.root.hidden) {
      e.preventDefault();
      dismiss();
    }
  };
  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}

function resetCardState(dom: CardDom, state: CardState, pulse: HighlightPulse): void {
  cancelScheduledWork(state);
  pulse.stop();
  state.summary = null;
  state.focusIds = [];
  state.focusIdx = -1;
  state.detailsOpen = false;
  dom.root.hidden = true;
  dom.detailsList.hidden = true;
  dom.detailsBtn.setAttribute('aria-expanded', 'false');
  dom.linesEl.textContent = '';
  dom.detailsList.textContent = '';
}

function applySummaryToCard(opts: {
  dom: CardDom;
  state: CardState;
  deps: CatchupCardDeps;
  summary: CatchupSummary;
  focusSingle: (id: string) => void;
}): void {
  const { dom, state, deps, summary, focusSingle } = opts;
  state.summary = summary;
  state.focusIds = summary.focusIds.filter((id) => deps.scene.getObjectBounds(id) !== null);
  state.focusIdx = -1;
  state.detailsOpen = false;
  dom.heading.textContent = summary.headline;
  populateLines(dom.linesEl, summary.lines);
  populateDetails(dom.detailsList, summary.details, (item) => {
    const idx = state.focusIds.indexOf(item.id);
    if (idx !== -1) state.focusIdx = idx;
    syncStepperUi(dom, state);
    focusSingle(item.id);
  });
  dom.detailsBtn.textContent = `Details (${summary.details.length})`;
  dom.detailsBtn.setAttribute('aria-expanded', 'false');
  dom.detailsList.hidden = true;
  syncStepperUi(dom, state);
  dom.root.hidden = false;
}

export function createCatchupCard(deps: CatchupCardDeps): CatchupCardHandle {
  const dom = buildCardDom(deps.host);
  const pulse = createHighlightPulse(deps.canvasApp, deps.scene);
  const state: CardState = {
    summary: null,
    focusIds: [],
    focusIdx: -1,
    detailsOpen: false,
    destroyed: false,
    idleId: null,
  };

  const dismiss = (): void => resetCardState(dom, state, pulse);
  const focusSingle = (id: string): void => {
    deps.scene.syncNow();
    deps.toolManager.setActiveTool('select');
    deps.toolManager.setSelectedIds([id]);
    pulse.fitAndPulse([id]);
  };
  const unbindEvents = wireCardEvents({ dom, state, deps, pulse, focusSingle, dismiss });

  return {
    presentCycle(cycle: CatchupCycle): void {
      if (state.destroyed) return;
      cancelScheduledWork(state);
      scheduleDiffWork(cycle, state, () => {
        deps.scene.syncNow();
        const diff = diffSnapshots(cycle);
        const summary = buildCatchupSummary(diff, {
          source: cycle.source,
          offlineAt: cycle.offlineAt,
          reconnectedAt: cycle.reconnectedAt,
          localUserName: deps.getUserName(),
          customLabel: cycle.customLabel,
        });
        if (summary) applySummaryToCard({ dom, state, deps, summary, focusSingle });
      });
    },
    dismiss,
    isVisible: () => !dom.root.hidden,
    destroy(): void {
      state.destroyed = true;
      dismiss();
      unbindEvents();
      pulse.destroy();
      dom.root.remove();
    },
  };
}
