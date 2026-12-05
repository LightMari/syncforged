import { MAX_IMAGE_BYTES, TOAST_DURATION_MS } from '../constants.ts';
import { createObject } from '../doc/api.ts';
import { doc } from '../doc/schema.ts';
import type { CanvasApp } from '../render/app.ts';
import type { SceneController } from '../render/scene.ts';
import { takeBoardSnapshot, type CatchupCycle } from '../sync/catchup-snapshots.ts';
import type { ToolManager } from '../tools/manager.ts';
import { qs, qsButton } from './dom.ts';
import { ICONS } from './icons.ts';
import {
  computeInitialImageSize,
  loadImageDimensions,
  readFileAsDataUrl,
  validateImageFile,
} from './image-file-utils.ts';

export { MAX_IMAGE_BYTES, computeInitialImageSize, validateImageFile };

function hasFileTransfer(e: DragEvent): boolean {
  return Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files'));
}

export interface ImageDropDeps {
  overlayParent: HTMLElement;
  canvasApp: CanvasApp;
  scene: SceneController;
  toolManager: ToolManager;
  getUserName: () => string;
  onImportCatchup?: (cycle: CatchupCycle) => void;
}

export interface ImageDropHandle {
  handleFiles(files: File[], clientX?: number, clientY?: number): Promise<string[]>;
  destroy(): void;
}

function createDropElements(parent: HTMLElement) {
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

  parent.append(dropOverlay, toast);
  return {
    dropOverlay,
    toast,
    toastMsg: qs(toast, '[data-role="msg"]'),
    toastClose: qsButton(toast, '.sf-drop-toast-close'),
  };
}

async function importSingleImageFile(
  file: File,
  baseWorld: { x: number; y: number },
  index: number,
  deps: ImageDropDeps
): Promise<string> {
  const dataUrl = await readFileAsDataUrl(file);
  const dims = await loadImageDimensions(dataUrl);
  const size = computeInitialImageSize(dims.w, dims.h);
  const offset = index * 24;
  const x = Math.round(baseWorld.x - size.w / 2 + offset);
  const y = Math.round(baseWorld.y - size.h / 2 + offset);
  const name = file.name.trim().replace(/\.[^.]+$/, '') || 'Image';

  return createObject({
    type: 'image',
    name,
    x,
    y,
    w: size.w,
    h: size.h,
    color: deps.toolManager.getActiveColor(),
    stroke: 'none',
    strokeWidth: 0,
    radius: 0,
    src: dataUrl,
    parentId: deps.scene.hitTestFrameAt(x + size.w / 2, y + size.h / 2),
    createdBy: deps.getUserName(),
  });
}

function wireDropListeners(opts: {
  dropOverlay: HTMLElement;
  onDropFiles: (files: File[], x: number, y: number) => void;
}): () => void {
  let dragDepth = 0;
  const hide = (): void => {
    dragDepth = 0;
    opts.dropOverlay.classList.remove('is-visible');
  };
  const onDragEnter = (e: DragEvent): void => {
    if (!hasFileTransfer(e)) return;
    e.preventDefault();
    dragDepth++;
    opts.dropOverlay.classList.add('is-visible');
  };
  const onDragOver = (e: DragEvent): void => {
    if (!hasFileTransfer(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    opts.dropOverlay.classList.add('is-visible');
  };
  const onDragLeave = (e: DragEvent): void => {
    if (!hasFileTransfer(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0 || e.relatedTarget === null) hide();
  };
  const onDrop = (e: DragEvent): void => {
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length === 0 && !hasFileTransfer(e)) return;
    e.preventDefault();
    e.stopPropagation();
    hide();
    if (files.length > 0) opts.onDropFiles(files, e.clientX, e.clientY);
  };

  window.addEventListener('dragenter', onDragEnter);
  window.addEventListener('dragover', onDragOver);
  window.addEventListener('dragleave', onDragLeave);
  window.addEventListener('drop', onDrop);
  return () => {
    window.removeEventListener('dragenter', onDragEnter);
    window.removeEventListener('dragover', onDragOver);
    window.removeEventListener('dragleave', onDragLeave);
    window.removeEventListener('drop', onDrop);
  };
}

interface DropBatchContext {
  deps: ImageDropDeps;
  showErrorToast: (msg: string) => void;
  isDestroyed: () => boolean;
}

function collectValidImages(files: File[], showErrorToast: (msg: string) => void): File[] {
  const validFiles: File[] = [];
  let firstError: string | undefined;
  for (const file of files) {
    const check = validateImageFile(file);
    if (check.ok) validFiles.push(file);
    else if (!firstError) firstError = check.message;
  }
  if (firstError) showErrorToast(firstError);
  return validFiles;
}

async function runImportsSequentially(
  validFiles: File[],
  baseWorld: { x: number; y: number },
  ctx: DropBatchContext
): Promise<string[]> {
  const createdIds: string[] = [];
  for (let i = 0; i < validFiles.length; i++) {
    const file = validFiles[i];
    if (!file || ctx.isDestroyed()) continue;
    try {
      const id = await importSingleImageFile(file, baseWorld, i, ctx.deps);
      if (!ctx.isDestroyed()) createdIds.push(id);
    } catch {
      ctx.showErrorToast(`Could not load "${file.name || 'image'}"`);
    }
  }
  return createdIds;
}

async function importImageBatch(
  files: File[],
  ctx: DropBatchContext,
  clientX?: number,
  clientY?: number
): Promise<string[]> {
  if (ctx.isDestroyed() || files.length === 0) return [];
  const validFiles = collectValidImages(files, ctx.showErrorToast);
  if (validFiles.length === 0) return [];

  const beforeSnap = takeBoardSnapshot(doc);
  const rect = ctx.deps.canvasApp.app.canvas.getBoundingClientRect();
  const sx = clientX !== undefined ? clientX - rect.left : rect.width / 2;
  const sy = clientY !== undefined ? clientY - rect.top : rect.height / 2;
  const createdIds = await runImportsSequentially(
    validFiles,
    ctx.deps.canvasApp.screenToWorld(sx, sy),
    ctx
  );
  if (createdIds.length === 0 || ctx.isDestroyed()) return createdIds;
  ctx.deps.scene.syncNow();
  ctx.deps.toolManager.setActiveTool('select');
  ctx.deps.toolManager.setSelectedIds(createdIds);
  const now = Date.now();
  ctx.deps.onImportCatchup?.({
    source: 'import',
    baseline: beforeSnap,
    preMerge: beforeSnap,
    merged: takeBoardSnapshot(doc),
    offlineAt: now,
    reconnectedAt: now,
    customLabel: 'After importing a file:',
  });
  return createdIds;
}

export function setupImageDrop(deps: ImageDropDeps): ImageDropHandle {
  const { dropOverlay, toast, toastMsg, toastClose } = createDropElements(deps.overlayParent);
  let toastTimer: number | null = null;
  let destroyed = false;

  const hideToast = (): void => {
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = null;
    toast.classList.remove('is-visible');
  };
  const showErrorToast = (message: string): void => {
    if (destroyed) return;
    toastMsg.textContent = message;
    toast.classList.add('is-visible');
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(hideToast, TOAST_DURATION_MS);
  };
  toastClose.addEventListener('click', hideToast);

  const ctx: DropBatchContext = { deps, showErrorToast, isDestroyed: () => destroyed };
  const handleFiles = (files: File[], x?: number, y?: number): Promise<string[]> =>
    importImageBatch(files, ctx, x, y);

  const unbindDrag = wireDropListeners({
    dropOverlay,
    onDropFiles: (files, x, y) => void handleFiles(files, x, y),
  });

  return {
    handleFiles,
    destroy: () => {
      destroyed = true;
      hideToast();
      unbindDrag();
      dropOverlay.remove();
      toast.remove();
    },
  };
}
