# STATUS (agents update this after every task)

## RESUME POINT
- **Last finished task:** S5 — Verified the full simple catch-up workflow end-to-end: added two-window Playwright catch-up scenario (`Show changes`, `Next`, `Details`, detail jump, `Escape`), light/dark `@axe-core/playwright` audit (fixed `Previous` WCAG 2.5.3 mismatch), 500-object snapshot+diff microbenchmark (`8.12 ms` total / `1.89 ms` diff), 500-object FPS check under SwiftShader, and full `verify` + `knip` + `madge` + `format:check`.
- **Task in progress:** None (S1–S5 complete).
- **Files touched in S5:** `e2e/scenario.spec.ts`, `e2e/axe.spec.ts`, `tests/catchup-diff.test.ts`, `scripts/perf-bench.ts`, `STATUS.md`.
- **Next 3 tasks:** Physical phone manual QA (mobile touch + screen-reader verification, real offline reload browser session).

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
| Q1 | Antigravity | done | Hardening baseline tooling (`eslint`, `prettier`, `knip`, `jscpd`, `madge`, `@vitest/coverage-v8`, `@playwright/test`, `@axe-core/playwright`, `fast-check`) & baseline measurements recorded |
| Q2 | Antigravity | done | ESLint 0 errors, `tsc` `noUncheckedIndexedAccess` 0 errors, `knip` 0 issues, `jscpd` 2.17%, `madge` 0 cycles, Prettier clean, JSDoc on `src/doc` & `src/sync`, `README.md` Problem->Feature->Test table |
| Q3 | Antigravity | done | 0 `@axe-core/playwright` violations across light/dark views & panels, landmarks, roving-tabindex toolbar, modal focus trap, live region, ARIA Layers tree, WCAG contrast `>=4.5:1`, `prefers-reduced-motion` |
| Q4 | Antigravity | done | CSP headers (`vercel.json`), WS server `maxPayload`/origin/room/IP/rate limits, malformed frame guard, doc/stroke/text/image caps, `dependabot.yml`, `SECURITY.md`, `0` audit vulns |
| Q5 | Antigravity | done | `8` Vitest files / `38` tests (`95.54% S / 87.82% B / 97.07% F / 98.01% L` headless core), `fast-check` 3–5 peer property test, WS relay/security suite, Playwright 2-client offline merge + undo E2E, `.github/workflows/ci.yml`, `TESTING.md` |
| Q6 | Antigravity | done | Dynamic `qrcode` + `vendor-yjs` chunk split (`index-*.js` `311.38 kB` / `97.10 kB` gzip, `0` chunks >500 kB), FPS @`0/500/1000` (`37.9 / 9.7 / 5.7` avg FPS, `0/45/90` culled visible in SwiftShader), full `verify` green |
| F1-perf | Antigravity | done | Perf telemetry (`perf-monitor.ts`), in-app simulator (`remote-sim.ts`), `npm run loadtest`, `npm run perf` 6-scenario JSON runner, baseline recorded |
| F2-perf | Antigravity | done | CDP CPU + trace profile on `500` obj + `10u @ 150/s` (`15,676` samples); top 3 hot spots reported in `STATUS.md` |
| F3-perf | Antigravity | done | 3A (`scene-deps`/`scene-reconcile`), 3B (`14.2/12.5` FPS Pixi/spatial/BitmapText), 3C (`14.9/13.6` FPS, `p95 83.4ms` idle hash/layers/governor), 3D (RDP + `spatial-perf.test.ts`) |
| F4-perf | Antigravity | done | Before/After + 4× CPU tables recorded in `STATUS.md`, full `verify` + `knip` + `madge` green |
| S1 | Antigravity | done | Catch-up snapshots (`baseline`, `preMerge`, `merged`), IDB reload persistence, `provider.ts` hooks |
| S2 | Antigravity | done | Pure diff + overlap classification (`catchup-diff.ts`, `catchup-diff.test.ts`, `<50ms` for 1000 objs) |
| S3 | Antigravity | done | `lastEditedBy` per-field inside transactions + `catchup-summary.ts` (`53/53` tests passing) |
| S4 | Antigravity | done | Accessible catch-up card UI (`catchup-card.ts`), 2s Pixi pulse (`highlight-pulse.ts`), Ad Hoc + import hooks |
| S5 | Antigravity | done | Two-window catch-up E2E + axe (`6/6`), `8.12ms` 500-obj snapshot+diff (`1.89ms` diff), full `verify` green |

## Measured results (fill with real numbers only)
- FPS @100 / 500 / 1000 objects (pre-Figma O8): `10.7` / `10.9` / `11.2` avg FPS while panning continuously in headless Chrome (empty 0-obj baseline: `11.1` FPS; culled visible `48/100`, `42/500`, `48/1000`).
- FPS @500 objects (with Figma side panels, F8 before unslop): `4.9` avg FPS (`42/500` culled visible) in headless Chrome SwiftShader software WebGL (empty 0-obj baseline: `6.0` FPS).
- FPS @500 objects (after Unslop U1–U8): `9.5` avg FPS (`43/501` culled visible) at `1280×800` and `3.3` avg FPS (`67/504` visible with ProofPanel open at `1440×900`) in headless Chrome SwiftShader; empty 0-obj baseline: `11.8` FPS. Record headed hardware-GPU FPS on demo laptop during final prep.
- Q6 regression guard FPS (`1280×800` headless Chrome SwiftShader, production preview build): `37.9` avg FPS @ `0` objects (`0` visible), `9.7` avg FPS @ `500` objects (`45` visible culled), `5.7` avg FPS @ `1000` objects (`90` visible culled). Main bundle `dist/assets/index-*.js` = `311.38 kB` (`97.10 kB` gzip) + `vendor-yjs` `94.64 kB` (`28.94 kB` gzip) + lazy `qrcode` chunk `23.46 kB` (`8.86 kB` gzip).

### F1-perf Baseline Table (`npm run perf -- --out=reports/perf-baseline.json`, `1280×800` headless Chrome SwiftShader, 10 s continuous pan)
| Objects | Remote Load | CPU | Avg FPS | Avg ms | p95 ms | p99 ms | Long Tasks (>50ms) | Visible | Remote ops/s |
|---|---|---|---|---|---|---|---|---|---|
| 100 | None | 1x | 9.0 | 111.11 | 133.3 | 133.4 | 90 | 48 | 0 |
| 100 | 10u @ 150/s | 1x | 10.1 | 98.52 | 116.7 | 133.2 | 103 | 48 | 63 |
| 500 | None | 1x | 9.8 | 101.68 | 116.7 | 116.7 | 100 | 42 | 0 |
| 500 | 10u @ 150/s | 1x | 9.8 | 102.38 | 116.7 | 133.4 | 98 | 42 | 126 |
| 1000 | None | 1x | 9.8 | 102.21 | 116.7 | 116.7 | 99 | 48 | 0 |
| 1000 | 10u @ 150/s | 1x | 9.2 | 109.23 | 133.4 | 133.4 | 92 | 48 | 112 |

### F2-perf Profile Top 3 Real Hot Spots (`500` objects + `10u @ 150/s` WS load, 4 s pan, `15,676` CDP samples)
1. **Hash / whole-doc JSON serialization (`src/doc/hash.ts` + `src/ui/proof-panel.ts`):** `computeDocHash` (`98` hits), `refreshHashAndCounts` (`92` hits), `canonicalize` (`41` hits), `serializeDocObjects` (`28` hits) — `259` combined JS self-hits plus minor GC (`40` hits) from `objects.toJSON()` + recursive sorting every `350 ms` even when closed.
2. **O(dirty × N) Scene reconciliation (`src/render/scene-reconcile.ts` + `src/render/scene.ts`):** `markDependents` (`23` hits) scanning every view in the scene for each updated ID, paired with `syncFrameMounting`/`applyZOrder` scans and per-frame `cullSceneViews` allocations.
3. **Forced DOM Layout reflow + redundant tree rebuilds (`src/ui/layers-panel.ts`) & Pixi WebGL stage cost:** `scrollEl.clientHeight` read (`20` hits) immediately after `spacerEl.style.height` write (`12.5 ms` Blink `Layout`), full `buildFlatLayerTree` on position-only updates, ungrouped `world` container, and SwiftShader software WebGL frame overhead (`92.05%` `(program)` wait in headless Chrome).
### F4-perf Before vs After (`1280×800` headless Chrome SwiftShader, 10 s continuous pan)
Note: Headless Linux Chrome renders Pixi WebGL through **SwiftShader CPU software rasterization** (~40–100 ms composite floor at 500–1000 scene items vs hardware GPU on laptop/phone). Both baseline (`F1-perf`) and after (`F4-perf`) runs were measured under identical SwiftShader conditions.

| Objects | Remote Load | Before FPS | After FPS | Before Avg / p95 / p99 ms | After Avg / p95 / p99 ms | Before Long Tasks | After Long Tasks |
|---|---|---|---|---|---|---|---|
| 100 | None | 9.0 | **23.5** | 111.11 / 133.3 / 133.4 | **42.51 / 50.1 / 50.1** | 90 | **0** |
| 100 | 10u @ 150/s | 10.1 | **21.7** | 98.52 / 116.7 / 133.2 | **46.10 / 50.1 / 66.7** | 103 | **10** |
| 500 | None | 9.8 | **15.0** | 101.68 / 116.7 / 116.7 | **66.89 / 83.4 / 83.4** | 100 | 150 |
| 500 | 10u @ 150/s | 9.8 | **13.8** | 102.38 / 116.7 / 133.4 | **72.70 / 83.4 / 100.1** | 98 | 139 |
| 1000 | None | 9.8 | **9.9** | 102.21 / 116.7 / 116.7 | **101.34 / 116.7 / 116.7** | 99 | 100 |
| 1000 | 10u @ 150/s | 9.2 | **9.2** | 109.23 / 133.4 / 133.4 | **108.42 / 116.8 / 133.4** | 92 | 93 |

### F4-perf 4× CPU Throttle (`npm run perf -- --counts=500 --cpu=4 --durationMs=6000`)
| Objects | Remote Load | CPU | Avg FPS | Avg ms | p95 ms | p99 ms | Long Tasks | Visible | Remote ops/s |
|---|---|---|---|---|---|---|---|---|---|
| 500 | None | 4x | 11.8 | 84.74 | 100.1 | 133.4 | 71 | 42 | 0 |
| 500 | 10u @ 150/s | 4x | 8.8 | 114.15 | 166.7 | 199.9 | 53 | 42 | 107 |

### S5 Simple Catch-Up Verification (`catchup-diff` + Playwright E2E + 500-obj check)
- **Unit & Integration (`vitest`):** `12` files / `54` tests passed (`catchup-snapshots`, `catchup-diff` covering both-text, same-property, different-properties, delete-vs-edit, empty, only-mine, serialized reload baseline, and `catchup-summary` including `lastEditedBy` + per-user undo preservation).
- **500-object Snapshot & Diff Timing:** `[catchup-perf] 500 objects snapshot+diff = 8.12 ms (diffOnly = 1.89 ms)` (threshold `< 50 ms`; `0` catch-up work executes per animation frame).
- **500-object Pan FPS after S1–S4 (`1280×800` headless Chrome SwiftShader, 6 s continuous pan while host load average `5.61` with active Firefox + `:5173` session):** `6.9` avg FPS solo (`145.23 ms` avg, `166.7 ms` p95, `42` visible) and `6.0` avg FPS under `10u @ 150/s` (`167.59 ms` avg, `216.6 ms` p95, `42` visible, `170` remote ops/s); compared to idle-host F4-perf SwiftShader baseline (`15.0` / `13.8` FPS).
- **Playwright E2E & Accessibility (`6/6` passed):** Verified two-window offline catch-up card (`1 added, 1 edited by Riya`), `Show changes`, `Next` stepper (`1 / 2`), `Details` expand/jump, `Escape` dismiss, per-user undo convergence, and `0` `@axe-core/playwright` violations across Light & Dark themes (including fixing WCAG 2.5.3 `Prev` -> `Previous`).
- Remaining manual tests: interactive screen-reader announcement check (VoiceOver/NVDA), physical phone touch pan/pinch, and offline IndexedDB reload in two physical browsers with WS server stopped.

- Remaining manual tests requiring a real device:
  - Hardware-GPU 60 FPS verification (`<= 16.6 ms` p95 frame time) on desktop and real mid-range Android/iOS mobile phone browsers.
  - Real touchscreen pan/pinch/freehand pen ergonomics, mobile viewport layout, thermal throttling, and physical LAN/hotspot P2P pairing across two physical devices.
- Convergence time (5 clients, 1000 objects): `134.66–400.93 ms` across Vitest runs (`tests/sync.test.ts`, random offline edits across 5 peers × 200 objects).
- Ad Hoc Chrome verification:
  - Mode A (`BroadcastChannel`, Cloud offline): tabs converged on `1ceb0800` (`mode: "local-tabs"`, `connectedCount: 1`).
  - Mode B (`npm run host` `:4173`, LAN IP `172.16.130.51`): isolated contexts converged on `9823d43d`; Alice undo isolated to `4369db8d`; Bridge test (`Cloud + Ad Hoc (1)`) synced to Cloud-only `:5173` tab on `9823d43d`.
  - Mode C (WebRTC DataChannel `iceServers: []`, Cloud offline): `SF1:` QR/paste Offer & Answer paired `P2P · Alice` & `P2P · Bob`, converged on `9ed24985`; Alice undo isolated to `7d27dafa`; disconnect cleared cleanly with `lastError: null`.
  - Network caveat: verified in headless Chrome on Linux (`127.0.0.1` + LAN IP `172.16.130.51`); physical mobile hotspot & guest Wi-Fi client isolation not yet tested on two physical devices.
- Known bugs: None observed.

## Q1 Baseline Measurements (recorded before Q2–Q6 hardening)
- **ESLint (`eslint . --max-warnings 0`):** `222` errors, `0` warnings (`@typescript-eslint/no-non-null-assertion`: 87, `max-lines-per-function`: 49, `complexity`: 47, `max-depth`: 21, `max-lines`: 11, `max-params`: 6, `@typescript-eslint/no-unused-vars`: 1)
- **Prettier (`npm run format:check`):** `26` files need formatting
- **TypeScript (`tsc --noEmit`, `5.8.3`):** `0` errors
- **Knip (`npx knip`):** `1` unused dependency (`@y/websocket-server`), `1` unused devDependency (`fast-check` reserved for Q5), `32` unused exports, `9` unused exported types, `1` duplicate export
- **JSCPD (`npx jscpd src`):** `5.11%` duplication (`55` clones, `643` duplicated lines across `54` files)
- **Madge (`npx madge --circular --extensions ts src`):** `0` circular dependencies (`55` files)
- **Vitest Coverage (`npm run test:coverage`):** `4` test files, `16/16` passing; `6.93%` Stmts / `7.98%` Branch / `8.05%` Funcs / `7.11%` Lines across all `src/**/*.ts` + `server/**/*.ts`
- **Vite Build (`npm run build`):** `dist/assets/index-*.js` = `558.03 kB` raw (`171.23 kB` gzip); CSS = `36.85 kB`
- **npm audit (`npm audit --omit=dev`):** `0` vulnerabilities
- **gitleaks:** not installed on host (`which gitleaks` empty)
- **Playwright Axe (`npm run test:e2e`):** `2/2` views failed (`color-contrast` serious, `landmark-unique` moderate, `landmark-one-main` moderate, `region` moderate)
- **FPS @500 objects (Q1 baseline, headless Chrome `1280×800`):** `10.4` avg FPS (`49/500` culled visible) vs `33.7` avg FPS empty `0`-object baseline
