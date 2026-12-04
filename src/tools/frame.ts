import { getOrderedObjectIds, reparentObject } from '../doc/api.ts';
import { objects, readObjectSnapshot } from '../doc/schema.ts';
import { getThemeTokens } from '../tokens.ts';
import { createBoxDrawTool } from './draw-factory.ts';
import type { ToolContext, ToolHandler } from './types.ts';

function adoptEnclosedObjects(
  frameId: string,
  box: { x: number; y: number; w: number; h: number }
): void {
  for (const objId of getOrderedObjectIds()) {
    if (objId === frameId) continue;
    const map = objects.get(objId);
    if (!map) continue;
    const snap = readObjectSnapshot(map);
    if (snap.type === 'frame' || snap.parentId) continue;
    const cx = snap.x + snap.w / 2;
    const cy = snap.y + snap.h / 2;
    if (cx >= box.x && cx <= box.x + box.w && cy >= box.y && cy <= box.y + box.h) {
      reparentObject(objId, frameId);
    }
  }
}

export function createFrameTool(ctx: ToolContext): ToolHandler {
  return createBoxDrawTool(ctx, {
    id: 'frame',
    shapeType: 'frame',
    clickThreshold: 12,
    defaultW: 420,
    defaultH: 300,
    minW: 80,
    minH: 60,
    drawPreview: (preview, box) => {
      const theme = getThemeTokens();
      preview
        .roundRect(box.x, box.y, Math.max(8, box.w), Math.max(8, box.h), 8)
        .fill({ color: theme.frameFillNum, alpha: 0.72 })
        .stroke({ color: theme.selectionNum, width: 1.5, alpha: 0.9 });
    },
    buildCreateInput: (box, toolCtx) => {
      const frameCount =
        Array.from(objects.values()).filter((m) => m.get('type') === 'frame').length + 1;
      return {
        type: 'frame',
        name: `Frame ${frameCount}`,
        ...box,
        color: '#D4D4D8',
        fill: '#FFFFFF',
        stroke: '#D4D4D8',
        strokeWidth: 1,
        radius: 8,
        clipContent: true,
        createdBy: toolCtx.getUserName(),
      };
    },
    onCreated: (id, box, toolCtx) => {
      adoptEnclosedObjects(id, box);
      toolCtx.scene.syncNow();
    },
  });
}
