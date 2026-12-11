/**
 * The checker behind sdk-canary.yml's `report` job (postguard-js#283): it reads
 * the canary's job results and writes the findings the file-issues action files.
 * The CLI cases spawn `node`, which every lane that runs this suite sets up.
 */

import { spawnSync } from 'child_process';
import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { afterAll, describe, expect, it } from 'vitest';

import { canaryFindings } from '../scripts/lib/sdk-canary.mjs';

const URL_OF_WORKFLOW = 'https://github.com/o/r/actions/workflows/sdk-canary.yml';

const needs = (results: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(results).map(([job, result]) => [job, { result, outputs: {} }])
  );

const GREEN = { scope: 'success', 'pg-manual': 'success', 'pg-dotnet': 'success' };

describe('canaryFindings', () => {
  it('files nothing when every job succeeded, so the action closes the canary issue', () => {
    const { code, findings } = canaryFindings(needs(GREEN), URL_OF_WORKFLOW);
    expect(code).toBe(0);
    expect(findings).toEqual([]);
  });

  it('files one finding under a fixed key that names the failed jobs', () => {
    const { code, findings } = canaryFindings(
      needs({ ...GREEN, 'pg-manual': 'failure' }),
      URL_OF_WORKFLOW
    );
    expect(code).toBe(1);
    expect(findings).toHaveLength(1);
    expect(findings[0].key).toBe('sdk-canary');
    expect(findings[0].title).toBe('SDK canary failed against the latest published SDKs');
    expect(findings[0].body).toContain('- `pg-manual`');
    expect(findings[0].body).not.toContain('- `pg-dotnet`');
    expect(findings[0].body).toContain(URL_OF_WORKFLOW);
  });

  it('gives the same body for the same failures, whatever order the jobs come in', () => {
    const one = canaryFindings(
      needs({ 'pg-dotnet': 'failure', scope: 'success', 'pg-manual': 'failure' }),
      URL_OF_WORKFLOW
    );
    const other = canaryFindings(
      needs({ 'pg-manual': 'failure', 'pg-dotnet': 'failure', scope: 'success' }),
      URL_OF_WORKFLOW
    );
    expect(other.findings).toEqual(one.findings);
    expect(one.findings[0].body).toMatch(/- `pg-dotnet`\n- `pg-manual`/);
  });

  it('names no run in the body, so a repeat failure does not comment again', () => {
    const { findings } = canaryFindings(needs({ ...GREEN, scope: 'failure' }), URL_OF_WORKFLOW);
    expect(findings[0].body).not.toMatch(/actions\/runs\//);
  });

  it('still files a failure when another job was cancelled', () => {
    const { code, findings } = canaryFindings(
      needs({ scope: 'success', 'pg-manual': 'failure', 'pg-dotnet': 'cancelled' }),
      URL_OF_WORKFLOW
    );
    expect(code).toBe(1);
    expect(findings[0].body).toContain('- `pg-manual`');
    expect(findings[0].body).not.toContain('pg-dotnet`');
  });

  it('is undetermined when no job failed but one did not succeed', () => {
    for (const result of ['cancelled', 'skipped']) {
      const { code, findings } = canaryFindings(
        needs({ ...GREEN, 'pg-dotnet': result }),
        URL_OF_WORKFLOW
      );
      expect(code, result).toBe(2);
      expect(findings, result).toEqual([]);
    }
  });

  it('is undetermined when the results cannot be read', () => {
    for (const input of [undefined, null, 'not json', [], {}, { scope: {} }]) {
      const { code, findings } = canaryFindings(input, URL_OF_WORKFLOW);
      expect(code, JSON.stringify(input)).toBe(2);
      expect(findings).toEqual([]);
    }
  });
});

describe('scripts/sdk-canary.mjs', () => {
  const script = fileURLToPath(new URL('../scripts/sdk-canary.mjs', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'pg-sdk-canary-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const run = (env: Record<string, string>, args = ['--findings', join(dir, 'findings.json')]) => {
    rmSync(join(dir, 'findings.json'), { force: true });
    const { status } = spawnSync('node', [script, ...args], {
      env: { PATH: process.env.PATH ?? '', ...env },
      encoding: 'utf8',
    });
    let written: unknown = null;
    try {
      written = JSON.parse(readFileSync(join(dir, 'findings.json'), 'utf8'));
    } catch {
      // not written
    }
    return { status, written };
  };

  it('writes [] and exits 0 when the canary passed', () => {
    expect(run({ NEEDS: JSON.stringify(needs(GREEN)) })).toEqual({ status: 0, written: [] });
  });

  it('writes the finding and exits 1 when a job failed', () => {
    const { status, written } = run({
      NEEDS: JSON.stringify(needs({ ...GREEN, 'pg-dotnet': 'failure' })),
      GITHUB_SERVER_URL: 'https://github.com',
      GITHUB_REPOSITORY: 'o/r',
    });
    expect(status).toBe(1);
    expect(written).toEqual(
      canaryFindings(needs({ ...GREEN, 'pg-dotnet': 'failure' }), URL_OF_WORKFLOW).findings
    );
  });

  it('writes [] and exits 2 when NEEDS is missing or not JSON', () => {
    expect(run({})).toEqual({ status: 2, written: [] });
    expect(run({ NEEDS: '{' })).toEqual({ status: 2, written: [] });
  });

  it('exits 2 when called without --findings', () => {
    expect(run({ NEEDS: JSON.stringify(needs(GREEN)) }, []).status).toBe(2);
  });
});
