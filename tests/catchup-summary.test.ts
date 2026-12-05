import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyNoteTextDiff,
  createObject,
  getObjectSnapshot,
  moveObjects,
  setActiveEditorName,
  updateObject,
} from '../src/doc/api.ts';
import { doc, objects, order } from '../src/doc/schema.ts';
import { undoController } from '../src/doc/undo.ts';
import { diffSnapshots } from '../src/sync/catchup-diff.ts';
import { takeBoardSnapshot } from '../src/sync/catchup-snapshots.ts';
import { buildCatchupSummary, type CatchupDetailItem } from '../src/sync/catchup-summary.ts';

function resetBoard(): void {
  doc.transact(() => {
    objects.clear();
    if (order.length > 0) order.delete(0, order.length);
  });
  undoController.manager.clear();
  setActiveEditorName('');
}

describe('Catch-up sentence builder and lastEditedBy tracking', () => {
  beforeEach(() => resetBoard());

  it('writes lastEditedBy inside the same transaction without breaking per-user undo', () => {
    setActiveEditorName('Asma');
    const id = createObject({
      type: 'note',
      x: 10,
      y: 20,
      w: 180,
      h: 120,
      color: '#FEF3C7',
      text: 'Hello',
      createdBy: 'Asma',
    });
    expect(getObjectSnapshot(id)?.lastEditedBy).toBe('Asma');

    undoController.stopCapturing();
    setActiveEditorName('Riya');
    moveObjects([id], 40, 60);
    expect(getObjectSnapshot(id)?.x).toBe(50);
    expect(getObjectSnapshot(id)?.lastEditedBy).toBe('Riya');

    // Undo reverts both coordinates and lastEditedBy cleanly in one step
    expect(undoController.undo()).toBe(true);
    expect(getObjectSnapshot(id)?.x).toBe(10);
    expect(getObjectSnapshot(id)?.lastEditedBy).toBe('Asma');

    undoController.stopCapturing();
    updateObject(id, { fill: '#DBEAFE' });
    applyNoteTextDiff(id, 'Hello world');
    expect(getObjectSnapshot(id)?.lastEditedBy).toBe('Riya');
  });

  it('builds headlines, counts omitting zeros, unnamed shapes, and max 4 lines', () => {
    const empty = buildCatchupSummary(
      {
        hasAnyChange: false,
        onlyMine: false,
        mine: [],
        theirs: [],
        overlaps: [],
        changedIds: [],
        diffMs: 0,
      },
      { source: 'reconnect', offlineAt: 0, reconnectedAt: 5000 }
    );
    expect(empty).toBeNull();

    const summary = buildCatchupSummary(
      {
        hasAnyChange: true,
        onlyMine: false,
        mine: [
          {
            id: 'a',
            type: 'note',
            label: 'Login flow',
            kinds: ['edited'],
            fields: ['text'],
            editor: 'Bob',
          },
          {
            id: 'b',
            type: 'rect',
            label: 'Box 3',
            kinds: ['moved'],
            fields: ['x'],
            editor: 'Bob',
          },
          {
            id: 'c',
            type: 'note',
            label: 'Sticky Note',
            kinds: ['restyled'],
            fields: ['fill'],
            editor: 'Bob',
          },
        ],
        theirs: [
          {
            id: 'd',
            type: 'rect',
            label: 'NewBox',
            kinds: ['added'],
            fields: [],
            editor: 'Asma',
          },
          {
            id: 'a',
            type: 'note',
            label: 'Login flow',
            kinds: ['edited'],
            fields: ['text'],
            editor: 'Asma',
          },
          {
            id: 'b',
            type: 'rect',
            label: 'Box 3',
            kinds: ['moved'],
            fields: ['x'],
            editor: 'Asma',
          },
          {
            id: 'c',
            type: 'note',
            label: 'Sticky Note',
            kinds: ['moved'],
            fields: ['x'],
            editor: 'Asma',
          },
        ],
        overlaps: [
          {
            id: 'a',
            type: 'note',
            label: 'Login flow',
            kind: 'both-text',
            topic: 'text',
            wording: 'both edits kept',
            endedOnBoard: true,
          },
          {
            id: 'b',
            type: 'rect',
            label: 'Box 3',
            kind: 'same-property',
            topic: 'position',
            wording: 'merged automatically; one value kept',
            endedOnBoard: true,
          },
          {
            id: 'c',
            type: 'note',
            label: 'Sticky Note',
            kind: 'different-properties',
            topic: 'position',
            wording: 'both changes kept',
            endedOnBoard: true,
          },
        ],
        changedIds: ['d', 'a', 'b', 'c'],
        diffMs: 1.2,
      },
      {
        source: 'reconnect',
        offlineAt: 0,
        reconnectedAt: 12 * 60_000,
        localUserName: 'Bob',
      }
    );

    expect(summary).not.toBeNull();
    expect(summary?.headline).toBe('Back online. While you were away (12 min):');
    expect(summary?.lines).toHaveLength(4);
    expect(summary?.lines[0]).toBe('1 added, 1 edited, 2 moved by Asma');
    expect(summary?.lines[1]).toContain('"Login flow" text (both edits kept)');
    expect(summary?.lines[2]).toContain('"Box 3" position (merged automatically; one value kept)');
    expect(summary?.lines[3]).toBe('1 more overlap in Details');
    const detail: CatchupDetailItem | undefined = summary?.details.find((d) => d.id === 'c');
    expect(detail?.label).toBe('Sticky Note');
  });

  it('formats only-mine, under-a-minute, adhoc, and file-import templates cleanly', () => {
    setActiveEditorName('Alice');
    const rId = createObject({
      type: 'rect',
      x: 0,
      y: 0,
      w: 80,
      h: 80,
      color: '#2563EB',
    });
    const base = new Map();
    const after = takeBoardSnapshot(doc);
    const diff = diffSnapshots({
      source: 'reconnect',
      baseline: base,
      preMerge: after,
      merged: after,
      offlineAt: 1000,
      reconnectedAt: 15000,
    });
    const onlyMine = buildCatchupSummary(diff, {
      source: 'reconnect',
      offlineAt: 1000,
      reconnectedAt: 15000,
      localUserName: 'Alice',
    });
    expect(onlyMine?.headline).toBe('Your offline changes were synced');
    expect(onlyMine?.lines).toEqual(['1 added']);
    expect(onlyMine?.focusIds).toEqual([rId]);

    const imported = buildCatchupSummary(
      {
        hasAnyChange: true,
        onlyMine: false,
        mine: [],
        theirs: [
          { id: rId, type: 'rect', label: 'Rectangle', kinds: ['added'], fields: [], editor: '' },
        ],
        overlaps: [],
        changedIds: [rId],
        diffMs: 0.2,
      },
      { source: 'import', offlineAt: 1000, reconnectedAt: 1100 }
    );
    expect(imported?.headline).toBe('After importing a file:');
    expect(imported?.lines).toEqual(['1 added']);
  });
});
