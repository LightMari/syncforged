import { Container, Graphics, ImageSource, Sprite, Texture } from 'pixi.js';
import type { CanvasObjectSnapshot } from '../../doc/schema.ts';
import { parseHexColor, type ShapeView } from './utils.ts';

function drawImageChrome(opts: {
  placeholder: Graphics;
  clipMask: Graphics;
  border: Graphics;
  sprite: Sprite;
  snap: CanvasObjectSnapshot;
  w: number;
  h: number;
  hasTexture: boolean;
}): void {
  const { placeholder, clipMask, border, sprite, snap, w, h, hasTexture } = opts;
  const r = Math.min(snap.radius, Math.min(w, h) / 2);

  if (!hasTexture) {
    placeholder.clear();
    placeholder
      .roundRect(0, 0, w, h, r)
      .fill({ color: 0xf4f4f5, alpha: 1 })
      .stroke({ color: 0xd4d4d8, width: 1, alpha: 1 });
  }
  if (r > 0) {
    clipMask.clear();
    clipMask.roundRect(0, 0, w, h, r).fill({ color: 0xffffff, alpha: 1 });
    clipMask.visible = true;
    sprite.mask = clipMask;
  } else {
    sprite.mask = null;
    clipMask.visible = false;
    clipMask.clear();
  }
  border.clear();
  if (snap.stroke !== 'none' && snap.strokeWidth > 0) {
    border.roundRect(0, 0, w, h, r).stroke({
      color: parseHexColor(snap.stroke, 0x2563eb),
      width: snap.strokeWidth,
      alpha: 0.96,
    });
  }
}

function attachImageCallbacks(opts: {
  img: HTMLImageElement;
  sprite: Sprite;
  placeholder: Graphics;
  clipMask: Graphics;
  sizeState: { w: number; h: number; radius: number };
  onLoaded: (tex: Texture) => void;
  isActive: () => boolean;
}): void {
  const { img, sprite, placeholder, clipMask, sizeState, onLoaded, isActive } = opts;
  img.onload = () => {
    if (!isActive() || img.naturalWidth <= 0 || img.naturalHeight <= 0) return;
    const owned = new Texture({ source: new ImageSource({ resource: img }) });
    onLoaded(owned);
    sprite.texture = owned;
    sprite.visible = true;
    placeholder.visible = false;
    sprite.position.set(0, 0);
    sprite.width = sizeState.w;
    sprite.height = sizeState.h;
    if (sizeState.radius > 0) sprite.mask = clipMask;
  };
  img.onerror = () => {
    if (isActive()) {
      sprite.visible = false;
      placeholder.visible = true;
    }
  };
}

function isSafeImageSrc(src: string): boolean {
  const trimmed = src.trim();
  if (trimmed.startsWith('data:image/') || trimmed.startsWith('blob:')) return true;
  return /^https?:\/\//i.test(trimmed);
}

function createTextureManager(sprite: Sprite, placeholder: Graphics, clipMask: Graphics) {
  let ownedTexture: Texture | null = null;
  let currentSrc = '';
  let loadGeneration = 0;
  let destroyed = false;
  const sizeState = { w: 100, h: 100, radius: 0 };

  const dispose = (): void => {
    if (!ownedTexture) return;
    sprite.texture = Texture.EMPTY;
    ownedTexture.destroy(true);
    ownedTexture = null;
  };

  const load = (src: string): void => {
    const gen = ++loadGeneration;
    currentSrc = src;
    sprite.visible = false;
    placeholder.visible = true;
    dispose();
    if (!src || !isSafeImageSrc(src)) return;
    const img = new Image();
    attachImageCallbacks({
      img,
      sprite,
      placeholder,
      clipMask,
      sizeState,
      onLoaded: (t) => (ownedTexture = t),
      isActive: () => !destroyed && gen === loadGeneration,
    });
    img.src = src;
  };

  return {
    syncSize(w: number, h: number, radius: number, src: string) {
      sizeState.w = w;
      sizeState.h = h;
      sizeState.radius = radius;
      if (src !== currentSrc) load(src);
      if (ownedTexture) {
        sprite.position.set(0, 0);
        sprite.width = w;
        sprite.height = h;
      }
      return Boolean(ownedTexture);
    },
    destroy: () => ((destroyed = true), loadGeneration++, (sprite.mask = null), dispose()),
  };
}

export function createImageView(): ShapeView {
  const container = new Container();
  const placeholder = new Graphics();
  const sprite = new Sprite();
  const clipMask = new Graphics();
  const border = new Graphics();
  sprite.visible = false;
  clipMask.visible = false;
  container.addChild(placeholder, sprite, clipMask, border);

  const texMgr = createTextureManager(sprite, placeholder, clipMask);
  let prevStyleKey = '';

  return {
    container,
    update(snap: CanvasObjectSnapshot) {
      const w = Math.max(12, snap.w);
      const h = Math.max(12, snap.h);
      container.pivot.set(w / 2, h / 2);
      container.position.set(snap.x + w / 2, snap.y + h / 2);
      container.rotation = (snap.rotation * Math.PI) / 180;
      container.alpha = snap.opacity;

      const hasTexture = texMgr.syncSize(w, h, snap.radius, snap.src ?? '');
      const styleKey = `${w}|${h}|${snap.radius}|${snap.stroke}|${snap.strokeWidth}|${hasTexture ? 1 : 0}`;
      if (styleKey !== prevStyleKey) {
        prevStyleKey = styleKey;
        drawImageChrome({ placeholder, clipMask, border, sprite, snap, w, h, hasTexture });
      }
    },
    destroy() {
      texMgr.destroy();
      container.destroy({ children: true });
    },
  };
}
