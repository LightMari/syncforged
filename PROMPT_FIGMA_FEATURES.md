# Prompt — add Figma-style functionality (paste into Antigravity, or opencode if tokens ran out)

---

Now add **Figma-style editing features** to SyncForge. Read `FIGMA_FEATURES.md` (the spec), `STATUS.md` (RESUME POINT first), `HANDOFF.md`, `AGENTS.md`, `ARCHITECTURE.md`, `TASKS.md`.

Before starting: check `STATUS.md`. The judged core (sync, offline merge, per-user undo, hash proof) must not be broken. If any of those is still not working, tell me, finish them first (use `TASKS.md` priorities), then come back to this. If they work, proceed.

Plan, then build in this order, one feature at a time, committing after each:
1. **Schema additions** in `schema.ts` + `api.ts` helpers (fill, stroke, strokeWidth, radius, opacity, rotation, name, locked, visible, parentId, text styles; new types frame/text/group/line). Update `ARCHITECTURE.md`. Make sure old boards without the new fields still render (defaults).
2. **Selection upgrade:** multi-select, marquee, 8 resize handles, rotation handle, keyboard nudge.
3. **Properties panel** (right) with per-field writes.
4. **Layers panel** (left): tree, select, rename, lock, hide, drag-reorder; keyed diff updates.
5. **Frames** + parent/child movement, **Text tool**, **Group/Ungroup**.
6. **Keyboard shortcuts** exactly as listed in the spec; duplicate, copy/paste, z-order commands.
7. **Snapping guides**, then remote users' selection outlines via awareness.
8. P1 extras in the spec order (align/distribute, rulers/grid, export PNG, zoom controls, palette) as time allows.

Rules: Yjs stays the single source of truth; per-field writes inside `doc.transact(fn, localOrigin)` so undo stays per-user; selection/camera never go into Yjs; panels must update incrementally; the app must stay smooth at 500 objects (measure with the Spawn button and record real FPS in `STATUS.md`). Style: clean Figma-like UI (neutral panels, 8px spacing, clear icons), readable on a projector.

After each feature: verify in two browser windows (including an offline same-object edit of different properties), commit as `F<n>: <summary>`, and rewrite the RESUME POINT in `STATUS.md` (my tokens may run out and another agent will continue from it). Tick the acceptance checklist in `FIGMA_FEATURES.md` only for things you actually verified. Start with step 1.
