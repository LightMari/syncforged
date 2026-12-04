import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { CanvasObjectSnapshot } from '../../doc/schema.ts';
import { parseHexColor, type ShapeView } from './utils.ts';

export interface FrameShapeView extends ShapeView {
  childrenContainer: Container;
}

export function createFrameView(): FrameShapeView {
  const container = new Container();
  const bg = new Graphics();
  const label = new Text({
    text: 'Frame',
    style: new TextStyle({
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      fontSize: 12,
      fontWeight: '600',
      fill: 0x9aa6bf,
    }),
  });
  label.position.set(2, -20);

  const childrenContainer = new Container();
  const clipMask = new Graphics();
  container.addChild(bg);
  container.addChild(childrenContainer);
  container.addChild(clipMask);
  container.addChild(label);

  let prevKey = '';

  return {
    container,
    childrenContainer,
    update(snap: CanvasObjectSnapshot) {
      const w = Math.max(40, snap.w);
      const h = Math.max(40, snap.h);

      container.pivot.set(w / 2, h / 2);
      container.position.set(snap.x + w / 2, snap.y + h / 2);
      container.rotation = (snap.rotation * Math.PI) / 180;
      container.alpha = snap.opacity;

      const key = `${w}|${h}|${snap.name}|${snap.fill}|${snap.stroke}|${snap.strokeWidth}|${snap.radius}|${snap.clipContent}`;
      if (key === prevKey) return;
      prevKey = key;

      label.text = snap.name || 'Frame';
      const r = Math.min(snap.radius, Math.min(w, h) / 2);

      bg.clear();
      bg.roundRect(0, 0, w, h, r);
      if (snap.fill !== 'none') {
        bg.fill({ color: parseHexColor(snap.fill, 0x1a1f2b), alpha: 0.92 });
      }
      if (snap.stroke !== 'none' && snap.strokeWidth > 0) {
        bg.stroke({
          color: parseHexColor(snap.stroke, 0x4e5a75),
          width: snap.strokeWidth,
          alpha: 0.95,
        });
      }

      clipMask.clear();
      if (snap.clipContent) {
        clipMask.roundRect(0, 0, w, h, r).fill({ color: 0xffffff });
        childrenContainer.mask = clipMask;
      } else {
        childrenContainer.mask = null;
      }
    },
    destroy() {
      childrenContainer.mask = null;
      container.destroy({ children: true });
    },
  };
}
