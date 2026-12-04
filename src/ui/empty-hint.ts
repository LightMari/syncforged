import { objects } from '../doc/schema.ts';
import type { SceneController } from '../render/scene.ts';

export interface EmptyHintOptions {
  hasRoom?: boolean;
  onCreateRoom?: () => void;
  onOpenRooms?: () => void;
}

export interface EmptyHintHandle {
  destroy(): void;
}

export function createEmptyHint(
  host: HTMLElement,
  scene: SceneController,
  options: EmptyHintOptions = {}
): EmptyHintHandle {
  const el = document.createElement('div');
  el.className = 'sf-empty-hint';
  const actionsHtml = !options.hasRoom
    ? `
      <div class="sf-empty-actions">
        <button type="button" class="sf-btn sf-btn-primary sf-btn-sm" data-action="empty-create-room">Create room</button>
        <button type="button" class="sf-btn sf-btn-ghost sf-btn-sm" data-action="empty-open-rooms">Join room</button>
      </div>
    `
    : '';
  el.innerHTML = `
    <div class="sf-empty-card">
      <h1 class="sf-empty-title">Empty canvas</h1>
      <p class="sf-empty-sub">
        Pick a tool below — <kbd>N</kbd> Note, <kbd>R</kbd> Rect, <kbd>A</kbd> Arrow, <kbd>P</kbd> Pen
      </p>
      <div class="sf-empty-tips">
        <span><strong>Pan</strong> Space + Drag</span>
        <span><strong>Zoom</strong> Scroll</span>
        <span><strong>Edit</strong> Double-click</span>
      </div>
      ${actionsHtml}
    </div>
  `;

  host.appendChild(el);

  const createBtn = el.querySelector<HTMLButtonElement>('[data-action="empty-create-room"]');
  const joinBtn = el.querySelector<HTMLButtonElement>('[data-action="empty-open-rooms"]');
  createBtn?.addEventListener('click', () => options.onCreateRoom?.());
  joinBtn?.addEventListener('click', () => options.onOpenRooms?.());

  function syncVisibility(): void {
    el.classList.toggle('is-hidden', objects.size > 0);
  }

  syncVisibility();
  const unsub = scene.onAfterSync(syncVisibility);

  return {
    destroy() {
      unsub();
      el.remove();
    },
  };
}
