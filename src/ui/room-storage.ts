import * as Y from 'yjs';
import { doc, objects } from '../doc/schema.ts';

const RECENT_ROOMS_KEY = 'syncforge:recent-rooms';
const PENDING_DRAFT_KEY = 'syncforge:pending-room-draft';

export interface ActiveRoomInfo {
  name: string;
  users: number;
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
      const fromQuery = new URL(normalized).searchParams.get('room');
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
  const words = ['forge', 'studio', 'canvas', 'sprint', 'board', 'sync'] as const;
  const prefix = words[Math.floor(Math.random() * words.length)] ?? 'forge';
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${prefix}-${suffix}`;
}

export function buildRoomUrl(room: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set('room', room);
  url.searchParams.delete('adhoc');
  return url.toString();
}

export function loadRecentRooms(currentRoom: string): string[] {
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

export function saveRecentRoom(room: string): void {
  if (!room.trim()) return;
  try {
    localStorage.setItem(RECENT_ROOMS_KEY, JSON.stringify(loadRecentRooms(room)));
  } catch {
    // Ignore storage errors
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function savePendingRoomDraft(targetRoom: string): void {
  if (objects.size === 0) return;
  try {
    const update = bytesToBase64(Y.encodeStateAsUpdate(doc));
    sessionStorage.setItem(PENDING_DRAFT_KEY, JSON.stringify({ room: targetRoom, update }));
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
    Y.applyUpdate(doc, base64ToBytes(parsed.update), origin);
    return true;
  } catch {
    return false;
  }
}

export function wsToHttpUrl(wsUrl: string): string {
  if (wsUrl.startsWith('wss://')) return `https://${wsUrl.slice(6)}`;
  if (wsUrl.startsWith('ws://')) return `http://${wsUrl.slice(5)}`;
  return wsUrl;
}

export async function copyRoomText(text: string): Promise<void> {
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
