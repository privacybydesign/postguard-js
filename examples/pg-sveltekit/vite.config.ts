import adapter from '@sveltejs/adapter-auto';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import wasm from 'vite-plugin-wasm';
import { dynamicCompileOptions } from './svelte-options.js';

export default defineConfig({
	plugins: [
		sveltekit({
			// adapter-auto only supports some environments, see https://svelte.dev/docs/kit/adapter-auto for a list.
			// If your environment is not supported, or you settled on a specific environment, switch out the adapter.
			// See https://svelte.dev/docs/kit/adapters for more information about adapters.
			adapter: adapter(),
			// SvelteKit 3 dropped the built-in `$lib`; this alias keeps existing imports working.
			alias: { $lib: 'src/lib', '$lib/*': 'src/lib/*' },
			dynamicCompileOptions
		}),
		wasm()
	],
	build: {
		target: 'esnext'
	}
});
