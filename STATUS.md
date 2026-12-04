# STATUS (agents update this after every task)

## RESUME POINT
- **Last finished task:** F5 — Added Group/Ungroup UI actions (`src/ui/properties-panel.ts`), verified Frame parent/child adoption & movement, Text tool editing, and Group/Ungroup sync across two Chrome windows.
- **Task in progress:** F6 — Figma keyboard shortcuts (`Ctrl/Cmd+D` duplicate, `Ctrl/Cmd+C/V` copy/paste across clipboard & in-memory, `Ctrl/Cmd+A` select all, `Ctrl/Cmd+]/[`, `Ctrl/Cmd+Shift+]/[`, `Ctrl/Cmd+G`, `Ctrl/Cmd+Shift+G`, `Shift+1` zoom to fit, `Shift+0` zoom 100%, `+/-` zoom, `Ctrl/Cmd+'` grid toggle).
- **Files touched in Figma features:** `src/doc/schema.ts`, `src/doc/api.ts`, `ARCHITECTURE.md`, `src/render/scene.ts`, `src/render/shapes/*`, `src/tools/*`, `src/ui/toolbar.ts`, `src/ui/palette.ts`, `src/ui/text-editor.ts`, `src/ui/properties-panel.ts`, `src/ui/layers-panel.ts`, `src/style.css`, `src/main.ts`, `STATUS.md`.
- **Known bugs:** None observed.
- **Next 3 tasks:** F6 (Figma shortcuts + duplicate + copy/paste + z-order), F7 (Snapping guides & remote selection outlines), F8 (P1 extras + 500-obj benchmark + checklist).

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
