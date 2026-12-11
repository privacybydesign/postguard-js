// The CLI for lib/sdk-canary.mjs, run by the `report` job of
// .github/workflows/sdk-canary.yml with that job's `toJSON(needs)` in NEEDS:
//
//   node scripts/sdk-canary.mjs --findings <path>
//
// Writes the findings to <path> and exits with the code in lib/sdk-canary.mjs's
// header; any error it did not expect is 2.

import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { canaryFindings } from './lib/sdk-canary.mjs';

try {
  const { values } = parseArgs({ options: { findings: { type: 'string' } } });
  if (!values.findings) throw new Error('usage: node scripts/sdk-canary.mjs --findings <path>');

  let needs;
  try {
    needs = JSON.parse(process.env.NEEDS ?? '');
  } catch {
    needs = process.env.NEEDS;
  }
  const server = process.env.GITHUB_SERVER_URL || 'https://github.com';
  const repo = process.env.GITHUB_REPOSITORY || 'privacybydesign/postguard-js';

  const { code, report, findings } = canaryFindings(
    needs,
    `${server}/${repo}/actions/workflows/sdk-canary.yml`
  );
  console.log(report);
  writeFileSync(values.findings, `${JSON.stringify(findings, null, 2)}\n`);
  process.exit(code);
} catch (err) {
  console.error(`sdk-canary: ${err.message}`);
  process.exit(2);
}
