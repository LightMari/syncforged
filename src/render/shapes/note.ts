import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { CanvasObjectSnapshot } from '../../doc/schema.ts';
import { getContrastInk, parseHexColor, type ShapeView } from './utils.ts';

const PADDING = 14;
const HEADER_HEIGHT = 10;

export function createNoteView(): ShapeView {
  const container = new Container();
  const card = new Graphics();
  const style = new TextStyle({
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '500',
    fill: 0x111318,
    wordWrap: true,
    wordWrapWidth: 160,
    breakWords: true,
  });
  const label = new Text({ text: '', style });
  label.position.set(PADDING, PADDING + 4);

  container.addChild(card);
  container.addChild(label);

  let prevW = -1;
  let prevH = -1;
  let prevColor = '';
  let prevText: string | undefined;
  let isEditing = false;

  return {
    container,
    update(snap: CanvasObjectSnapshot) {
      container.position.set(snap.x, snap.y);
      container.rotation = snap.rotation;

      const w = Math.max(40, snap.w);
      const h = Math.max(40, snap.h);

      if (w !== prevW || h !== prevH || snap.color !== prevColor) {
        prevW = w;
        prevH = h;
        prevColor = snap.color;

        const fill = parseHexColor(snap.color, 0xffd34a);
        const ink = getContrastInk(snap.color);

        card.clear();
        // Drop shadow for depth on projector
        card.roundRect(2, 5, w, h, 10).fill({ color: 0x000000, alpha: 0.34 });
        // Sticky note body
        card
          .roundRect(0, 0, w, h, 10)
          .fill({ color: fill, alpha: 1 })
          .stroke({ color: 0x000000, width: 1.5, alpha: 0.2 });
        // Subtle top strip
        card.roundRect(0, 0, w, Math.min(HEADER_HEIGHT, h), 10).fill({
          color: 0x000000,
          alpha: 0.08,
        });

        label.style.fill = ink;
        label.style.wordWrapWidth = Math.max(24, w - PADDING * 2);
      }

      const nextText = snap.text ?? '';
      if (nextText !== prevText) {
        prevText = nextText;
        label.text = nextText;
      }

      label.visible = !isEditing;
    },
    setEditing(editing: boolean) {
      isEditing = editing;
      label.visible = !editing;
    },
    destroy() {
      container.destroy({ children: true });
    },
  };
}
