/** Shared dialog accessibility controller: focus trap, Escape handling, and focus restoration. */

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface ModalFocusTrap {
  activate(initialTarget?: HTMLElement): void;
  deactivate(): void;
  destroy(): void;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.offsetParent !== null
  );
}

function trapTabWithin(container: HTMLElement, e: KeyboardEvent): void {
  const focusables = getFocusableElements(container);
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (!first || !last) return;
  const active = document.activeElement;
  if (e.shiftKey && (active === first || !container.contains(active))) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

export function createModalFocusTrap(opts: {
  container: HTMLElement;
  isOpen: () => boolean;
  onRequestClose: () => void;
}): ModalFocusTrap {
  const { container, isOpen, onRequestClose } = opts;
  let restoreEl: HTMLElement | null = null;

  const onKeyDown = (e: KeyboardEvent): void => {
    if (!isOpen()) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onRequestClose();
      return;
    }
    if (e.key === 'Tab') trapTabWithin(container, e);
  };

  window.addEventListener('keydown', onKeyDown, true);
  return {
    activate(initialTarget) {
      const active = document.activeElement;
      if (active instanceof HTMLElement && !container.contains(active)) restoreEl = active;
      const target = initialTarget ?? getFocusableElements(container)[0];
      if (target) requestAnimationFrame(() => target.focus());
    },
    deactivate() {
      const target = restoreEl;
      restoreEl = null;
      if (target && target.isConnected) requestAnimationFrame(() => target.focus());
    },
    destroy() {
      window.removeEventListener('keydown', onKeyDown, true);
      restoreEl = null;
    },
  };
}
