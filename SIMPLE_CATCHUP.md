# SIMPLE_CATCHUP — plain "While you were offline" summary (no AI)

Replaces the AI parts of `AI_CATCHUP.md`. No server endpoint, no API key, no consent dialog, works fully offline. Ignore the AI sections of that file.

## Result
After reconnecting and merging, a small card appears:

> **Back online. While you were away (12 min):**
> - 3 shapes added, 2 notes edited, 5 objects moved by teammates
> - **2 overlaps merged:** "Login flow" text (both edits kept); "Box 3" position (one position kept)
> [Show changes] [Dismiss]

## How it works (snapshot diff, no activity log)
Three compact snapshots: `Map<objectId, signature>` where the signature is a small object of the fields that matter (`type`, `label`/name, `x`, `y`, `w`, `h`, `rotation`, `fill`, `stroke`, `radius`, `opacity`, `parentId`, `text` as a string, `z` index). Never store Pixi objects.

1. **baseline** = snapshot taken when the app goes offline (or the Offline toggle is switched on).
2. **preMerge** = snapshot taken at the moment of reconnecting, **before** the first remote sync is applied (when `goOnline()` is called / status becomes `connecting`). It contains your offline edits.
3. **merged** = snapshot once the provider reports `synced`.

Then:
- `mine` = objects where `preMerge` differs from `baseline` (what you changed while offline).
- `theirs` = objects where `merged` differs from `preMerge` (what arrived from others, including merge results).
- Per object, classify each difference as: `added`, `deleted`, `moved` (x/y/parentId/z), `resized` (w/h/rotation), `edited` (text), `restyled` (fill/stroke/radius/opacity), `renamed`.
- **Overlap** = an object in both `mine` and `theirs`. For each overlap decide the wording by field:
  - text changed by both → **"both edits kept"** (text is merged character by character)
  - the same property changed by both (e.g. both moved the box, both set fill) → **"merged automatically; one value kept"** (the later write wins per property; do not claim both were kept)
  - different properties changed → **"both changes kept"**
  - you edited an object a teammate deleted (or the reverse) → state what ended up on the board
- If the user is the only one who changed things (no `theirs`), show "Your offline changes were synced" with counts.
- If nothing changed in either direction, show no card.
- Who changed it: names are optional. Simple version says "teammates". Upgrade: write `lastEditedBy` (name) per object inside the same transaction as each edit, and show "Asma moved 5 objects" using the last editor of each changed object.

## Summary sentence builder (pure function)
Input: classified changes. Output: `{ headline, lines: string[] (max 4), details: Item[] }`.
- Counts first: "3 added, 2 edited, 5 moved, 1 deleted" (omit zeros).
- Then up to 2 overlap lines with the object's name (or its type if unnamed, e.g. "a sticky note").
- Plural handling and wording are templates; no free-form text; user-supplied names are shown with `textContent` only.
- Duration from the moment you went offline ("12 min", "under a minute").
- `details` = full list of changed objects with their change kinds, shown in a collapsible "Details" section.

## UI
- Card under the top bar, appears once after reconnect, dismiss with the button or Esc; also shown after joining an ad hoc session or importing a file (label "After importing a file").
- **Show changes:** zoom/pan to fit the changed objects and pulse their outline for about 2 s; **Next / Previous** steps through them. Clicking a detail row selects that object.
- Accessible: `role="region"` with a heading, announced once with `aria-live="polite"`, fully keyboard operable, respects reduced motion, contrast OK; uses the design tokens; plain wording, no emoji.

## Performance and safety
- Snapshots are taken only at offline/reconnect moments (not per frame); a 1000-object snapshot and diff must take well under 50 ms. Run it in `requestIdleCallback` if larger. Re-run the 500-object FPS check.
- Keep snapshots in memory (and optionally IndexedDB so an offline reload still has a baseline); clear them after the card is dismissed.
- Page reload while offline: the baseline from IndexedDB lets the card still work after reconnecting.

## Tests (record real results)
- [ ] Unit: two docs, both offline, each edits different objects → correct added/edited/moved counts on each side
- [ ] Unit: both edit the SAME note text → "both edits kept"; both move the SAME box → "one value kept"; different properties of the same object → "both changes kept"
- [ ] Unit: delete-vs-edit, nothing changed (no card), only my changes, reload-while-offline using the stored baseline
- [ ] Unit: sentence builder wording, plurals, omitted zeros, max lines
- [ ] Manual: the two-window demo scenario shows the right card in both windows; Show/Next works; keyboard and screen-reader pass
- [ ] Performance: 500 objects diff time recorded; FPS unchanged
