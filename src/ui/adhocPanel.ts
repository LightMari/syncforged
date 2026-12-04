import type { AwarenessController } from '../sync/awareness.ts';
import type { AdhocProvider } from '../sync/adhocProvider.ts';
import type { SyncController } from '../sync/provider.ts';
import { startBroadcastAdhoc, type BroadcastSession } from '../sync/transport/broadcast.ts';
import { createWebSocketTransport } from '../sync/transport/websocket.ts';
import type { Transport } from '../sync/transport/types.ts';
import { buildAdhocHtml, queryAdhocDom, wireAdhocPanelDom, type AdhocTabId } from './adhoc-dom.ts';
import {
  normalizeHostWsUrl,
  probeAndRenderHost,
  renderAdhocPanelState,
  shouldAutoStartBroadcast,
} from './adhoc-host-view.ts';

export interface AdhocPanelHandle {
  open(): void;
  close(): void;
  toggle(): void;
  getP2PContainer(): HTMLElement;
  destroy(): void;
}

export interface AdhocPanelDeps {
  host: HTMLElement;
  roomId: string;
  sync: SyncController;
  adhoc: AdhocProvider;
  awareness: AwarenessController;
  getUserName: () => string;
}

interface AdhocPanelState {
  activeTab: AdhocTabId;
  bcSession: BroadcastSession | null;
  autoBcSession: BroadcastSession | null;
  lanTransport: Transport | null;
  manualBcDisabled: boolean;
}

function handleCloudStatusFallback(
  deps: AdhocPanelDeps,
  state: AdhocPanelState,
  cloudStatus: string
): void {
  const { roomId, sync, adhoc, getUserName } = deps;
  const hasAnySession = Boolean(state.bcSession || state.autoBcSession || state.lanTransport);
  if (sync.isManuallyOffline() || cloudStatus === 'online') {
    state.autoBcSession?.close();
    state.autoBcSession = null;
    if (!hasAnySession && adhoc.getState().peers.length === 0) adhoc.setMode('offline');
    return;
  }
  if (
    shouldAutoStartBroadcast({
      roomId,
      cloudStatus,
      manualBcDisabled: state.manualBcDisabled,
      hasAnySession,
      adhoc,
    })
  ) {
    try {
      state.autoBcSession = startBroadcastAdhoc(adhoc, roomId, getUserName());
    } catch {
      // BroadcastChannel unsupported
    }
  }
}

function wireAdhocActionsDom(opts: {
  panel: HTMLElement;
  dom: ReturnType<typeof queryAdhocDom>;
  roomId: string;
  adhoc: AdhocProvider;
  state: AdhocPanelState;
  connectLan: (wsUrl: string, targetRoom: string, label: string) => void;
  probeHost: (autoJoin: boolean) => Promise<void>;
  startManualBc: () => void;
  renderState: () => void;
}): void {
  const { panel, dom, roomId, adhoc, state, connectLan, probeHost, startManualBc, renderState } =
    opts;
  wireAdhocPanelDom({
    panel,
    dom,
    roomId,
    adhoc,
    onConnectLan: connectLan,
    onSwitchTab: (tab) => {
      state.activeTab = tab;
      for (const b of panel.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
        const active = b.dataset.tab === tab;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
        b.tabIndex = active ? 0 : -1;
      }
      for (const p of panel.querySelectorAll<HTMLElement>('[data-pane]'))
        p.style.display = p.dataset.pane === tab ? 'block' : 'none';
      if (tab === 'host') void probeHost(false);
    },
    onToggleBc: () => {
      if (!state.bcSession) return startManualBc();
      state.manualBcDisabled = true;
      state.bcSession.close();
      state.bcSession = null;
      if (adhoc.getState().peers.length === 0) adhoc.setMode('offline');
      renderState();
    },
    onOpenBcTab: () => (
      startManualBc(),
      void window.open(
        `${window.location.pathname}?room=${encodeURIComponent(roomId)}&adhoc=tabs`,
        '_blank',
        'noopener'
      )
    ),
    onDisconnectAll: () => (
      (state.manualBcDisabled = true),
      state.bcSession?.close(),
      state.autoBcSession?.close(),
      (state.bcSession = state.autoBcSession = state.lanTransport = null),
      adhoc.clearTransports(),
      adhoc.setMode('offline')
    ),
  });
}

function makeConnectLanFn(
  dom: ReturnType<typeof queryAdhocDom>,
  adhoc: AdhocProvider,
  state: AdhocPanelState
) {
  return (wsUrl: string, targetRoom: string, label: string): void => {
    dom.errorEl.style.display = 'none';
    state.autoBcSession?.close();
    state.autoBcSession = null;
    if (state.lanTransport) adhoc.removeTransport(state.lanTransport.id);
    adhoc.clearError();
    adhoc.setMode('host');
    state.lanTransport = createWebSocketTransport({
      wsUrl,
      room: targetRoom,
      label,
      reconnect: true,
    });
    adhoc.addTransport(state.lanTransport);
  };
}

function buildAdhocActions(
  deps: AdhocPanelDeps,
  panel: HTMLElement,
  dom: ReturnType<typeof queryAdhocDom>,
  state: AdhocPanelState
) {
  const { roomId, sync, adhoc, awareness, getUserName } = deps;
  const renderState = (): void =>
    renderAdhocPanelState({
      state: adhoc.getState(),
      hasBcSession: Boolean(state.bcSession),
      awareness,
      modeTextEl: dom.modeTextEl,
      toggleBcBtn: dom.toggleBcBtn,
      errorEl: dom.errorEl,
      disconnectAllBtn: dom.disconnectAllBtn,
      peerListEl: dom.peerListEl,
    });
  const connectLan = makeConnectLanFn(dom, adhoc, state);
  const probeHost = (autoJoin: boolean): Promise<void> =>
    probeAndRenderHost({
      hostInfoBox: dom.hostInfoBox,
      roomId,
      sync,
      hasLanTransport: () => Boolean(state.lanTransport),
      autoJoinIfSameOrigin: autoJoin,
      connectLanTransport: connectLan,
    });
  const startManualBc = (): void => {
    state.autoBcSession?.close();
    state.autoBcSession = null;
    if (state.bcSession) return;
    state.manualBcDisabled = false;
    state.bcSession = startBroadcastAdhoc(adhoc, roomId || 'local-empty', getUserName());
    renderState();
  };
  wireAdhocActionsDom({
    panel,
    dom,
    roomId,
    adhoc,
    state,
    connectLan,
    probeHost,
    startManualBc,
    renderState,
  });
  return { renderState, connectLan, probeHost, startManualBc };
}

export function createAdhocPanel(deps: AdhocPanelDeps): AdhocPanelHandle {
  const { host, roomId, sync, adhoc, awareness } = deps;
  const panel = document.createElement('aside');
  panel.className = 'sf-adhoc-panel';
  panel.dataset.role = 'adhoc-panel';
  panel.setAttribute('aria-label', 'Ad Hoc Networking');
  panel.style.display = 'none';
  panel.innerHTML = buildAdhocHtml();
  host.appendChild(panel);

  const dom = queryAdhocDom(panel);
  const state: AdhocPanelState = {
    activeTab: 'host',
    bcSession: null,
    autoBcSession: null,
    lanTransport: null,
    manualBcDisabled: false,
  };
  const { renderState, connectLan, probeHost, startManualBc } = buildAdhocActions(
    deps,
    panel,
    dom,
    state
  );
  const open = (): void => (
    (panel.style.display = 'block'),
    void (state.activeTab === 'host' && probeHost(false))
  );
  const close = (): void => {
    panel.style.display = 'none';
  };
  dom.closeBtn.addEventListener('click', close);
  const unsubs = [
    adhoc.onStateChange(renderState),
    awareness.onUsersChange(renderState),
    sync.onStatusChange((status) => handleCloudStatusFallback(deps, state, status)),
  ];

  const urlParams = new URLSearchParams(window.location.search);
  const parsedLan = normalizeHostWsUrl(urlParams.get('lan') ?? '');
  if (parsedLan) connectLan(parsedLan.wsUrl, roomId, `LAN Host (${parsedLan.wsUrl})`);
  else if (urlParams.get('adhoc') === 'tabs') startManualBc();
  void probeHost(true);

  return {
    open,
    close,
    toggle: () => (panel.style.display === 'none' ? open() : close()),
    getP2PContainer: () => dom.p2pSlot,
    destroy: () => (
      unsubs.forEach((u) => u()),
      state.bcSession?.close(),
      state.autoBcSession?.close(),
      panel.remove()
    ),
  };
}
