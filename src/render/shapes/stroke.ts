import { Container, Graphics } from 'pixi.js';
import type { CanvasObjectSnapshot } from '../../doc/schema.ts';
import { parseHexColor, type ShapeView } from './utils.ts';

function strokeExtents(pts: number[], w: number, h: number): { sx: number; sy: number } {
  let maxDx = 0;
  let maxDy = 0;
  for (let i = 0; i < pts.length; i += 2) {
    maxDx = Math.max(maxDx, pts[i] ?? 0);
    maxDy = Math.max(maxDy, pts[i + 1] ?? 0);
  }
  return { sx: maxDx > 1 ? w / maxDx : 1, sy: maxDy > 1 ? h / maxDy : 1 };
}

function drawStrokePath(opts: {
  gfx: Graphics;
  pts: number[];
  w: number;
  h: number;
  color: number;
  strokeW: number;
}): void {
  const { gfx, pts, w, h, color, strokeW } = opts;
  gfx.clear();
  if (pts.length < 2) return;

  const { sx, sy } = strokeExtents(pts, w, h);
  const p0x = (pts[0] ?? 0) * sx;
  const p0y = (pts[1] ?? 0) * sy;

  if (pts.length === 2) {
    gfx.circle(p0x, p0y, Math.max(1.5, strokeW * 0.65)).fill({ color, alpha: 1 });
    return;
  }

  gfx.moveTo(p0x, p0y);
  for (let i = 2; i < pts.length; i += 2) {
    gfx.lineTo((pts[i] ?? 0) * sx, (pts[i + 1] ?? 0) * sy);
  }
  gfx.stroke({ color, width: strokeW, cap: 'round', join: 'round', alpha: 0.96 });
}

export function createStrokeView(): ShapeView {
  const container = new Container();
  const gfx = new Graphics();
  container.addChild(gfx);
  let prevKey = '';

  return {
    container,
    update(snap: CanvasObjectSnapshot) {
      const w = Math.max(4, snap.w);
      const h = Math.max(4, snap.h);
      container.pivot.set(w / 2, h / 2);
      container.position.set(snap.x + w / 2, snap.y + h / 2);
      container.rotation = (snap.rotation * Math.PI) / 180;
      container.alpha = snap.opacity;

      const pts = snap.points ?? [];
      const strokeHex = snap.hasExplicitStroke ? snap.stroke : snap.color;
      const strokeW = Math.max(1, snap.strokeWidth || 3.5);
      const key = `${pts.length}|${w}|${h}|${strokeHex}|${strokeW}`;
      if (key === prevKey) return;
      prevKey = key;

      const color = parseHexColor(strokeHex === 'none' ? snap.color : strokeHex, 0x171717);
      drawStrokePath({ gfx, pts, w, h, color, strokeW });
    },
    destroy() {
      container.destroy({ children: true });
    },
  };
}
