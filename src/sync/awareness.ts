/**
 * Collaborator presence, cursor publishing, and selection awareness controller.
 */
import type { Awareness } from 'y-protocols/awareness';
import { AWARENESS_THROTTLE_MS } from '../constants.ts';
import { doc } from '../doc/schema.ts';
import type { CanvasApp } from '../render/app.ts';
import type { SceneController } from '../render/scene.ts';
import { COLLABORATOR_PALETTE } from '../tokens.ts';
import { createAwarenessOverlay, type AwarenessUser } from './awareness-overlay.ts';

export type { AwarenessUser };

/** Public awareness state controller mounted for the active canvas session. */
export interface AwarenessController {
  getUsers(): AwarenessUser[];
  getLocalColor(): string;
  setLocalName(name: string): void;
  setLocalSelection(selection: string[]): void;
  onUsersChange(listener: (users: AwarenessUser[]) => void): () => void;
  destroy(): void;
}

function pickUserColor(clientId: number): string {
  return COLLABORATOR_PALETTE[Math.abs(clientId) % COLLABORATOR_PALETTE.length] ?? '#2563EB';
}

function decodeCursorPoint(raw: unknown): { x: number; y: number } | null {
  if (!raw || typeof raw !== 'object') return null;
  const pt = raw as { x?: unknown; y?: unknown };
  if (typeof pt.x !== 'number' || typeof pt.y !== 'number') return null;
  return Number.isFinite(pt.x) && Number.isFinite(pt.y) ? { x: pt.x, y: pt.y } : null;
}

function decodeAwarenessUser(clientId: number, state: unknown): AwarenessUser | null {
  if (!state || typeof state !== 'object') return null;
  const rec = state as Record<string, unknown>;
  const name =
    typeof rec.name === 'string' && rec.name.trim() ? rec.name : `Peer-${clientId % 1000}`;
  const color = typeof rec.color === 'string' ? rec.color : pickUserColor(clientId);
  const selection = Array.isArray(rec.selection)
    ? rec.selection.filter((id): id is string => typeof id === 'string')
    : [];
  return {
    clientId,
    name,
    color,
    cursor: decodeCursorPoint(rec.cursor),
    selection,
    isLocal: clientId === doc.clientID,
  };
}

function bindCursorPointerEvents(
  canvasApp: CanvasApp,
  publishCursor: (cursor: { x: number; y: number } | null) => void
): () => void {
  let lastSentAt = 0;
  let timer: number | null = null;
  const flush = (x: number, y: number): void => {
    lastSentAt = performance.now();
    publishCursor({ x, y });
  };
  const onMove = (e: PointerEvent): void => {
    const rect = canvasApp.app.canvas.getBoundingClientRect();
    const world = canvasApp.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    const elapsed = performance.now() - lastSentAt;
    if (elapsed >= AWARENESS_THROTTLE_MS) {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      flush(world.x, world.y);
    } else if (timer === null) {
      timer = window.setTimeout(() => {
        timer = null;
        flush(world.x, world.y);
      }, AWARENESS_THROTTLE_MS - elapsed);
    }
  };
  const onLeave = (): void => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    publishCursor(null);
  };
  canvasApp.app.canvas.addEventListener('pointermove', onMove);
  canvasApp.app.canvas.addEventListener('pointerleave', onLeave);
  return () => {
    if (timer !== null) window.clearTimeout(timer);
    canvasApp.app.canvas.removeEventListener('pointermove', onMove);
    canvasApp.app.canvas.removeEventListener('pointerleave', onLeave);
  };
}

function readSortedUsers(awareness: Awareness): AwarenessUser[] {
  const list: AwarenessUser[] = [];
  for (const [id, st] of awareness.getStates().entries()) {
    const u = decodeAwarenessUser(id, st);
    if (u) list.push(u);
  }
  return list.sort((a, b) => Number(b.isLocal) - Number(a.isLocal) || a.clientId - b.clientId);
}

function createAwarenessHandle(opts: {
  awareness: Awareness;
  localColor: string;
  getUsers: () => AwarenessUser[];
  userListeners: Set<(users: AwarenessUser[]) => void>;
  setLocalName: (n: string) => void;
  setLocalSelection: (ids: string[]) => void;
  destroy: () => void;
}): AwarenessController {
  const { localColor, getUsers, userListeners, setLocalName, setLocalSelection, destroy } = opts;
  return {
    getUsers,
    getLocalColor: () => localColor,
    setLocalName,
    setLocalSelection,
    onUsersChange: (listener) => {
      userListeners.add(listener);
      listener(getUsers());
      return () => userListeners.delete(listener);
    },
    destroy,
  };
}

/** Creates and binds the awareness presence controller to `awareness`, `canvasApp`, and `scene`. */
export function createAwarenessController(
  awareness: Awareness,
  canvasApp: CanvasApp,
  initialName: string,
  scene?: SceneController
): AwarenessController {
  const localColor = pickUserColor(doc.clientID);
  const overlay = createAwarenessOverlay(canvasApp, scene);
  const userListeners = new Set<(users: AwarenessUser[]) => void>();
  const state = {
    name: initialName,
    selection: [] as string[],
    cursor: null as { x: number; y: number } | null,
    sig: '',
  };

  const publish = (): void =>
    awareness.setLocalState({
      name: state.name,
      color: localColor,
      cursor: state.cursor,
      selection: state.selection,
    });
  const getUsers = (): AwarenessUser[] => readSortedUsers(awareness);
  const syncRemote = (): void => {
    const users = getUsers();
    overlay.syncCursors(users);
    const sig = users
      .map((u) => `${u.clientId}:${u.name}:${u.color}:${u.isLocal ? 1 : 0}`)
      .join('|');
    if (sig === state.sig) return;
    state.sig = sig;
    for (const listener of userListeners) listener(users);
  };

  awareness.on('change', syncRemote);
  const unsubCam = canvasApp.onCameraChange(() => overlay.repositionCursors(getUsers()));
  const unsubScene = scene?.onAfterSync(() => overlay.drawSelections(getUsers()));
  const unbindPointer = bindCursorPointerEvents(
    canvasApp,
    (cursor) => ((state.cursor = cursor), publish())
  );
  publish();
  syncRemote();
  return createAwarenessHandle({
    awareness,
    localColor,
    getUsers,
    userListeners,
    setLocalName: (name) => ((state.name = name), publish()),
    setLocalSelection: (sel) => ((state.selection = sel), publish()),
    destroy: () => (
      awareness.off('change', syncRemote),
      unsubCam(),
      unsubScene?.(),
      unbindPointer(),
      overlay.destroy()
    ),
  });
}
