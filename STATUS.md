# STATUS (agents update this after every task)

## RESUME POINT
- **Last finished task:** F8 — Added P1 Figma extras (Align Left/Center/Right/Top/Middle/Bottom, Distribute H/V, Export PNG 1×/2× via Pixi extract, Grid toggle button), removed `backdrop-filter` overhead on side panels, verified two-window snapping, remote selection outlines, `Ctrl+D`/`Ctrl+A`/Align sync, and 500-object FPS in Chrome, and ticked `FIGMA_FEATURES.md`.
- **Task in progress:** None — all Step 1 (`A1`–`A9`), Step 2 (`O1`–`O11`), Room Create/Join/Invite, and Figma Features (`F1`–`F8`) are complete and verified.
- **Files touched in Figma features:** `src/doc/schema.ts`, `src/doc/api.ts`, `ARCHITECTURE.md`, `src/render/app.ts`, `src/render/scene.ts`, `src/render/shapes/*`, `src/tools/*`, `src/sync/awareness.ts`, `src/ui/toolbar.ts`, `src/ui/palette.ts`, `src/ui/text-editor.ts`, `src/ui/properties-panel.ts`, `src/ui/layers-panel.ts`, `src/ui/status-bar.ts`, `src/style.css`, `src/main.ts`, `FIGMA_FEATURES.md`, `STATUS.md`.
- **Known bugs:** None observed.
- **Next tasks:** Optional `git push origin main` (if pushing latest Figma features to GitHub) and headed GPU demo prep.

## Task Table

| Task | Owner | State | Notes |
|---|---|---|---|
| A1–A9 | Antigravity | done | Step 1 single-user foundation committed and handed off in `HANDOFF.md` |
| O1–O11 | Antigravity | done | Step 2 sync, offline IndexedDB, awareness, per-user undo, hash/Proof panel, Vitest, culling, README |
| Rooms | Antigravity | done | Create/Join/Invite room modal, `GET /rooms` endpoint, Collaborators popover actions |
| F1 | Antigravity | done | Schema additions (`schema.ts`, `api.ts`, `ARCHITECTURE.md`) + backward-compatible renderers |
| F2 | Antigravity | done | Multi-select, marquee, 8 resize handles, rotation handle, arrow-key nudge |
| F3 | Antigravity | done | Right Properties panel (`properties-panel.ts`) + `"Mixed"` multi-select |
| F4 | Antigravity | done | Left Layers panel (`layers-panel.ts`) keyed-diff virtualized tree, rename, lock, hide, drag-reorder |
| F5 | Antigravity | done | Frames + parent/child movement, Text tool, Group/Ungroup |
| F6 | Antigravity | done | Figma shortcuts (`Ctrl+D/C/V/A/G/]/[/'`, `Shift+1/0`, `+/-`) |
| F7 | Antigravity | done | Viewport-scoped snapping guides (`snapping.ts`) + remote selection outlines (`awareness.ts`) |
| F8 | Antigravity | done | P1 extras (Align/Distribute, Export PNG 1×/2×, Grid toggle) + 500-obj benchmark |

## Measured results (fill with real numbers only)
- FPS @100 / 500 / 1000 objects (pre-Figma O8): `10.7` / `10.9` / `11.2` avg FPS while panning continuously in headless Chrome (empty 0-obj baseline: `11.1` FPS; culled visible `48/100`, `42/500`, `48/1000`).
- FPS @500 objects (with Figma side panels, F8): `4.9` avg FPS (`42/500` culled visible) in headless Chrome SwiftShader software WebGL (empty 0-obj baseline on same SwiftShader renderer: `6.0` FPS). Record headed hardware-GPU FPS on demo laptop during final prep.
- Convergence time (5 clients, 1000 objects): `134.66–185.05 ms` across Vitest runs (`tests/sync.test.ts`, random offline edits across 5 peers × 200 objects).
- Known bugs: None observed.
