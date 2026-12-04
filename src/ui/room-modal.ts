import { qs, qsButton, qsInput } from './dom.ts';
import { ICONS } from './icons.ts';
import { createModalFocusTrap } from './modal-a11y.ts';
import {
  applyPendingRoomDraft,
  buildRoomUrl,
  copyRoomText,
  generateRoomCode,
  loadRecentRooms,
  parseRoomInput,
  savePendingRoomDraft,
  saveRecentRoom,
  wsToHttpUrl,
  type ActiveRoomInfo,
} from './room-storage.ts';

export { applyPendingRoomDraft, generateRoomCode, parseRoomInput };

export interface RoomModalHandle {
  open(focus?: 'create' | 'join'): void;
  close(): void;
  createRoom(customName?: string): void;
  getInviteUrl(room?: string): string;
  copyInviteLink(feedbackBtn?: HTMLButtonElement): Promise<void>;
  destroy(): void;
}

function buildModalHtml(hasRoom: boolean): string {
  const sub = hasRoom
    ? 'Create a shared room, join by link, or invite teammates'
    : 'Start in an empty canvas, create a shared room, or join an existing room';
  return `
    <div class="sf-room-modal-head">
      <div><h2 id="sf-room-modal-title" class="sf-modal-title">${hasRoom ? 'Rooms' : 'Start or join a room'}</h2><p class="sf-room-sub">${sub}</p></div>
      <button type="button" class="sf-proof-close" data-action="close" aria-label="Close">${ICONS.close()}</button>
    </div>
    <div class="sf-room-section" data-section="invite"${hasRoom ? '' : ' style="display:none"'}>
      <div class="sf-room-section-label">Current room invite</div>
      <div class="sf-room-invite-row"><code class="sf-room-url" data-role="invite-url"></code><button type="button" class="sf-btn sf-btn-primary sf-btn-sm" data-action="copy-invite">Copy link</button><button type="button" class="sf-btn sf-btn-ghost sf-btn-sm" data-action="open-new-tab" title="Open another window in this room">New tab</button></div>
    </div>
    <form class="sf-room-section" data-form="create">
      <label class="sf-room-section-label" for="sf-create-input">Create a new room</label>
      <div class="sf-room-input-row"><input id="sf-create-input" class="sf-modal-input sf-room-input" type="text" placeholder="Room name (leave blank for auto code)" autocomplete="off" /><button type="submit" class="sf-btn sf-btn-primary sf-btn-sm" data-action="create-submit">Create room</button></div>
    </form>
    <form class="sf-room-section" data-form="join">
      <label class="sf-room-section-label" for="sf-join-input">Join an existing room</label>
      <div class="sf-room-input-row"><input id="sf-join-input" class="sf-modal-input sf-room-input" type="text" placeholder="Enter room code or paste ?room= URL" autocomplete="off" /><button type="submit" class="sf-btn sf-btn-accent-outline sf-btn-sm" data-action="join-submit">Join</button></div>
      <div class="sf-room-error" data-role="join-error"></div>
    </form>
    <div class="sf-room-section"><div class="sf-room-section-head"><span class="sf-room-section-label">Active rooms on server</span><button type="button" class="sf-link-btn" data-action="refresh-rooms">Refresh</button></div><div class="sf-room-list" data-role="active-rooms"><span class="sf-room-empty">Loading…</span></div></div>
    <div class="sf-room-section"><div class="sf-room-section-label">Recent rooms on this device</div><div class="sf-room-chips" data-role="recent-rooms"></div></div>
    <div class="sf-room-footer" data-role="empty-footer"${hasRoom ? ' style="display:none"' : ''}><button type="button" class="sf-btn sf-btn-ghost sf-btn-sm" data-action="continue-empty">Continue in empty room</button></div>
  `;
}

function queryRoomDom(card: HTMLElement) {
  return {
    inviteUrlEl: qs(card, '[data-role="invite-url"]'),
    copyInviteBtn: qsButton(card, '[data-action="copy-invite"]'),
    openTabBtn: qsButton(card, '[data-action="open-new-tab"]'),
    closeBtn: qsButton(card, '[data-action="close"]'),
    joinForm: qs<HTMLFormElement>(card, '[data-form="join"]'),
    joinInput: qsInput(card, '#sf-join-input'),
    joinError: qs(card, '[data-role="join-error"]'),
    createForm: qs<HTMLFormElement>(card, '[data-form="create"]'),
    createInput: qsInput(card, '#sf-create-input'),
    refreshBtn: qsButton(card, '[data-action="refresh-rooms"]'),
    continueEmptyBtn: qsButton(card, '[data-action="continue-empty"]'),
    activeRoomsEl: qs(card, '[data-role="active-rooms"]'),
    recentRoomsEl: qs(card, '[data-role="recent-rooms"]'),
  };
}

function renderActiveRoomsList(
  container: HTMLElement,
  list: ActiveRoomInfo[],
  currentRoom: string,
  onSelect: (room: string) => void
): void {
  container.innerHTML = '';
  if (list.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'sf-room-empty';
    empty.textContent = 'No active rooms reported yet.';
    container.appendChild(empty);
    return;
  }
  for (const room of list) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'sf-active-room-row';
    if (room.name === currentRoom) row.classList.add('is-current');
    const nameSpan = document.createElement('span');
    nameSpan.className = 'sf-active-room-name';
    nameSpan.textContent = room.name;
    const metaSpan = document.createElement('span');
    metaSpan.className = 'sf-active-room-meta';
    metaSpan.textContent =
      room.name === currentRoom
        ? `${room.users} online · current`
        : `${room.users} online · Join →`;
    row.append(nameSpan, metaSpan);
    if (room.name === currentRoom) row.disabled = true;
    else row.addEventListener('click', () => onSelect(room.name));
    container.appendChild(row);
  }
}

async function fetchActiveRooms(
  activeRoomsEl: HTMLElement,
  wsUrl: string,
  currentRoom: string,
  onSelect: (room: string) => void
): Promise<void> {
  activeRoomsEl.innerHTML = '<span class="sf-room-empty">Checking server…</span>';
  try {
    const res = await fetch(`${wsToHttpUrl(wsUrl)}/rooms`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { rooms?: ActiveRoomInfo[] };
    renderActiveRoomsList(
      activeRoomsEl,
      Array.isArray(data.rooms) ? data.rooms : [],
      currentRoom,
      onSelect
    );
  } catch {
    activeRoomsEl.innerHTML = '';
    const offlineMsg = document.createElement('span');
    offlineMsg.className = 'sf-room-empty';
    offlineMsg.textContent =
      'Sync server (:1234) is offline — run `npm run server` (or `npm run dev:all`) so collaborators can sync. Local rooms still work offline.';
    activeRoomsEl.appendChild(offlineMsg);
  }
}

function renderRecentChips(
  container: HTMLElement,
  currentRoom: string,
  hasRoom: boolean,
  onSelect: (room: string) => void
): void {
  container.innerHTML = '';
  const recent = loadRecentRooms(currentRoom);
  if (recent.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'sf-room-empty';
    empty.textContent = 'No recent rooms yet.';
    container.appendChild(empty);
    return;
  }
  for (const room of recent) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'sf-room-chip-item';
    const isCurrent = hasRoom && room === currentRoom;
    if (isCurrent) chip.classList.add('is-current');
    chip.textContent = isCurrent ? `${room} (current)` : room;
    chip.disabled = isCurrent;
    chip.addEventListener('click', () => onSelect(room));
    container.appendChild(chip);
  }
}

function buildNavigation(currentRoom: string, hasRoom: boolean, copyBtn: HTMLButtonElement) {
  const goToRoom = (room: string, newTab = false, preserveDraft = false): void => {
    const clean = parseRoomInput(room);
    if (!clean) return;
    saveRecentRoom(clean);
    if (preserveDraft && !hasRoom && !newTab) savePendingRoomDraft(clean);
    const targetUrl = buildRoomUrl(clean);
    if (newTab) window.open(targetUrl, '_blank', 'noopener');
    else window.location.assign(targetUrl);
  };
  const createRoom = (customName = ''): void =>
    goToRoom(parseRoomInput(customName) || generateRoomCode(), false, true);
  const copyInviteLink = async (feedbackBtn?: HTMLButtonElement): Promise<void> => {
    await copyRoomText(buildRoomUrl(currentRoom));
    const btn = feedbackBtn ?? copyBtn;
    const prev = btn.textContent ?? 'Copy link';
    btn.textContent = 'Copied';
    window.setTimeout(() => {
      if (btn.isConnected) btn.textContent = prev;
    }, 1600);
  };
  return { goToRoom, createRoom, copyInviteLink };
}

function bindRoomModalEvents(opts: {
  dom: ReturnType<typeof queryRoomDom>;
  backdrop: HTMLElement;
  hasRoom: boolean;
  currentRoom: string;
  wsUrl: string;
  goToRoom: (room: string, newTab?: boolean) => void;
  createRoom: (customName?: string) => void;
  copyInviteLink: (feedbackBtn?: HTMLButtonElement) => Promise<void>;
  close: () => void;
}): void {
  const {
    dom,
    backdrop,
    hasRoom,
    currentRoom,
    wsUrl,
    goToRoom,
    createRoom,
    copyInviteLink,
    close,
  } = opts;
  dom.copyInviteBtn.addEventListener('click', () => {
    if (hasRoom) void copyInviteLink(dom.copyInviteBtn);
  });
  dom.openTabBtn.addEventListener('click', () => {
    if (hasRoom) goToRoom(currentRoom, true);
  });
  dom.closeBtn.addEventListener('click', close);
  dom.continueEmptyBtn.addEventListener('click', close);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  dom.refreshBtn.addEventListener(
    'click',
    () => void fetchActiveRooms(dom.activeRoomsEl, wsUrl, currentRoom, (r) => goToRoom(r))
  );
  dom.joinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const parsed = parseRoomInput(dom.joinInput.value);
    if (!parsed)
      return void (dom.joinError.textContent = 'Enter a valid room code or ?room= link.');
    dom.joinError.textContent = '';
    goToRoom(parsed);
  });
  dom.createForm.addEventListener(
    'submit',
    (e) => (e.preventDefault(), createRoom(dom.createInput.value))
  );
}

function buildRoomDialogDom(host: HTMLElement, hasRoom: boolean) {
  const backdrop = document.createElement('div');
  backdrop.className = 'sf-modal-backdrop';
  backdrop.dataset.role = 'room-modal';
  backdrop.style.display = 'none';
  const card = document.createElement('div');
  card.className = 'sf-modal-card sf-room-modal-card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-labelledby', 'sf-room-modal-title');
  card.innerHTML = buildModalHtml(hasRoom);
  backdrop.appendChild(card);
  host.appendChild(backdrop);
  return { backdrop, card, dom: queryRoomDom(card) };
}

export function createRoomModal(
  host: HTMLElement,
  currentRoom: string,
  wsUrl: string
): RoomModalHandle {
  const hasRoom = currentRoom.trim().length > 0;
  if (hasRoom) saveRecentRoom(currentRoom);

  const { backdrop, card, dom } = buildRoomDialogDom(host, hasRoom);
  if (hasRoom) dom.inviteUrlEl.textContent = buildRoomUrl(currentRoom);
  const { goToRoom, createRoom, copyInviteLink } = buildNavigation(
    currentRoom,
    hasRoom,
    dom.copyInviteBtn
  );
  const close = (): void => {
    backdrop.style.display = 'none';
    focusTrap.deactivate();
  };
  const focusTrap = createModalFocusTrap({
    container: card,
    isOpen: () => backdrop.style.display !== 'none',
    onRequestClose: close,
  });
  const open = (focus?: 'create' | 'join'): void => {
    dom.joinError.textContent = dom.joinInput.value = dom.createInput.value = '';
    if (hasRoom) dom.inviteUrlEl.textContent = buildRoomUrl(currentRoom);
    renderRecentChips(dom.recentRoomsEl, currentRoom, hasRoom, (r) => goToRoom(r));
    void fetchActiveRooms(dom.activeRoomsEl, wsUrl, currentRoom, (r) => goToRoom(r));
    backdrop.style.display = 'flex';
    const target =
      focus === 'join' || (hasRoom && focus !== 'create') ? dom.joinInput : dom.createInput;
    focusTrap.activate(target);
  };
  bindRoomModalEvents({
    dom,
    backdrop,
    hasRoom,
    currentRoom,
    wsUrl,
    goToRoom,
    createRoom,
    copyInviteLink,
    close,
  });
  return {
    open,
    close,
    createRoom,
    getInviteUrl: (room = currentRoom) => (room ? buildRoomUrl(room) : window.location.href),
    copyInviteLink,
    destroy: () => (focusTrap.destroy(), backdrop.remove()),
  };
}
