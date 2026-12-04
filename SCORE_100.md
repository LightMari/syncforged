# SCORE_100 — raising the round-1 score (95.8 → as close to 100 as possible)

Round 1 breakdown: Code Quality 86 · Security 98 · Efficiency 100 · Testing 98 · Accessibility 94 · Problem Statement Alignment 100.

**Rules:** hardening only, no new features. Never regress Efficiency or Alignment. A grader can only judge what is visible in the repo (config, tests, README, CI), so make every improvement visible and runnable. The exact rubric is unknown; treat these as best-practice targets and verify with the tools named below, not by feel.

Order by points to gain: **Code Quality (-14) → Accessibility (-6) → Security (-2) → Testing (-2)**.

## A. Code Quality (86 → 100)
- [ ] TypeScript `strict: true`, `noUncheckedIndexedAccess`, `noUnusedLocals/Parameters`; zero `any` (or each one has a justifying comment); zero `@ts-ignore`
- [ ] ESLint (`typescript-eslint` recommended + strict) and Prettier, zero warnings: `eslint . --max-warnings 0`; `.editorconfig`
- [ ] Complexity limits in ESLint: `complexity` ≤ 10, `max-lines-per-function` ≤ 60, `max-lines` ≤ 300 per file, `max-depth` ≤ 3, `max-params` ≤ 4. Split anything over the limits
- [ ] Remove dead code and unused exports/deps/files with `knip`; remove commented-out code, `console.log`, leftover TODO/FIXME, unused assets
- [ ] Duplication under 3%: `jscpd src`
- [ ] No circular dependencies: `madge --circular --extensions ts src`
- [ ] Magic numbers → named constants in one `constants.ts`; consistent naming; one responsibility per module
- [ ] Errors never swallowed silently: typed error handling in sync/import/signaling; user-visible messages
- [ ] JSDoc on every exported function/type in `src/doc`, `src/sync`; short module header comments
- [ ] README: overview, architecture diagram, data model, run/test/build/deploy, limitations, scenario → feature → test mapping, credits (unslop CC BY 4.0)
- [ ] Clean git history (meaningful messages), `.gitignore` correct, no build output or secrets committed
- [ ] `package.json` scripts: `lint`, `typecheck`, `test`, `test:e2e`, `build`, `audit`, `verify`

## B. Accessibility (94 → 100)
Canvas apps lose points here; make the non-canvas UI exemplary and give the canvas a real accessible alternative.
- [ ] Automated: `@axe-core/playwright` on every main view (zero violations) + Lighthouse accessibility 100 on the built app
- [ ] Every icon-only button has an accessible name (`aria-label`) and a tooltip; toolbar uses `role="toolbar"` with arrow-key navigation (roving tabindex); tool state via `aria-pressed`
- [ ] Full keyboard operation: tab order follows layout, visible focus ring (≥3:1), skip link, no keyboard traps; dialogs trap focus, close on Esc, restore focus
- [ ] Landmarks and structure: `<header>`, `<nav>`, `<main>`, `<aside>`, one `<h1>`, `lang` attribute, meaningful `<title>`
- [ ] Contrast: text ≥ 4.5:1, UI components and focus indicators ≥ 3:1, in light and dark themes; collaborator colors also have names/initials (never color alone); status chip uses text + icon + color
- [ ] Live announcements: sync status and peer join/leave via `role="status"` / `aria-live="polite"` ("Offline. Changes saved on this device.")
- [ ] Canvas alternative: `aria-label`/description on the canvas; the layers panel is a real accessible tree/list (`role="tree"` or list with `aria-selected`), selectable and reorderable by keyboard; arrow keys move the selected object, with announcements
- [ ] Respect `prefers-reduced-motion` and `prefers-color-scheme`; no flashing > 3/s
- [ ] Targets ≥ 24px (aim 32–44px on touch); works at 200% zoom without horizontal scroll in the panels; no text under 12px
- [ ] Form controls have labels (properties panel inputs, code entry boxes `inputmode="numeric"`, `autocomplete="one-time-code"` where fitting)
- [ ] Manual pass with a screen reader (NVDA or VoiceOver) on create/select/rename/offline toggle; record notes in `STATUS.md`

## C. Security (98 → 100)
- [ ] `npm audit --omit=dev` shows 0 high/critical; lockfile committed; Dependabot or Renovate config; remove unused packages
- [ ] Security headers on the deployed client (`vercel.json`): `Content-Security-Policy` (default-src 'self'; connect-src 'self' + your `wss://` server; no inline scripts unless hashed; allow `worker-src`/`manifest` for the PWA), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `frame-ancestors 'none'`
- [ ] WebSocket server hardening: `maxPayload` cap, origin allow-list on upgrade, room/code validation (length + charset), per-IP connection and message rate limits, max rooms/peers, graceful errors, no stack traces or payloads in logs, health endpoint reveals nothing
- [ ] Limits against abuse: max objects per board, max text length, max stroke points, file import size cap and schema validation
- [ ] Never inject user text as HTML: use `textContent`; sanitize layer names/user names; no `eval`/`innerHTML` with user data
- [ ] Secrets: none in the repo (`gitleaks detect`), `.env.example` only, only `VITE_*` public values in the client
- [ ] `SECURITY.md` (how to report, known limitations, that the 6-digit code is a short-lived pairing code with approval, not authentication)
- [ ] `wss://`/HTTPS only in production; sign off CORS to the exact client origin

## D. Testing (98 → 100)
- [ ] Coverage: `vitest --coverage` with thresholds in config (lines/functions/statements ≥ 90%, branches ≥ 85%); report the real numbers in README and `STATUS.md`
- [ ] Judged scenario as an automated end-to-end test (Playwright, 2+ browser contexts): create → mirror → both offline edit the SAME note and SAME box → reconnect → merged, hashes equal → each user's Undo reverts only their own change
- [ ] Property-based convergence test (`fast-check`): random operations across 3–5 docs with random offline periods → all docs equal after sync
- [ ] Edge cases: delete-vs-edit, missing parent, import of corrupted/oversized file, double import, server restart, rate-limit hit, full session, expired code
- [ ] Accessibility test in CI (axe) and a unit test for the relay protocol
- [ ] CI workflow (GitHub Actions) running `npm run verify` on every push; status badge in README; no skipped or flaky tests
- [ ] `TESTING.md` describes what each suite proves

## E. Keep Efficiency and Alignment at 100
- [ ] Re-run the 500/1000-object FPS check after every change; record real numbers; add a bundle-size budget (check `vite build` output), lazy-load rarely used modules (QR, ad hoc, export), no per-frame allocations in the render loop
- [ ] README "Problem statement → solution" table: 10 users, two offline on the same note/box, reconnect, no work lost, per-user undo, 60 FPS → file, feature and test that prove each
- [ ] Don't change any behavior the scenario depends on

## `npm run verify` (single command the grader/agent can run)
`lint && typecheck && test --coverage && build && audit && test:e2e` — must pass clean before every commit. Record the final output summary in `STATUS.md`.
