import type { AwarenessController, AwarenessUser } from '../sync/awareness.ts';

export interface UserListHandle {
  destroy(): void;
}

export function createUserList(
  host: HTMLElement,
  rightBarEl: HTMLElement,
  awareness: AwarenessController
): UserListHandle {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'sf-users-chip';
  btn.dataset.role = 'users-chip';
  btn.title = 'Active collaborators in this room';
  btn.innerHTML = `<span class="sf-users-dots" data-role="dots"></span><span data-role="users-count">1 active</span>`;

  // Insert right at the start of rightBarEl before user-chip / status
  rightBarEl.prepend(btn);

  const popover = document.createElement('div');
  popover.className = 'sf-users-popover';
  popover.style.display = 'none';
  host.appendChild(popover);

  const dotsEl = btn.querySelector<HTMLElement>('[data-role="dots"]')!;
  const countEl = btn.querySelector<HTMLElement>('[data-role="users-count"]')!;

  function render(users: AwarenessUser[]): void {
    const count = Math.max(1, users.length);
    countEl.textContent = count === 1 ? '1 active' : `${count} active`;

    dotsEl.innerHTML = '';
    for (const u of users.slice(0, 4)) {
      const dot = document.createElement('span');
      dot.className = 'sf-users-dot';
      dot.style.backgroundColor = u.color;
      dotsEl.appendChild(dot);
    }

    popover.innerHTML = `<div class="sf-users-title">Collaborators (${count})</div>`;
    const list = document.createElement('ul');
    list.className = 'sf-users-list';
    for (const u of users) {
      const li = document.createElement('li');
      li.className = 'sf-users-item';
      const dot = document.createElement('span');
      dot.className = 'sf-users-dot';
      dot.style.backgroundColor = u.color;
      const nameSpan = document.createElement('span');
      nameSpan.textContent = u.isLocal ? `${u.name} (you)` : u.name;
      li.appendChild(dot);
      li.appendChild(nameSpan);
      list.appendChild(li);
    }
    popover.appendChild(list);
  }

  function onDocClick(e: MouseEvent): void {
    if (!popover.contains(e.target as Node) && !btn.contains(e.target as Node)) {
      popover.style.display = 'none';
    }
  }

  btn.addEventListener('click', () => {
    popover.style.display = popover.style.display === 'none' ? 'block' : 'none';
  });

  window.addEventListener('click', onDocClick);
  const unsub = awareness.onUsersChange(render);

  return {
    destroy() {
      unsub();
      window.removeEventListener('click', onDocClick);
      btn.remove();
      popover.remove();
    },
  };
}
