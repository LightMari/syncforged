# SyncForge

[![CI](https://github.com/LightMari/syncforged/actions/workflows/ci.yml/badge.svg)](https://github.com/LightMari/syncforged/actions/workflows/ci.yml)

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

## Problem Statement -> Feature -> Test Mapping

| Problem Statement Requirement (PS-WEB-03) | Implementation (`src/`, `server/`) | Automated Verification |
|---|---|---|
| Collaborative whiteboard/sticky notes | `Y.Map` shapes (`note`, `rect`, `ellipse`, `arrow`, `line`, `text`, `frame`, `group`, `stroke`, `image`) + `PixiJS v8` canvas (`src/doc/*`, `src/render/*`, `src/tools/*`) | [tests/sync.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/sync.test.ts), [tests/doc-api.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/doc-api.test.ts), [tests/image.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/image.test.ts) |
| Offline editing + automatic merge | Local `y-indexeddb` hydration before WS connect + Yjs CRDT (`Y.Text` prefix/suffix diffing, per-field `Y.Map`) (`src/sync/provider.ts`, `src/doc/api.ts`) | [tests/sync.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/sync.test.ts), [tests/property.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/property.test.ts), [e2e/scenario.spec.ts](file:///home/maries/Development/vit-hackthon/syncforge/e2e/scenario.spec.ts) |
| Concurrent edit resolution + proof | Deterministic FNV-1a board hash (`src/doc/hash.ts`) + Proof Panel (`src/ui/proof-panel.ts`) + same-note/same-box CRDT convergence | [tests/sync.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/sync.test.ts), [tests/property.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/property.test.ts), [e2e/scenario.spec.ts](file:///home/maries/Development/vit-hackthon/syncforge/e2e/scenario.spec.ts) |
| Per-user undo after reconnect | `doc.transact(..., localOrigin)` tracked exclusively by `Y.UndoManager` (`src/doc/undo.ts`) | [tests/sync.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/sync.test.ts), [tests/doc-api.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/doc-api.test.ts), [e2e/scenario.spec.ts](file:///home/maries/Development/vit-hackthon/syncforge/e2e/scenario.spec.ts) |
| Ad Hoc / zero-internet sync | `BroadcastChannel` tabs, LAN Host WS + QR (`npm run host`, `server/host.ts`), WebRTC `DataChannel` (`iceServers: []`) (`src/sync/adhocProvider.ts`) | [tests/adhoc.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/adhoc.test.ts), [tests/ws-relay.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/ws-relay.test.ts) |
| Multi-user rooms, a11y & security | Empty local default + `?room=` URL rooms, WCAG AA landmarks/focus-traps, CSP & WS origin/rate/payload limits (`src/ui/*`, `server/ws-security.ts`, `vercel.json`) | [tests/room.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/room.test.ts), [tests/ws-relay.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/ws-relay.test.ts), [e2e/axe.spec.ts](file:///home/maries/Development/vit-hackthon/syncforge/e2e/axe.spec.ts) |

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
- `npm test` — Run headless Vitest CRDT, property, relay-security, image, math & room suites (`8` files, `38` tests)
- `npm run test:coverage` — Run Vitest with V8 coverage thresholds (`90%` statements/functions/lines, `85%` branches over headless core & server relay/security modules)
- `npm run test:e2e` — Run Playwright headless Chromium suites ([e2e/scenario.spec.ts](file:///home/maries/Development/vit-hackthon/syncforge/e2e/scenario.spec.ts) & [e2e/axe.spec.ts](file:///home/maries/Development/vit-hackthon/syncforge/e2e/axe.spec.ts))
- `npm run verify` — Run full gate (`lint`, `typecheck`, `test:coverage`, `build`, `audit`, `test:e2e`)
- `npm run start` — Start only the production Node `y-websocket` server on `PORT` (default `1234`)
- `npm run host` — Build bundle and launch PSP-style Ad Hoc LAN Host server on port `4173` (serves static app + WebSocket sync + `/api/info` QR discovery)
- `npm run build` — Strict TypeScript check (`tsc`) + production Vite bundle
- `npm run preview` — Serve the production `dist/` bundle locally on port `4173`

## Deploy
SyncForge deploys cleanly as two parts (**Vercel/Netlify/Cloudflare Pages** for the Vite client + **Render/Railway/Fly.io** for the always-on Node WebSocket server):
- Set `VITE_WS_URL=wss://<your-sync-server>` before building the client (see [.env.example](file:///home/maries/Development/vit-hackthon/syncforge/.env.example)).
- Start the sync server with `npm run start` (`PORT` defaults to `1234`, binds `0.0.0.0`, exposes `GET /health` -> `ok`).
- Full step-by-step Render + Vercel instructions and smoke checklist live in [DEPLOY.md](file:///home/maries/Development/vit-hackthon/syncforge/DEPLOY.md).

### PSP-Style Ad Hoc Mode (No Cloud Required)
Click **Ad Hoc** in the top status bar to collaborate offline without reaching the cloud server:
1. **Mode A — Same-Device Tabs (`BroadcastChannel`)**: Sync across tabs in the same browser with zero servers or Wi-Fi.
2. **Mode B — Local Host (`npm run host`)**: One laptop builds and serves SyncForge over HTTP + WebSocket on LAN port `4173`, showing a scannable QR code and LAN URL (`http://<LAN-IP>:4173/?room=...`). Pages loaded from `npm run host` auto-detect `/api/info` and switch out of Cloud mode automatically.
3. **Mode C — Direct P2P (`RTCPeerConnection` with `iceServers: []`)**: Zero-server WebRTC DataChannel pairing via compact `SF1:` QR codes or copy-paste Offer/Answer exchange.
4. **Bridge Mode (`Cloud + Ad Hoc (n)`)**: Because Yjs deduplicates CRDT updates automatically, a laptop connected simultaneously to Cloud and local Ad Hoc peers relays edits cleanly between both groups.

> **Network Caveat:** Browsers cannot create Wi-Fi ad hoc networks directly — nearby devices must already share a hotspot or Wi-Fi router, and guest/campus networks with AP client isolation may block peer-to-peer or LAN traffic (Mode A remains available on a single device).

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
- **Vitest unit, property & security suites (`npm run test:coverage`)**: `8` test files, `38/38` tests passing — **95.54% Statements / 87.82% Branches / 97.07% Functions / 98.01% Lines** across the headless core & server relay/security scope (`src/doc/**`, `src/constants.ts`, `src/render/culling.ts`, `src/render/shapes/utils.ts`, `src/tools/{select-math,snapping}.ts`, `src/sync/adhocProvider.ts`, `src/sync/transport/types.ts`, `server/ws-*.ts`). Browser WebGL canvas & DOM panels are verified separately in Playwright.
- **Playwright E2E & Accessibility (`npm run test:e2e`)**: `4/4` tests passing (`3` `@axe-core/playwright` light/dark/keyboard WCAG scans with `0` violations + `1` two-client offline concurrent edit on same note & same box with reconnect hash convergence & per-user `Ctrl+Z` undo).
- **Headless browser benchmarks**: Q6 production build measured on `1280×800` headless Chrome (SwiftShader software WebGL) at `37.9` / `9.7` / `5.7` avg FPS for `0` / `500` / `1,000` objects (`0 / 45 / 90` culled visible; vs `33.7` empty / `10.4` @500 Q1 baseline). Main app chunk `dist/assets/index-*.js` = `311.38 kB` (`97.10 kB` gzip), `vendor-yjs` = `94.64 kB` (`28.94 kB` gzip), lazy `qrcode` chunk = `23.46 kB` (`8.86 kB` gzip). Record headed hardware-GPU FPS on the demo laptop.
- **Current scope / known limitations**:
  - PSP Ad Hoc Modes A, B, and C were verified in headless Chrome on Linux (`127.0.0.1` + LAN IP `172.16.130.51:4173`), not yet across two physical phones/laptops over a mobile hotspot; browsers cannot create Wi-Fi networks directly and client-isolated guest Wi-Fi can block Mode B/C.
  - Moving an arrow directly detaches its `fromId`/`toId` snap links; moving a connected shape keeps attached arrows synced automatically.
  - No authentication or server-side access control (single-room-per-URL hackathon demo).

---

## Credits
- UI polish guided by [`unslop`](https://github.com/heydamir/unslop) by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), used under CC BY 4.0.
- Line icons by [Lucide](https://lucide.dev); interface font by [@fontsource/inter](https://fontsource.org/fonts/inter) (self-hosted for offline operation).
