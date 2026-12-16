import adapter from '@sveltejs/adapter-static'
import { sveltekit } from '@sveltejs/kit/vite'
import { mdsvex } from 'mdsvex'
import { sveltePreprocess } from 'svelte-preprocess'
import type { Plugin, UserConfig } from 'vite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// VITE_APP_VERSION comes from this package's version, which changesets maintains.
// It used to live in `.env`, rewritten by release-please's `extra-files` — that
// substitution silently never fired, so every build since 1.0.0 reported
// APP_VERSION="1.0.0" to GlitchTip and in crash reports. Reading package.json
// here keeps one source of truth. `??=` so an explicit env var still wins.
const pkg = JSON.parse(
    readFileSync(
        fileURLToPath(new URL('./package.json', import.meta.url)),
        'utf8'
    )
) as { version: string }
process.env.VITE_APP_VERSION ??= pkg.version

// Matches the `+page.svelte` components inside the `/debug/*` route group, e.g.
// `src/routes/(app)/debug/qr/+page.svelte`. The path separator is normalised to
// `/` first so the pattern also works on Windows.
const DEBUG_PAGE_RE = /\/routes\/\(app\)\/debug\/.*\+page\.svelte$/

// Build-time exclusion of the `/debug/*` route group.
//
// The debug pages are developer-only fixtures. A runtime `dev` redirect in
// `(app)/debug/+layout.svelte` keeps them unreachable in production, but the
// page components (and their heavy imports, console.log calls, mock data, …)
// were still compiled into the production bundle. During `vite build` this
// plugin replaces the source of every debug `+page.svelte` with an empty
// component before the Svelte compiler sees it, so none of that code ships.
//
// In `vite dev`/`vite preview` of a dev build nothing is touched, so the pages
// remain fully usable while developing. The `+layout.svelte` redirect is kept
// as a second line of defence for anyone navigating to `/debug/*` in prod.
function excludeDebugRoutesInProduction(): Plugin {
    let isBuild = false
    return {
        name: 'exclude-debug-routes-in-production',
        // Run before the Svelte plugin so it compiles our stub, not the original.
        enforce: 'pre',
        configResolved(resolved) {
            isBuild = resolved.command === 'build'
        },
        transform(_code, id) {
            if (!isBuild) return null
            const path = id.replace(/\\/g, '/').split('?')[0]
            if (!DEBUG_PAGE_RE.test(path)) return null
            return {
                code: '<!-- debug route excluded from production build -->\n',
                map: null,
            }
        },
    }
}

const config: UserConfig = {
    server: {
        fs: {
            allow: ['..'],
        },
        // Polling mode so Claude Code file changes are picked up by the HMR watcher
        watch: {
            usePolling: true,
            interval: 300,
        },
    },
    plugins: [
        excludeDebugRoutesInProduction(),
        // SvelteKit 3 no longer reads `svelte.config.js` (it fails the build if
        // the file exists); the former contents of that file are passed here.
        sveltekit({
            extensions: ['.svelte', '.svx'],
            // SvelteKit 3 dropped the built-in `$lib`; this alias keeps every
            // existing import working (it is the migration path the
            // `module_removed_lib` error itself suggests).
            alias: { $lib: 'src/lib', '$lib/*': 'src/lib/*' },
            preprocess: [sveltePreprocess(), mdsvex({ extensions: ['.svx'] })],
            adapter: adapter({ fallback: '200.html', precompress: false }),
            prerender: {
                entries: [
                    '/',
                    '/about',
                    '/addons',
                    '/privacy',
                    '/blog',
                    '/sitemap.xml',
                    '/robots.txt',
                ],
            },
        }),
    ],
}

export default config
