import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_BOARD_OBJECTS,
  MAX_NAME_LENGTH,
  MAX_STROKE_POINTS,
  MAX_TEXT_LENGTH,
  MIN_OBJECT_SIZE,
} from '../src/constants.ts';
import {
  alignObjects,
  applyNoteTextDiff,
  bringForward,
  bringToFront,
  createObject,
  deleteObject,
  deleteObjects,
  distributeObjects,
  duplicateObjects,
  getDescendants,
  getObjectSnapshot,
  getOrderedObjectIds,
  groupObjects,
  moveObjects,
  pasteObjects,
  reorderObject,
  reparentObject,
  resizeObject,
  sendBackward,
  sendToBack,
  ungroupObject,
  updateObject,
  updateObjects,
} from '../src/doc/api.ts';
import {
  defaultLayerName,
  doc,
  localOrigin,
  objects,
  order,
  readObjectSnapshot,
  type YObjectMap,
} from '../src/doc/schema.ts';
import {
  bindUndoShortcuts,
  createBoardUndoManager,
  stopUndoCapture,
  undoController,
} from '../src/doc/undo.ts';

function resetBoard(): void {
  doc.transact(() => {
    objects.clear();
    if (order.length > 0) order.delete(0, order.length);
  });
  undoController.manager.clear();
}

describe('Board doc API, hierarchy, layout, limits, and undo', () => {
  beforeEach(() => {
    resetBoard();
  });

  it('creates, updates, batch-updates, moves, resizes, and deletes objects with descendants', () => {
    const frameId = createObject({
      type: 'frame',
      x: 0,
      y: 0,
      w: 500,
      h: 400,
      color: '#FFFFFF',
      clipContent: true,
    });
    const rectId = createObject({
      type: 'rect',
      x: 40,
      y: 50,
      w: 100,
      h: 80,
      color: '#2563EB',
      parentId: frameId,
    });
    const arrowId = createObject({
      type: 'arrow',
      x: 20,
      y: 30,
      w: 100,
      h: 40,
      x2: 120,
      y2: 70,
      color: '#111827',
      fromId: rectId,
      toId: frameId,
    });

    expect(defaultLayerName('text')).toBe('Text');
    expect(defaultLayerName('image')).toBe('Image');
    expect(getObjectSnapshot('missing-id')).toBeUndefined();
    expect(getDescendants([frameId])).toEqual([rectId]);

    updateObject('missing-id', { x: 10 });
    updateObject(rectId, {
      name: 'N'.repeat(MAX_NAME_LENGTH + 20),
      x: 50,
      y: 60,
      w: 140,
      h: 90,
      rotation: 15,
      color: '#10B981',
      fill: '#D1FAE5',
      stroke: '#047857',
      strokeWidth: -5,
      radius: -2,
      opacity: 2,
      locked: true,
      visible: false,
      fontSize: 4,
      fontWeight: '700',
      textAlign: 'center',
      clipContent: false,
      parentId: rectId, // self-cycle ignored
    });

    const updatedRect = getObjectSnapshot(rectId)!;
    expect(updatedRect.name.length).toBe(MAX_NAME_LENGTH);
    expect(updatedRect.strokeWidth).toBe(0);
    expect(updatedRect.radius).toBe(0);
    expect(updatedRect.opacity).toBe(1);
    expect(updatedRect.fontSize).toBe(8);
    expect(updatedRect.parentId).toBe(frameId);

    updateObject(arrowId, { fromId: undefined, toId: undefined, x2: 160, y2: 90 });
    expect(getObjectSnapshot(arrowId)?.fromId).toBeUndefined();
    expect(getObjectSnapshot(arrowId)?.toId).toBeUndefined();

    updateObjects([], { opacity: 0.5 });
    updateObjects([rectId, 'non-existent'], { opacity: 0.5, visible: true });
    expect(getObjectSnapshot(rectId)?.opacity).toBe(0.5);

    moveObjects([], 10, 10);
    moveObjects([frameId, arrowId], 0, 0);
    moveObjects([frameId, arrowId], 15, 25);
    expect(getObjectSnapshot(frameId)?.x).toBe(15);
    expect(getObjectSnapshot(rectId)?.x).toBe(65);
    expect(getObjectSnapshot(arrowId)?.x2).toBe(175);

    resizeObject('non-existent', { x: 0, y: 0, w: 100, h: 100 });
    resizeObject(rectId, { x: 70, y: 80, w: 2, h: 3 });
    const resized = getObjectSnapshot(rectId)!;
    expect(resized.w).toBe(MIN_OBJECT_SIZE);
    expect(resized.h).toBe(MIN_OBJECT_SIZE);

    deleteObjects([]);
    deleteObject(frameId);
    expect(getObjectSnapshot(frameId)).toBeUndefined();
    expect(getObjectSnapshot(rectId)).toBeUndefined();
    expect(objects.has(arrowId)).toBe(true);
  });

  it('handles z-order operations, grouping, ungrouping, cycles, and missing parents', () => {
    const a = createObject({ type: 'rect', x: 0, y: 0, w: 40, h: 40, color: '#2563EB' });
    const b = createObject({ type: 'rect', x: 50, y: 0, w: 40, h: 40, color: '#2563EB' });
    const c = createObject({ type: 'rect', x: 100, y: 0, w: 40, h: 40, color: '#2563EB' });

    expect(getOrderedObjectIds()).toEqual([a, b, c]);

    bringToFront(a);
    expect(getOrderedObjectIds()).toEqual([b, c, a]);
    sendToBack(a);
    expect(getOrderedObjectIds()).toEqual([a, b, c]);
    bringForward(a);
    expect(getOrderedObjectIds()).toEqual([b, a, c]);
    sendBackward(a);
    expect(getOrderedObjectIds()).toEqual([a, b, c]);
    reorderObject(c, 0);
    expect(getOrderedObjectIds()).toEqual([c, a, b]);

    // Missing IDs are safe no-ops
    bringToFront('missing');
    sendToBack('missing');
    bringForward('missing');
    sendBackward('missing');
    reorderObject('missing', 1);
    reparentObject('missing', a);
    reparentObject(a, 'missing-parent'); // missing parent ignored
    reparentObject(a, b);
    reparentObject(b, a); // cycle guard prevents b -> a -> b
    expect(getObjectSnapshot(b)?.parentId).toBeNull();
    reparentObject(a, null);

    // Group & ungroup
    expect(groupObjects([a])).toBeNull();
    const gId = groupObjects([a, b], 'Alice');
    expect(gId).toBeTruthy();
    expect(getObjectSnapshot(a)?.parentId).toBe(gId);
    expect(getObjectSnapshot(b)?.parentId).toBe(gId);

    // Non-group ungroup returns []
    expect(ungroupObject(c)).toEqual([]);
    expect(ungroupObject('missing')).toEqual([]);

    const freed = ungroupObject(gId!);
    expect(freed.sort()).toEqual([a, b].sort());
    expect(objects.has(gId!)).toBe(false);
    expect(getObjectSnapshot(a)?.parentId).toBeNull();

    // Stray object in objects map but absent from order array is still returned by getOrderedObjectIds
    doc.transact(() => {
      const stray = objects.get(a);
      if (stray) {
        const clone = stray.clone() as YObjectMap;
        clone.set('id', 'stray-obj');
        objects.set('stray-obj', clone);
      }
    });
    expect(getOrderedObjectIds()).toContain('stray-obj');
  });

  it('aligns, distributes, duplicates, pastes, and edits note diffs accurately', () => {
    const frame = createObject({ type: 'frame', x: 100, y: 100, w: 300, h: 300, color: '#FFF' });
    const child = createObject({
      type: 'rect',
      x: 110,
      y: 120,
      w: 50,
      h: 40,
      color: '#2563EB',
      parentId: frame,
    });
    const note = createObject({
      type: 'note',
      x: 20,
      y: 20,
      w: 120,
      h: 100,
      color: '#FBBF24',
      text: 'Hello World',
    });
    const third = createObject({ type: 'ellipse', x: 250, y: 60, w: 60, h: 60, color: '#EC4899' });

    alignObjects([note], 'left'); // <2 no-op
    alignObjects([frame, note, third], 'left');
    expect(getObjectSnapshot(note)?.x).toBe(20);
    expect(getObjectSnapshot(frame)?.x).toBe(20);
    expect(getObjectSnapshot(child)?.x).toBe(30); // child shifted with parent frame

    alignObjects([frame, note, third], 'center');
    alignObjects([frame, note, third], 'right');
    alignObjects([frame, note, third], 'top');
    alignObjects([frame, note, third], 'middle');
    alignObjects([frame, note, third], 'bottom');

    // Reposition neatly and test distribute along x and y
    updateObject(note, { x: 0, y: 0, w: 20, h: 20 });
    updateObject(frame, { x: 40, y: 10, w: 20, h: 20 });
    updateObject(third, { x: 100, y: 80, w: 20, h: 20 });
    distributeObjects([note, frame], 'x'); // <3 no-op
    distributeObjects([note, frame, third], 'x');
    expect(getObjectSnapshot(frame)?.x).toBe(50);

    distributeObjects([note, frame, third], 'y');
    expect(getObjectSnapshot(frame)?.y).toBe(40);

    // Note diff edge cases
    applyNoteTextDiff('missing', 'abc');
    applyNoteTextDiff(third, 'abc');
    applyNoteTextDiff(note, 'Hello World'); // identical no-op
    applyNoteTextDiff(note, 'Hello Brave World!');
    expect(getObjectSnapshot(note)?.text).toBe('Hello Brave World!');
    applyNoteTextDiff(note, 'Hi');
    expect(getObjectSnapshot(note)?.text).toBe('Hi');
    applyNoteTextDiff(note, 'Z'.repeat(MAX_TEXT_LENGTH + 50));
    expect(getObjectSnapshot(note)?.text?.length).toBe(MAX_TEXT_LENGTH);

    // Duplicate & paste
    expect(duplicateObjects([])).toEqual([]);
    const dupIds = duplicateObjects([frame, note], 16, 'Bob');
    expect(dupIds).toHaveLength(2);
    const dupFrame = getObjectSnapshot(dupIds[0]!)!;
    expect(dupFrame.name).toContain('Copy');
    expect(getDescendants([dupFrame.id])).toHaveLength(1);

    expect(pasteObjects([])).toEqual([]);
    const pasted = pasteObjects([dupFrame, readObjectSnapshot(objects.get(child)!)], 24, 'Eve');
    expect(pasted).toHaveLength(2); // child had missing mapped parent so becomes root
  });

  it('enforces MAX_STROKE_POINTS and MAX_BOARD_OBJECTS resource caps', () => {
    const hugePoints = Array.from({ length: MAX_STROKE_POINTS + 50 }, (_, i) => i);
    const strokeId = createObject({
      type: 'stroke',
      x: 0,
      y: 0,
      w: 50,
      h: 50,
      color: '#111827',
      points: hugePoints,
    });
    expect(getObjectSnapshot(strokeId)?.points?.length).toBe(MAX_STROKE_POINTS);

    const seedRect = createObject({
      type: 'rect',
      x: 0,
      y: 0,
      w: 20,
      h: 20,
      color: '#2563EB',
    });
    doc.transact(() => {
      for (let i = objects.size; i < MAX_BOARD_OBJECTS; i++) {
        const m: YObjectMap = objects.get(seedRect)!.clone() as YObjectMap;
        m.set('id', `cap-${i}`);
        objects.set(`cap-${i}`, m);
      }
    });
    expect(objects.size).toBe(MAX_BOARD_OBJECTS);
    const skipped = createObject({
      id: 'over-cap',
      type: 'rect',
      x: 0,
      y: 0,
      w: 40,
      h: 40,
      color: '#2563EB',
    });
    expect(skipped).toBe('over-cap');
    expect(objects.has('over-cap')).toBe(false);
  });

  it('supports isolated per-user undo/redo subscriptions and clean teardown', () => {
    const manager = createBoardUndoManager(objects, order, localOrigin);
    const listener = vi.fn();
    const unsub = manager.onStackChange(listener);
    expect(listener).toHaveBeenCalledTimes(1);

    expect(manager.undo()).toBe(false);
    expect(manager.redo()).toBe(false);

    const id = createObject({ type: 'rect', x: 10, y: 20, w: 80, h: 60, color: '#2563EB' });
    stopUndoCapture();
    expect(manager.canUndo()).toBe(true);
    expect(manager.undo()).toBe(true);
    expect(getObjectSnapshot(id)).toBeUndefined();
    expect(manager.canRedo()).toBe(true);
    expect(manager.redo()).toBe(true);
    expect(getObjectSnapshot(id)).toBeDefined();

    unsub();
    manager.destroy();
  });

  it('binds Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z / Y shortcuts while skipping plain inputs', () => {
    class FakeElement {
      tagName = 'DIV';
      isContentEditable = false;
      classList = { contains: () => false };
    }
    class FakeInput extends FakeElement {
      override tagName = 'INPUT';
    }
    class FakeTextArea extends FakeElement {
      override tagName = 'TEXTAREA';
    }
    const listeners: Record<string, (e: KeyboardEvent) => void> = {};
    const orig = {
      window: (globalThis as { window?: unknown }).window,
      HTMLElement: (globalThis as { HTMLElement?: unknown }).HTMLElement,
      HTMLInputElement: (globalThis as { HTMLInputElement?: unknown }).HTMLInputElement,
      HTMLTextAreaElement: (globalThis as { HTMLTextAreaElement?: unknown }).HTMLTextAreaElement,
    };
    Object.assign(globalThis, {
      window: {
        addEventListener: (_t: string, cb: (e: KeyboardEvent) => void) => (listeners.keydown = cb),
        removeEventListener: vi.fn(),
      },
      HTMLElement: FakeElement,
      HTMLInputElement: FakeInput,
      HTMLTextAreaElement: FakeTextArea,
    });

    const controller = {
      undo: vi.fn(() => true),
      redo: vi.fn(() => true),
    };
    const unbind = bindUndoShortcuts(
      controller as unknown as ReturnType<typeof createBoardUndoManager>
    );
    try {
      const noteEl = new FakeTextArea();
      noteEl.classList = { contains: (c) => c === 'sf-note-editor' };
      const plainInput = new FakeInput();
      const plainArea = new FakeTextArea();

      listeners.keydown!({ ctrlKey: false, metaKey: false, key: 'z' } as KeyboardEvent);
      listeners.keydown!({
        ctrlKey: true,
        target: plainInput,
        key: 'z',
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent);
      listeners.keydown!({
        ctrlKey: true,
        target: plainArea,
        key: 'z',
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent);
      expect(controller.undo).not.toHaveBeenCalled();

      const prevent = vi.fn();
      listeners.keydown!({
        ctrlKey: true,
        shiftKey: false,
        altKey: false,
        target: noteEl,
        key: 'z',
        preventDefault: prevent,
      } as unknown as KeyboardEvent);
      listeners.keydown!({
        metaKey: true,
        shiftKey: true,
        altKey: false,
        target: null,
        key: 'Z',
        preventDefault: prevent,
      } as unknown as KeyboardEvent);
      listeners.keydown!({
        ctrlKey: true,
        shiftKey: false,
        altKey: false,
        target: null,
        key: 'y',
        preventDefault: prevent,
      } as unknown as KeyboardEvent);
      expect(controller.undo).toHaveBeenCalledTimes(1);
      expect(controller.redo).toHaveBeenCalledTimes(2);
      expect(prevent).toHaveBeenCalledTimes(3);
    } finally {
      unbind();
      Object.assign(globalThis, orig);
    }
  });
});
