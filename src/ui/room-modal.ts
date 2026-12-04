import * as Y from 'yjs';
import { doc, objects } from '../doc/schema.ts';
import { ICONS } from './icons.ts';

const RECENT_ROOMS_KEY = 'syncforge:recent-rooms';
const PENDING_DRAFT_KEY = 'syncforge:pending-room-draft';

export interface ActiveRoomInfo {
  name: string;
  users: number;
}

export interface RoomModalHandle {
  open(focus?: 'create' | 'join'): void;
  close(): void;
  createRoom(customName?: string): void;
  getInviteUrl(room?: string): string;
  copyInviteLink(feedbackBtn?: HTMLButtonElement): Promise<void>;
  destroy(): void;
}

export function parseRoomInput(raw: string): string {
  let candidate = raw.trim();
  if (!candidate) return '';

  if (candidate.includes('://') || candidate.includes('?room=')) {
    try {
      const normalized = candidate.includes('://')
        ? candidate
        : candidate.startsWith('/') || candidate.startsWith('?')
          ? `${window.location.origin}${candidate.startsWith('?') ? '/' : ''}${candidate}`
          : `http://${candidate}`;
      const parsed = new URL(normalized);
      const fromQuery = parsed.searchParams.get('room');
      if (fromQuery) candidate = fromQuery.trim();
    } catch {
      // Fall through to plain slug cleanup
    }
  }

  return candidate
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 48);
}

export function generateRoomCode(): string {
  const words = ['forge', 'studio', 'canvas', 'sprint', 'board', 'sync'];
  const prefix = words[Math.floor(Math.random() * words.length)];
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${prefix}-${suffix}`;
}

export function buildRoomUrl(room: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set('room', room);
  url.searchParams.delete('adhoc');
  return url.toString();
}

function loadRecentRooms(currentRoom: string): string[] {
  try {
    const raw = localStorage.getItem(RECENT_ROOMS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    const list = Array.isArray(parsed)
      ? parsed.filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
      : [];
    const merged = currentRoom ? [currentRoom, ...list.filter((r) => r !== currentRoom)] : list;
    return merged.slice(0, 6);
  } catch {
    return currentRoom ? [currentRoom] : [];
  }
}

function saveRecentRoom(room: string): void {
  if (!room.trim()) return;
  try {
    const next = loadRecentRooms(room);
    localStorage.setItem(RECENT_ROOMS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function savePendingRoomDraft(targetRoom: string): void {
  if (objects.size === 0) return;
  try {
    const update = bytesToBase64(Y.encodeStateAsUpdate(doc));
    sessionStorage.setItem(
      PENDING_DRAFT_KEY,
      JSON.stringify({ room: targetRoom, update })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function applyPendingRoomDraft(targetRoom: string, origin: unknown): boolean {
  if (!targetRoom) return false;
  try {
    const raw = sessionStorage.getItem(PENDING_DRAFT_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { room?: string; update?: string };
    if (parsed.room !== targetRoom || typeof parsed.update !== 'string') return false;
    sessionStorage.removeItem(PENDING_DRAFT_KEY);
    const update = base64ToBytes(parsed.update);
    Y.applyUpdate(doc, update, origin);
    return true;
  } catch {
    return false;
  }
}

function wsToHttpUrl(wsUrl: string): string {
  if (wsUrl.startsWith('wss://')) return `https://${wsUrl.slice(6)}`;
  if (wsUrl.startsWith('ws://')) return `http://${wsUrl.slice(5)}`;
  return wsUrl;
}

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fallback below
    }
  }
  const el = document.createElement('textarea');
  el.value = text;
  el.style.position = 'fixed';
  el.style.opacity = '0';
  document.body.appendChild(el);
  el.select();
  document.execCommand('copy');
  el.remove();
}

export function createRoomModal(
  host: HTMLElement,
  currentRoom: string,
  wsUrl: string
): RoomModalHandle {
  const hasRoom = currentRoom.trim().length > 0;
  if (hasRoom) {
    saveRecentRoom(currentRoom);
  }

  const backdrop = document.createElement('div');
  backdrop.className = 'sf-modal-backdrop';
  backdrop.dataset.role = 'room-modal';
  backdrop.style.display = 'none';

  const card = document.createElement('div');
  card.className = 'sf-modal-card sf-room-modal-card';
  card.innerHTML = `
    <div class="sf-room-modal-head">
      <div>
        <h2 class="sf-modal-title">${hasRoom ? 'Rooms' : 'Start or join a room'}</h2>
        <p class="sf-room-sub">${
          hasRoom
            ? 'Create a shared room, join by link, or invite teammates'
            : 'Start in an empty canvas, create a shared room, or join an existing room'
        }</p>
      </div>
      <button type="button" class="sf-proof-close" data-action="close" aria-label="Close">${ICONS.close()}</button>
    </div>

    <div class="sf-room-section" data-section="invite"${hasRoom ? '' : ' style="display:none"'}>
      <div class="sf-room-section-label">Current room invite</div>
      <div class="sf-room-invite-row">
        <code class="sf-room-url" data-role="invite-url"></code>
        <button type="button" class="sf-btn sf-btn-primary sf-btn-sm" data-action="copy-invite">Copy link</button>
        <button type="button" class="sf-btn sf-btn-ghost sf-btn-sm" data-action="open-new-tab" title="Open another window in this room">New tab</button>
      </div>
    </div>

    <form class="sf-room-section" data-form="create">
      <label class="sf-room-section-label" for="sf-create-input">Create a new room</label>
      <div class="sf-room-input-row">
        <input id="sf-create-input" class="sf-modal-input sf-room-input" type="text" placeholder="Room name (leave blank for auto code)" autocomplete="off" />
        <button type="submit" class="sf-btn sf-btn-primary sf-btn-sm" data-action="create-submit">Create room</button>
      </div>
    </form>

    <form class="sf-room-section" data-form="join">
      <label class="sf-room-section-label" for="sf-join-input">Join an existing room</label>
      <div class="sf-room-input-row">
        <input id="sf-join-input" class="sf-modal-input sf-room-input" type="text" placeholder="Enter room code or paste ?room= URL" autocomplete="off" />
        <button type="submit" class="sf-btn sf-btn-accent-outline sf-btn-sm" data-action="join-submit">Join</button>
      </div>
      <div class="sf-room-error" data-role="join-error"></div>
    </form>

    <div class="sf-room-section">
      <div class="sf-room-section-head">
        <span class="sf-room-section-label">Active rooms on server</span>
        <button type="button" class="sf-link-btn" data-action="refresh-rooms">Refresh</button>
      </div>
      <div class="sf-room-list" data-role="active-rooms">
        <span class="sf-room-empty">Loading…</span>
      </div>
    </div>

    <div class="sf-room-section">
      <div class="sf-room-section-label">Recent rooms on this device</div>
      <div class="sf-room-chips" data-role="recent-rooms"></div>
    </div>

    <div class="sf-room-footer" data-role="empty-footer"${hasRoom ? ' style="display:none"' : ''}>
      <button type="button" class="sf-btn sf-btn-ghost sf-btn-sm" data-action="continue-empty">Continue in empty room</button>
    </div>
  `;

  backdrop.appendChild(card);
  host.appendChild(backdrop);

  const inviteUrlEl = card.querySelector<HTMLElement>('[data-role="invite-url"]')!;
  const copyInviteBtn = card.querySelector<HTMLButtonElement>('[data-action="copy-invite"]')!;
  const openTabBtn = card.querySelector<HTMLButtonElement>('[data-action="open-new-tab"]')!;
  const closeBtn = card.querySelector<HTMLButtonElement>('[data-action="close"]')!;
  const joinForm = card.querySelector<HTMLFormElement>('[data-form="join"]')!;
  const joinInput = card.querySelector<HTMLInputElement>('#sf-join-input')!;
  const joinError = card.querySelector<HTMLElement>('[data-role="join-error"]')!;
  const createForm = card.querySelector<HTMLFormElement>('[data-form="create"]')!;
  const createInput = card.querySelector<HTMLInputElement>('#sf-create-input')!;
  const refreshBtn = card.querySelector<HTMLButtonElement>('[data-action="refresh-rooms"]')!;
  const continueEmptyBtn = card.querySelector<HTMLButtonElement>('[data-action="continue-empty"]')!;
  const activeRoomsEl = card.querySelector<HTMLElement>('[data-role="active-rooms"]')!;
  const recentRoomsEl = card.querySelector<HTMLElement>('[data-role="recent-rooms"]')!;

  if (hasRoom) {
    inviteUrlEl.textContent = buildRoomUrl(currentRoom);
  }

  function goToRoom(room: string, newTab = false, preserveDraft = false): void {
    const clean = parseRoomInput(room);
    if (!clean) return;
    saveRecentRoom(clean);
    if (preserveDraft && !hasRoom && !newTab) {
      savePendingRoomDraft(clean);
    }
    const targetUrl = buildRoomUrl(clean);
    if (newTab) {
      window.open(targetUrl, '_blank', 'noopener');
    } else {
      window.location.assign(targetUrl);
    }
  }

  function createRoom(customName = ''): void {
    const custom = parseRoomInput(customName);
    const nextRoom = custom || generateRoomCode();
    goToRoom(nextRoom, false, true);
  }

  async function copyInviteLink(feedbackBtn?: HTMLButtonElement): Promise<void> {
    const url = buildRoomUrl(currentRoom);
    await copyText(url);
    const btn = feedbackBtn ?? copyInviteBtn;
    const prev = btn.textContent ?? 'Copy link';
    btn.textContent = 'Copied';
    window.setTimeout(() => {
      if (btn.isConnected) btn.textContent = prev;
    }, 1600);
  }

  function renderRecentRooms(): void {
    recentRoomsEl.innerHTML = '';
    const recent = loadRecentRooms(currentRoom);
    if (recent.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'sf-room-empty';
      empty.textContent = 'No recent rooms yet.';
      recentRoomsEl.appendChild(empty);
      return;
    }
    for (const room of recent) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'sf-room-chip-item';
      if (hasRoom && room === currentRoom) {
        chip.classList.add('is-current');
      }
      chip.textContent = hasRoom && room === currentRoom ? `${room} (current)` : room;
      chip.disabled = hasRoom && room === currentRoom;
      chip.addEventListener('click', () => goToRoom(room));
      recentRoomsEl.appendChild(chip);
    }
  }

  async function loadActiveRooms(): Promise<void> {
    activeRoomsEl.innerHTML = '<span class="sf-room-empty">Checking server…</span>';
    try {
      const res = await fetch(`${wsToHttpUrl(wsUrl)}/rooms`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { rooms?: ActiveRoomInfo[] };
      const list = Array.isArray(data.rooms) ? data.rooms : [];

      activeRoomsEl.innerHTML = '';
      if (list.length === 0) {
        const empty = document.createElement('span');
        empty.className = 'sf-room-empty';
        empty.textContent = 'No active rooms reported yet.';
        activeRoomsEl.appendChild(empty);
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

        row.appendChild(nameSpan);
        row.appendChild(metaSpan);
        if (room.name !== currentRoom) {
          row.addEventListener('click', () => goToRoom(room.name));
        } else {
          row.disabled = true;
        }
        activeRoomsEl.appendChild(row);
      }
    } catch {
      activeRoomsEl.innerHTML = '';
      const offlineMsg = document.createElement('span');
      offlineMsg.className = 'sf-room-empty';
      offlineMsg.textContent =
        'Sync server (:1234) is offline — run `npm run server` (or `npm run dev:all`) so collaborators can sync. Local rooms still work offline.';
      activeRoomsEl.appendChild(offlineMsg);
    }
  }

  function open(focus?: 'create' | 'join'): void {
    joinError.textContent = '';
    joinInput.value = '';
    createInput.value = '';
    if (hasRoom) {
      inviteUrlEl.textContent = buildRoomUrl(currentRoom);
    }
    renderRecentRooms();
    void loadActiveRooms();
    backdrop.style.display = 'flex';
    const focusTarget = focus === 'join' || (hasRoom && focus !== 'create') ? joinInput : createInput;
    requestAnimationFrame(() => focusTarget.focus());
  }

  function close(): void {
    backdrop.style.display = 'none';
  }

  copyInviteBtn.addEventListener('click', () => {
    if (!hasRoom) return;
    void copyInviteLink(copyInviteBtn);
  });

  openTabBtn.addEventListener('click', () => {
    if (!hasRoom) return;
    goToRoom(currentRoom, true);
  });

  closeBtn.addEventListener('click', close);
  continueEmptyBtn.addEventListener('click', close);

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  refreshBtn.addEventListener('click', () => {
    void loadActiveRooms();
  });

  joinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const parsed = parseRoomInput(joinInput.value);
    if (!parsed) {
      joinError.textContent = 'Enter a valid room code or ?room= link.';
      return;
    }
    joinError.textContent = '';
    goToRoom(parsed);
  });

  createForm.addEventListener('submit', (e) => {
    e.preventDefault();
    createRoom(createInput.value);
  });

  return {
    open,
    close,
    createRoom,
    getInviteUrl: (room = currentRoom) => (room ? buildRoomUrl(room) : window.location.href),
    copyInviteLink,
    destroy() {
      backdrop.remove();
    },
  };
}
