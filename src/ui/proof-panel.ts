import * as Y from 'yjs';
import { createObjectId } from '../doc/api.ts';
import { computeDocHash, computeDocHashFull } from '../doc/hash.ts';
import { doc, localOrigin, objects, order, type YObjectMap } from '../doc/schema.ts';
import type { CanvasApp } from '../render/app.ts';
import type { SceneController } from '../render/scene.ts';
import type { SyncController } from '../sync/provider.ts';
import { qs, qsButton } from './dom.ts';
import { ICONS } from './icons.ts';
import { createPerfMonitor, type PerfMetrics } from './perf-monitor.ts';
import { createRemoteSimulator } from './remote-sim.ts';

export interface ProofPanelHandle {
  getHash(): string;
  spawnObjects(count: number): void;
  getPerfMetrics(): PerfMetrics;
  resetPerfMetrics(): void;
  setQualityTierLabel(label: string): void;
  toggleRemoteSim(): boolean;
  destroy(): void;
}

export interface ProofPanelDeps {
  host: HTMLElement;
  rightBarEl: HTMLElement;
  canvasApp: CanvasApp;
  scene: SceneController;
  sync: SyncController;
  getUserName: () => string;
}

const SPAWN_COLORS = ['#FEF3C7', '#DBEAFE', '#DCFCE7', '#FCE7F3', '#EDE9FE'] as const;

function spawnBenchObjects(count: number, canvasApp: CanvasApp, author: string): void {
  const cols = Math.ceil(Math.sqrt(count));
  const camCenter = canvasApp.screenToWorld(
    canvasApp.app.screen.width * 0.5,
    canvasApp.app.screen.height * 0.5
  );
  const originX = camCenter.x - (cols * 210) / 2;
  const originY = camCenter.y - (Math.ceil(count / cols) * 165) / 2;

  doc.transact(() => {
    const ids: string[] = [];
    for (let i = 0; i < count; i++) {
      const id = createObjectId();
      const kind = i % 3;
      const type = kind === 0 ? 'note' : kind === 1 ? 'rect' : 'ellipse';
      const map: YObjectMap = new Y.Map<unknown>();
      map.set('id', id);
      map.set('type', type);
      map.set('x', originX + (i % cols) * 210);
      map.set('y', originY + Math.floor(i / cols) * 165);
      map.set('w', 180);
      map.set('h', 130);
      map.set('rotation', 0);
      map.set('color', SPAWN_COLORS[i % SPAWN_COLORS.length] ?? '#FEF3C7');
      map.set('createdBy', author);
      if (type === 'note') map.set('text', new Y.Text(`Item #${i + 1}`));
      objects.set(id, map);
      ids.push(id);
    }
    order.push(ids);
  }, localOrigin);
}

function buildProofDom(host: HTMLElement, rightBarEl: HTMLElement) {
  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'sf-hash-chip';
  toggleBtn.dataset.role = 'hash-chip';
  toggleBtn.title = 'Deterministic CRDT document hash (click to toggle Proof & Perf panel)';
  toggleBtn.innerHTML = `<span class="sf-hash-label">Hash</span><code data-role="hash-code">00000000</code>`;
  rightBarEl.appendChild(toggleBtn);

  const panel = document.createElement('aside');
  panel.className = 'sf-proof-panel';
  panel.setAttribute('aria-label', 'Proof and performance metrics');
  panel.style.display = 'none';
  panel.innerHTML = `
    <div class="sf-proof-head">
      <strong>Proof &amp; Performance</strong>
      <button type="button" class="sf-proof-close" data-action="close" aria-label="Close">${ICONS.close()}</button>
    </div>
    <dl class="sf-proof-grid">
      <dt>Doc Hash</dt><dd><code data-role="p-hash">00000000</code></dd>
      <dt>Objects</dt><dd data-role="p-count">0</dd>
      <dt>FPS (rAF)</dt><dd data-role="p-fps">—</dd>
      <dt>Frame (avg/p95/p99)</dt><dd data-role="p-framems">—</dd>
      <dt>Long Tasks (&gt;50ms)</dt><dd data-role="p-longtasks">0</dd>
      <dt>Remote Rate</dt><dd data-role="p-rate">0 ops/s</dd>
      <dt>Quality</dt><dd data-role="p-quality">Normal</dd>
      <dt>Sync Status</dt><dd data-role="p-status">syncing</dd>
      <dt>Pending Offline</dt><dd data-role="p-pending">0 edits</dd>
    </dl>
    <div class="sf-proof-actions sf-proof-actions-wrap">
      <button type="button" class="sf-proof-btn" data-spawn="100">+100</button>
      <button type="button" class="sf-proof-btn sf-proof-btn-accent" data-spawn="500">+500</button>
      <button type="button" class="sf-proof-btn" data-spawn="1000">+1000</button>
      <button type="button" class="sf-proof-btn" data-spawn="2000">+2000</button>
    </div>
    <div class="sf-proof-actions sf-proof-sim-row">
      <button type="button" class="sf-proof-btn" data-action="toggle-sim" aria-pressed="false">Sim 10 users (150 ops/s)</button>
    </div>
  `;
  host.appendChild(panel);
  return {
    toggleBtn,
    panel,
    hashCodeEl: qs(toggleBtn, '[data-role="hash-code"]'),
    pHashEl: qs(panel, '[data-role="p-hash"]'),
    pCountEl: qs(panel, '[data-role="p-count"]'),
    pFpsEl: qs(panel, '[data-role="p-fps"]'),
    pFrameMsEl: qs(panel, '[data-role="p-framems"]'),
    pLongTasksEl: qs(panel, '[data-role="p-longtasks"]'),
    pRateEl: qs(panel, '[data-role="p-rate"]'),
    pQualityEl: qs(panel, '[data-role="p-quality"]'),
    pStatusEl: qs(panel, '[data-role="p-status"]'),
    pPendingEl: qs(panel, '[data-role="p-pending"]'),
    simBtn: qsButton(panel, '[data-action="toggle-sim"]'),
    closeBtn: qsButton(panel, '[data-action="close"]'),
  };
}

function wireProofActions(
  dom: ReturnType<typeof buildProofDom>,
  onOpen: () => void,
  onSpawn: (count: number) => void,
  onToggleSim: () => void
): void {
  dom.toggleBtn.addEventListener('click', () => {
    const open = dom.panel.style.display === 'none';
    dom.panel.style.display = open ? 'block' : 'none';
    dom.toggleBtn.classList.toggle('is-open', open);
    if (open) onOpen();
  });
  dom.closeBtn.addEventListener('click', () => {
    dom.panel.style.display = 'none';
    dom.toggleBtn.classList.remove('is-open');
  });
  for (const btn of dom.panel.querySelectorAll<HTMLButtonElement>('[data-spawn]')) {
    btn.addEventListener('click', () => {
      const n = Number.parseInt(btn.dataset.spawn ?? '100', 10);
      if (Number.isFinite(n) && n > 0) onSpawn(n);
    });
  }
  dom.simBtn.addEventListener('click', onToggleSim);
}

function renderPerfTelemetry(
  dom: ReturnType<typeof buildProofDom>,
  scene: SceneController,
  metrics: PerfMetrics
): void {
  dom.pFpsEl.textContent = metrics.samples > 0 ? `${metrics.fps}` : '—';
  dom.pFrameMsEl.textContent =
    metrics.samples > 0
      ? `${metrics.avgFrameMs.toFixed(1)} / ${metrics.p95FrameMs.toFixed(1)} / ${metrics.p99FrameMs.toFixed(1)}`
      : '—';
  dom.pLongTasksEl.textContent = `${metrics.longTaskCount}`;
  dom.pRateEl.textContent = `${metrics.remoteUpdatesPerSec} ops/s`;
  dom.pQualityEl.textContent = metrics.qualityTier;
  const cull = scene.getCullingStats();
  dom.pCountEl.textContent = `${objects.size} (${cull.visible} visible)`;
}

function bindProofTimersAndSync(opts: {
  dom: ReturnType<typeof buildProofDom>;
  scene: SceneController;
  sync: SyncController;
  perfMonitor: ReturnType<typeof createPerfMonitor>;
  refreshHashAndCounts: (force?: boolean) => void;
  markHashDirty: () => void;
}): () => void {
  const { dom, scene, sync, perfMonitor, refreshHashAndCounts, markHashDirty } = opts;
  const onDocUpdate = (_u: Uint8Array, origin: unknown): void => {
    markHashDirty();
    if (origin !== localOrigin) perfMonitor.recordRemoteUpdate();
  };
  doc.on('update', onDocUpdate);
  const unsubSync = sync.onStatusChange((status, pending) => {
    dom.pStatusEl.textContent = status;
    dom.pPendingEl.textContent = pending === 1 ? '1 edit' : `${pending} edits`;
    dom.pPendingEl.classList.toggle('has-pending', pending > 0);
  });
  const fpsTimer = window.setInterval(() => {
    refreshHashAndCounts(false);
    renderPerfTelemetry(dom, scene, perfMonitor.getMetrics());
  }, 350);
  return () => {
    window.clearInterval(fpsTimer);
    doc.off('update', onDocUpdate);
    unsubSync();
  };
}

function createSimController(dom: ReturnType<typeof buildProofDom>) {
  return createRemoteSimulator((running) => {
    dom.simBtn.setAttribute('aria-pressed', String(running));
    dom.simBtn.classList.toggle('sf-proof-btn-accent', running);
    dom.simBtn.textContent = running ? 'Stop 10-user sim' : 'Sim 10 users (150 ops/s)';
  });
}

export function createProofPanel(deps: ProofPanelDeps): ProofPanelHandle {
  const { host, rightBarEl, canvasApp, scene, sync, getUserName } = deps;
  const dom = buildProofDom(host, rightBarEl);
  const perfMonitor = createPerfMonitor();
  perfMonitor.start();
  const sim = createSimController(dom);

  let currentHash = computeDocHash(doc);
  let hashDirty = true;
  let lastHashUpdateAt = 0;

  const refreshHashAndCounts = (force = false): void => {
    const now = performance.now();
    if (!force && (!hashDirty || now - lastHashUpdateAt < 120)) return;
    hashDirty = false;
    lastHashUpdateAt = now;
    currentHash = computeDocHash(doc);
    dom.hashCodeEl.textContent = currentHash;
    dom.pHashEl.textContent = computeDocHashFull(doc);
    const cull = scene.getCullingStats();
    dom.pCountEl.textContent = `${objects.size} (${cull.visible} visible)`;
  };
  const unbindTimers = bindProofTimersAndSync({
    dom,
    scene,
    sync,
    perfMonitor,
    refreshHashAndCounts,
    markHashDirty: () => (hashDirty = true),
  });
  const spawnObjects = (count: number): void => {
    spawnBenchObjects(count, canvasApp, getUserName());
    scene.syncNow();
    hashDirty = true;
    refreshHashAndCounts(true);
  };
  wireProofActions(
    dom,
    () => refreshHashAndCounts(true),
    spawnObjects,
    () => sim.toggle()
  );
  refreshHashAndCounts(true);

  return {
    getHash: () => (refreshHashAndCounts(true), currentHash),
    spawnObjects,
    getPerfMetrics: () => perfMonitor.getMetrics(),
    resetPerfMetrics: () => perfMonitor.reset(),
    setQualityTierLabel: (label) => perfMonitor.setQualityTier(label),
    toggleRemoteSim: () => sim.toggle(),
    destroy: () => {
      unbindTimers();
      sim.destroy();
      perfMonitor.destroy();
      dom.toggleBtn.remove();
      dom.panel.remove();
    },
  };
}
