import type { AwarenessController } from '../sync/awareness.ts';
import type { AdhocProvider, AdhocState } from '../sync/adhocProvider.ts';
import type { SyncController } from '../sync/provider.ts';
import { qs, qsButton } from './dom.ts';

interface HostApiInfo {
  hostMode?: boolean;
  port?: number;
  ips?: string[];
  urls?: string[];
  wsUrls?: string[];
}

export function normalizeHostWsUrl(raw: string): { wsUrl: string; room?: string } | null {
  const s = raw.trim();
  if (!s) return null;
  try {
    const parsed = new URL(s.includes('://') ? s : `http://${s}`);
    const secure = parsed.protocol === 'https:' || parsed.protocol === 'wss:';
    const wsProto = secure ? 'wss:' : 'ws:';
    const portSuffix = parsed.port ? `:${parsed.port}` : secure ? '' : ':4173';
    return {
      wsUrl: `${wsProto}//${parsed.hostname}${portSuffix}`,
      room: parsed.searchParams.get('room')?.trim() || undefined,
    };
  } catch {
    return null;
  }
}

async function fetchHostApiInfo(): Promise<{ info: HostApiInfo; foundOrigin: string } | null> {
  const candidates = [window.location.origin];
  if (window.location.protocol !== 'https:') {
    const localHost = `${window.location.protocol}//${window.location.hostname || 'localhost'}:4173`;
    if (!candidates.includes(localHost)) candidates.push(localHost);
  }
  for (const origin of candidates) {
    try {
      const res = await fetch(`${origin}/api/info`, { cache: 'no-store' });
      if (!res.ok) continue;
      const json = (await res.json()) as HostApiInfo;
      if (json.hostMode) return { info: json, foundOrigin: origin };
    } catch {
      // Probe next candidate
    }
  }
  return null;
}

function renderHostNotFound(opts: Parameters<typeof probeAndRenderHost>[0]): void {
  opts.hostInfoBox.innerHTML = `
    <p class="sf-adhoc-hint">No LAN Host server detected. Run <code>npm run host</code> on the host laptop to serve SyncForge on your hotspot/Wi-Fi.</p>
    <button type="button" class="sf-btn sf-btn-ghost sf-btn-sm" data-action="retry-host">Retry Detection</button>
  `;
  qsButton(opts.hostInfoBox, '[data-action="retry-host"]').addEventListener(
    'click',
    () => void probeAndRenderHost({ ...opts, autoJoinIfSameOrigin: false })
  );
}

function wireHostCardActions(opts: {
  hostInfoBox: HTMLElement;
  shareUrl: string;
  targetWs: string;
  roomId: string;
  hostLabel: string;
  connectLanTransport: (wsUrl: string, targetRoom: string, label: string) => void;
}): void {
  const { hostInfoBox, shareUrl, targetWs, roomId, hostLabel, connectLanTransport } = opts;
  qs(hostInfoBox, '[data-role="host-url"]').textContent = shareUrl;
  void import('qrcode').then(({ default: QRCode }) =>
    QRCode.toCanvas(qs<HTMLCanvasElement>(hostInfoBox, '[data-role="host-qr"]'), shareUrl, {
      width: 132,
      margin: 1,
      color: { dark: '#111318', light: '#F8FAFC' },
    })
  );
  const copyBtn = qsButton(hostInfoBox, '[data-action="copy-host-url"]');
  copyBtn.addEventListener('click', () => {
    void navigator.clipboard?.writeText(shareUrl).then(() => {
      copyBtn.textContent = 'Copied';
      window.setTimeout(() => {
        if (copyBtn.isConnected) copyBtn.textContent = 'Copy URL';
      }, 1500);
    });
  });
  qsButton(hostInfoBox, '[data-action="connect-self-host"]').addEventListener('click', () =>
    connectLanTransport(targetWs, roomId, `LAN Host (${hostLabel})`)
  );
}

function renderHostCardMarkup(hostInfoBox: HTMLElement, hasLan: boolean): void {
  const btnText = hasLan ? 'Reconnect Host' : 'Connect Host';
  hostInfoBox.innerHTML = `
    <div class="sf-host-qr-wrap">
      <canvas class="sf-qr-canvas" data-role="host-qr"></canvas>
      <div class="sf-host-meta">
        <div class="sf-room-section-label">Share this URL on the same Wi-Fi / Hotspot</div>
        <code class="sf-room-url sf-host-url" data-role="host-url"></code>
        <div class="sf-adhoc-btn-row">
          <button type="button" class="sf-btn sf-btn-primary sf-btn-sm" data-action="copy-host-url">Copy URL</button>
          <button type="button" class="sf-btn sf-btn-accent-outline sf-btn-sm" data-action="connect-self-host">${btnText}</button>
        </div>
      </div>
    </div>
  `;
}

function resolveHostUrls(info: HostApiInfo, foundOrigin: string, roomId: string) {
  const baseHttp = info.urls?.[0] ?? foundOrigin;
  const shareUrl = `${baseHttp}/?room=${encodeURIComponent(roomId || 'local-room')}`;
  const sameOriginWs = `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}`;
  const isSameOrigin = foundOrigin === window.location.origin;
  const targetWs = isSameOrigin
    ? sameOriginWs
    : (info.wsUrls?.[0] ?? baseHttp.replace(/^http/, 'ws'));
  return { shareUrl, sameOriginWs, isSameOrigin, targetWs };
}

export async function probeAndRenderHost(opts: {
  hostInfoBox: HTMLElement;
  roomId: string;
  sync: SyncController;
  hasLanTransport: () => boolean;
  autoJoinIfSameOrigin: boolean;
  connectLanTransport: (wsUrl: string, targetRoom: string, label: string) => void;
}): Promise<void> {
  const detected = await fetchHostApiInfo();
  if (!detected) return renderHostNotFound(opts);

  const { hostInfoBox, roomId, sync, hasLanTransport, autoJoinIfSameOrigin, connectLanTransport } =
    opts;
  const { info, foundOrigin } = detected;
  const { shareUrl, sameOriginWs, isSameOrigin, targetWs } = resolveHostUrls(
    info,
    foundOrigin,
    roomId
  );

  if (roomId && autoJoinIfSameOrigin && isSameOrigin && !hasLanTransport()) {
    sync.goOffline();
    connectLanTransport(sameOriginWs, roomId, `LAN Host (${window.location.host})`);
  }

  renderHostCardMarkup(hostInfoBox, hasLanTransport());
  wireHostCardActions({
    hostInfoBox,
    shareUrl,
    targetWs,
    roomId,
    hostLabel: info.ips?.[0] ?? 'localhost',
    connectLanTransport,
  });
}

const MODE_LABELS: Record<AdhocState['mode'], string> = {
  cloud: 'Cloud',
  'local-tabs': 'Same-device Tabs',
  host: 'LAN Host',
  'adhoc-p2p': 'WebRTC P2P',
  offline: 'Idle',
};

function renderPeerList(
  peerListEl: HTMLElement,
  state: AdhocState,
  awareness: AwarenessController
): void {
  peerListEl.innerHTML = '';
  if (state.peers.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'sf-room-empty';
    empty.textContent = state.mode === 'offline' ? 'No active links' : 'Waiting for nearby peers';
    peerListEl.appendChild(empty);
  } else {
    for (const peer of state.peers) {
      const row = document.createElement('div');
      row.className = 'sf-adhoc-peer-row';
      const dot = document.createElement('span');
      dot.className = `sf-peer-dot ${peer.connected ? 'is-ok' : 'is-wait'}`;
      const label = document.createElement('span');
      label.className = 'sf-peer-label';
      label.textContent = `${peer.label} — ${peer.connected ? 'Connected' : 'Connecting…'}`;
      row.append(dot, label);
      peerListEl.appendChild(row);
    }
  }
  const remoteUsers = awareness.getUsers().filter((u) => !u.isLocal);
  if (remoteUsers.length > 0 && state.mode !== 'offline') {
    const people = document.createElement('div');
    people.className = 'sf-adhoc-collab-names';
    people.textContent = `Collaborators: ${remoteUsers.map((u) => u.name).join(', ')}`;
    peerListEl.appendChild(people);
  }
}

export function renderAdhocPanelState(opts: {
  state: AdhocState;
  hasBcSession: boolean;
  awareness: AwarenessController;
  modeTextEl: HTMLElement;
  toggleBcBtn: HTMLButtonElement;
  errorEl: HTMLElement;
  disconnectAllBtn: HTMLButtonElement;
  peerListEl: HTMLElement;
}): void {
  const {
    state,
    hasBcSession,
    awareness,
    modeTextEl,
    toggleBcBtn,
    errorEl,
    disconnectAllBtn,
    peerListEl,
  } = opts;
  const label = MODE_LABELS[state.mode];
  modeTextEl.textContent =
    state.connectedCount > 0 ? `${label} · ${state.connectedCount} connected` : label;
  toggleBcBtn.textContent = hasBcSession ? 'Stop Same-Device Sync' : 'Start Same-Device Sync';
  toggleBcBtn.classList.toggle('is-active', hasBcSession);

  errorEl.textContent = state.lastError ?? '';
  errorEl.style.display = state.lastError ? 'block' : 'none';
  disconnectAllBtn.style.display =
    state.peers.length > 0 || state.mode !== 'offline' ? 'inline' : 'none';
  renderPeerList(peerListEl, state, awareness);
}

export function shouldAutoStartBroadcast(opts: {
  roomId: string;
  cloudStatus: string;
  manualBcDisabled: boolean;
  hasAnySession: boolean;
  adhoc: AdhocProvider;
}): boolean {
  return Boolean(
    opts.roomId &&
    opts.cloudStatus === 'offline' &&
    !opts.manualBcDisabled &&
    !opts.hasAnySession &&
    opts.adhoc.getState().mode === 'offline'
  );
}
