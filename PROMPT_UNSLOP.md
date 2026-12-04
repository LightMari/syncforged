# Prompt — unslop the SyncForge UI (Antigravity first; opencode if tokens ran out)

Skill source: https://github.com/heydamir/unslop (CC BY 4.0, credit Damir Sokolovsky @heydamir and link the repo in the README).

## 1. Install the skill (run in the project root)
```
git clone https://github.com/heydamir/unslop /tmp/unslop
mkdir -p .agents/skills && cp -r /tmp/unslop/skills/unslop .agents/skills/unslop
```
Antigravity picks up skills from `.agents/skills/` inside the project (or globally from `~/.gemini/config/skills/`). **opencode:** the same folder works if opencode loads it; if it doesn't auto-detect it, the prompt below tells it to read `.agents/skills/unslop/SKILL.md` directly, so it works either way.

Optional (only if you want screenshots / the story video for the pitch): `npm i -D playwright && npx playwright install chromium` (the video also needs ffmpeg).

## 2. Paste this prompt

---

Use the **unslop** skill (`.agents/skills/unslop/SKILL.md`; read it fully, and follow its audit → direction → passes order) to turn the SyncForge UI from AI-looking into a professional, designed interface.

First read `DESIGN_BRIEF.md` (product, character, direction, scope, hard constraints), `STATUS.md` (RESUME POINT first) and `AGENTS.md`.

Process:
1. **Audit:** run the app (`npm run dev:all`), look at the real screens (and take screenshots if Playwright is installed), and list every sign of slop and where it lives, including the PixiJS canvas chrome (grid, selection handles, note colors, cursors).
2. **Direction:** propose the direction from `DESIGN_BRIEF.md` in at most 15 lines (character, palette with hex values, type, icon set, signature detail). **Stop and wait for my OK** before editing; I may steer it.
3. **Passes** in the skill's order: spacing → color → icons → copy → type → layout → details → motion, applying the changes through a small set of design tokens (CSS variables / a `tokens.ts` shared with the Pixi code) so the Pixi canvas and the DOM panels match.
4. **Verify:** two browser windows, all tools and shortcuts still work, offline/online chip still correct, then re-run "Spawn 500 objects" and record the real FPS before/after in `STATUS.md`. If FPS dropped, remove the cause (filters/shadows/blur) rather than keep it.

Hard rules: UI/styling layer only. Do NOT modify Yjs logic, `schema.ts`, sync, undo or tests. No emoji icons, no gradient/glow/glass effects, one accent color. Don't add paid image generation or new dependencies besides an icon set (lucide) and a font (Inter or Geist, self-hosted or via a package so it works offline: **no CDN fonts**, because the app must load without internet).

Commit after each pass as `U<n>: <summary>` and rewrite the RESUME POINT in `STATUS.md` after every pass (my tokens may run out and another agent will continue). Start with the audit.
