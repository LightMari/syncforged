import { Graphics } from 'pixi.js';
import { createObject, getOrderedObjectIds, reparentObject } from '../doc/api.ts';
import { objects, readObjectSnapshot } from '../doc/schema.ts';
import type { ToolContext, ToolHandler } from './types.ts';

const DEFAULT_W = 420;
const DEFAULT_H = 300;

export function createFrameTool(ctx: ToolContext): ToolHandler {
  const preview = new Graphics();
  ctx.canvasApp.previewLayer.addChild(preview);

  let drawing = false;
  let startX = 0;
  let startY = 0;

  return {
    id: 'frame',
    cursor: 'crosshair',
    onDeactivate() {
      drawing = false;
      preview.clear();
    },
    onPointerDown(_e, worldX, worldY) {
      drawing = true;
      startX = worldX;
      startY = worldY;
      preview.clear();
    },
    onPointerMove(_e, worldX, worldY) {
      if (!drawing) return;
      const x = Math.min(startX, worldX);
      const y = Math.min(startY, worldY);
      const w = Math.max(8, Math.abs(worldX - startX));
      const h = Math.max(8, Math.abs(worldY - startY));
      preview.clear();
      preview
        .roundRect(x, y, w, h, 8)
        .fill({ color: 0x1a1f2b, alpha: 0.55 })
        .stroke({ color: 0x7da9ff, width: 2, alpha: 0.9 });
    },
    onPointerUp(_e, worldX, worldY) {
      if (!drawing) return;
      drawing = false;
      preview.clear();

      const dx = Math.abs(worldX - startX);
      const dy = Math.abs(worldY - startY);
      const isClick = dx < 12 && dy < 12;

      const x = isClick ? worldX - DEFAULT_W / 2 : Math.min(startX, worldX);
      const y = isClick ? worldY - DEFAULT_H / 2 : Math.min(startY, worldY);
      const w = isClick ? DEFAULT_W : Math.max(80, dx);
      const h = isClick ? DEFAULT_H : Math.max(60, dy);

      const frameCount =
        Array.from(objects.values()).filter((m) => m.get('type') === 'frame').length + 1;

      const id = createObject({
        type: 'frame',
        name: `Frame ${frameCount}`,
        x,
        y,
        w,
        h,
        color: '#4E5A75',
        fill: '#1A1F2B',
        stroke: '#4E5A75',
        strokeWidth: 1.5,
        radius: 8,
        clipContent: true,
        createdBy: ctx.getUserName(),
      });

      // Adopt any existing top-level objects whose centers sit inside the new frame
      for (const objId of getOrderedObjectIds()) {
        if (objId === id) continue;
        const map = objects.get(objId);
        if (!map) continue;
        const snap = readObjectSnapshot(map);
        if (snap.type === 'frame' || snap.parentId) continue;
        const cx = snap.x + snap.w / 2;
        const cy = snap.y + snap.h / 2;
        if (cx >= x && cx <= x + w && cy >= y && cy <= y + h) {
          reparentObject(objId, id);
        }
      }

      ctx.scene.syncNow();
      ctx.setSelectedIds([id]);
      ctx.setActiveTool('select');
    },
  };
}
