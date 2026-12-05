import type * as Y from 'yjs';
import { applyNoteTextDiff } from '../doc/api.ts';
import { getNoteYText, objects, readObjectSnapshot } from '../doc/schema.ts';
import type { CanvasApp } from '../render/app.ts';
import type { SceneController } from '../render/scene.ts';
import { getContrastInk } from '../render/shapes/utils.ts';
import { getThemeTokens } from '../tokens.ts';

export interface NoteTextEditor {
  open(noteId: string): void;
  close(): void;
  getEditingId(): string | null;
  destroy(): void;
}

function resolveTextBoxInk(snap: ReturnType<typeof readObjectSnapshot>): string {
  if (snap.hasExplicitFill && snap.fill !== 'none') return snap.fill;
  if (snap.hasExplicitStroke && snap.stroke !== 'none') return snap.stroke;
  if (!snap.hasExplicitFill && snap.color && snap.color !== 'none') return snap.color;
  return getThemeTokens().textPrimary;
}

function resolveEditorInk(snap: ReturnType<typeof readObjectSnapshot>): string {
  if (snap.type === 'text') return resolveTextBoxInk(snap);
  const fillHex = snap.hasExplicitFill ? snap.fill : snap.color;
  return getContrastInk(fillHex === 'none' ? '#FEF3C7' : fillHex) === 0x111318
    ? '#111318'
    : '#f8fafc';
}

function positionTextareaOverObject(
  textarea: HTMLTextAreaElement,
  canvasApp: CanvasApp,
  noteId: string
): boolean {
  const map = objects.get(noteId);
  if (!map) return false;
  const snap = readObjectSnapshot(map);
  const cam = canvasApp.getCamera();
  const screenPos = canvasApp.worldToScreen(snap.x, snap.y);
  const isTextObj = snap.type === 'text';

  textarea.style.left = `${screenPos.x}px`;
  textarea.style.top = `${screenPos.y}px`;
  textarea.style.width = `${Math.max(40, snap.w)}px`;
  textarea.style.height = `${Math.max(28, snap.h)}px`;
  textarea.style.padding = isTextObj ? '4px' : '18px 14px 14px';
  textarea.style.fontSize = `${snap.fontSize}px`;
  textarea.style.lineHeight = `${Math.round(snap.fontSize * (isTextObj ? 1.35 : 1.4))}px`;
  textarea.style.fontWeight = snap.fontWeight;
  textarea.style.textAlign = snap.textAlign;
  textarea.style.transform = `scale(${cam.zoom}) rotate(${snap.rotation}deg)`;
  textarea.style.color = resolveEditorInk(snap);
  textarea.style.background = 'transparent';
  return true;
}

function createTextareaElement(host: HTMLElement): HTMLTextAreaElement {
  const textarea = document.createElement('textarea');
  textarea.className = 'sf-note-editor';
  textarea.placeholder = 'Write a note...';
  textarea.setAttribute('aria-label', 'Note text editor');
  textarea.spellcheck = true;
  textarea.style.display = 'none';
  host.appendChild(textarea);
  return textarea;
}

function syncRemoteText(textarea: HTMLTextAreaElement, next: string): void {
  if (textarea.value === next) return;
  const selStart = textarea.selectionStart;
  const selEnd = textarea.selectionEnd;
  textarea.value = next;
  textarea.setSelectionRange(Math.min(selStart, next.length), Math.min(selEnd, next.length));
}

function bindEditorEvents(
  textarea: HTMLTextAreaElement,
  getActiveId: () => string | null,
  setIgnore: (v: boolean) => void,
  close: () => void
): () => void {
  const onInput = (): void => {
    const id = getActiveId();
    if (!id) return;
    setIgnore(true);
    try {
      applyNoteTextDiff(id, textarea.value);
    } finally {
      setIgnore(false);
    }
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) {
      e.preventDefault();
      close();
    }
  };
  textarea.addEventListener('input', onInput);
  textarea.addEventListener('keydown', onKeyDown);
  textarea.addEventListener('blur', close);
  return () => {
    textarea.removeEventListener('input', onInput);
    textarea.removeEventListener('keydown', onKeyDown);
    textarea.removeEventListener('blur', close);
  };
}

function openNoteTextarea(opts: {
  textarea: HTMLTextAreaElement;
  scene: SceneController;
  noteId: string;
  yText: Y.Text;
  syncLayout: () => void;
  isStillActive: () => boolean;
}): void {
  const { textarea, scene, noteId, yText, syncLayout, isStillActive } = opts;
  scene.setEditingNoteId(noteId);
  textarea.value = yText.toString();
  textarea.style.display = 'block';
  syncLayout();
  requestAnimationFrame(() => {
    if (!isStillActive()) return;
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  });
}

export function createNoteTextEditor(
  host: HTMLElement,
  canvasApp: CanvasApp,
  scene: SceneController
): NoteTextEditor {
  const textarea = createTextareaElement(host);
  let activeId: string | null = null;
  let activeYText: Y.Text | null = null;
  let ignoreLocalObserver = false;

  const handleYTextChange = (): void => {
    if (activeYText && !ignoreLocalObserver) syncRemoteText(textarea, activeYText.toString());
  };
  const close = (): void => {
    if (!activeId) return;
    activeYText?.unobserve(handleYTextChange);
    activeYText = null;
    scene.setEditingNoteId(null);
    activeId = null;
    textarea.style.display = 'none';
    textarea.blur();
  };
  const syncLayout = (): void => {
    if (activeId && !positionTextareaOverObject(textarea, canvasApp, activeId)) close();
  };
  const open = (noteId: string): void => {
    if (activeId === noteId) return void textarea.focus();
    close();
    const map = objects.get(noteId);
    const yText = map ? getNoteYText(map) : undefined;
    if (!yText) return;
    activeId = noteId;
    activeYText = yText;
    yText.observe(handleYTextChange);
    openNoteTextarea({
      textarea,
      scene,
      noteId,
      yText,
      syncLayout,
      isStillActive: () => activeId === noteId,
    });
  };

  const unbindInput = bindEditorEvents(
    textarea,
    () => activeId,
    (v) => (ignoreLocalObserver = v),
    close
  );
  const unsubCam = canvasApp.onCameraChange(syncLayout);
  const unsubScene = scene.onAfterSync(syncLayout);
  return {
    open,
    close,
    getEditingId: () => activeId,
    destroy: () => (close(), unsubCam(), unsubScene(), unbindInput(), textarea.remove()),
  };
}
