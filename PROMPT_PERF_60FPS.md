# Prompt — keep 60 FPS during collaboration

Paste into Antigravity (or opencode if tokens ran out).

---

Make SyncForge hold smooth frame rates while many people collaborate. Read `PERF_60FPS.md` (spec), `STATUS.md` (RESUME POINT first), `AGENTS.md`, `ARCHITECTURE.md`.

**Measure before optimizing.** Work in this order, committing each as `F<n>-perf: <summary>`:
1. **Harness:** Dev panel with FPS plus frame-time avg/p95/p99 and long-task count; "Spawn N objects"; the remote-load simulator (`npm run loadtest`, headless Yjs clients on the real server, configurable clients and update rate); a Playwright perf script that writes a JSON report. Record the **baseline** table (100/500/1000 objects, with and without simulated remote users) in `STATUS.md`.
2. **Profile:** use the Chrome Performance profile (or Playwright tracing) to identify the top 3 real hot spots. Report them before changing code.
3. **Fix in this order, re-measuring after each:** per-frame coalesced rendering with dirty ids from `event.changes`/`event.path` (no full scans); optimistic local moves and skipping local-origin echoes; one transaction per drag tick; Pixi object reuse, bitmap/cached text, render group for the world, culling plus spatial index; remote cursor and remote drag interpolation with awareness throttled to 20–30 Hz; virtualized layers panel with batched DOM updates; chunked loading and worker/idle work for hash/import/export; hidden-tab pause; adaptive quality governor.
4. **Report:** the after table, 4x CPU throttle results, and which results still need a real phone (I'll run those).

Rules: no filters/blur/shadows on Pixi objects; don't change `schema.ts` or the undo behavior; per-user undo and offline merge must still pass all tests (run `npm test` after each change); don't weaken a test; record only measured numbers; if a technique doesn't help in measurements, revert it. Rewrite the RESUME POINT in `STATUS.md` after each step. Start with step 1.
