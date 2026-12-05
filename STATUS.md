# STATUS (agents update this after every task)

## RESUME POINT
- **Last finished task:** F1-perf — Built the performance measurement harness: rolling `requestAnimationFrame` delta tracker + `PerformanceObserver('longtask')` + remote ops/s monitor (`src/ui/perf-monitor.ts`), in-app 10-user 150 ops/s simulator (`src/ui/remote-sim.ts`), extended Proof & Performance panel (`src/ui/proof-panel.ts`, `+100/+500/+1000/+2000` spawn, `Sim 10 users`, `avg/p95/p99` frame ms, long-task count, remote rate, quality tier), real WS headless load simulator (`npm run loadtest` -> `scripts/loadtest.ts`), and automated Playwright perf benchmark (`npm run perf` -> `scripts/perf-bench.ts`). Recorded baseline table (`100/500/1000` objects × solo & `10u @ 150/s`).
- **Task in progress:** Ready for F2-perf (Profile `500`-object + `10`-client run with Chrome Performance tracing and report top 3 hot spots before changing code).
- **Files touched in F1-perf:** `src/ui/perf-monitor.ts`, `src/ui/remote-sim.ts`, `src/ui/proof-panel.ts`, `src/style.css`, `scripts/loadtest.ts`, `scripts/perf-bench.ts`, `package.json`, `knip.json`, `.gitignore`, `STATUS.md`.
- **Next 3 tasks:** F2-perf (Chrome trace profiling -> top 3 hot spots), F3-perf (Ordered optimizations with per-step measurements + `npm test`), F4-perf (Final + 4x CPU report).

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
- Convergence time (5 clients, 1000 objects): `134.66–268.25 ms` across Vitest runs (`tests/sync.test.ts`, random offline edits across 5 peers × 200 objects).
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
