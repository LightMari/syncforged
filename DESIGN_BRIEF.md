# DESIGN_BRIEF — SyncForge (input for the unslop skill)

## Product (give this to the skill so its direction comes from the product)
SyncForge is an **offline-first, multiplayer design canvas** (think Figma / tldraw / Linear in spirit). Designers and product teams plan an app together on a shared board with frames, notes, shapes, arrows and text. It keeps working when the network drops and merges everyone's edits afterwards. The trust moment is **sync state and who else is here**.

## Character (what it should feel like)
Precise, calm, quiet, tool-like. The canvas is the hero; the UI recedes. Fast, dense, confident. It should look like software a design team pays for, not a template.

## Direction
- **Surfaces:** neutral grays (warm or cool, pick one), a near-white canvas and a slightly off-white panel in light theme; matching low-contrast dark theme. Light theme is the default (reads well on a projector).
- **Color:** ONE accent color for selection, primary actions and the "you" identity. Collaborator colors come from a small, tuned, evenly-lit palette used only for cursors, selection outlines and avatars. Status colors (online / syncing / offline) are semantic and used sparingly.
- **Type:** one family (Inter or Geist), 3–4 sizes, tabular numerals in the properties panel, sentence-case labels, no shouting caps.
- **Icons:** one consistent line-icon set (e.g. lucide), 16px grid, 1.5px stroke. **No emoji as icons.**
- **Spacing/shape:** 4px base grid, 8px rhythm in panels; 6–8px radius on controls, hairline 1px borders instead of heavy shadows; shadows only on floating elements (menus, toolbar).
- **Motion:** 100–160ms ease-out for hover/selection/panel changes; no bounce, no glow, no gradient washes.
- **Signature detail:** the **sync status** treatment: a small, precise status pill (Online / Syncing / Offline / Ad Hoc · n peers) with a subtle state change, and presence avatars stacked in the top bar. This is where the character lives.
- **Copy:** short, plain, specific. E.g. "Offline. Changes are saved on this device." not "Oops! You're offline 😢".

## Scope for the unslop pass
- Top bar, toolbar, properties panel, layers panel, status chip, Ad Hoc panel, dialogs, empty state, shortcut hints.
- **Canvas chrome rendered in PixiJS:** grid (quiet dots or lines), selection box and handles, frame labels, note default colors (a restrained pastel set), remote cursors and name tags, guides/snap lines.

## Hard constraints (do not break)
- Do NOT touch Yjs logic, `schema.ts`, sync, undo or the data flow. Visual/UI layer only (`src/ui`, `src/render` styling, CSS, `index.html`).
- Keep canvas performance: no per-frame filters/blurs/shadows on Pixi objects; 500 objects must still pan/zoom smoothly (re-run the Spawn 500 check after the pass and record the real FPS in `STATUS.md`).
- Keep every feature working; keep keyboard shortcuts and accessibility basics (focus rings, contrast ≥ 4.5:1 for text, 28px+ hit targets).
- Projector-readable: minimum 13px UI text, high enough contrast.

## Slop to remove (typical offenders, verify against the real screens)
Purple/blue gradients, glows and glassmorphism, emoji as icons, shouty or exclamatory copy, uneven spacing, rainbow accents, oversized rounded cards, heavy drop shadows, generic gradient buttons, inconsistent radii, decorative blobs.
