import { MAX_DISPLAY_NAME_LENGTH } from '../constants.ts';
import { qsButton, qsInput } from './dom.ts';
import { createModalFocusTrap } from './modal-a11y.ts';

const STORAGE_KEY = 'syncforge:username';

function defaultGuestName(): string {
  return `Editor-${Math.floor(100 + Math.random() * 900)}`;
}

export interface UserNameController {
  getName(): string;
  setName(name: string): void;
  prompt(force?: boolean): void;
  onChange(listener: (name: string) => void): () => void;
  destroy(): void;
}

export interface UserNameOptions {
  autoPrompt?: boolean;
}

function buildNameModal(): {
  backdrop: HTMLElement;
  card: HTMLFormElement;
  input: HTMLInputElement;
  skipBtn: HTMLButtonElement;
} {
  const backdrop = document.createElement('div');
  backdrop.className = 'sf-modal-backdrop';
  backdrop.style.display = 'none';

  const card = document.createElement('form');
  card.className = 'sf-modal-card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-labelledby', 'sf-name-modal-title');
  card.innerHTML = `
    <h2 id="sf-name-modal-title" class="sf-modal-title">Display name</h2>
    <p class="sf-modal-desc">Shown on your notes and live cursor</p>
    <input class="sf-modal-input" type="text" maxlength="${MAX_DISPLAY_NAME_LENGTH}" placeholder="Your name" required aria-label="Display name" />
    <div class="sf-modal-actions">
      <button type="button" class="sf-btn sf-btn-ghost" data-action="skip">Continue as guest</button>
      <button type="submit" class="sf-btn sf-btn-primary">Save</button>
    </div>
  `;
  backdrop.appendChild(card);

  return {
    backdrop,
    card,
    input: qsInput(card, '.sf-modal-input'),
    skipBtn: qsButton(card, '[data-action="skip"]'),
  };
}

export function createUserNameController(
  host: HTMLElement,
  options: UserNameOptions = {}
): UserNameController {
  const stored = localStorage.getItem(STORAGE_KEY)?.trim() ?? '';
  let currentName = stored || defaultGuestName();
  const listeners = new Set<(name: string) => void>();

  const { backdrop, card, input, skipBtn } = buildNameModal();
  host.appendChild(backdrop);

  const setName = (next: string): void => {
    const cleaned = next.trim().slice(0, MAX_DISPLAY_NAME_LENGTH) || defaultGuestName();
    currentName = cleaned;
    localStorage.setItem(STORAGE_KEY, cleaned);
    for (const listener of listeners) listener(cleaned);
  };
  const close = (): void => {
    backdrop.style.display = 'none';
    focusTrap.deactivate();
  };
  const focusTrap = createModalFocusTrap({
    container: card,
    isOpen: () => backdrop.style.display !== 'none',
    onRequestClose: close,
  });
  const prompt = (force = false): void => {
    const saved = localStorage.getItem(STORAGE_KEY)?.trim() ?? '';
    if (!force && saved.length > 0) return;
    input.value = currentName;
    backdrop.style.display = 'flex';
    focusTrap.activate(input);
    input.select();
  };

  card.addEventListener('submit', (e) => {
    e.preventDefault();
    setName(input.value);
    close();
  });
  skipBtn.addEventListener('click', () => {
    if (!localStorage.getItem(STORAGE_KEY)) setName(currentName);
    close();
  });
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  if (!stored && options.autoPrompt !== false) prompt(true);

  return {
    getName: () => currentName,
    setName,
    prompt,
    onChange: (l) => (listeners.add(l), () => listeners.delete(l)),
    destroy: () => (focusTrap.destroy(), backdrop.remove()),
  };
}
