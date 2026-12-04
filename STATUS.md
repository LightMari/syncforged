# STATUS (agents update this after every task)

## RESUME POINT
- **Last finished task:** D1 — Completed `DEPLOY.md` Section 1 code prep (`package.json` `"start": "tsx server/index.ts"`, moved `tsx` to `dependencies`, `preview` with `--host`, `server/index.ts` `GET /health` -> `ok` + `PORT`/`0.0.0.0`, `.env.example`, `VITE_WS_URL` normalization in `src/sync/provider.ts`, skipped `:4173` probe on HTTPS, `.gitignore` `.env`, `README.md` Deploy section); verified `PORT=2234 npm run start`, `VITE_WS_URL` + `npm run preview` two-tab sync (`c51a06ee`), zero external CDN requests, and default `ws://localhost:1234` fallback.
- **Task in progress:** None — ready for user Render + Vercel deployment steps (`DEPLOY.md` Sections 2–4).
- **Files touched in Deploy Prep:** `package.json`, `server/index.ts`, `src/sync/provider.ts`, `src/ui/adhocPanel.ts`, `.env.example`, `.gitignore`, `README.md`, `DEPLOY.md`, `STATUS.md`.
- **Known bugs:** None observed.
- **Next 3 tasks:** User deploys `server/index.ts` on Render (`npm run start`) and Vite client on Vercel (`VITE_WS_URL=wss://...`), then runs Section 4 smoke test.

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
| H1–H6 | Antigravity | done | PSP-style Ad Hoc Mode: `Transport` + `adhocProvider`, Mode A (`BroadcastChannel`), Mode B (`npm run host` LAN QR + WS), Panel UI, Mode C (WebRTC `iceServers: []` QR/paste), `tests/adhoc.test.ts` |
| U1–U8 | Antigravity | done | Unslop UI/Pixi pass (`src/tokens.ts` Light graphite + Cobalt `#2563EB`, Lucide `16px` icons, self-hosted Inter, quiet copy, compact dock, `140ms` ease-out motion, no blurs/glows) |
| D1 | Antigravity | done | Deploy prep (`DEPLOY.md` Section 1): `start` script + `tsx` in `dependencies`, `/health`, `.env.example`, `VITE_WS_URL` normalization, `npm run build && npm run preview` verified, `README.md` Deploy section |

## Measured results (fill with real numbers only)
- FPS @100 / 500 / 1000 objects (pre-Figma O8): `10.7` / `10.9` / `11.2` avg FPS while panning continuously in headless Chrome (empty 0-obj baseline: `11.1` FPS; culled visible `48/100`, `42/500`, `48/1000`).
- FPS @500 objects (with Figma side panels, F8 before unslop): `4.9` avg FPS (`42/500` culled visible) in headless Chrome SwiftShader software WebGL (empty 0-obj baseline: `6.0` FPS).
- FPS @500 objects (after Unslop U1–U8): `9.5` avg FPS (`43/501` culled visible) at `1280×800` and `3.3` avg FPS (`67/504` visible with ProofPanel open at `1440×900`) in headless Chrome SwiftShader; empty 0-obj baseline: `11.8` FPS. Record headed hardware-GPU FPS on demo laptop during final prep.
- Convergence time (5 clients, 1000 objects): `134.66–268.25 ms` across Vitest runs (`tests/sync.test.ts`, random offline edits across 5 peers × 200 objects).
- Ad Hoc Chrome verification:
  - Mode A (`BroadcastChannel`, Cloud offline): tabs converged on `1ceb0800` (`mode: "local-tabs"`, `connectedCount: 1`).
  - Mode B (`npm run host` `:4173`, LAN IP `172.16.130.51`): isolated contexts converged on `9823d43d`; Alice undo isolated to `4369db8d`; Bridge test (`Cloud + Ad Hoc (1)`) synced to Cloud-only `:5173` tab on `9823d43d`.
  - Mode C (WebRTC DataChannel `iceServers: []`, Cloud offline): `SF1:` QR/paste Offer & Answer paired `P2P · Alice` & `P2P · Bob`, converged on `9ed24985`; Alice undo isolated to `7d27dafa`; disconnect cleared cleanly with `lastError: null`.
  - Network caveat: verified in headless Chrome on Linux (`127.0.0.1` + LAN IP `172.16.130.51`); physical mobile hotspot & guest Wi-Fi client isolation not yet tested on two physical devices.
- Known bugs: None observed.
