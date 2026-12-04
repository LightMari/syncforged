import type { AdhocProvider } from '../sync/adhocProvider.ts';
import { normalizeHostWsUrl } from './adhoc-host-view.ts';
import { qs, qsButton, qsInput } from './dom.ts';
import { ICONS } from './icons.ts';

export type AdhocTabId = 'host' | 'join' | 'tabs' | 'p2p';

export function buildAdhocHtml(): string {
  return `
    <div class="sf-adhoc-head">
      <div class="sf-adhoc-brand"><span class="sf-psp-badge">Ad Hoc Mode</span><span class="sf-adhoc-subtitle" data-role="mode-text">Idle</span></div>
      <button type="button" class="sf-proof-close" data-action="close" aria-label="Close">${ICONS.close()}</button>
    </div>
    <div class="sf-adhoc-note">No internet required. Devices must share a hotspot or Wi-Fi (guest networks with client isolation may block peer traffic).</div>
    <div class="sf-adhoc-tabs" role="tablist" aria-label="Ad Hoc connection modes">
      <button type="button" class="sf-adhoc-tab is-active" data-tab="host" role="tab" aria-selected="true" tabindex="0">Host (LAN)</button>
      <button type="button" class="sf-adhoc-tab" data-tab="join" role="tab" aria-selected="false" tabindex="-1">Join (LAN)</button>
      <button type="button" class="sf-adhoc-tab" data-tab="tabs" role="tab" aria-selected="false" tabindex="-1">Same-Device</button>
      <button type="button" class="sf-adhoc-tab" data-tab="p2p" role="tab" aria-selected="false" tabindex="-1">P2P QR</button>
    </div>
    <div class="sf-adhoc-body">
      <div class="sf-adhoc-pane" data-pane="host" role="tabpanel"><div data-role="host-info-box"></div></div>
      <div class="sf-adhoc-pane" data-pane="join" role="tabpanel" style="display:none">
        <form class="sf-adhoc-form" data-form="join-lan">
          <label class="sf-room-section-label" for="sf-lan-url">Host IP or Invite URL</label>
          <div class="sf-room-input-row">
            <input id="sf-lan-url" class="sf-modal-input sf-room-input" type="text" placeholder="e.g. 192.168.43.10:4173" />
            <button type="submit" class="sf-btn sf-btn-primary sf-btn-sm" data-action="join-lan-btn">Connect</button>
          </div>
        </form>
        <div class="sf-adhoc-hint">Ask the host for the URL or scan their QR code on the same hotspot.</div>
      </div>
      <div class="sf-adhoc-pane" data-pane="tabs" role="tabpanel" style="display:none">
        <p class="sf-adhoc-hint">Sync across multiple browser tabs on this same machine via <code>BroadcastChannel</code> with zero servers or Wi-Fi.</p>
        <div class="sf-adhoc-btn-row">
          <button type="button" class="sf-btn sf-btn-primary sf-btn-sm" data-action="toggle-bc">Start Same-Device Sync</button>
          <button type="button" class="sf-btn sf-btn-ghost sf-btn-sm" data-action="open-bc-tab">Open 2nd Tab</button>
        </div>
      </div>
      <div class="sf-adhoc-pane" data-pane="p2p" role="tabpanel" style="display:none"><div data-role="p2p-slot"><p class="sf-adhoc-hint">WebRTC P2P manual signaling will appear here.</p></div></div>
    </div>
    <div class="sf-adhoc-error" data-role="error" style="display:none"></div>
    <div class="sf-adhoc-peers">
      <div class="sf-adhoc-peers-head"><span class="sf-room-section-label">Connected Ad Hoc Links</span><button type="button" class="sf-link-btn" data-action="disconnect-all" style="display:none">Disconnect All</button></div>
      <div class="sf-adhoc-peer-list" data-role="peer-list"><span class="sf-room-empty">No active Ad Hoc links.</span></div>
    </div>
  `;
}

export function queryAdhocDom(panel: HTMLElement) {
  return {
    closeBtn: qsButton(panel, '[data-action="close"]'),
    modeTextEl: qs(panel, '[data-role="mode-text"]'),
    hostInfoBox: qs(panel, '[data-role="host-info-box"]'),
    joinForm: qs<HTMLFormElement>(panel, '[data-form="join-lan"]'),
    joinInput: qsInput(panel, '#sf-lan-url'),
    toggleBcBtn: qsButton(panel, '[data-action="toggle-bc"]'),
    openBcTabBtn: qsButton(panel, '[data-action="open-bc-tab"]'),
    p2pSlot: qs(panel, '[data-role="p2p-slot"]'),
    errorEl: qs(panel, '[data-role="error"]'),
    peerListEl: qs(panel, '[data-role="peer-list"]'),
    disconnectAllBtn: qsButton(panel, '[data-action="disconnect-all"]'),
  };
}

export function wireAdhocPanelDom(opts: {
  panel: HTMLElement;
  dom: ReturnType<typeof queryAdhocDom>;
  roomId: string;
  adhoc: AdhocProvider;
  onSwitchTab: (tab: AdhocTabId) => void;
  onConnectLan: (wsUrl: string, targetRoom: string, label: string) => void;
  onToggleBc: () => void;
  onOpenBcTab: () => void;
  onDisconnectAll: () => void;
}): void {
  const {
    panel,
    dom,
    roomId,
    adhoc,
    onSwitchTab,
    onConnectLan,
    onToggleBc,
    onOpenBcTab,
    onDisconnectAll,
  } = opts;
  for (const btn of panel.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
    btn.addEventListener('click', () => onSwitchTab((btn.dataset.tab as AdhocTabId) ?? 'host'));
  }
  dom.joinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const parsed = normalizeHostWsUrl(dom.joinInput.value);
    if (!parsed) {
      adhoc.clearError();
      dom.errorEl.textContent = 'Enter a valid host IP:port (e.g. 192.168.43.10:4173) or URL.';
      dom.errorEl.style.display = 'block';
      return;
    }
    if (parsed.room && parsed.room !== roomId) {
      const next = new URL(window.location.href);
      next.searchParams.set('room', parsed.room);
      next.searchParams.set('lan', parsed.wsUrl);
      window.location.assign(next.toString());
      return;
    }
    onConnectLan(parsed.wsUrl, roomId, `LAN Host (${parsed.wsUrl})`);
  });
  dom.toggleBcBtn.addEventListener('click', onToggleBc);
  dom.openBcTabBtn.addEventListener('click', onOpenBcTab);
  dom.disconnectAllBtn.addEventListener('click', onDisconnectAll);
}
