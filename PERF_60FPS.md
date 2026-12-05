# PERF_60FPS — staying smooth while many people edit

Budget: **16.6 ms per frame**. Collaboration adds three loads on top of normal drawing: (1) bursts of remote Yjs updates, (2) live cursors, (3) more objects and DOM panels. Browsers cap at the display's refresh rate, and low-power mode on phones may cap at 30. Measure on the real demo devices; never claim a number that wasn't measured.

## Targets (measure, then record real numbers in STATUS.md)
- 500 objects, 10 simulated remote users each moving objects at ~10–30 updates/s, local user panning/zooming: **p95 frame time ≤ 16.6 ms**, no frame > 50 ms during normal editing.
- 1000+ objects: stays usable (report the actual FPS honestly).
- Remote edit appears on screen within about one frame after the update arrives.

## Principles
1. **Data and drawing are decoupled.** Yjs observers only mark objects dirty. One render pass per frame (Pixi ticker) applies all dirty objects. Many remote updates in one frame = one render.
2. **Local interaction never waits for Yjs.** Move the Pixi object immediately (optimistic), write to Yjs throttled (~30 ms), and skip re-applying your own echo (check transaction origin).
3. **Work scales with what changed, not with board size.** O(changes) per update, never a loop over all objects.

## Techniques checklist
### Yjs / data
- [ ] `observeDeep` handler reads `event.path` and `event.changes.keys` to collect changed ids; no full-map scans, no `toJSON()` of the whole doc in hot paths
- [ ] One `transact` per drag tick / multi-select move (not one per object)
- [ ] Skip local-origin echoes in the render path; coalesce multiple updates per frame
- [ ] Large initial loads: apply in chunks / yield to the event loop (avoid a single long task); show a loading state
- [ ] Doc hash, import parsing, export compression run debounced, in idle time or in a Web Worker, never on every update

### Rendering (PixiJS v8; check the current docs for exact API names)
- [ ] Never recreate display objects per update; keep `Map<id, DisplayObject>`; update properties only when changed
- [ ] Redraw `Graphics` only when geometry changes; position/rotation/alpha changes use transforms. Prefer sprites with cached textures for notes/shapes when counts are high
- [ ] Use bitmap text (or cached text textures) for many labels; re-render text only when its content or style changes
- [ ] World container as a render group (v8 render groups) so camera pan/zoom is a transform, not a re-walk
- [ ] Viewport culling (Pixi's culling support or manual `visible=false`) plus a **spatial index** (grid or rbush) for culling and hit-testing at 1000+ objects
- [ ] No filters, masks, blur or drop shadows on Pixi objects; cap `resolution` (devicePixelRatio ≤ 2); keep the grid cheap (tiling sprite or a few lines)
- [ ] Freehand: draw incrementally (append segments), simplify points (Ramer–Douglas–Peucker) on commit, cap points; remote strokes render on commit
- [ ] Level of detail: when zoomed far out, draw simple rectangles and hide text/handles

### Live cursors and smoothness
- [ ] Awareness updates throttled to 20–30 Hz; cursors are not written to the document
- [ ] **Interpolate** remote cursors and remote drags (lerp toward the latest position each frame) so 15–30 Hz network updates look like smooth 60 FPS motion
- [ ] Cursor/selection overlays in a lightweight separate layer; update only changed users

### DOM panels (often the hidden FPS killer)
- [ ] Layers panel: virtualized rows (render only visible), keyed diff, updates batched in rAF; never rebuild the list on each update
- [ ] Batch DOM reads and writes (no layout thrash); `contain: layout paint` on panels; animate with `transform`/`opacity` only
- [ ] Properties panel updates only for the current selection

### Runtime safeguards
- [ ] Pause the ticker and defer updates when the tab is hidden; resume cleanly
- [ ] No per-frame allocations (reuse objects/arrays, avoid creating closures and temp arrays in the loop)
- [ ] **Adaptive quality governor:** if the rolling average frame time exceeds ~20 ms, degrade in steps (lower resolution, drop grid, LOD, process remote updates every other frame) and recover when it is healthy again; show a small indicator in the Dev panel

## Measurement harness (build this first; without it, nothing is proven)
- Dev panel: FPS, frame-time average / p95 / p99 over a rolling window, long-task count (`PerformanceObserver` with `longtask`), object count, remote update rate.
- "Spawn N objects" (100 / 500 / 1000 / 2000).
- **Remote load simulator:** a Node script (`npm run loadtest`) starting M headless Yjs clients that connect to the real server and move/create/edit objects at a configurable rate (default 10 clients × 10–30 updates/s), plus an in-app "simulate remote users" button using local fake clients.
- Playwright perf test: open the board, spawn 500 objects, start the simulator, pan/zoom for 10 s, collect frame times via `requestAnimationFrame` deltas, write a JSON report.
- Also test with Chrome DevTools CPU throttling (4x) and on a real phone; record those results separately.
- Chrome Performance panel profiling to find the real hot spots before optimizing; fix the top item, re-measure, repeat.

## Acceptance (tick only what was measured)
- [ ] Baseline recorded (before optimizations): FPS/p95 at 100/500/1000 objects, with and without simulated remote users
- [ ] After optimization: same table; 500 objects + 10 simulated users p95 ≤ 16.6 ms on the dev machine
- [ ] 4x CPU throttle result recorded; phone result recorded
- [ ] No long tasks > 50 ms during editing (long-task count reported)
- [ ] Remote drag looks smooth (interpolated) with updates at 15 Hz
- [ ] Offline reconnect with 1000 pending edits merges without freezing the UI more than 100 ms per chunk
