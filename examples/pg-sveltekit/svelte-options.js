// Svelte compiler options shared by vite.config.ts and eslint.config.js.
// SvelteKit 3 no longer reads `svelte.config.js`, so this is a plain module.

/** @type {import('@sveltejs/vite-plugin-svelte').Options['dynamicCompileOptions']} */
export const dynamicCompileOptions = ({ filename }) =>
	filename.includes('node_modules') ? undefined : { runes: true };
