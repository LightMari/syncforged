# DEPLOY — SyncForge

Two parts, two hosts:

| Part | Host | Why |
|---|---|---|
| Client (Vite static build) | Vercel (or Netlify / Cloudflare Pages) | Free static hosting with HTTPS |
| Sync server (y-websocket, Node) | Render (or Railway / Fly.io) | Needs an always-on process with WebSockets; Vercel/Netlify serverless can't hold them |

> Not verified by the author: hosting dashboards change. If a menu differs, follow the platform's current docs. Agents: do the code prep in Section 1 and report what you actually ran.

## 1. Code prep (agent tasks)
- [x] `server/index.ts` listens on `process.env.PORT` (default `1234`) and host `0.0.0.0`.
- [x] `package.json` has `"start": "tsx server/index.ts"` and `tsx` (plus every server dependency) is in `dependencies`, not `devDependencies`.
- [x] Client reads the server URL from `import.meta.env.VITE_WS_URL`, falling back to `ws://localhost:1234` for local dev. No hardcoded `localhost` anywhere else.
- [x] Add `.env.example` with `VITE_WS_URL=wss://your-server.onrender.com`.
- [x] Optional: server `GET /health` returns `ok` (for host health checks and a keep-warm ping).
- [x] `npm run build && npm run preview` works locally.
- [x] Fonts and icons are bundled (no CDN), so the app also loads offline.
- [x] Commit and push to GitHub.

## 2. Deploy the sync server (Render)
1. Render → **New → Web Service** → connect the GitHub repo.
2. Runtime: Node. Build command: `npm install`. Start command: `npm run start`.
3. Health check path (optional): `/health`.
4. Deploy. Note the URL, e.g. `https://syncforge-server.onrender.com`.
5. The WebSocket URL is the same host with `wss://`: `wss://syncforge-server.onrender.com`.

(Railway/Fly: same idea, make sure the service listens on the `PORT` they provide.)

## 3. Deploy the client (Vercel)
1. Vercel → **Add New → Project** → import the same repo. Framework preset: Vite.
2. Build command `npm run build`, output directory `dist`.
3. Environment variable: `VITE_WS_URL=wss://syncforge-server.onrender.com` (set before building; Vite bakes it in at build time).
4. Deploy. Open `https://<your-app>.vercel.app/?room=demo`.

The client must use `wss://`, not `ws://`. Browsers block plain `ws://` from an HTTPS page (mixed content).

## 4. Smoke test on the live URLs
- [ ] Two windows on `?room=demo` sync create/move/delete
- [ ] "Go offline" in one window, edit, "Go online": changes merge, hash matches
- [ ] Per-user undo reverts only your own change
- [ ] Reload with the server asleep or stopped: the board loads from the device's IndexedDB
- [ ] Browser console shows no mixed-content or CORS errors

## 5. Known limits and demo-day advice
- **Cold start:** free Render services sleep after inactivity; the first connection can take 30–60 s. Open the server URL a few minutes before judging (or ping `/health`).
- **Server data:** free hosts may lose files on restart. Fine for a demo: each browser keeps its own copy in IndexedDB and re-syncs.
- **Ad Hoc mode** (local `http://` hosting) is a local-demo feature, not part of the hosted deployment.
- **Backup plan:** keep the local setup ready (`npm run dev:all`, two windows) and a recorded demo video. Venue Wi-Fi can fail.
- Don't commit secrets. Only `VITE_*` values are exposed to the browser, and none should be sensitive.

## 6. Troubleshooting
| Symptom | Likely cause / fix |
|---|---|
| Status stays "Offline" on the live site | `VITE_WS_URL` missing or `ws://` instead of `wss://`; redeploy the client after changing env vars |
| Works locally, fails live | Hardcoded `localhost` left in the client |
| Server crashes on start | `tsx`/dependencies in devDependencies, or not listening on `PORT` |
| Rooms don't match across users | Different `?room=` values; use the same URL |
| First load very slow | Cold start of the free server tier |
