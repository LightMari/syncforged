import { BitmapText, Container, Graphics, TextStyle } from 'pixi.js';
import type { CanvasObjectSnapshot } from '../../doc/schema.ts';
import { parseHexColor, type ShapeView } from './utils.ts';

export function createTextView(): ShapeView {
  const container = new Container();
  const bg = new Graphics();
  const style = new TextStyle({
    fontFamily: 'SyncForgeUI',
    fontSize: 20,
    lineHeight: 28,
    fill: 0xffffff,
    wordWrap: true,
    wordWrapWidth: 220,
    breakWords: true,
    align: 'left',
  });
  const label = new BitmapText({ text: '', style });
  label.position.set(4, 4);

  container.addChild(bg, label);

  let prevKey = '';
  let prevText: string | undefined;
  let isEditing = false;
  let detailVisible = true;
  const syncLabelVis = (): void => {
    label.visible = !isEditing && detailVisible;
  };

  return {
    container,
    update(snap: CanvasObjectSnapshot) {
      const w = Math.max(24, snap.w);
      const h = Math.max(24, snap.h);

      container.pivot.set(w / 2, h / 2);
      container.position.set(snap.x + w / 2, snap.y + h / 2);
      container.rotation = (snap.rotation * Math.PI) / 180;
      container.alpha = snap.opacity;

      const fillHex = snap.hasExplicitFill ? snap.fill : snap.color;
      const key = `${w}|${h}|${fillHex}|${snap.fontSize}|${snap.textAlign}`;
      if (key !== prevKey) {
        prevKey = key;
        label.tint = fillHex === 'none' ? 0x171717 : parseHexColor(fillHex, 0x171717);
        label.style.fontSize = snap.fontSize;
        label.style.lineHeight = Math.round(snap.fontSize * 1.35);
        label.style.align = snap.textAlign;
        label.style.wordWrapWidth = Math.max(20, w - 8);

        bg.clear();
        bg.rect(0, 0, w, h).fill({ color: 0x000000, alpha: 0.001 });
      }

      const nextText = snap.text ?? '';
      if (nextText !== prevText) {
        prevText = nextText;
        label.text = nextText;
      }
      syncLabelVis();
    },
    setEditing: (editing: boolean) => ((isEditing = editing), syncLabelVis()),
    setDetailVisible: (vis: boolean) => ((detailVisible = vis), syncLabelVis()),
    destroy: () => container.destroy({ children: true }),
  };
}
