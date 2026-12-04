# TESTING — SyncForge

Goal: turn the design into evidence (pitch slide 7: "Proof before promises").

## 1. Automated Unit, Property & Server Security Tests (Vitest — Node)
Run all suites with `npm test` or enforce V8 coverage thresholds with `npm run test:coverage`:

- [tests/sync.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/sync.test.ts): Core CRDT convergence, concurrent offline same-note `Y.Text` & same-box `Y.Map` field merge, delete-vs-edit, isolated per-user `UndoManager`, deterministic FNV-1a hash equality, and 5-peer × 200-object (`1,000` total) scale sync.
- [tests/property.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/property.test.ts): `fast-check` property-based CRDT test executing randomized sequences of creates, moves, text edits, deletes, undos, and partial pairwise syncs across 3–5 docs before asserting identical canonical JSON and board hash.
- [tests/doc-api.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/doc-api.test.ts): High-level doc mutation, grouping/ungrouping, z-order, alignment/distribution, cycle & missing-parent guards, `MAX_BOARD_OBJECTS` / `MAX_STROKE_POINTS` / `MAX_TEXT_LENGTH` / `MAX_NAME_LENGTH` caps, and keyboard undo shortcut handler tests.
- [tests/adhoc.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/adhoc.test.ts): `createAdhocProvider` transport lifecycle, multi-hop echo-loop suppression, awareness cleanup, emitter lifecycle, and compact `SF1:` WebRTC token validation (expired/corrupt/bad-version codes).
- [tests/ws-relay.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/ws-relay.test.ts): Node WebSocket relay server & security helpers (`ALLOWED_ORIGINS` upgrade check, room regex rejection `1008`, `maxPayloadBytes` close `1009`, malformed frame close `1003`, message burst rate limit `1008`, room/peer/IP capacity caps `1013`/`1008`, idle room eviction, corrupt persistence recovery, and restart reload).
- [tests/image.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/image.test.ts): Image drop 10 MB size guard, invalid MIME rejection, zero-byte empty file handling, aspect scaling, double-import ID isolation, and Yjs peer image replication.
- [tests/room.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/room.test.ts): Default empty room isolation, room code generator, and `?room=` URL parser.
- [tests/tools-math.test.ts](file:///home/maries/Development/vit-hackthon/syncforge/tests/tools-math.test.ts): Viewport culling, snapping guides, rotation/resize math, marquee hit selection, auto-reparenting, and color contrast helpers.

> Coverage threshold gate in [vitest.config.ts](file:///home/maries/Development/vit-hackthon/syncforge/vitest.config.ts) (`lines: 90`, `functions: 90`, `statements: 90`, `branches: 85`) covers the headless core & server relay/security modules (`src/constants.ts`, `src/doc/**`, `src/render/culling.ts`, `src/render/shapes/utils.ts`, `src/tools/{select-math,snapping}.ts`, `src/sync/adhocProvider.ts`, `src/sync/transport/types.ts`, `server/ws-*.ts`). Browser WebGL canvas and DOM UI glue are verified by Playwright E2E below.

## 2. End-to-End & Accessibility Suites (Playwright — Headless Chromium)
Run all Playwright specs with `npm run test:e2e` (starts isolated WS server on `:2244` and Vite client on `:4183`):

- [e2e/scenario.spec.ts](file:///home/maries/Development/vit-hackthon/syncforge/e2e/scenario.spec.ts): Launches two isolated browser contexts (`Alice` & `Bob`) in the same room -> Alice creates Sticky Note & Rectangle -> mirrors to Bob with matching hash -> both toggle **Go offline** -> both edit the **same Sticky Note** (`Alice` / `Bob`) & **same Box** (`X=520` / `W=280`) while offline -> verify isolated hashes -> reconnect both -> verify CRDT merge preserves both edits and converges to identical hashes -> Alice presses `Ctrl+Z` -> verifies per-user undo reverts only Alice's move across both peers.
- [e2e/axe.spec.ts](file:///home/maries/Development/vit-hackthon/syncforge/e2e/axe.spec.ts): `@axe-core/playwright` WCAG audit (`0` violations) across startup modal (plus `Esc` close), active light & dark themes with spawned objects and open panels, and toolbar roving-tabindex keyboard navigation.

## 3. Full Verification Gate
Run the complete local & CI pipeline:
```bash
npm run format:check && npm run verify
```

## 4. Performance Measurement
- Use the Proof/Dev panel "Spawn N objects" (`+100`, `+500`) or automated headless pan benchmark across `0`, `500`, and `1000` objects.
- Record average FPS and culled visible counts into [STATUS.md](file:///home/maries/Development/vit-hackthon/syncforge/STATUS.md). **Report only measured numbers.**
