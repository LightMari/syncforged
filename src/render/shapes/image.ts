import { Container, Graphics, ImageSource, Sprite, Texture } from 'pixi.js';
import type { CanvasObjectSnapshot } from '../../doc/schema.ts';
import { parseHexColor, type ShapeView } from './utils.ts';

export function createImageView(): ShapeView {
  const container = new Container();
  const placeholder = new Graphics();
  const sprite = new Sprite();
  const clipMask = new Graphics();
  const border = new Graphics();

  sprite.visible = false;
  clipMask.visible = false;

  container.addChild(placeholder, sprite, clipMask, border);

  let ownedTexture: Texture | null = null;
  let currentSrc = '';
  let loadGeneration = 0;
  let destroyed = false;
  let latestW = 100;
  let latestH = 100;
  let latestRadius = 0;
  let prevStyleKey = '';

  function disposeTexture(): void {
    if (ownedTexture) {
      sprite.texture = Texture.EMPTY;
      ownedTexture.destroy(true);
      ownedTexture = null;
    }
  }

  function redrawChrome(snap: CanvasObjectSnapshot, w: number, h: number): void {
    const r = Math.min(snap.radius, Math.min(w, h) / 2);

    if (!ownedTexture) {
      placeholder.clear();
      placeholder.roundRect(0, 0, w, h, r);
      placeholder.fill({ color: 0xf4f4f5, alpha: 1 });
      placeholder.stroke({ color: 0xd4d4d8, width: 1, alpha: 1 });
    }

    if (r > 0) {
      clipMask.clear();
      clipMask.roundRect(0, 0, w, h, r);
      clipMask.fill({ color: 0xffffff, alpha: 1 });
      clipMask.visible = true;
      sprite.mask = clipMask;
    } else {
      sprite.mask = null;
      clipMask.visible = false;
      clipMask.clear();
    }

    border.clear();
    if (snap.stroke !== 'none' && snap.strokeWidth > 0) {
      border.roundRect(0, 0, w, h, r);
      border.stroke({
        color: parseHexColor(snap.stroke, 0x2563eb),
        width: snap.strokeWidth,
        alpha: 0.96,
      });
    }
  }

  function applySpriteSize(): void {
    if (!ownedTexture) return;
    sprite.position.set(0, 0);
    sprite.width = latestW;
    sprite.height = latestH;
  }

  function loadImageSource(src: string): void {
    loadGeneration++;
    const gen = loadGeneration;
    currentSrc = src;

    sprite.visible = false;
    placeholder.visible = true;
    disposeTexture();

    if (!src) return;

    const img = new Image();
    img.onload = () => {
      if (destroyed || gen !== loadGeneration) return;
      if (img.naturalWidth <= 0 || img.naturalHeight <= 0) return;

      const texture = new Texture({
        source: new ImageSource({ resource: img }),
      });
      ownedTexture = texture;
      sprite.texture = texture;
      sprite.visible = true;
      placeholder.visible = false;
      applySpriteSize();

      if (latestRadius > 0) {
        sprite.mask = clipMask;
      }
    };
    img.onerror = () => {
      if (destroyed || gen !== loadGeneration) return;
      sprite.visible = false;
      placeholder.visible = true;
    };
    img.src = src;
  }

  return {
    container,
    update(snap: CanvasObjectSnapshot) {
      const w = Math.max(12, snap.w);
      const h = Math.max(12, snap.h);
      latestW = w;
      latestH = h;
      latestRadius = snap.radius;

      container.pivot.set(w / 2, h / 2);
      container.position.set(snap.x + w / 2, snap.y + h / 2);
      container.rotation = (snap.rotation * Math.PI) / 180;
      container.alpha = snap.opacity;

      const src = snap.src ?? '';
      if (src !== currentSrc) {
        loadImageSource(src);
      }

      if (ownedTexture) {
        applySpriteSize();
      }

      const styleKey = `${w}|${h}|${snap.radius}|${snap.stroke}|${snap.strokeWidth}|${ownedTexture ? 1 : 0}`;
      if (styleKey !== prevStyleKey) {
        prevStyleKey = styleKey;
        redrawChrome(snap, w, h);
      }
    },
    destroy() {
      destroyed = true;
      loadGeneration++;
      sprite.mask = null;
      disposeTexture();
      container.destroy({ children: true });
    },
  };
}
