import { defineEnvVars } from '@sveltejs/kit/env';

// Every variable is optional: `src/lib/config.ts` supplies the defaults. A
// schema function that returns its input is what makes a variable optional —
// without a schema SvelteKit requires the variable to be set.
const optional = (value: string | undefined) => value;

export const variables = defineEnvVars({
	PUBLIC_APP_NAME: { public: true, schema: optional },
	PUBLIC_PKG_URL: { public: true, schema: optional },
	PUBLIC_CRYPTIFY_URL: { public: true, schema: optional },
	PUBLIC_DOWNLOAD_URL: { public: true, schema: optional }
});
