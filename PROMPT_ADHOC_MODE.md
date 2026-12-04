# Prompt — add PSP-style Ad Hoc offline collaboration

Paste into Antigravity (or opencode if tokens ran out). Run it after the judged core works (sync, offline merge, per-user undo, hash proof).

---

Add **Ad Hoc Mode** to SyncForge: nearby devices collaborate directly with no internet and no cloud server, like a PSP ad hoc session. Read `ADHOC_MODE.md` (the spec), `STATUS.md` (RESUME POINT first), `HANDOFF.md`, `AGENTS.md`, `ARCHITECTURE.md`.

First check `STATUS.md`: if cloud sync, offline merge or per-user undo is not working yet, tell me and finish those first. Otherwise proceed.

Build in this order, one mode at a time, committing after each (`H<n>: <summary>`):
1. **Transport abstraction + `adhocProvider.ts`**: the Yjs sync protocol (y-protocols sync step 1/2/update + awareness) over a generic `Transport`, multi-peer, no echo loops. Keep the existing cloud WebSocket provider working; update the status chip to show Cloud / Ad Hoc (n peers) / Offline.
2. **Mode A:** BroadcastChannel transport for same-device tabs. Verify with the server stopped and Wi-Fi off.
3. **Mode B:** `npm run host`: Node server that serves the built app plus y-websocket on the LAN IP, exposes `/api/info`, and shows a QR code + URL in the "Host session" UI. Clients in Ad Hoc mode connect to the host over the local network. Verify using a phone hotspot with mobile data off if I can test it; otherwise two machines on the same router.
4. **Ad Hoc panel UI:** Host / Join / Same-device tabs, peer list, clear error messages, small PSP-style "Ad Hoc Mode" badge.
5. **Mode C (only if time/tokens allow):** WebRTC DataChannel with `iceServers: []`, manual signaling through QR code and copy-paste fallback (wait for ICE gathering to complete before showing the code). Keep to 2 devices; mesh relay is a stretch.
6. **Tests/verification:** extend `TESTING.md` suites with two peers syncing through an in-memory transport (offline same-note/same-box edits, per-user undo, hash equality); run the `ADHOC_MODE.md` verification list.

Rules: Yjs stays the single source of truth; the same document and merge logic is used for every transport; undo stays per-user (remote updates never use the local origin); don't claim anything not verified (browsers cannot create Wi-Fi ad hoc networks; devices must share a local network, so state that in the UI and README). Record real test results, and which networks failed, in `STATUS.md`.

After each step: typecheck, run tests, commit, and rewrite the RESUME POINT in `STATUS.md` (my tokens may run out and another agent will continue). Start with step 1.
