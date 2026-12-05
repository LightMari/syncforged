/**
 * Pure template-based sentence builder for plain "While you were offline" catch-up cards.
 */
import { defaultLayerName, type ShapeType } from '../doc/schema.ts';
import type { CatchupDiffResult, ChangeKind, ObjectDiff, OverlapEntry } from './catchup-diff.ts';
import type { CatchupCycle } from './catchup-snapshots.ts';

export interface CatchupDetailItem {
  id: string;
  type: ShapeType;
  label: string;
  actor: string;
  summary: string;
  endedOnBoard: boolean;
}

export interface CatchupSummary {
  headline: string;
  lines: string[];
  details: CatchupDetailItem[];
  focusIds: string[];
}

export interface SummaryBuildOptions {
  source: CatchupCycle['source'];
  offlineAt: number;
  reconnectedAt: number;
  localUserName?: string;
  customLabel?: string;
}

const COUNT_ORDER: readonly ChangeKind[] = [
  'added',
  'edited',
  'moved',
  'resized',
  'restyled',
  'renamed',
  'deleted',
];

const UNNAMED_ARTICLES: Record<ShapeType, string> = {
  note: 'a sticky note',
  rect: 'a rectangle',
  ellipse: 'an ellipse',
  arrow: 'an arrow',
  line: 'a line',
  stroke: 'a drawing',
  frame: 'a frame',
  text: 'a text box',
  group: 'a group',
  image: 'an image',
};

function formatDuration(offlineAt: number, reconnectedAt: number): string {
  const diffMs = Math.max(0, reconnectedAt - offlineAt);
  const mins = Math.round(diffMs / 60_000);
  if (mins < 1) return 'under a minute';
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem === 0 ? `${hrs} hr` : `${hrs} hr ${rem} min`;
}

function formatObjectDisplayName(type: ShapeType, label: string): string {
  const clean = label.trim();
  if (!clean || clean === defaultLayerName(type)) return UNNAMED_ARTICLES[type];
  return `"${clean}"`;
}

function formatDetailLabel(type: ShapeType, label: string): string {
  const clean = label.trim();
  return clean || defaultLayerName(type);
}

function accumulateCounts(counts: Map<ChangeKind, number>, diff: ObjectDiff): void {
  if (diff.kinds.includes('added')) {
    counts.set('added', (counts.get('added') ?? 0) + 1);
    return;
  }
  if (diff.kinds.includes('deleted')) {
    counts.set('deleted', (counts.get('deleted') ?? 0) + 1);
    return;
  }
  for (const kind of diff.kinds) counts.set(kind, (counts.get(kind) ?? 0) + 1);
}

function formatCounts(diffs: readonly ObjectDiff[]): string {
  const counts = new Map<ChangeKind, number>();
  for (const diff of diffs) accumulateCounts(counts, diff);
  const parts: string[] = [];
  for (const kind of COUNT_ORDER) {
    const n = counts.get(kind) ?? 0;
    if (n > 0) parts.push(`${n} ${kind}`);
  }
  return parts.join(', ');
}

function resolveRemoteActor(theirs: readonly ObjectDiff[], localUserName?: string): string {
  const names = new Set<string>();
  const localTrim = localUserName?.trim();
  for (const item of theirs) {
    if (item.kinds.includes('deleted')) continue;
    const ed = item.editor.trim();
    if (!ed || (localTrim && ed === localTrim)) continue;
    names.add(ed);
  }
  if (names.size === 1) {
    const [single] = names;
    if (single) return single;
  }
  return 'teammates';
}

function buildHeadline(diff: CatchupDiffResult, opts: SummaryBuildOptions): string {
  if (opts.source === 'import') return opts.customLabel?.trim() || 'After importing a file:';
  if (opts.source === 'adhoc') return opts.customLabel?.trim() || 'Joined session. Board summary:';
  if (diff.onlyMine) return 'Your offline changes were synced';
  return `Back online. While you were away (${formatDuration(opts.offlineAt, opts.reconnectedAt)}):`;
}

function formatOverlapLine(entry: OverlapEntry, index: number, total: number): string {
  const prefix = index === 0 && total > 1 ? `${total} overlaps merged: ` : 'Overlap merged: ';
  const name = formatObjectDisplayName(entry.type, entry.label);
  return `${prefix}${name} ${entry.topic} (${entry.wording})`;
}

function appendRemoteCountsLine(
  lines: string[],
  diff: CatchupDiffResult,
  opts: SummaryBuildOptions
): void {
  if (diff.theirs.length === 0) return;
  const counts = formatCounts(diff.theirs);
  if (!counts) return;
  const actor = resolveRemoteActor(diff.theirs, opts.localUserName);
  lines.push(opts.source === 'import' ? counts : `${counts} by ${actor}`);
}

function appendOverlapLines(lines: string[], overlaps: readonly OverlapEntry[]): void {
  const shown = overlaps.slice(0, 2);
  for (let i = 0; i < shown.length; i++) {
    const ov = shown[i];
    if (ov) lines.push(formatOverlapLine(ov, i, overlaps.length));
  }
  if (overlaps.length > 2) {
    const extra = overlaps.length - 2;
    lines.push(`${extra} more ${extra === 1 ? 'overlap' : 'overlaps'} in Details`);
  }
}

function buildLines(diff: CatchupDiffResult, opts: SummaryBuildOptions): string[] {
  const lines: string[] = [];
  if (diff.onlyMine) {
    const mineCounts = formatCounts(diff.mine);
    if (mineCounts) lines.push(mineCounts);
    return lines.slice(0, 4);
  }
  appendRemoteCountsLine(lines, diff, opts);
  appendOverlapLines(lines, diff.overlaps);
  if (diff.overlaps.length === 0 && diff.mine.length > 0 && opts.source === 'reconnect') {
    const myCounts = formatCounts(diff.mine);
    if (myCounts) lines.push(`Your offline edits: ${myCounts}`);
  }
  return lines.slice(0, 4);
}

function resolveDetailActor(item: ObjectDiff, localTrim?: string): string {
  if (item.kinds.includes('deleted')) return 'teammates';
  if (item.editor && (!localTrim || item.editor !== localTrim)) return item.editor;
  return 'teammates';
}

function buildDetails(diff: CatchupDiffResult, localUserName?: string): CatchupDetailItem[] {
  const details: CatchupDetailItem[] = [];
  const seenIds = new Set<string>();
  const localTrim = localUserName?.trim();

  for (const ov of diff.overlaps) {
    seenIds.add(ov.id);
    details.push({
      id: ov.id,
      type: ov.type,
      label: formatDetailLabel(ov.type, ov.label),
      actor: 'merged',
      summary: `${ov.topic} — ${ov.wording}`,
      endedOnBoard: ov.endedOnBoard,
    });
  }
  for (const item of diff.theirs) {
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    details.push({
      id: item.id,
      type: item.type,
      label: formatDetailLabel(item.type, item.label),
      actor: resolveDetailActor(item, localTrim),
      summary: item.kinds.join(', '),
      endedOnBoard: !item.kinds.includes('deleted'),
    });
  }
  for (const item of diff.mine) {
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    details.push({
      id: item.id,
      type: item.type,
      label: formatDetailLabel(item.type, item.label),
      actor: 'you',
      summary: item.kinds.join(', '),
      endedOnBoard: !item.kinds.includes('deleted'),
    });
  }
  return details;
}

/** Builds a bounded, plain-text catch-up summary from snapshot diffs, or `null` if unchanged. */
export function buildCatchupSummary(
  diff: CatchupDiffResult,
  opts: SummaryBuildOptions
): CatchupSummary | null {
  if (!diff.hasAnyChange) return null;
  return {
    headline: buildHeadline(diff, opts),
    lines: buildLines(diff, opts),
    details: buildDetails(diff, opts.localUserName),
    focusIds: diff.changedIds,
  };
}
