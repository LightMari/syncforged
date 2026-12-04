import { createObject } from '../doc/api.ts';
import type { CanvasApp } from '../render/app.ts';
import type { SceneController } from '../render/scene.ts';
import type { ToolManager } from '../tools/manager.ts';
import { ICONS } from './icons.ts';

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const DEFAULT_MAX_INITIAL_DIM = 480;
const MIN_IMAGE_DIM = 24;
const IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|gif|svg|avif|bmp)$/i;

export interface ImageFileMeta {
  name: string;
  type: string;
  size: number;
}

export type ImageFileValidation =
  | { ok: true }
  | { ok: false; reason: 'empty' | 'too_large' | 'unsupported'; message: string };

function formatExceededDetail(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb < 10.1) return '';
  return ` (${mb >= 100 ? mb.toFixed(0) : mb.toFixed(1)} MB)`;
}

export function isSupportedImageFile(file: Pick<ImageFileMeta, 'name' | 'type'>): boolean {
  if (file.type && file.type.toLowerCase().startsWith('image/')) {
    return true;
  }
  return IMAGE_EXTENSIONS.test(file.name.trim());
}

export function validateImageFile(file: ImageFileMeta): ImageFileValidation {
  if (!isSupportedImageFile(file)) {
    return {
      ok: false,
      reason: 'unsupported',
      message: 'Unsupported file type; drop a PNG, JPG, WebP, GIF, or SVG image',
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      ok: false,
      reason: 'empty',
      message: `"${file.name || 'Image'}" is empty`,
    };
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return {
      ok: false,
      reason: 'too_large',
      message: `"${file.name || 'Image'}" exceeds the 10 MB limit${formatExceededDetail(file.size)}`,
    };
  }
  return { ok: true };
}

export function computeInitialImageSize(
  naturalWidth: number,
  naturalHeight: number,
  maxDim = DEFAULT_MAX_INITIAL_DIM
): { w: number; h: number } {
  const nw = Number.isFinite(naturalWidth) && naturalWidth > 0 ? naturalWidth : 320;
  const nh = Number.isFinite(naturalHeight) && naturalHeight > 0 ? naturalHeight : 240;

  let w = nw;
  let h = nh;
  const longest = Math.max(w, h);
  if (longest > maxDim) {
    const scale = maxDim / longest;
    w = w * scale;
    h = h * scale;
  }

  return {
    w: Math.max(MIN_IMAGE_DIM, Math.round(w)),
    h: Math.max(MIN_IMAGE_DIM, Math.round(h)),
  };
}

function stripFileExtension(filename: string): string {
  const trimmed = filename.trim();
  if (!trimmed) return 'Image';
  const stripped = trimmed.replace(/\.[^.]+$/, '');
  return stripped || trimmed;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.length > 0) {
        resolve(reader.result);
      } else {
        reject(new Error('Empty image data'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

function loadImageDimensions(dataUrl: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve({ w: img.naturalWidth, h: img.naturalHeight });
      } else {
        reject(new Error('Invalid image dimensions'));
      }
    };
    img.onerror = () => reject(new Error('Could not decode image'));
    img.src = dataUrl;
  });
}

function hasFileTransfer(e: DragEvent): boolean {
  const types = e.dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes('Files');
}

export interface ImageDropDeps {
  overlayParent: HTMLElement;
  canvasApp: CanvasApp;
  scene: SceneController;
  toolManager: ToolManager;
  getUserName: () => string;
}

export interface ImageDropHandle {
  handleFiles(files: File[], clientX?: number, clientY?: number): Promise<string[]>;
  destroy(): void;
}

export function setupImageDrop(deps: ImageDropDeps): ImageDropHandle {
  const dropOverlay = document.createElement('div');
  dropOverlay.className = 'sf-drop-overlay';
  dropOverlay.dataset.role = 'image-drop-overlay';
  dropOverlay.setAttribute('aria-hidden', 'true');
  dropOverlay.innerHTML = `
    <div class="sf-drop-card">
      <div class="sf-drop-icon">${ICONS.image()}</div>
      <div class="sf-drop-title">Drop photo onto canvas</div>
      <div class="sf-drop-sub">PNG, JPG, WebP, GIF, or SVG · 10 MB max</div>
    </div>
  `;

  const toast = document.createElement('div');
  toast.className = 'sf-drop-toast';
  toast.dataset.role = 'image-drop-toast';
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');
  toast.innerHTML = `
    <span class="sf-drop-toast-dot" aria-hidden="true"></span>
    <span class="sf-drop-toast-msg" data-role="msg"></span>
    <button type="button" class="sf-drop-toast-close" aria-label="Dismiss">${ICONS.close()}</button>
  `;

  deps.overlayParent.appendChild(dropOverlay);
  deps.overlayParent.appendChild(toast);

  const toastMsg = toast.querySelector<HTMLElement>('[data-role="msg"]')!;
  const toastClose = toast.querySelector<HTMLButtonElement>('.sf-drop-toast-close')!;

  let dragDepth = 0;
  let toastTimer: number | null = null;
  let destroyed = false;

  function hideOverlay(): void {
    dragDepth = 0;
    dropOverlay.classList.remove('is-visible');
  }

  function hideToast(): void {
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
    toast.classList.remove('is-visible');
  }

  function showErrorToast(message: string): void {
    if (destroyed) return;
    toastMsg.textContent = message;
    toast.classList.add('is-visible');
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
    }
    toastTimer = window.setTimeout(() => {
      toast.classList.remove('is-visible');
      toastTimer = null;
    }, 4500);
  }

  toastClose.addEventListener('click', hideToast);

  async function handleFiles(files: File[], clientX?: number, clientY?: number): Promise<string[]> {
    if (destroyed || files.length === 0) return [];

    const validFiles: File[] = [];
    const errors: string[] = [];

    for (const file of files) {
      const check = validateImageFile(file);
      if (!check.ok) {
        errors.push(check.message);
      } else {
        validFiles.push(file);
      }
    }

    if (errors.length > 0) {
      showErrorToast(errors[0]);
    }

    if (validFiles.length === 0) return [];

    const rect = deps.canvasApp.app.canvas.getBoundingClientRect();
    const screenX = clientX !== undefined ? clientX - rect.left : rect.width / 2;
    const screenY = clientY !== undefined ? clientY - rect.top : rect.height / 2;
    const baseWorld = deps.canvasApp.screenToWorld(screenX, screenY);

    const createdIds: string[] = [];
    for (let i = 0; i < validFiles.length; i++) {
      const file = validFiles[i];
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const dims = await loadImageDimensions(dataUrl);
        if (destroyed) return createdIds;

        const size = computeInitialImageSize(dims.w, dims.h);
        const offset = i * 24;
        const x = Math.round(baseWorld.x - size.w / 2 + offset);
        const y = Math.round(baseWorld.y - size.h / 2 + offset);
        const parentId = deps.scene.hitTestFrameAt(x + size.w / 2, y + size.h / 2);

        const id = createObject({
          type: 'image',
          name: stripFileExtension(file.name),
          x,
          y,
          w: size.w,
          h: size.h,
          color: deps.toolManager.getActiveColor(),
          stroke: 'none',
          strokeWidth: 0,
          radius: 0,
          src: dataUrl,
          parentId,
          createdBy: deps.getUserName(),
        });
        createdIds.push(id);
      } catch {
        showErrorToast(`Could not load "${file.name || 'image'}"`);
      }
    }

    if (createdIds.length > 0 && !destroyed) {
      deps.scene.syncNow();
      deps.toolManager.setActiveTool('select');
      deps.toolManager.setSelectedIds(createdIds);
    }

    return createdIds;
  }

  function onDragEnter(e: DragEvent): void {
    if (!hasFileTransfer(e)) return;
    e.preventDefault();
    dragDepth++;
    dropOverlay.classList.add('is-visible');
  }

  function onDragOver(e: DragEvent): void {
    if (!hasFileTransfer(e)) return;
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
    dropOverlay.classList.add('is-visible');
  }

  function onDragLeave(e: DragEvent): void {
    if (!hasFileTransfer(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0 || e.relatedTarget === null) {
      hideOverlay();
    }
  }

  function onDrop(e: DragEvent): void {
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length === 0 && !hasFileTransfer(e)) return;
    e.preventDefault();
    e.stopPropagation();
    hideOverlay();
    if (files.length > 0) {
      void handleFiles(files, e.clientX, e.clientY);
    }
  }

  window.addEventListener('dragenter', onDragEnter);
  window.addEventListener('dragover', onDragOver);
  window.addEventListener('dragleave', onDragLeave);
  window.addEventListener('drop', onDrop);

  return {
    handleFiles,
    destroy() {
      destroyed = true;
      hideToast();
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      dropOverlay.remove();
      toast.remove();
    },
  };
}
