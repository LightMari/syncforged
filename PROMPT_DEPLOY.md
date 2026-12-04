# Prompt — prepare SyncForge for deployment

Paste into Antigravity (or opencode if tokens ran out).

---

Read `DEPLOY.md` and `STATUS.md` (RESUME POINT first). Do Section 1 ("Code prep") now: server listens on `process.env.PORT` (default 1234) at `0.0.0.0`; `start` script and server dependencies in `dependencies`; client reads `import.meta.env.VITE_WS_URL` with a localhost fallback; `.env.example`; optional `/health` endpoint; remove hardcoded localhost; confirm `npm run build` and `npm run preview` work and that the production build still syncs with the local server; add a short "Deploy" section to the README pointing to `DEPLOY.md`.

Do NOT touch Yjs, sync, or undo logic beyond reading the server URL. Report exactly which checklist items you verified and which you could not (I will do the Render and Vercel steps myself). Commit as `D<n>: <summary>` and update the RESUME POINT in `STATUS.md`.
