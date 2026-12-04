import { parseHexColor } from '../render/shapes/utils.ts';
import { createBoxDrawTool } from './draw-factory.ts';
import type { ToolContext, ToolHandler } from './types.ts';

export function createEllipseTool(ctx: ToolContext): ToolHandler {
  return createBoxDrawTool(ctx, {
    id: 'ellipse',
    shapeType: 'ellipse',
    clickThreshold: 10,
    defaultW: 150,
    defaultH: 110,
    minW: 24,
    minH: 24,
    drawPreview: (preview, box, toolCtx) => {
      const w = Math.max(4, box.w);
      const h = Math.max(4, box.h);
      const color = parseHexColor(toolCtx.getActiveColor(), 0x2563eb);
      preview
        .ellipse(box.x + w / 2, box.y + h / 2, w / 2, h / 2)
        .fill({ color, alpha: 0.16 })
        .stroke({ color, width: 2.5, alpha: 0.9 });
    },
    buildCreateInput: (box, toolCtx) => ({
      type: 'ellipse',
      ...box,
      color: toolCtx.getActiveColor(),
      createdBy: toolCtx.getUserName(),
    }),
  });
}
