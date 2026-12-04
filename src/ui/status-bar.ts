import type { CanvasApp } from '../render/app.ts';
import type { SceneController } from '../render/scene.ts';
import type { UserNameController } from './name-prompt.ts';

export type ConnectionStatus = 'online' | 'offline' | 'syncing' | 'local';

export interface StatusBarHandle {
  setConnectionStatus(status: ConnectionStatus): void;
  setOfflineMode(offline: boolean): void;
  setManagedBySync(managed: boolean): void;
  onToggleOffline(listener: (wantOffline: boolean) => void): () => void;
  onRoomClick(listener: () => void): () => void;
  getRoomId(): string;
  getRightGroupElement(): HTMLElement;
  destroy(): void;
}

export function createStatusBar(
  host: HTMLElement,
  canvasApp: CanvasApp,
  scene: SceneController,
  userController: UserNameController
): StatusBarHandle {
  const params = new URLSearchParams(window.location.search);
  const roomId = params.get('room')?.trim() || 'demo';

  const bar = document.createElement('header');
  bar.className = 'sf-topbar';

  const leftGroup = document.createElement('div');
  leftGroup.className = 'sf-pill sf-topbar-left';
  leftGroup.innerHTML = `
    <span class="sf-brand">
      <span class="sf-brand-dot"></span>
      SyncForge
    </span>
    <span class="sf-sep"></span>
    <button type="button" class="sf-room-chip" data-role="room-btn" title="Create, join, or share this room">
      Room: <strong data-role="room-name"></strong>
      <span class="sf-room-caret">▾</span>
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
      <span class="sf-user-dot"></span>
      <span data-role="username"></span>
    </button>
    <span class="sf-status-chip is-local" data-role="status">
      <span class="sf-status-dot"></span>
      <span data-role="status-label">Local Only</span>
    </span>
    <button type="button" class="sf-offline-btn" data-role="offline-toggle" title="Disconnect/reconnect WebSocket sync while keeping local edits">
      Go offline
    </button>
  `;

  bar.appendChild(leftGroup);
  bar.appendChild(rightGroup);
  host.appendChild(bar);

  const roomBtn = leftGroup.querySelector<HTMLButtonElement>('[data-role="room-btn"]')!;
  const roomNameEl = leftGroup.querySelector<HTMLElement>('[data-role="room-name"]')!;
  const countEl = leftGroup.querySelector<HTMLElement>('[data-role="count"]')!;
  const gridBtn = leftGroup.querySelector<HTMLButtonElement>('[data-role="grid-toggle"]')!;
  const zoomBtn = leftGroup.querySelector<HTMLButtonElement>('[data-role="zoom"]')!;
  const userBtn = rightGroup.querySelector<HTMLButtonElement>('[data-role="user"]')!;
  const usernameEl = rightGroup.querySelector<HTMLElement>('[data-role="username"]')!;
  const statusChip = rightGroup.querySelector<HTMLElement>('[data-role="status"]')!;
  const statusLabel = rightGroup.querySelector<HTMLElement>('[data-role="status-label"]')!;
  const offlineBtn = rightGroup.querySelector<HTMLButtonElement>('[data-role="offline-toggle"]')!;

  let isOffline = false;
  let managedBySync = false;
  const offlineListeners = new Set<(wantOffline: boolean) => void>();
  const roomClickListeners = new Set<() => void>();

  roomNameEl.textContent = roomId;

  function updateCount(): void {
    const n = scene.getObjectCount();
    countEl.textContent = `${n} ${n === 1 ? 'item' : 'items'}`;
  }

  function updateZoom(): void {
    const pct = Math.round(canvasApp.getCamera().zoom * 100);
    zoomBtn.textContent = `${pct}%`;
  }

  function updateUser(name: string): void {
    usernameEl.textContent = name;
  }

  function setConnectionStatus(status: ConnectionStatus): void {
    statusChip.classList.remove('is-online', 'is-offline', 'is-syncing', 'is-local');
    statusChip.classList.add(`is-${status}`);
    if (status === 'online') statusLabel.textContent = 'Online';
    else if (status === 'offline') statusLabel.textContent = 'Offline';
    else if (status === 'syncing') statusLabel.textContent = 'Syncing…';
    else statusLabel.textContent = 'Local Only';
  }

  function setOfflineMode(offline: boolean): void {
    isOffline = offline;
    offlineBtn.textContent = offline ? 'Go online' : 'Go offline';
    offlineBtn.classList.toggle('is-offline', offline);
  }

  roomBtn.addEventListener('click', () => {
    for (const listener of roomClickListeners) {
      listener();
    }
  });

  gridBtn.classList.toggle('is-active', canvasApp.isGridVisible());
  gridBtn.addEventListener('click', () => {
    const on = canvasApp.toggleGrid();
    gridBtn.classList.toggle('is-active', on);
  });

  zoomBtn.addEventListener('click', () => {
    canvasApp.resetCamera();
  });

  userBtn.addEventListener('click', () => {
    userController.prompt(true);
  });

  offlineBtn.addEventListener('click', () => {
    const nextOffline = !isOffline;
    setOfflineMode(nextOffline);
    if (!managedBySync) {
      setConnectionStatus(nextOffline ? 'offline' : 'local');
    }
    for (const listener of offlineListeners) {
      listener(nextOffline);
    }
  });

  updateCount();
  updateZoom();
  updateUser(userController.getName());

  const unsubScene = scene.onAfterSync(updateCount);
  const unsubCam = canvasApp.onCameraChange(updateZoom);
  const unsubUser = userController.onChange(updateUser);

  return {
    setConnectionStatus,
    setOfflineMode,
    setManagedBySync(managed: boolean) {
      managedBySync = managed;
    },
    onToggleOffline(listener) {
      offlineListeners.add(listener);
      return () => offlineListeners.delete(listener);
    },
    onRoomClick(listener) {
      roomClickListeners.add(listener);
      return () => roomClickListeners.delete(listener);
    },
    getRoomId: () => roomId,
    getRightGroupElement: () => rightGroup,
    destroy() {
      unsubScene();
      unsubCam();
      unsubUser();
      bar.remove();
    },
  };
}
