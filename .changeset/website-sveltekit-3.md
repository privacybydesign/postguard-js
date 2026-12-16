---
"postguard-website": patch
---

Move to SvelteKit 3 to close the SvelteKit advisories that have no 2.x fix (GHSA-3r8g-jcqq-3p5j, GHSA-6cf5-gc4q-fm3x, GHSA-pfhg-q3qv-9q6r, GHSA-27mw-82g8-phjj).

Nothing changes for visitors: the generated links and prerendered pages are the same. The configuration that was in `svelte.config.js` is now passed to `sveltekit(...)` in `vite.config.ts`, `$app/environment` became `$app/env`, and `resolve()` calls use the route and pathname forms SvelteKit 3 types.
