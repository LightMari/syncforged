import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { diffSnapshots } from '../src/sync/catchup-diff.ts';
import {
  deserializeSnapshot,
  serializeSnapshot,
  takeBoardSnapshot,
  type CatchupCycle,
} from '../src/sync/catchup-snapshots.ts';
import type { YObjectMap } from '../src/doc/schema.ts';

function seedObject(doc: Y.Doc, id: string, fields: Record<string, unknown>, text?: string): void {
  const objects = doc.getMap('objects') as Y.Map<YObjectMap>;
  const order = doc.getArray<string>('order');
  doc.transact(() => {
    const map = new Y.Map<unknown>();
    map.set('id', id);
    map.set('type', fields.type ?? 'rect');
    map.set('name', fields.name ?? id);
    map.set('x', fields.x ?? 0);
    map.set('y', fields.y ?? 0);
    map.set('w', fields.w ?? 100);
    map.set('h', fields.h ?? 80);
    if (fields.fill !== undefined) map.set('fill', fields.fill);
    if (text !== undefined) {
      const yText = new Y.Text();
      yText.insert(0, text);
      map.set('text', yText);
    }
    objects.set(id, map);
    order.push([id]);
  });
}

function makeOfflinePeers(seedFn: (doc: Y.Doc) => void): { docA: Y.Doc; docB: Y.Doc } {
  const docA = new Y.Doc();
  docA.clientID = 10;
  seedFn(docA);
  const docB = new Y.Doc();
  docB.clientID = 20;
  Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
  return { docA, docB };
}

function mergeIntoCycle(
  doc: Y.Doc,
  baseline: ReturnType<typeof takeBoardSnapshot>,
  remote: Y.Doc
): CatchupCycle {
  const preMerge = takeBoardSnapshot(doc);
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(remote));
  return {
    source: 'reconnect',
    baseline,
    preMerge,
    merged: takeBoardSnapshot(doc),
    offlineAt: 1000,
    reconnectedAt: 12000,
  };
}

describe('Catch-up snapshot diff and overlap classification', () => {
  it('classifies distinct offline additions, text edits, moves, resizes, styles, and renames', () => {
    const { docA, docB } = makeOfflinePeers((d) => {
      seedObject(d, 'note1', { type: 'note', name: 'Agenda' }, 'Plan: ');
      seedObject(d, 'box1', { type: 'rect', name: 'Card', x: 10, y: 10, fill: '#cccccc' });
    });

    const baseA = takeBoardSnapshot(docA);
    const baseB = takeBoardSnapshot(docB);

    // Peer A moves box1
    docA.transact(() => {
      (docA.getMap('objects') as Y.Map<YObjectMap>).get('box1')?.set('x', 200);
    });
    // Peer B adds rect2, edits note1 text
    seedObject(docB, 'rect2', { type: 'rect', name: 'New Card', x: 300, y: 50 });
    docB.transact(() => {
      const t = (docB.getMap('objects') as Y.Map<YObjectMap>).get('note1')?.get('text') as Y.Text;
      t.insert(t.length, 'Q3');
    });

    const resA = diffSnapshots(mergeIntoCycle(docA, baseA, docB));
    expect(resA.hasAnyChange).toBe(true);
    expect(resA.onlyMine).toBe(false);
    expect(resA.mine.map((m) => [m.id, m.kinds])).toEqual([['box1', ['moved']]]);
    expect(resA.theirs.find((t) => t.id === 'rect2')?.kinds).toEqual(['added']);
    expect(resA.theirs.find((t) => t.id === 'note1')?.kinds).toEqual(['edited']);
    expect(resA.overlaps).toEqual([]);

    const resB = diffSnapshots(mergeIntoCycle(docB, baseB, docA));
    expect(resB.theirs.find((t) => t.id === 'box1')?.kinds).toEqual(['moved']);
  });

  it('reports "both edits kept" on concurrent Y.Text edits to the same note', () => {
    const { docA, docB } = makeOfflinePeers((d) => {
      seedObject(d, 'n1', { type: 'note', name: 'Login flow' }, 'Step 1');
    });
    const baseA = takeBoardSnapshot(docA);

    docA.transact(() => {
      const t = (docA.getMap('objects') as Y.Map<YObjectMap>).get('n1')?.get('text') as Y.Text;
      t.insert(0, 'Auth: ');
    });
    docB.transact(() => {
      const t = (docB.getMap('objects') as Y.Map<YObjectMap>).get('n1')?.get('text') as Y.Text;
      t.insert(t.length, ' + MFA');
    });

    const res = diffSnapshots(mergeIntoCycle(docA, baseA, docB));
    expect(res.overlaps).toHaveLength(1);
    expect(res.overlaps[0]?.kind).toBe('both-text');
    expect(res.overlaps[0]?.wording).toBe('both edits kept');
  });

  it('reports "one value kept" when both modify the same property (LWW non-winning side)', () => {
    const { docA, docB } = makeOfflinePeers((d) => {
      seedObject(d, 'b3', { type: 'rect', name: 'Box 3', x: 0, y: 0 });
    });
    const baseA = takeBoardSnapshot(docA);

    // Lower clientID (docA = 10) vs higher clientID (docB = 20): B's write wins Y.Map LWW
    docA.transact(() => {
      (docA.getMap('objects') as Y.Map<YObjectMap>).get('b3')?.set('x', 120);
    });
    docB.transact(() => {
      (docB.getMap('objects') as Y.Map<YObjectMap>).get('b3')?.set('x', 480);
    });

    const res = diffSnapshots(mergeIntoCycle(docA, baseA, docB));
    expect(res.overlaps).toHaveLength(1);
    expect(res.overlaps[0]?.kind).toBe('same-property');
    expect(res.overlaps[0]?.topic).toBe('position');
    expect(res.overlaps[0]?.wording).toBe('merged automatically; one value kept');
  });

  it('reports "both changes kept" when different properties on the same object are edited', () => {
    const { docA, docB } = makeOfflinePeers((d) => {
      seedObject(d, 'card', { type: 'rect', name: 'Hero', x: 10, y: 10, fill: '#aaaaaa' });
    });
    const baseA = takeBoardSnapshot(docA);

    docA.transact(() => {
      (docA.getMap('objects') as Y.Map<YObjectMap>).get('card')?.set('fill', '#2563EB');
    });
    docB.transact(() => {
      (docB.getMap('objects') as Y.Map<YObjectMap>).get('card')?.set('x', 300);
    });

    const res = diffSnapshots(mergeIntoCycle(docA, baseA, docB));
    expect(res.overlaps).toHaveLength(1);
    expect(res.overlaps[0]?.kind).toBe('different-properties');
    expect(res.overlaps[0]?.wording).toBe('both changes kept');
  });

  it('explains delete-vs-edit conflicts in both directions accurately', () => {
    const { docA, docB } = makeOfflinePeers((d) => {
      seedObject(d, 'k1', { type: 'note', name: 'Removed Note' }, 'Draft');
    });
    const baseA = takeBoardSnapshot(docA);

    // A edits locally; B deletes k1
    docA.transact(() => {
      (docA.getMap('objects') as Y.Map<YObjectMap>).get('k1')?.set('x', 90);
    });
    docB.transact(() => {
      (docB.getMap('objects') as Y.Map<YObjectMap>).delete('k1');
    });

    const resA = diffSnapshots(mergeIntoCycle(docA, baseA, docB));
    expect(resA.overlaps).toHaveLength(1);
    expect(resA.overlaps[0]?.kind).toBe('delete-vs-edit');
    expect(resA.overlaps[0]?.endedOnBoard).toBe(false);
    expect(resA.overlaps[0]?.wording).toContain('removed from board');

    // Recreated-after-delete direction using serialized snapshots
    const base2 = deserializeSnapshot(
      serializeSnapshot(
        new Map([
          [
            'r1',
            {
              id: 'r1',
              type: 'rect',
              label: 'Header',
              x: 0,
              y: 0,
              w: 100,
              h: 50,
              rotation: 0,
              fill: '#fff',
              stroke: '#000',
              radius: 0,
              opacity: 1,
              parentId: null,
              text: '',
              z: 0,
              lastEditedBy: 'Alice',
            },
          ],
        ])
      )
    );
    const pre2 = new Map(); // you deleted r1
    const merged2 = deserializeSnapshot(serializeSnapshot(base2)); // recreated by peer
    const res2 = diffSnapshots({
      source: 'reconnect',
      baseline: base2,
      preMerge: pre2,
      merged: merged2,
      offlineAt: 0,
      reconnectedAt: 5000,
    });
    expect(res2.overlaps[0]?.kind).toBe('delete-vs-edit');
    expect(res2.overlaps[0]?.endedOnBoard).toBe(true);
    expect(res2.overlaps[0]?.wording).toContain('kept on board');
  });

  it('handles empty case, only-mine case, and diffs 1000 objects well under 50 ms', () => {
    const doc = new Y.Doc();
    for (let i = 0; i < 1000; i++) {
      seedObject(doc, `o-${i}`, { type: 'rect', x: i * 10, y: i * 5 });
    }
    const base = takeBoardSnapshot(doc);

    // Empty change -> no card
    const empty = diffSnapshots({
      source: 'reconnect',
      baseline: base,
      preMerge: base,
      merged: base,
      offlineAt: 0,
      reconnectedAt: 1000,
    });
    expect(empty.hasAnyChange).toBe(false);

    // Only mine
    doc.transact(() => {
      (doc.getMap('objects') as Y.Map<YObjectMap>).get('o-0')?.set('x', 999);
    });
    const mineSnap = takeBoardSnapshot(doc);
    const onlyMine = diffSnapshots({
      source: 'reconnect',
      baseline: base,
      preMerge: mineSnap,
      merged: mineSnap,
      offlineAt: 0,
      reconnectedAt: 2000,
    });
    expect(onlyMine.hasAnyChange).toBe(true);
    expect(onlyMine.onlyMine).toBe(true);
    expect(onlyMine.diffMs).toBeLessThan(50);
  });

  it('snapshots and diffs 500 objects well under 50 ms', () => {
    const doc = new Y.Doc();
    for (let i = 0; i < 500; i++) {
      seedObject(doc, `p-${i}`, { type: 'rect', x: i * 15, y: (i % 20) * 90 });
    }
    const t0 = performance.now();
    const base = takeBoardSnapshot(doc);
    doc.transact(() => {
      for (let i = 0; i < 20; i++) {
        (doc.getMap('objects') as Y.Map<YObjectMap>).get(`p-${i}`)?.set('x', i * 30 + 5);
      }
    });
    const after = takeBoardSnapshot(doc);
    const diff = diffSnapshots({
      source: 'reconnect',
      baseline: base,
      preMerge: base,
      merged: after,
      offlineAt: 0,
      reconnectedAt: 5000,
    });
    const totalMs = Math.round((performance.now() - t0) * 100) / 100;
    console.log(
      `[catchup-perf] 500 objects snapshot+diff=${totalMs}ms (diffOnly=${diff.diffMs}ms)`
    );
    expect(diff.theirs).toHaveLength(20);
    expect(totalMs).toBeLessThan(50);
  });
});
