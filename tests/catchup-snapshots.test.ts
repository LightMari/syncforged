import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { createCatchupLifecycle } from '../src/sync/catchup-lifecycle.ts';
import {
  clearCatchupBaseline,
  deserializeSnapshot,
  loadCatchupBaseline,
  saveCatchupBaseline,
  serializeSnapshot,
  takeBoardSnapshot,
} from '../src/sync/catchup-snapshots.ts';
import { type YObjectMap } from '../src/doc/schema.ts';

function addNote(doc: Y.Doc, id: string, text: string, x: number, y: number): void {
  const objects = doc.getMap('objects') as Y.Map<YObjectMap>;
  const order = doc.getArray<string>('order');
  doc.transact(() => {
    const map = new Y.Map<unknown>();
    map.set('id', id);
    map.set('type', 'note');
    map.set('name', 'Release Note');
    map.set('x', x);
    map.set('y', y);
    map.set('w', 180);
    map.set('h', 120);
    const yText = new Y.Text();
    yText.insert(0, text);
    map.set('text', yText);
    objects.set(id, map);
    order.push([id]);
  });
}

describe('Catch-up snapshots and lifecycle', () => {
  it('captures compact signatures and roundtrips snapshot serialization', () => {
    const doc = new Y.Doc();
    addNote(doc, 'n1', 'Hello team', 40, 80);
    const snap = takeBoardSnapshot(doc);
    expect(snap.size).toBe(1);
    const sig = snap.get('n1');
    expect(sig?.type).toBe('note');
    expect(sig?.label).toBe('Release Note');
    expect(sig?.text).toBe('Hello team');
    expect(sig?.z).toBe(0);

    const restored = deserializeSnapshot(serializeSnapshot(snap));
    expect(restored.get('n1')).toEqual(sig);
  });

  it('captures baseline, preMerge before remote transaction, and merged on sync', async () => {
    const doc = new Y.Doc();
    addNote(doc, 'n1', 'Start', 0, 0);

    const lifecycle = createCatchupLifecycle('room-a', doc);
    await lifecycle.initFromIdb();
    lifecycle.captureBaselineIfNeeded();
    expect(lifecycle.hasActiveBaseline()).toBe(true);

    // Local offline edit on doc
    doc.transact(() => {
      const m = (doc.getMap('objects') as Y.Map<YObjectMap>).get('n1');
      m?.set('x', 150);
    });

    lifecycle.capturePreMerge();
    const remoteOrigin = { remote: true };
    doc.transact(() => {
      lifecycle.lockPreMergeOnRemoteTx();
      addNote(doc, 'n2', 'Remote note', 300, 100);
    }, remoteOrigin);

    const emitted: Array<{ preSize: number; mergedSize: number }> = [];
    const unsub = lifecycle.onCatchupReady((c) => {
      emitted.push({ preSize: c.preMerge.size, mergedSize: c.merged.size });
    });
    const cycle = await lifecycle.completeSyncedMerge();
    unsub();

    expect(cycle).not.toBeNull();
    expect(cycle?.baseline.get('n1')?.x).toBe(0);
    expect(cycle?.preMerge.get('n1')?.x).toBe(150);
    expect(cycle?.preMerge.size).toBe(1);
    expect(cycle?.merged.size).toBe(2);
    expect(emitted).toEqual([{ preSize: 1, mergedSize: 2 }]);
    expect(lifecycle.hasActiveBaseline()).toBe(false);

    if (cycle) {
      await saveCatchupBaseline('room-a', cycle.baseline, 123);
    }
    expect(await loadCatchupBaseline('room-a')).toBeNull();
    await clearCatchupBaseline('room-a');
    lifecycle.clearPending();
  });
});
