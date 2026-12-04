import type { CanvasApp } from '../render/app.ts';
import type { SceneController } from '../render/scene.ts';
import { qs, qsButton } from './dom.ts';
import { ICONS } from './icons.ts';
import type { UserNameController } from './name-prompt.ts';

export type ConnectionStatus = 'online' | 'offline' | 'syncing' | 'local';

interface AdhocChipInfo {
  active: boolean;
  peerCount: number;
  label?: string;
}

export interface StatusBarHandle {
  setConnectionStatus(status: ConnectionStatus): void;
  setAdhocInfo(info: AdhocChipInfo): void;
  setOfflineMode(offline: boolean): void;
  setManagedBySync(managed: boolean): void;
  onToggleOffline(listener: (wantOffline: boolean) => void): () => void;
  onRoomClick(listener: () => void): () => void;
  onCreateRoomClick(listener: () => void): () => void;
  onAdhocClick(listener: () => void): () => void;
  getRoomId(): string;
  getRightGroupElement(): HTMLElement;
  destroy(): void;
}

function buildStatusBarDom(host: HTMLElement, roomId: string) {
  const bar = document.createElement('header');
  bar.className = 'sf-topbar';

  const leftGroup = document.createElement('div');
  leftGroup.className = 'sf-pill sf-topbar-left';
  leftGroup.innerHTML = `
    <h1 class="sf-brand"><span class="sf-brand-dot"></span>SyncForge</h1>
    <span class="sf-sep"></span>
    <button type="button" class="sf-room-chip" data-role="room-btn" title="Join, browse, or share rooms">
      Room: <strong data-role="room-name"></strong>
      <span class="sf-room-caret">${ICONS.chevronDown(14)}</span>
    </button>
    <button type="button" class="sf-create-room-btn${roomId ? '' : ' is-prominent'}" data-role="create-room-btn" title="Create a new shared room">
      ${ICONS.plus()}<span>Create room</span>
    </button>
    <span class="sf-sep"></span>
    <span class="sf-count-chip" data-role="count">0 items</span>
    <span class="sf-sep"></span>
    <button type="button" class="sf-zoom-btn" data-role="grid-toggle" title="Toggle grid (Ctrl+')">Grid</button>
    <button type="button" class="sf-zoom-btn" data-role="zoom" title="Reset view to 100% (Shift+0)">100%</button>
  `;

  const rightGroup = document.createElement('div');
  rightGroup.className = 'sf-pill sf-topbar-right';
  rightGroup.innerHTML = `
    <button type="button" class="sf-user-chip" data-role="user" title="Change display name">
      <span class="sf-user-icon">${ICONS.user()}</span><span data-role="username"></span>
    </button>
    <span class="sf-status-chip is-local" data-role="status" role="status" aria-live="polite" aria-atomic="true">
      <span class="sf-status-dot"></span><span data-role="status-label">Local</span>
    </span>
    <button type="button" class="sf-adhoc-btn" data-role="adhoc-toggle" title="PSP-style Ad Hoc offline collaboration">Ad Hoc</button>
    <button type="button" class="sf-offline-btn" data-role="offline-toggle" title="Disconnect/reconnect Cloud WebSocket sync">Go offline</button>
  `;

  bar.append(leftGroup, rightGroup);
  host.appendChild(bar);
  return {
    bar,
    rightGroup,
    roomBtn: qsButton(leftGroup, '[data-role="room-btn"]'),
    createRoomBtn: qsButton(leftGroup, '[data-role="create-room-btn"]'),
    roomNameEl: qs(leftGroup, '[data-role="room-name"]'),
    countEl: qs(leftGroup, '[data-role="count"]'),
    gridBtn: qsButton(leftGroup, '[data-role="grid-toggle"]'),
    zoomBtn: qsButton(leftGroup, '[data-role="zoom"]'),
    userBtn: qsButton(rightGroup, '[data-role="user"]'),
    usernameEl: qs(rightGroup, '[data-role="username"]'),
    statusChip: qs(rightGroup, '[data-role="status"]'),
    statusLabel: qs(rightGroup, '[data-role="status-label"]'),
    adhocBtn: qsButton(rightGroup, '[data-role="adhoc-toggle"]'),
    offlineBtn: qsButton(rightGroup, '[data-role="offline-toggle"]'),
  };
}

function renderConnectionBadge(
  statusChip: HTMLElement,
  statusLabel: HTMLElement,
  adhocBtn: HTMLButtonElement,
  state: { lastCloudStatus: ConnectionStatus; adhocInfo: AdhocChipInfo }
): void {
  const { lastCloudStatus, adhocInfo } = state;
  statusChip.classList.remove('is-online', 'is-offline', 'is-syncing', 'is-local', 'is-adhoc');
  adhocBtn.classList.toggle('is-active', adhocInfo.active);
  adhocBtn.classList.toggle('has-peers', adhocInfo.peerCount > 0);
  const peerWord = adhocInfo.peerCount === 1 ? 'peer' : 'peers';

  if (lastCloudStatus === 'online' && adhocInfo.active && adhocInfo.peerCount > 0) {
    statusChip.classList.add('is-online');
    statusLabel.textContent = `Online + Ad Hoc · ${adhocInfo.peerCount}`;
  } else if (lastCloudStatus === 'online') {
    statusChip.classList.add('is-online');
    statusLabel.textContent = 'Online';
  } else if (adhocInfo.active) {
    statusChip.classList.add('is-adhoc');
    statusLabel.textContent =
      adhocInfo.peerCount > 0 ? `Ad Hoc · ${adhocInfo.peerCount} ${peerWord}` : 'Ad Hoc · waiting';
  } else {
    statusChip.classList.add(`is-${lastCloudStatus}`);
    statusLabel.textContent =
      lastCloudStatus === 'offline'
        ? 'Offline'
        : lastCloudStatus === 'syncing'
          ? 'Syncing'
          : 'Local';
  }
}

function createListeners() {
  return {
    offline: new Set<(wantOffline: boolean) => void>(),
    roomClick: new Set<() => void>(),
    createRoom: new Set<() => void>(),
    adhocClick: new Set<() => void>(),
  };
}

interface WireControlsOpts {
  dom: ReturnType<typeof buildStatusBarDom>;
  canvasApp: CanvasApp;
  userController: UserNameController;
  listeners: ReturnType<typeof createListeners>;
  onToggleOfflineClick: () => void;
}

function wireStatusBarControls(opts: WireControlsOpts): void {
  const { dom, canvasApp, userController, listeners, onToggleOfflineClick } = opts;
  dom.roomBtn.addEventListener('click', () => listeners.roomClick.forEach((l) => l()));
  dom.createRoomBtn.addEventListener('click', () => listeners.createRoom.forEach((l) => l()));
  dom.adhocBtn.addEventListener('click', () => listeners.adhocClick.forEach((l) => l()));
  dom.gridBtn.classList.toggle('is-active', canvasApp.isGridVisible());
  dom.gridBtn.addEventListener('click', () =>
    dom.gridBtn.classList.toggle('is-active', canvasApp.toggleGrid())
  );
  dom.zoomBtn.addEventListener('click', () => canvasApp.resetCamera());
  dom.userBtn.addEventListener('click', () => userController.prompt(true));
  dom.offlineBtn.addEventListener('click', onToggleOfflineClick);
}

interface StatusState {
  isOffline: boolean;
  managedBySync: boolean;
  lastCloudStatus: ConnectionStatus;
  adhocInfo: AdhocChipInfo;
}

function buildStatusHandle(opts: {
  dom: ReturnType<typeof buildStatusBarDom>;
  roomId: string;
  state: StatusState;
  listeners: ReturnType<typeof createListeners>;
  setOfflineMode: (offline: boolean) => void;
  destroy: () => void;
}): StatusBarHandle {
  const { dom, roomId, state, listeners, setOfflineMode, destroy } = opts;
  const renderChip = (): void =>
    renderConnectionBadge(dom.statusChip, dom.statusLabel, dom.adhocBtn, state);
  return {
    setConnectionStatus: (s) => ((state.lastCloudStatus = s), renderChip()),
    setAdhocInfo: (info) => ((state.adhocInfo = info), renderChip()),
    setOfflineMode,
    setManagedBySync: (m) => {
      state.managedBySync = m;
    },
    onToggleOffline: (l) => (listeners.offline.add(l), () => listeners.offline.delete(l)),
    onRoomClick: (l) => (listeners.roomClick.add(l), () => listeners.roomClick.delete(l)),
    onCreateRoomClick: (l) => (listeners.createRoom.add(l), () => listeners.createRoom.delete(l)),
    onAdhocClick: (l) => (listeners.adhocClick.add(l), () => listeners.adhocClick.delete(l)),
    getRoomId: () => roomId,
    getRightGroupElement: () => dom.rightGroup,
    destroy,
  };
}

function bindLiveMetrics(
  dom: ReturnType<typeof buildStatusBarDom>,
  canvasApp: CanvasApp,
  scene: SceneController,
  userController: UserNameController
): Array<() => void> {
  const updateCount = (): void => {
    const n = scene.getObjectCount();
    dom.countEl.textContent = `${n} ${n === 1 ? 'item' : 'items'}`;
  };
  const updateZoom = (): void => {
    dom.zoomBtn.textContent = `${Math.round(canvasApp.getCamera().zoom * 100)}%`;
  };
  updateCount();
  updateZoom();
  dom.usernameEl.textContent = userController.getName();
  return [
    scene.onAfterSync(updateCount),
    canvasApp.onCameraChange(updateZoom),
    userController.onChange((name) => {
      dom.usernameEl.textContent = name;
    }),
  ];
}

export function createStatusBar(
  host: HTMLElement,
  canvasApp: CanvasApp,
  scene: SceneController,
  userController: UserNameController
): StatusBarHandle {
  const roomId = new URLSearchParams(window.location.search).get('room')?.trim() ?? '';
  const dom = buildStatusBarDom(host, roomId);
  const state: StatusState = {
    isOffline: false,
    managedBySync: false,
    lastCloudStatus: 'local',
    adhocInfo: { active: false, peerCount: 0 },
  };
  const listeners = createListeners();

  dom.roomNameEl.textContent = roomId || 'Empty';
  if (!roomId) dom.offlineBtn.style.display = 'none';
  const setOfflineMode = (offline: boolean): void => {
    state.isOffline = offline;
    dom.offlineBtn.textContent = offline ? 'Go online' : 'Go offline';
    dom.offlineBtn.classList.toggle('is-offline', offline);
  };
  wireStatusBarControls({
    dom,
    canvasApp,
    userController,
    listeners,
    onToggleOfflineClick: () => {
      setOfflineMode(!state.isOffline);
      if (!state.managedBySync) {
        state.lastCloudStatus = state.isOffline ? 'offline' : 'local';
        renderConnectionBadge(dom.statusChip, dom.statusLabel, dom.adhocBtn, state);
      }
      listeners.offline.forEach((l) => l(state.isOffline));
    },
  });

  const unsubs = bindLiveMetrics(dom, canvasApp, scene, userController);
  return buildStatusHandle({
    dom,
    roomId,
    state,
    listeners,
    setOfflineMode,
    destroy: () => (unsubs.forEach((u) => u()), dom.bar.remove()),
  });
}
