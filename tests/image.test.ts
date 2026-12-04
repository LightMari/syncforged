import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createObject, duplicateObjects, getObjectSnapshot } from '../src/doc/api.ts';
import { computeDocHashFull } from '../src/doc/hash.ts';
import { doc, objects, order, readObjectSnapshot, type YObjectMap } from '../src/doc/schema.ts';
import {
  computeInitialImageSize,
  MAX_IMAGE_BYTES,
  validateImageFile,
} from '../src/ui/drop-image.ts';

describe('Photo drag-and-drop validation and Yjs image objects', () => {
  beforeEach(() => {
    doc.transact(() => {
      objects.clear();
      if (order.length > 0) {
        order.delete(0, order.length);
      }
    });
  });

  it('enforces the 10 MB maximum file size strictly', () => {
    expect(MAX_IMAGE_BYTES).toBe(10 * 1024 * 1024);

    expect(
      validateImageFile({
        name: 'exact-limit.png',
        type: 'image/png',
        size: MAX_IMAGE_BYTES,
      })
    ).toEqual({ ok: true });

    const overLimit = validateImageFile({
      name: 'too-big.jpg',
      type: 'image/jpeg',
      size: MAX_IMAGE_BYTES + 1,
    });
    expect(overLimit.ok).toBe(false);
    if (!overLimit.ok) {
      expect(overLimit.reason).toBe('too_large');
      expect(overLimit.message).toContain('10 MB limit');
    }

    const emptyFile = validateImageFile({
      name: 'empty.png',
      type: 'image/png',
      size: 0,
    });
    expect(emptyFile.ok).toBe(false);
    if (!emptyFile.ok) {
      expect(emptyFile.reason).toBe('empty');
    }
  });

  it('accepts valid image MIME/extensions and rejects non-images', () => {
    expect(validateImageFile({ name: 'photo.webp', type: '', size: 120_000 })).toEqual({
      ok: true,
    });

    const pdf = validateImageFile({
      name: 'notes.pdf',
      type: 'application/pdf',
      size: 50_000,
    });
    expect(pdf.ok).toBe(false);
    if (!pdf.ok) {
      expect(pdf.reason).toBe('unsupported');
    }
  });

  it('computes initial image dimensions within 480px max while preserving aspect ratio', () => {
    expect(computeInitialImageSize(300, 200)).toEqual({ w: 300, h: 200 });
    expect(computeInitialImageSize(2400, 1200)).toEqual({ w: 480, h: 240 });
    expect(computeInitialImageSize(1000, 2000)).toEqual({ w: 240, h: 480 });
    expect(computeInitialImageSize(10, 10)).toEqual({ w: 24, h: 24 });
    expect(computeInitialImageSize(Number.NaN, -5)).toEqual({ w: 320, h: 240 });

    const extremeOver = validateImageFile({
      name: 'huge.png',
      type: 'image/png',
      size: 125 * 1024 * 1024,
    });
    expect(extremeOver.ok).toBe(false);
    if (!extremeOver.ok) expect(extremeOver.message).toContain('125 MB');
  });

  it('keeps double imports isolated with distinct object IDs and positions', () => {
    const sampleDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    const first = createObject({
      type: 'image',
      name: 'photo.png',
      x: 50,
      y: 50,
      w: 200,
      h: 150,
      color: '#2563EB',
      src: sampleDataUrl,
    });
    const second = createObject({
      type: 'image',
      name: 'photo.png',
      x: 78,
      y: 78,
      w: 200,
      h: 150,
      color: '#2563EB',
      src: sampleDataUrl,
    });
    expect(first).not.toBe(second);
    expect(objects.size).toBe(2);
  });

  it('persists, duplicates, and syncs image objects and src across Yjs peers', () => {
    const sampleDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

    const id = createObject({
      type: 'image',
      name: 'sunset',
      x: 120,
      y: 80,
      w: 320,
      h: 240,
      color: '#2563EB',
      stroke: 'none',
      strokeWidth: 0,
      radius: 0,
      src: sampleDataUrl,
    });

    const snap = getObjectSnapshot(id);
    expect(snap).toBeDefined();
    expect(snap?.type).toBe('image');
    expect(snap?.name).toBe('sunset');
    expect(snap?.fill).toBe('none');
    expect(snap?.stroke).toBe('none');
    expect(snap?.strokeWidth).toBe(0);
    expect(snap?.src).toBe(sampleDataUrl);

    const [dupeId] = duplicateObjects([id], 24, 'tester');
    const dupeSnap = getObjectSnapshot(dupeId);
    expect(dupeSnap?.type).toBe('image');
    expect(dupeSnap?.src).toBe(sampleDataUrl);
    expect(dupeSnap?.x).toBe(144);
    expect(dupeSnap?.y).toBe(104);

    const peerDoc = new Y.Doc();
    Y.applyUpdate(peerDoc, Y.encodeStateAsUpdate(doc));
    const peerObjects = peerDoc.getMap('objects') as Y.Map<YObjectMap>;
    const peerMap = peerObjects.get(id);
    expect(peerMap).toBeDefined();
    const peerSnap = readObjectSnapshot(peerMap!);
    expect(peerSnap.type).toBe('image');
    expect(peerSnap.src).toBe(sampleDataUrl);
    expect(computeDocHashFull(doc)).toBe(computeDocHashFull(peerDoc));
  });
});
