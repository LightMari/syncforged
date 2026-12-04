# STATUS (agents update this after every task)

## RESUME POINT
- **Last finished task:** F6 — Wired Figma shortcuts (`Ctrl/Cmd+D` duplicate, `Ctrl/Cmd+C/V` JSON clipboard copy/paste, `Ctrl/Cmd+A` select all, `Ctrl/Cmd+]/[`, `Ctrl/Cmd+Shift+]/[`, `Ctrl/Cmd+G`, `Ctrl/Cmd+Shift+G`, `Ctrl/Cmd+'` grid toggle, `Shift+1` zoom to fit, `Shift+0` zoom 100%, `+/-` zoom) in `src/tools/manager.ts`, `src/render/app.ts`, and `src/doc/api.ts`.
- **Task in progress:** F7 — Smart snapping guides while dragging/resizing + remote users' selection outlines via awareness.
- **Files touched in Figma features:** `src/doc/schema.ts`, `src/doc/api.ts`, `ARCHITECTURE.md`, `src/render/app.ts`, `src/render/scene.ts`, `src/render/shapes/*`, `src/tools/*`, `src/ui/toolbar.ts`, `src/ui/palette.ts`, `src/ui/text-editor.ts`, `src/ui/properties-panel.ts`, `src/ui/layers-panel.ts`, `src/style.css`, `src/main.ts`, `STATUS.md`.
- **Known bugs:** None observed.
- **Next 3 tasks:** F7 (Snapping guides + remote selection outlines), F8 (P1 extras: align/distribute, export PNG, zoom controls), final two-window verification & 500-obj benchmark.

## Task Table

| Task | Owner | State | Notes |
|---|---|---|---|
| A1–A9 | Antigravity | done | Step 1 single-user foundation committed and handed off in `HANDOFF.md` |
| O1 | Antigravity | done | Confirmed build & inspected `y-websocket` / `y-protocols` |
| O2 | Antigravity | done | `server/index.ts` y-websocket sync server on `:1234` + `YPERSISTENCE` |
| O3 | Antigravity | done | `src/sync/provider.ts` IndexedDB + WebSocket + Go offline/online wired & verified in 2 browser windows |
| O4 | Antigravity | done | `src/sync/awareness.ts` + `src/ui/user-list.ts` live cursors & user list verified in 2 browser windows |
| O5 | Antigravity | done | `src/doc/undo.ts` per-user `Y.UndoManager`, shortcuts, dock buttons, verified in 2 browser windows |
| O6 | Antigravity | done | `src/ui/proof-panel.ts` Hash chip + Proof/Perf drawer + Spawn 500 objects |
| O7 | Antigravity | done | `tests/sync.test.ts` + `src/doc/hash.ts` — 6/6 Vitest tests passing |
| O8 | Antigravity | done | `src/render/culling.ts` + FPS measured @ 100/500/1000 objects |
| O9 | Antigravity | done | Two-window `VERIFICATION.md` checklist verified (including server outage + IndexedDB reload) |
| O10 | Antigravity | done | Connector attachment & per-object palette verified in browser |
| O11 | Antigravity | done | `README.md` written with architecture, CRDT explanation, run guide, and honest limitations |

## Measured results (fill with real numbers only)
- FPS @100 / 500 / 1000 objects: `10.7` / `10.9` / `11.2` avg FPS while panning continuously in headless Chrome (software WebGL; empty 0-object canvas baseline on same headless renderer is `11.1` FPS; culled visible items: `48/100`, `42/500`, `48/1000` — zero frame-rate degradation up to 1,000 objects). Record headed GPU FPS on demo laptop during final prep.
- Convergence time (5 clients, 1000 objects): `139.42 ms` (headless Yjs state-vector exchange in `tests/sync.test.ts`, random offline edits across 5 peers × 200 objects).
- Known bugs: None observed.
