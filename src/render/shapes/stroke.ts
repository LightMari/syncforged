import { Container, Graphics } from 'pixi.js';
import type { CanvasObjectSnapshot } from '../../doc/schema.ts';
import { parseHexColor, type ShapeView } from './utils.ts';

export function createStrokeView(): ShapeView {
  const container = new Container();
  const gfx = new Graphics();
  container.addChild(gfx);

  let prevPointsLen = -1;
  let prevW = -1;
  let prevH = -1;
  let prevColor = '';

  return {
    container,
    update(snap: CanvasObjectSnapshot) {
      container.position.set(snap.x, snap.y);
      container.rotation = snap.rotation;

      const pts = snap.points ?? [];
      if (
        pts.length === prevPointsLen &&
        snap.w === prevW &&
        snap.h === prevH &&
        snap.color === prevColor
      ) {
        return;
      }

      prevPointsLen = pts.length;
      prevW = snap.w;
      prevH = snap.h;
      prevColor = snap.color;

      const color = parseHexColor(snap.color, 0xffd34a);
      gfx.clear();

      if (pts.length < 2) return;

      let maxDx = 0;
      let maxDy = 0;
      for (let i = 0; i < pts.length; i += 2) {
        if (pts[i] > maxDx) maxDx = pts[i];
        if (pts[i + 1] > maxDy) maxDy = pts[i + 1];
      }

      const scaleX = maxDx > 1 ? snap.w / maxDx : 1;
      const scaleY = maxDy > 1 ? snap.h / maxDy : 1;

      if (pts.length === 2) {
        gfx.circle(pts[0] * scaleX, pts[1] * scaleY, 2.25).fill({ color, alpha: 1 });
        return;
      }

      gfx.moveTo(pts[0] * scaleX, pts[1] * scaleY);
      for (let i = 2; i < pts.length; i += 2) {
        gfx.lineTo(pts[i] * scaleX, pts[i + 1] * scaleY);
      }
      gfx.stroke({ color, width: 3.5, cap: 'round', join: 'round', alpha: 0.96 });
    },
    destroy() {
      container.destroy({ children: true });
    },
  };
}
