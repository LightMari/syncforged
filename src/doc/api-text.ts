/**
 * Prefix/suffix diffing helper for collaborative `Y.Text` updates.
 */
import { MAX_TEXT_LENGTH } from '../constants.ts';
import { doc, getNoteYText, localOrigin, objects } from './schema.ts';
import { stampLastEditedBy } from './editor-meta.ts';

function computeTextDiff(
  prevText: string,
  nextText: string
): { prefix: number; deleteLen: number; insertStr: string } | null {
  if (prevText === nextText) return null;

  let prefix = 0;
  const minLen = Math.min(prevText.length, nextText.length);
  while (prefix < minLen && prevText.charCodeAt(prefix) === nextText.charCodeAt(prefix)) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < prevText.length - prefix &&
    suffix < nextText.length - prefix &&
    prevText.charCodeAt(prevText.length - 1 - suffix) ===
      nextText.charCodeAt(nextText.length - 1 - suffix)
  ) {
    suffix++;
  }

  const deleteLen = prevText.length - prefix - suffix;
  const insertStr = nextText.slice(prefix, nextText.length - suffix);
  return deleteLen === 0 && insertStr.length === 0 ? null : { prefix, deleteLen, insertStr };
}

/** Applies a prefix/suffix diff from `nextText` against the object's `Y.Text`. */
export function applyNoteTextDiff(id: string, nextText: string): void {
  const map = objects.get(id);
  const yText = map ? getNoteYText(map) : undefined;
  if (!map || !yText) return;

  const clamped = nextText.slice(0, MAX_TEXT_LENGTH);
  const diff = computeTextDiff(yText.toString(), clamped);
  if (!diff) return;

  doc.transact(() => {
    if (diff.deleteLen > 0) yText.delete(diff.prefix, diff.deleteLen);
    if (diff.insertStr.length > 0) yText.insert(diff.prefix, diff.insertStr);
    stampLastEditedBy(map);
  }, localOrigin);
}
