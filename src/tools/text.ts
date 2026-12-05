import { parseHexColor } from '../render/shapes/utils.ts';
import { createBoxDrawTool } from './draw-factory.ts';
import type { ToolContext, ToolHandler } from './types.ts';

export function createTextTool(ctx: ToolContext): ToolHandler {
  return createBoxDrawTool(ctx, {
    id: 'text',
    shapeType: 'text',
    cursor: 'text',
    clickThreshold: 12,
    defaultW: 220,
    defaultH: 56,
    minW: 80,
    minH: 36,
    clickOffsetOrigin: (wx, wy) => ({ x: wx, y: wy - 14 }),
    drawPreview: (preview, box, toolCtx) => {
      const color = parseHexColor(toolCtx.getActiveColor(), 0x171717);
      preview
        .rect(box.x, box.y, Math.max(40, box.w), Math.max(28, box.h))
        .stroke({ color, width: 1.5, alpha: 0.75 });
    },
    buildCreateInput: (box, toolCtx) => {
      const textColor = toolCtx.getActiveColor();
      return {
        type: 'text',
        ...box,
        color: textColor,
        fill: textColor,
        stroke: 'none',
        strokeWidth: 0,
        fontSize: 20,
        fontWeight: '500',
        textAlign: 'left',
        text: '',
        createdBy: toolCtx.getUserName(),
      };
    },
    onCreated: (id, _box, toolCtx) => toolCtx.openNoteEditor(id),
  });
}
