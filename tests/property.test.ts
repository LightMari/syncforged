import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { computeDocHashFull } from '../src/doc/hash.ts';
import { type YObjectMap } from '../src/doc/schema.ts';
import { createBoardUndoManager, type UndoController } from '../src/doc/undo.ts';

interface PeerNode {
  doc: Y.Doc;
  objects: Y.Map<YObjectMap>;
  order: Y.Array<string>;
  origin: { user: string };
  undo: UndoController;
  ids: string[];
}

type Op =
  | { kind: 'create'; peerIdx: number; idSeed: number; isNote: boolean; x: number; y: number }
  | { kind: 'move'; peerIdx: number; targetSeed: number; dx: number; dy: number }
  | { kind: 'text'; peerIdx: number; targetSeed: number; word: string }
  | { kind: 'delete'; peerIdx: number; targetSeed: number }
  | { kind: 'undo'; peerIdx: number }
  | { kind: 'syncPair'; aIdx: number; bIdx: number };

function makePeers(count: number): PeerNode[] {
  return Array.from({ length: count }, (_, idx) => {
    const doc = new Y.Doc();
    const objects = doc.getMap('objects') as Y.Map<YObjectMap>;
    const order = doc.getArray('order') as Y.Array<string>;
    const origin = { user: `peer-${idx}` };
    return {
      doc,
      objects,
      order,
      origin,
      undo: createBoardUndoManager(objects, order, origin),
      ids: [],
    };
  });
}

function syncTwoDocs(a: Y.Doc, b: Y.Doc): void {
  const svA = Y.encodeStateVector(a);
  const svB = Y.encodeStateVector(b);
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, svB), 'remote');
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, svA), 'remote');
}

function syncAllPeers(peers: PeerNode[]): void {
  const anchor = peers[0];
  if (!anchor) return;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < peers.length; i++) {
      syncTwoDocs(anchor.doc, peers[i]!.doc);
    }
  }
}

function applyOp(peers: PeerNode[], op: Op, stepIdx: number): void {
  if (op.kind === 'syncPair') {
    const a = peers[op.aIdx % peers.length]!;
    const b = peers[op.bIdx % peers.length]!;
    if (a !== b) syncTwoDocs(a.doc, b.doc);
    return;
  }

  const peer = peers[op.peerIdx % peers.length]!;
  if (op.kind === 'create') {
    const id = `p${op.peerIdx}-${op.idSeed}-${stepIdx}`;
    peer.doc.transact(() => {
      const m: YObjectMap = new Y.Map<unknown>();
      m.set('id', id);
      m.set('type', op.isNote ? 'note' : 'rect');
      m.set('x', op.x);
      m.set('y', op.y);
      m.set('w', 120);
      m.set('h', 90);
      m.set('rotation', 0);
      m.set('color', '#2563EB');
      m.set('createdBy', peer.origin.user);
      if (op.isNote) m.set('text', new Y.Text('seed'));
      peer.objects.set(id, m);
      peer.order.push([id]);
    }, peer.origin);
    peer.ids.push(id);
    return;
  }

  const keys = Array.from(peer.objects.keys());
  if (op.kind === 'undo') {
    peer.undo.undo();
    return;
  }

  if (keys.length === 0) return;
  const targetId = keys[op.targetSeed % keys.length]!;
  const targetMap = peer.objects.get(targetId);
  if (!targetMap) return;

  if (op.kind === 'move') {
    peer.doc.transact(() => {
      const x = Number(targetMap.get('x') ?? 0);
      const y = Number(targetMap.get('y') ?? 0);
      targetMap.set('x', x + op.dx);
      targetMap.set('y', y + op.dy);
    }, peer.origin);
  } else if (op.kind === 'text') {
    const textVal = targetMap.get('text');
    if (textVal instanceof Y.Text) {
      peer.doc.transact(() => {
        textVal.insert(textVal.length, ` ${op.word}`);
      }, peer.origin);
    }
  } else if (op.kind === 'delete') {
    peer.doc.transact(() => {
      peer.objects.delete(targetId);
    }, peer.origin);
  }
}

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    kind: fc.constant('create' as const),
    peerIdx: fc.nat(4),
    idSeed: fc.nat(999),
    isNote: fc.boolean(),
    x: fc.integer({ min: -500, max: 500 }),
    y: fc.integer({ min: -500, max: 500 }),
  }),
  fc.record({
    kind: fc.constant('move' as const),
    peerIdx: fc.nat(4),
    targetSeed: fc.nat(50),
    dx: fc.integer({ min: -40, max: 40 }),
    dy: fc.integer({ min: -40, max: 40 }),
  }),
  fc.record({
    kind: fc.constant('text' as const),
    peerIdx: fc.nat(4),
    targetSeed: fc.nat(50),
    word: fc.string({ minLength: 1, maxLength: 8 }),
  }),
  fc.record({
    kind: fc.constant('delete' as const),
    peerIdx: fc.nat(4),
    targetSeed: fc.nat(50),
  }),
  fc.record({
    kind: fc.constant('undo' as const),
    peerIdx: fc.nat(4),
  }),
  fc.record({
    kind: fc.constant('syncPair' as const),
    aIdx: fc.nat(4),
    bIdx: fc.nat(4),
  })
);

describe('CRDT property-based convergence across 3-5 peers', () => {
  it('converges to identical canonical state and doc hash after arbitrary offline edits, deletes, undos, and partial syncs', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 3, max: 5 }),
        fc.array(opArb, { minLength: 8, maxLength: 60 }),
        (peerCount, ops) => {
          const peers = makePeers(peerCount);
          try {
            ops.forEach((op, idx) => applyOp(peers, op, idx));
            syncAllPeers(peers);

            const baseHash = computeDocHashFull(peers[0]!.doc);
            const baseJson = peers[0]!.objects.toJSON();
            for (let i = 1; i < peers.length; i++) {
              expect(computeDocHashFull(peers[i]!.doc)).toBe(baseHash);
              expect(peers[i]!.objects.toJSON()).toEqual(baseJson);
            }
          } finally {
            for (const p of peers) {
              p.undo.destroy();
              p.doc.destroy();
            }
          }
        }
      ),
      { numRuns: 45 }
    );
  });
});
