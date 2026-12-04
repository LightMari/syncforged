import { objects } from '../doc/schema.ts';
import type { SceneController } from '../render/scene.ts';

export interface EmptyHintHandle {
  destroy(): void;
}

export function createEmptyHint(host: HTMLElement, scene: SceneController): EmptyHintHandle {
  const el = document.createElement('div');
  el.className = 'sf-empty-hint';
  el.innerHTML = `
    <div class="sf-empty-card">
      <div class="sf-empty-badge">Offline-First Canvas</div>
      <h1 class="sf-empty-title">Start sketching on SyncForge</h1>
      <p class="sf-empty-sub">
        Select a tool below — press <kbd>N</kbd> for Sticky Note, <kbd>R</kbd> for Rectangle,
        <kbd>A</kbd> for Arrow, or <kbd>P</kbd> for Pen.
      </p>
      <div class="sf-empty-tips">
        <span><strong>Pan:</strong> Space + Drag or Middle Mouse</span>
        <span><strong>Zoom:</strong> Mouse Wheel</span>
        <span><strong>Edit Note:</strong> Double-click</span>
      </div>
    </div>
  `;

  host.appendChild(el);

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
