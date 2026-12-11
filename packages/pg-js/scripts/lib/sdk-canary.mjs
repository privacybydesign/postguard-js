// Turns the job results of .github/workflows/sdk-canary.yml into the findings
// file the file-issues action reads (postguard-js#283). Pure: ../sdk-canary.mjs
// is the CLI the workflow's `report` job runs, ../../tests/sdk-canary.test.ts
// the test.
//
// Exit contract:
//   0  every job succeeded: no findings, so the action closes the canary issue
//   1  a job failed: one finding, under a fixed key, naming the failed jobs
//   2  no job failed, but one did not succeed either (cancelled, skipped), or
//      the results could not be read: no findings, and the action leaves the
//      canary issue as it is
//
// The body names no run, so a run that fails the same way as the last one does
// not comment again. It links the workflow's run list instead.

/**
 * @param {unknown} needs the parsed `toJSON(needs)` of the `report` job
 * @param {string} workflowUrl the workflow's page, linked from the body
 * @returns {{ code: 0 | 1 | 2, report: string, findings: Array<{ key: string, title: string, body: string }> }}
 */
export function canaryFindings(needs, workflowUrl) {
  const entries =
    needs !== null && typeof needs === 'object' && !Array.isArray(needs)
      ? Object.entries(needs)
      : [];
  const results = entries.map(([job, value]) => [job, value?.result]);
  if (results.length === 0 || results.some(([, result]) => typeof result !== 'string')) {
    return {
      code: 2,
      report: `sdk-canary: could not read the job results from ${JSON.stringify(needs)}`,
      findings: [],
    };
  }

  const failed = results.filter(([, result]) => result === 'failure').map(([job]) => job);
  failed.sort();
  if (failed.length > 0) {
    return {
      code: 1,
      report: `sdk-canary: failed: ${failed.join(', ')}`,
      findings: [
        {
          key: 'sdk-canary',
          title: 'SDK canary failed against the latest published SDKs',
          body: [
            'The canary built the examples that track a **published** PostGuard SDK against ' +
              'the latest release of it, and these jobs failed:',
            '',
            ...failed.map((job) => `- \`${job}\``),
            '',
            `Their logs are in the latest run of [\`sdk-canary.yml\`](${workflowUrl}).`,
            '',
            'This does not affect `main`: those examples build from pinned versions there, and ' +
              'the two examples on `workspace:*` are covered by `examples.yml` instead. It means ' +
              'a published SDK has moved ahead of what an example uses.',
            '',
            'Either update the affected example, or pin it deliberately and record why. If ' +
              '`scope` is what failed, an example consuming a published SDK has no job in ' +
              '`sdk-canary.yml` and is getting no drift cover.',
          ].join('\n'),
        },
      ],
    };
  }

  const unfinished = results.filter(([, result]) => result !== 'success');
  if (unfinished.length > 0) {
    return {
      code: 2,
      report: `sdk-canary: no job failed, but not every job succeeded: ${unfinished
        .map(([job, result]) => `${job} ${result}`)
        .join(', ')}`,
      findings: [],
    };
  }

  return {
    code: 0,
    report: `sdk-canary: every job succeeded: ${results.map(([job]) => job).join(', ')}`,
    findings: [],
  };
}
