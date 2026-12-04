import { parseHexColor } from '../render/shapes/utils.ts';
import { createBoxDrawTool } from './draw-factory.ts';
import type { ToolContext, ToolHandler } from './types.ts';

function resolveNoteColor(activeColor: string): string {
  return activeColor === '#2563EB' ? '#FEF3C7' : activeColor;
}

export function createNoteTool(ctx: ToolContext): ToolHandler {
  return createBoxDrawTool(ctx, {
    id: 'note',
    shapeType: 'note',
    clickThreshold: 12,
    defaultW: 200,
    defaultH: 156,
    minW: 120,
    minH: 96,
    drawPreview: (preview, box, toolCtx) => {
      if (box.w <= 8 && box.h <= 8) return;
      const color = parseHexColor(resolveNoteColor(toolCtx.getActiveColor()), 0xfef3c7);
      preview
        .roundRect(box.x, box.y, Math.max(80, box.w), Math.max(60, box.h), 8)
        .fill({ color, alpha: 0.6 })
        .stroke({ color: 0x171717, width: 1, alpha: 0.25 });
    },
    buildCreateInput: (box, toolCtx) => ({
      type: 'note',
      ...box,
      color: resolveNoteColor(toolCtx.getActiveColor()),
      text: '',
      createdBy: toolCtx.getUserName(),
    }),
    onCreated: (id, _box, toolCtx) => toolCtx.openNoteEditor(id),
  });
}
