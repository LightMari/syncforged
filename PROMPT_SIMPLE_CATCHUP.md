# Prompt — simple (non-AI) catch-up summary on reconnect

Paste into Antigravity (or opencode if tokens ran out). Needs working sync, offline merge, and the provider's online/offline events. Do NOT build any AI endpoint, API key, or consent flow.

---

Add a plain "While you were offline" **Catch-up card** to SyncForge, with no AI. Read `SIMPLE_CATCHUP.md` (spec; ignore the AI parts of `AI_CATCHUP.md`), `STATUS.md` (RESUME POINT first), `AGENTS.md`, `ARCHITECTURE.md`, `DESIGN_BRIEF.md`.

Build in this order, committing each as `S<n>: <summary>`:
1. **Snapshots:** compact per-object signatures; take `baseline` when going offline, `preMerge` at reconnect before the first remote sync applies, `merged` once synced. Hook into the provider's `goOffline/goOnline` and status events. Optionally persist the baseline in IndexedDB so a reload while offline still works.
2. **Diff + classification:** pure functions that compute `mine`, `theirs`, per-object change kinds, and overlaps, with the exact wording rules (text → "both edits kept"; same property → "one value kept"; different properties → "both changes kept"; delete-vs-edit explained). Vitest tests for every case in the spec, including the empty case.
3. **Sentence builder:** pure function returning `{ headline, lines (max 4), details }` from templates only; user-supplied names via `textContent` only; optional `lastEditedBy` per-object field to name the last editor (write it in the same transaction as each edit; keep it per-field and don't touch undo behavior).
4. **Card UI:** under the top bar, appears once after reconnect (and after an ad hoc join or file import), Details section, Show changes (fit view and pulse), Next/Previous, Esc to dismiss, accessible live region, styled with the design tokens.
5. **Verify:** the two-window offline demo scenario, performance (diff time and FPS at 500 objects), keyboard pass. Record real results only in `STATUS.md`.

Rules: Yjs stays the source of truth; don't change `schema.ts` beyond the optional `lastEditedBy` field; per-user undo and the offline-merge tests must still pass; never claim "both edits kept" unless the merge really keeps both (only text and different properties); don't add dependencies. Rewrite the RESUME POINT in `STATUS.md` after each step. Start with step 1.
