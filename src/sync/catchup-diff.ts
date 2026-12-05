/**
 * Pure snapshot diffing and overlap classification for offline catch-up summaries.
 */
import type { ShapeType } from '../doc/schema.ts';
import type { BoardSnapshot, CatchupCycle, ObjectSignature } from './catchup-snapshots.ts';

export type ChangeKind =
  'added' | 'deleted' | 'moved' | 'resized' | 'edited' | 'restyled' | 'renamed';

type DiffFieldKey =
  | 'x'
  | 'y'
  | 'parentId'
  | 'z'
  | 'w'
  | 'h'
  | 'rotation'
  | 'text'
  | 'fill'
  | 'stroke'
  | 'radius'
  | 'opacity'
  | 'label';

type OverlapKind = 'both-text' | 'same-property' | 'different-properties' | 'delete-vs-edit';

export interface ObjectDiff {
  id: string;
  type: ShapeType;
  label: string;
  kinds: ChangeKind[];
  fields: DiffFieldKey[];
  editor: string;
  boundsHint?: { x: number; y: number; w: number; h: number };
}

export interface OverlapEntry {
  id: string;
  type: ShapeType;
  label: string;
  kind: OverlapKind;
  topic: string;
  wording: string;
  endedOnBoard: boolean;
}

export interface CatchupDiffResult {
  hasAnyChange: boolean;
  onlyMine: boolean;
  mine: ObjectDiff[];
  theirs: ObjectDiff[];
  overlaps: OverlapEntry[];
  changedIds: string[];
  diffMs: number;
}

const MOVE_FIELDS = new Set<DiffFieldKey>(['x', 'y', 'parentId', 'z']);
const RESIZE_FIELDS = new Set<DiffFieldKey>(['w', 'h', 'rotation']);
const STYLE_FIELDS = new Set<DiffFieldKey>(['fill', 'stroke', 'radius', 'opacity']);

const COMPARED_FIELDS: readonly DiffFieldKey[] = [
  'x',
  'y',
  'parentId',
  'z',
  'w',
  'h',
  'rotation',
  'text',
  'fill',
  'stroke',
  'radius',
  'opacity',
  'label',
];

function classifyFieldKinds(fields: readonly DiffFieldKey[]): ChangeKind[] {
  const kinds = new Set<ChangeKind>();
  for (const f of fields) {
    if (MOVE_FIELDS.has(f)) kinds.add('moved');
    else if (RESIZE_FIELDS.has(f)) kinds.add('resized');
    else if (f === 'text') kinds.add('edited');
    else if (STYLE_FIELDS.has(f)) kinds.add('restyled');
    else if (f === 'label') kinds.add('renamed');
  }
  return Array.from(kinds);
}

function collectChangedFields(prev: ObjectSignature, next: ObjectSignature): DiffFieldKey[] {
  const changed: DiffFieldKey[] = [];
  for (const key of COMPARED_FIELDS) {
    if (prev[key] !== next[key]) changed.push(key);
  }
  return changed;
}

function buildEntryDiff(
  id: string,
  prev: ObjectSignature | undefined,
  next: ObjectSignature | undefined
): ObjectDiff | null {
  if (!prev && next) {
    return {
      id,
      type: next.type,
      label: next.label,
      kinds: ['added'],
      fields: [],
      editor: next.lastEditedBy,
      boundsHint: { x: next.x, y: next.y, w: next.w, h: next.h },
    };
  }
  if (prev && !next) {
    return {
      id,
      type: prev.type,
      label: prev.label,
      kinds: ['deleted'],
      fields: [],
      editor: prev.lastEditedBy,
      boundsHint: { x: prev.x, y: prev.y, w: prev.w, h: prev.h },
    };
  }
  if (!prev || !next) return null;
  const fields = collectChangedFields(prev, next);
  if (fields.length === 0) return null;
  return {
    id,
    type: next.type,
    label: next.label,
    kinds: classifyFieldKinds(fields),
    fields,
    editor: next.lastEditedBy,
    boundsHint: { x: next.x, y: next.y, w: next.w, h: next.h },
  };
}

/** Computes `ObjectDiff[]` between any two snapshots `from` -> `to`. */
function diffSnapshotPair(from: BoardSnapshot, to: BoardSnapshot): ObjectDiff[] {
  const seen = new Set<string>();
  const diffs: ObjectDiff[] = [];

  for (const [id, prev] of from.entries()) {
    seen.add(id);
    const diff = buildEntryDiff(id, prev, to.get(id));
    if (diff) diffs.push(diff);
  }
  for (const [id, next] of to.entries()) {
    if (seen.has(id)) continue;
    const diff = buildEntryDiff(id, undefined, next);
    if (diff) diffs.push(diff);
  }
  return diffs;
}

const FIELD_TOPICS: Partial<Record<DiffFieldKey, string>> = {
  text: 'text',
  x: 'position',
  y: 'position',
  parentId: 'position',
  z: 'position',
  w: 'size',
  h: 'size',
  rotation: 'size',
  fill: 'style',
  stroke: 'style',
  radius: 'style',
  opacity: 'style',
  label: 'name',
};

const KIND_TOPICS: Partial<Record<ChangeKind, string>> = {
  edited: 'text',
  moved: 'position',
  resized: 'size',
  restyled: 'style',
  renamed: 'name',
};

function pickTopicFromFields(fields: readonly DiffFieldKey[], fallbackKind?: ChangeKind): string {
  for (const field of fields) {
    const topic = FIELD_TOPICS[field];
    if (topic) return topic;
  }
  return (fallbackKind && KIND_TOPICS[fallbackKind]) ?? 'changes';
}

function describeDeleteOverlap(
  mine: ObjectDiff,
  theirs: ObjectDiff,
  endedOnBoard: boolean
): OverlapEntry {
  const mineDeleted = mine.kinds.includes('deleted');
  const wording = mineDeleted
    ? endedOnBoard
      ? 'you deleted it, a teammate updated it (kept on board)'
      : 'you deleted it, teammate change dropped (removed from board)'
    : 'you edited it, a teammate deleted it (removed from board)';
  return {
    id: theirs.id,
    type: theirs.type,
    label: theirs.label || mine.label,
    kind: 'delete-vs-edit',
    topic: endedOnBoard ? 'kept' : 'deleted',
    wording,
    endedOnBoard,
  };
}

function classifySingleOverlap(
  mine: ObjectDiff,
  theirs: ObjectDiff,
  endedOnBoard: boolean
): OverlapEntry {
  if (mine.kinds.includes('deleted') || theirs.kinds.includes('deleted')) {
    return describeDeleteOverlap(mine, theirs, endedOnBoard);
  }
  const theirSet = new Set(theirs.fields);
  const sharedNonText = mine.fields.filter((f) => f !== 'text' && theirSet.has(f));
  const bothText = mine.fields.includes('text') && theirSet.has('text');

  if (bothText && sharedNonText.length === 0) {
    return {
      id: theirs.id,
      type: theirs.type,
      label: theirs.label || mine.label,
      kind: 'both-text',
      topic: 'text',
      wording: 'both edits kept',
      endedOnBoard,
    };
  }
  if (sharedNonText.length > 0) {
    return {
      id: theirs.id,
      type: theirs.type,
      label: theirs.label || mine.label,
      kind: 'same-property',
      topic: pickTopicFromFields(sharedNonText),
      wording: 'merged automatically; one value kept',
      endedOnBoard,
    };
  }
  return {
    id: theirs.id,
    type: theirs.type,
    label: theirs.label || mine.label,
    kind: 'different-properties',
    topic: pickTopicFromFields(theirs.fields, theirs.kinds[0]),
    wording: 'both changes kept',
    endedOnBoard,
  };
}

function collectChangedIds(
  mine: readonly ObjectDiff[],
  theirs: readonly ObjectDiff[],
  merged: BoardSnapshot
): string[] {
  const targetIds = new Set<string>();
  const source = theirs.length > 0 ? theirs : mine;
  for (const d of source) {
    if (merged.has(d.id)) targetIds.add(d.id);
  }
  if (targetIds.size === 0) {
    for (const d of mine) if (merged.has(d.id)) targetIds.add(d.id);
  }
  return Array.from(targetIds);
}

/**
 * Classifies `mine` (`baseline` -> `preMerge`), `theirs` (`preMerge` -> `merged`),
 * and per-object merge overlaps with conservative Yjs conflict wording.
 */
export function diffSnapshots(cycle: CatchupCycle): CatchupDiffResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const mine = diffSnapshotPair(cycle.baseline, cycle.preMerge);
  const theirs = diffSnapshotPair(cycle.preMerge, cycle.merged);
  const mineById = new Map(mine.map((m) => [m.id, m]));

  const overlaps: OverlapEntry[] = [];
  for (const t of theirs) {
    const m = mineById.get(t.id);
    if (m) overlaps.push(classifySingleOverlap(m, t, cycle.merged.has(t.id)));
  }

  const hasAnyChange = mine.length > 0 || theirs.length > 0;
  const onlyMine = mine.length > 0 && theirs.length === 0;
  const changedIds = collectChangedIds(mine, theirs, cycle.merged);
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    hasAnyChange,
    onlyMine,
    mine,
    theirs,
    overlaps,
    changedIds,
    diffMs: Math.round((t1 - t0) * 100) / 100,
  };
}
