/**
 * Active local editor attribution helper stamped per-field inside Yjs transactions.
 */
import { MAX_NAME_LENGTH } from '../constants.ts';
import type { YObjectMap } from './schema.ts';

let activeEditorName = '';

/** Sets the display name stamped onto `lastEditedBy` during local mutations. */
export function setActiveEditorName(name: string): void {
  activeEditorName = name.trim().slice(0, MAX_NAME_LENGTH);
}

/** Stamps `lastEditedBy` per-field inside an active transaction when a name is active. */
export function stampLastEditedBy(map: YObjectMap, explicitEditor?: string): void {
  const editor = (explicitEditor ?? activeEditorName).trim().slice(0, MAX_NAME_LENGTH);
  if (editor) map.set('lastEditedBy', editor);
}
