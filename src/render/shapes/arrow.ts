import { Container, Graphics } from 'pixi.js';
import type { CanvasObjectSnapshot } from '../../doc/schema.ts';
import { parseHexColor, type Bounds, type EndpointResolver, type ShapeView } from './utils.ts';

export interface ArrowEndpoints {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function projectToBoundsEdge(
  bounds: Bounds,
  towardX: number,
  towardY: number
): { x: number; y: number } {
  const cx = bounds.x + bounds.w / 2;
  const cy = bounds.y + bounds.h / 2;
  const dx = towardX - cx;
  const dy = towardY - cy;
  if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) {
    return { x: cx, y: cy };
  }
  const halfW = Math.max(1, bounds.w / 2);
  const halfH = Math.max(1, bounds.h / 2);
  const scale = 1 / Math.max(Math.abs(dx) / halfW, Math.abs(dy) / halfH);
  return {
    x: cx + dx * scale,
    y: cy + dy * scale,
  };
}

function centerPoint(bounds: Bounds): { x: number; y: number } {
  return { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 };
}

function lookupEndpointBounds(
  id: string | undefined,
  resolver?: EndpointResolver
): Bounds | undefined {
  return id && resolver ? resolver(id) : undefined;
}

export function resolveArrowEndpoints(
  snap: CanvasObjectSnapshot,
  resolveEndpoint?: EndpointResolver
): ArrowEndpoints {
  const fromBounds = lookupEndpointBounds(snap.fromId, resolveEndpoint);
  const toBounds = lookupEndpointBounds(snap.toId, resolveEndpoint);
  const fromCenter = fromBounds ? centerPoint(fromBounds) : { x: snap.x, y: snap.y };
  const toCenter = toBounds
    ? centerPoint(toBounds)
    : { x: snap.x2 ?? snap.x + snap.w, y: snap.y2 ?? snap.y + snap.h };

  const start = fromBounds ? projectToBoundsEdge(fromBounds, toCenter.x, toCenter.y) : fromCenter;
  const end = toBounds ? projectToBoundsEdge(toBounds, fromCenter.x, fromCenter.y) : toCenter;
  return { x1: start.x, y1: start.y, x2: end.x, y2: end.y };
}

export function createArrowView(withArrowHead = true): ShapeView {
  const container = new Container();
  const gfx = new Graphics();
  container.addChild(gfx);

  let prevKey = '';

  return {
    container,
    update(snap: CanvasObjectSnapshot, resolveEndpoint?: EndpointResolver) {
      container.alpha = snap.opacity;

      const { x1, y1, x2, y2 } = resolveArrowEndpoints(snap, resolveEndpoint);
      const strokeHex = snap.hasExplicitStroke ? snap.stroke : snap.color;
      const strokeW = Math.max(1, snap.strokeWidth || 3);
      const key = `${x1}|${y1}|${x2}|${y2}|${strokeHex}|${strokeW}|${withArrowHead}`;

      if (key === prevKey) return;
      prevKey = key;

      const color = parseHexColor(strokeHex === 'none' ? snap.color : strokeHex, 0x171717);
      gfx.clear();

      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy);

      if (!withArrowHead) {
        gfx
          .moveTo(x1, y1)
          .lineTo(x2, y2)
          .stroke({ color, width: strokeW, cap: 'round', join: 'round' });
        return;
      }

      const headLen = Math.min(18, Math.max(8, len * 0.35, strokeW * 3.5));
      const angle = Math.atan2(dy, dx);
      const spread = Math.PI / 6.5;

      const lineEndX = len > headLen ? x2 - Math.cos(angle) * (headLen * 0.65) : x2;
      const lineEndY = len > headLen ? y2 - Math.sin(angle) * (headLen * 0.65) : y2;

      gfx
        .moveTo(x1, y1)
        .lineTo(lineEndX, lineEndY)
        .stroke({ color, width: strokeW, cap: 'round', join: 'round' });

      if (len >= 4) {
        const ax1 = x2 - headLen * Math.cos(angle - spread);
        const ay1 = y2 - headLen * Math.sin(angle - spread);
        const ax2 = x2 - headLen * Math.cos(angle + spread);
        const ay2 = y2 - headLen * Math.sin(angle + spread);

        gfx.poly([x2, y2, ax1, ay1, ax2, ay2], true).fill({ color, alpha: 1 });
      }
    },
    destroy() {
      container.destroy({ children: true });
    },
  };
}
