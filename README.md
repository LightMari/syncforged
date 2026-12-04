# SyncForge

*One shared canvas. Keep collaborating even when the network disappears.*

SyncForge is an offline-first, multiplayer visual workspace built for **Team VoidEx** (VIT Hackathon, PS-WEB-03). It combines **PixiJS v8** WebGL/Canvas rendering with **Yjs** CRDT state so teams can sketch, drop sticky notes, connect shapes, work completely offline, and automatically merge concurrent edits—with true per-user undo.

---

## How It Works (Architecture & CRDT Model)

```
User Input ─▶ Tools (src/tools/*) ─▶ Y.Doc API (src/doc/api.ts, localOrigin)
                                         │                      │
                                         ▼                      ▼
                              y-indexeddb (local)     y-websocket ⇄ server/index.ts
                                         │
                                         ▼
                      observeDeep ─▶ Scene Reconciler (src/render/scene.ts) ─▶ PixiJS v8
```

### Why CRDTs (Yjs) Instead of Last-Write-Wins Server State
1. **Single source of truth (`src/doc/schema.ts`)**: Canvas objects live in `doc.getMap('objects')` where each object is its own `Y.Map` updated **per-field** (`x`, `y`, `w`, `h`, `color`, etc.). Moving a box (`x`) offline while a teammate resizes it (`w`) offline merges cleanly with zero overwrite.
2. **Character-wise sticky notes (`Y.Text`)**: Note text is stored as a `Y.Text` and edited via prefix/suffix diffing (`applyNoteTextDiff`), so concurrent edits to the same sticky note while offline both survive on reconnect.
3. **Offline-first persistence (`src/sync/provider.ts`)**: `IndexeddbPersistence` hydrates the board immediately on startup—even when the WebSocket server is unreachable. `WebsocketProvider` syncs diffs automatically once back online.
4. **Per-user undo (`src/doc/undo.ts`)**: Every local mutation runs inside `doc.transact(fn, localOrigin)`. `Y.UndoManager` tracks **only** `[localOrigin]`, so `Ctrl/Cmd+Z` reverts only your own changes (even after an offline/reconnect cycle) without touching teammates' work.
5. **Verifiable convergence (`src/doc/hash.ts` + Proof panel)**: A deterministic 64-bit FNV-1a hash over canonicalized `objects` JSON is shown in the top bar and Proof panel so any two clients can visually confirm identical converged state.
6. **Rendering performance (`src/render/scene.ts`, `src/render/culling.ts`)**: `observeDeep` marks only dirty IDs for ticker reconciliation, drags are throttled (~32 ms), freehand pen strokes commit once on `pointerup`, and viewport culling skips off-screen objects.

---

## Quick Start

### Prerequisites
- Node.js `>= 20` (tested on `v22.22.2`)

### Install & Run
```bash
npm install
npm run dev:all
```
This starts:
- WebSocket sync server on `ws://localhost:1234` (`npm run server`)
- Vite client on `http://localhost:5173` (`npm run dev`)

Open two browser windows at **`http://localhost:5173/?room=demo`** (change `?room=...` for separate rooms).

### Optional Server Persistence
Persist room snapshots to disk across server restarts:
```bash
YPERSISTENCE=./.yjs-data npm run server
```

### Other Commands
- `npm test` — Run headless Vitest CRDT convergence, offline merge, per-user undo, and 1,000-object scale tests ([tests/sync.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/sync.test.ts))
- `npm run build` — Strict TypeScript check (`tsc`) + production Vite bundle

---

## Controls & Shortcuts
- **Tools**: `V` Select/Move/Resize · `N` Sticky Note · `R` Rectangle · `O` Ellipse · `A` Arrow/Connector · `P` Pen · `X` Delete
- **Pan**: `Space + Drag` or `Middle Mouse Drag`
- **Zoom**: `Mouse Wheel` (zooms toward cursor)
- **Edit Note**: `Double-click` any sticky note (`Esc` or `Ctrl/Cmd+Enter` to finish)
- **Undo / Redo**: `Ctrl/Cmd+Z` and `Ctrl/Cmd+Shift+Z` (or toolbar buttons)
- **Demo Offline Toggle**: Click **Go offline / Go online** in the top-right bar to disconnect only the WebSocket provider (`disableBc: true` keeps tabs isolated even in the same browser)

---

## Measured Results & Honest Limitations
- **Vitest CRDT suite (`npm test`)**: 6/6 tests passing (`tests/sync.test.ts`), including 5 peers × 200 objects (1,000 total objects) with concurrent offline edits converging in **139.42 ms**.
- **Headless browser culling benchmark**: `10.7 / 10.9 / 11.2` avg FPS at `100 / 500 / 1000` objects (`48/100`, `42/500`, `48/1000` visible after viewport culling) vs `11.1` FPS on an empty 0-object canvas under headless Chrome software WebGL (zero degradation from 0 to 1,000 objects; headed GPU FPS should be measured on the demo laptop).
- **Current scope / known limitations**:
  - Single-selection move/resize (multi-select lasso/group drag is not implemented yet).
  - Moving an arrow directly detaches its `fromId`/`toId` snap links; moving a connected shape keeps attached arrows synced automatically.
  - No authentication or server-side access control (single-room-per-URL hackathon demo).
