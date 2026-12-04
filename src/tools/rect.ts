import { parseHexColor } from '../render/shapes/utils.ts';
import { createBoxDrawTool } from './draw-factory.ts';
import type { ToolContext, ToolHandler } from './types.ts';

export function createRectTool(ctx: ToolContext): ToolHandler {
  return createBoxDrawTool(ctx, {
    id: 'rect',
    shapeType: 'rect',
    clickThreshold: 10,
    defaultW: 160,
    defaultH: 110,
    minW: 24,
    minH: 24,
    drawPreview: (preview, box, toolCtx) => {
      const color = parseHexColor(toolCtx.getActiveColor(), 0x2563eb);
      preview
        .roundRect(box.x, box.y, Math.max(4, box.w), Math.max(4, box.h), 8)
        .fill({ color, alpha: 0.16 })
        .stroke({ color, width: 2.5, alpha: 0.9 });
    },
    buildCreateInput: (box, toolCtx) => ({
      type: 'rect',
      ...box,
      color: toolCtx.getActiveColor(),
      createdBy: toolCtx.getUserName(),
    }),
  });
}
