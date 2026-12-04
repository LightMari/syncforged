/**
 * Shared box-shape and connector drawing tool factories.
 */
import { Graphics } from 'pixi.js';
import { createObject } from '../doc/api.ts';
import type { ShapeType } from '../doc/schema.ts';
import { parseHexColor } from '../render/shapes/utils.ts';
import type { ToolContext, ToolHandler, ToolId } from './types.ts';

export interface BoxToolSpec {
  id: ToolId;
  shapeType: ShapeType;
  cursor?: string;
  clickThreshold: number;
  defaultW: number;
  defaultH: number;
  minW: number;
  minH: number;
  clickOffsetOrigin?: (worldX: number, worldY: number) => { x: number; y: number };
  drawPreview: (
    preview: Graphics,
    box: { x: number; y: number; w: number; h: number },
    ctx: ToolContext
  ) => void;
  buildCreateInput: (
    box: { x: number; y: number; w: number; h: number },
    ctx: ToolContext
  ) => Parameters<typeof createObject>[0];
  onCreated?: (
    id: string,
    box: { x: number; y: number; w: number; h: number },
    ctx: ToolContext
  ) => void;
}

/** Creates a drag-to-draw or click-to-place rectangular/ellipse tool handler. */
export function createBoxDrawTool(ctx: ToolContext, spec: BoxToolSpec): ToolHandler {
  const preview = new Graphics();
  ctx.canvasApp.previewLayer.addChild(preview);
  let drawing = false;
  let startX = 0;
  let startY = 0;

  return {
    id: spec.id,
    cursor: spec.cursor ?? 'crosshair',
    onDeactivate: () => {
      drawing = false;
      preview.clear();
    },
    onPointerDown: (_e, wx, wy) => {
      drawing = true;
      startX = wx;
      startY = wy;
      preview.clear();
    },
    onPointerMove: (_e, wx, wy) => {
      if (!drawing) return;
      const box = {
        x: Math.min(startX, wx),
        y: Math.min(startY, wy),
        w: Math.abs(wx - startX),
        h: Math.abs(wy - startY),
      };
      preview.clear();
      spec.drawPreview(preview, box, ctx);
    },
    onPointerUp: (_e, wx, wy) => {
      if (!drawing) return;
      drawing = false;
      preview.clear();
      const dx = Math.abs(wx - startX);
      const dy = Math.abs(wy - startY);
      const isClick = dx < spec.clickThreshold && dy < spec.clickThreshold;
      const clickPos = spec.clickOffsetOrigin?.(wx, wy) ?? {
        x: wx - spec.defaultW / 2,
        y: wy - spec.defaultH / 2,
      };
      const box = {
        x: isClick ? clickPos.x : Math.min(startX, wx),
        y: isClick ? clickPos.y : Math.min(startY, wy),
        w: isClick ? spec.defaultW : Math.max(spec.minW, dx),
        h: isClick ? spec.defaultH : Math.max(spec.minH, dy),
      };
      const id = createObject(spec.buildCreateInput(box, ctx));
      ctx.scene.syncNow();
      ctx.setSelectedIds([id]);
      ctx.setActiveTool('select');
      spec.onCreated?.(id, box, ctx);
    },
  };
}

export interface ConnectorToolSpec {
  id: 'arrow' | 'line';
  defaultLength: number;
  withArrowHead: boolean;
  explicitStroke: boolean;
}

function drawConnectorPreview(
  preview: Graphics,
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  opts: { colorHex: string; withHead: boolean }
): void {
  const color = parseHexColor(opts.colorHex, 0x171717);
  preview.clear();
  preview
    .moveTo(p1.x, p1.y)
    .lineTo(p2.x, p2.y)
    .stroke({ color, width: 3, cap: 'round', alpha: opts.withHead ? 0.85 : 0.9 });
  if (!opts.withHead) return;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  if (Math.hypot(dx, dy) < 8) return;
  const angle = Math.atan2(dy, dx);
  const spread = Math.PI / 6.5;
  preview
    .poly(
      [
        p2.x,
        p2.y,
        p2.x - 14 * Math.cos(angle - spread),
        p2.y - 14 * Math.sin(angle - spread),
        p2.x - 14 * Math.cos(angle + spread),
        p2.y - 14 * Math.sin(angle + spread),
      ],
      true
    )
    .fill({ color, alpha: 0.9 });
}

function finishConnector(
  ctx: ToolContext,
  spec: ConnectorToolSpec,
  start: { x: number; y: number; fromId?: string },
  end: { wx: number; wy: number }
): void {
  const len = Math.hypot(end.wx - start.x, end.wy - start.y);
  const endX = len < 8 ? start.x + spec.defaultLength : end.wx;
  const endY = len < 8 ? start.y : end.wy;
  const toId =
    len >= 8 ? (ctx.scene.hitTestShapeForSnap(endX, endY, start.fromId) ?? undefined) : undefined;
  const color = ctx.getActiveColor();
  const id = createObject({
    type: spec.id,
    x: start.x,
    y: start.y,
    w: Math.max(12, Math.abs(endX - start.x)),
    h: Math.max(12, Math.abs(endY - start.y)),
    x2: endX,
    y2: endY,
    fromId: start.fromId,
    toId,
    color,
    stroke: spec.explicitStroke ? color : undefined,
    strokeWidth: spec.explicitStroke ? 3 : undefined,
    createdBy: ctx.getUserName(),
  });
  ctx.scene.syncNow();
  ctx.setSelectedIds([id]);
  ctx.setActiveTool('select');
}

/** Creates a drag-to-connect tool handler for arrows and lines. */
export function createConnectorDrawTool(ctx: ToolContext, spec: ConnectorToolSpec): ToolHandler {
  const preview = new Graphics();
  ctx.canvasApp.previewLayer.addChild(preview);
  const drag = { active: false, x: 0, y: 0, fromId: undefined as string | undefined };

  return {
    id: spec.id,
    cursor: 'crosshair',
    onDeactivate: () => ((drag.active = false), (drag.fromId = undefined), preview.clear()),
    onPointerDown: (_e, wx, wy) => {
      drag.active = true;
      drag.x = wx;
      drag.y = wy;
      drag.fromId = ctx.scene.hitTestShapeForSnap(wx, wy) ?? undefined;
      preview.clear();
    },
    onPointerMove: (_e, wx, wy) => {
      if (drag.active)
        drawConnectorPreview(
          preview,
          { x: drag.x, y: drag.y },
          { x: wx, y: wy },
          { colorHex: ctx.getActiveColor(), withHead: spec.withArrowHead }
        );
    },
    onPointerUp: (_e, wx, wy) => {
      if (!drag.active) return;
      drag.active = false;
      preview.clear();
      finishConnector(ctx, spec, { x: drag.x, y: drag.y, fromId: drag.fromId }, { wx, wy });
      drag.fromId = undefined;
    },
  };
}
