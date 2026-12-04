/** Screen-reader live announcer region (`role="status"` + `aria-live="polite"`). */

let liveRegionEl: HTMLElement | null = null;

export function mountLiveAnnouncer(host: HTMLElement): () => void {
  const el = document.createElement('div');
  el.className = 'sf-sr-only';
  el.dataset.role = 'sr-live';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.setAttribute('aria-atomic', 'true');
  host.appendChild(el);
  liveRegionEl = el;
  return () => {
    if (liveRegionEl === el) liveRegionEl = null;
    el.remove();
  };
}

export function announceLive(message: string): void {
  if (!liveRegionEl || !message) return;
  liveRegionEl.textContent = '';
  requestAnimationFrame(() => {
    if (liveRegionEl) liveRegionEl.textContent = message;
  });
}
