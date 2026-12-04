import { Container, Graphics } from 'pixi.js';
import type { CanvasObjectSnapshot } from '../../doc/schema.ts';
import { parseHexColor, type ShapeView } from './utils.ts';

export function createRectView(): ShapeView {
  const container = new Container();
  const gfx = new Graphics();
  container.addChild(gfx);

  let prevW = -1;
  let prevH = -1;
  let prevColor = '';

  return {
    container,
    update(snap: CanvasObjectSnapshot) {
      container.position.set(snap.x, snap.y);
      container.rotation = snap.rotation;

      const w = Math.max(12, snap.w);
      const h = Math.max(12, snap.h);

      if (w !== prevW || h !== prevH || snap.color !== prevColor) {
        prevW = w;
        prevH = h;
        prevColor = snap.color;

        const color = parseHexColor(snap.color, 0x7da9ff);
        gfx.clear();
        gfx
          .roundRect(0, 0, w, h, 8)
          .fill({ color, alpha: 0.16 })
          .stroke({ color, width: 2.75, alpha: 0.96 });
      }
    },
    destroy() {
      container.destroy({ children: true });
    },
  };
}
