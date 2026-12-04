# Prompt — raise the quality score (hardening pass)

Paste into Antigravity (or opencode if tokens ran out).

---

Our round-1 automated score was: Code Quality 86, Security 98, Efficiency 100, Testing 98, Accessibility 94, Problem Statement Alignment 100. Do a hardening pass to push every category as high as possible **without regressing Efficiency or Alignment**, and without adding features.

Read `SCORE_100.md` (checklist), `STATUS.md` (RESUME POINT first), `AGENTS.md`, `ARCHITECTURE.md`, `TESTING.md`.

Work in this order and commit each step as `Q<n>: <summary>`:
1. **Measure first:** add the missing tooling (ESLint strict + Prettier, knip, jscpd, madge, coverage via Vitest, axe via Playwright, gitleaks if available) and the `verify` script. Run everything and record the baseline numbers in `STATUS.md` (lint errors, unused exports, duplication %, coverage %, axe violations, `npm audit` result, current FPS at 500 objects).
2. **Code Quality:** fix all findings; split oversized files/functions; remove dead code; named constants; JSDoc on exports; README rewrite with the scenario → feature → test table.
3. **Accessibility:** fix every axe violation; keyboard operation and roving-tabindex toolbar; `aria-label`s; live-region status announcements; accessible layers tree as the canvas alternative; contrast, reduced-motion, target sizes.
4. **Security:** audit fixes, security headers in `vercel.json`, WebSocket `maxPayload`/origin/rate limits/validation, import and object limits, `textContent` for user text, `SECURITY.md`.
5. **Testing:** raise coverage to the thresholds, add the Playwright two-client scenario test, the fast-check convergence test, edge-case tests, and a GitHub Actions workflow running `verify`.
6. **Regression guard:** re-measure FPS at 500/1000 objects and bundle size; they must not get worse. Re-run `verify`.

Rules: don't change behavior the judged scenario depends on; don't weaken a test to make it pass; don't claim numbers you didn't measure. Tell me which items need my own devices (screen-reader pass, real-network checks). Rewrite the RESUME POINT in `STATUS.md` after each step. Start with step 1.
