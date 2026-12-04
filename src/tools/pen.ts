import { Graphics } from 'pixi.js';
import { MAX_STROKE_POINTS } from '../constants.ts';
import { createObject } from '../doc/api.ts';
import { parseHexColor } from '../render/shapes/utils.ts';
import type { ToolContext, ToolHandler } from './types.ts';

const MIN_POINT_DIST = 2.5;

function redrawStrokePreview(preview: Graphics, points: number[], colorHex: string): void {
  preview.clear();
  if (points.length < 2) return;
  const color = parseHexColor(colorHex, 0x171717);
  const x0 = points[0] ?? 0;
  const y0 = points[1] ?? 0;
  if (points.length === 2) {
    preview.circle(x0, y0, 2.25).fill({ color, alpha: 0.95 });
    return;
  }
  preview.moveTo(x0, y0);
  for (let i = 2; i < points.length; i += 2) {
    preview.lineTo(points[i] ?? x0, points[i + 1] ?? y0);
  }
  preview.stroke({ color, width: 3.5, cap: 'round', join: 'round', alpha: 0.95 });
}

function commitStrokeObject(points: number[], ctx: ToolContext): void {
  if (points.length < 2) return;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < points.length; i += 2) {
    const px = points[i] ?? 0;
    const py = points[i + 1] ?? 0;
    minX = Math.min(minX, px);
    minY = Math.min(minY, py);
    maxX = Math.max(maxX, px);
    maxY = Math.max(maxY, py);
  }
  const relPoints: number[] = [];
  for (let i = 0; i < points.length; i += 2) {
    relPoints.push(
      Math.round(((points[i] ?? minX) - minX) * 100) / 100,
      Math.round(((points[i + 1] ?? minY) - minY) * 100) / 100
    );
  }
  createObject({
    type: 'stroke',
    x: minX,
    y: minY,
    w: Math.max(4, maxX - minX),
    h: Math.max(4, maxY - minY),
    points: relPoints,
    color: ctx.getActiveColor(),
    createdBy: ctx.getUserName(),
  });
}

export function createPenTool(ctx: ToolContext): ToolHandler {
  const preview = new Graphics();
  ctx.canvasApp.previewLayer.addChild(preview);
  let drawing = false;
  let points: number[] = [];

  return {
    id: 'pen',
    cursor: 'crosshair',
    onDeactivate: () => {
      drawing = false;
      points = [];
      preview.clear();
    },
    onPointerDown: (_e, wx, wy) => {
      drawing = true;
      points = [wx, wy];
      redrawStrokePreview(preview, points, ctx.getActiveColor());
    },
    onPointerMove: (_e, wx, wy) => {
      if (!drawing || points.length >= MAX_STROKE_POINTS) return;
      const lastX = points[points.length - 2] ?? wx;
      const lastY = points[points.length - 1] ?? wy;
      if (Math.hypot(wx - lastX, wy - lastY) < MIN_POINT_DIST) return;
      points.push(wx, wy);
      redrawStrokePreview(preview, points, ctx.getActiveColor());
    },
    onPointerUp: (_e, wx, wy) => {
      if (!drawing) return;
      drawing = false;
      const lastX = points[points.length - 2] ?? wx;
      const lastY = points[points.length - 1] ?? wy;
      if (Math.hypot(wx - lastX, wy - lastY) >= 0.5) points.push(wx, wy);
      preview.clear();
      commitStrokeObject(points, ctx);
      points = [];
    },
  };
}
