/**
 * Pure image file validation, dimension clamping, and FileReader helpers.
 */
import { DEFAULT_MAX_INITIAL_IMAGE_DIM, MAX_IMAGE_BYTES, MIN_IMAGE_DIM } from '../constants.ts';

const IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|gif|svg|avif|bmp)$/i;

interface ImageFileMeta {
  name: string;
  type: string;
  size: number;
}

type ImageFileValidation =
  { ok: true } | { ok: false; reason: 'empty' | 'too_large' | 'unsupported'; message: string };

function formatExceededDetail(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb < 10.1) return '';
  return ` (${mb >= 100 ? mb.toFixed(0) : mb.toFixed(1)} MB)`;
}

function isSupportedImageFile(file: Pick<ImageFileMeta, 'name' | 'type'>): boolean {
  return (
    Boolean(file.type?.toLowerCase().startsWith('image/')) ||
    IMAGE_EXTENSIONS.test(file.name.trim())
  );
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
    return { ok: false, reason: 'empty', message: `"${file.name || 'Image'}" is empty` };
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
  maxDim = DEFAULT_MAX_INITIAL_IMAGE_DIM
): { w: number; h: number } {
  let w = Number.isFinite(naturalWidth) && naturalWidth > 0 ? naturalWidth : 320;
  let h = Number.isFinite(naturalHeight) && naturalHeight > 0 ? naturalHeight : 240;
  const longest = Math.max(w, h);
  if (longest > maxDim) {
    const scale = maxDim / longest;
    w *= scale;
    h *= scale;
  }
  return { w: Math.max(MIN_IMAGE_DIM, Math.round(w)), h: Math.max(MIN_IMAGE_DIM, Math.round(h)) };
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string' && reader.result.length > 0
        ? resolve(reader.result)
        : reject(new Error('Empty image data'));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

export function loadImageDimensions(dataUrl: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () =>
      img.naturalWidth > 0 && img.naturalHeight > 0
        ? resolve({ w: img.naturalWidth, h: img.naturalHeight })
        : reject(new Error('Invalid image dimensions'));
    img.onerror = () => reject(new Error('Could not decode image'));
    img.src = dataUrl;
  });
}
