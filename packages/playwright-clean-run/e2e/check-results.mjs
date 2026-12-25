/**
 * Judges a run of `clean-run.spec.ts` by the JSON report of Playwright: a test that has to fail counts only if it fails
 * for the stated reason and names nothing else, and every test has to run as often as asked for.
 */
import {
  runsOf,
} from '../../../scripts/packed-e2e.mjs';

/**
 * @typedef {object} CleanRunCase a test of `clean-run.spec.ts` and how it has to end
 * @property {string} title title of the test
 * @property {string} [project] project it runs in, `chromium` without it
 * @property {number} [specFiles] how many spec files have the test, 1 without it
 * @property {string} [status] status of its result, `passed` without it
 * @property {number} [ignored] entries the test has to report as ignored; without it, it may report none
 * @property {string[]} [message] lines the message of the test has to start with; without it, the test may have no error
 */

/**
 * What is wrong with one result of a test
 *
 * @param {import('../../../scripts/packed-e2e.mjs').Run} run result of the test
 * @param {CleanRunCase} cleanRunCase how it has to end
 * @returns {string[]} failures
 */
function runFailures(run, {status = 'passed', message = [], ignored = 0}) {
  const failures = run.status === status ? [] : [`${run.status}, but has to end as ${status}`];
  const expected = message.join('\n');
  // Without lines to expect, any message is one too many
  if (expected === '' ? run.message !== '' : !`${run.message}\n`.startsWith(`${expected}\n`)) {
    failures.push(`the message is not ${JSON.stringify(expected)}, but ${JSON.stringify(run.message)}`);
  }

  const expectedReports = ignored === 0 ? [] : [`${ignored} entries ignored`];
  const reports = run.annotations.filter(({type}) => type === 'clean-run-ignored').map(({description = ''}) => description);
  if (reports.join('\n') !== expectedReports.join('\n')) {
    failures.push(`the ignored entries are not ${JSON.stringify(expectedReports)}, but ${JSON.stringify(reports)}`);
  }

  return failures;
}

/**
 * What is wrong with the lines that say how many entries were ignored, one per run of a test that ignores any
 *
 * @param {string} output what Playwright printed
 * @param {{cases: CleanRunCase[], repeatEach: number}} expectation cases and how often each runs
 * @returns {string[]} failures
 */
function printedFailures(output, {cases, repeatEach}) {
  const expected = cases.filter(({ignored = 0}) => ignored > 0)
    .flatMap(({ignored, specFiles = 1}) => Array.from({length: repeatEach * specFiles}, () => `${ignored} entries ignored`));
  const printed = [...output.matchAll(/] (\d+ entries ignored)\s*$/gm)].map(([, line]) => line);
  return printed.toSorted().join('\n') === expected.toSorted().join('\n') ? [] : [`printed ${JSON.stringify(printed)} instead of ${JSON.stringify(expected)}`];
}

/**
 * Judge the runs of all cases
 *
 * @param {import('../../../scripts/packed-e2e.mjs').Report} report JSON report of Playwright
 * @param {{cases: CleanRunCase[], secrets: string[], repeatEach: number, output: string}} expectation cases, what only the pages may hold, how often each test runs, and what Playwright printed
 * @returns {import('../../../scripts/packed-e2e.mjs').Verdict} what is wrong, and how many runs of each case ended as expected
 */
export function checkResults(report, {cases, secrets, repeatEach, output}) {
  const runs = report.suites.flatMap(suite => runsOf(suite));
  const labels = new Set(cases.map(({title, project = 'chromium'}) => `${title} [${project}]`));
  const failures = [
    ...report.errors.map(({message}) => `Playwright reported an error outside of the tests: ${message}`),
    ...runs.map(({title, projectName}) => `${title} [${projectName}]`).filter(label => !labels.has(label)).map(label => `${label}: not expected by any case`),
    ...(secrets.length === 0 ? ['no secret to look for, so nothing shows that they are masked'] : []),
  ];
  failures.push(...printedFailures(output, {cases, repeatEach}));
  const counts = [];

  for (const cleanRunCase of cases) {
    const {title, project = 'chromium', specFiles = 1, status = 'passed'} = cleanRunCase;
    const expected = repeatEach * specFiles;
    const label = `${title} [${project}]`;
    const results = runs.filter(run => run.title === title && run.projectName === project).map(run => runFailures(run, cleanRunCase));
    if (results.length !== expected) {
      failures.push(`${label}: ${results.length} result(s) instead of ${expected}`);
    }

    failures.push(...results.flat().map(failure => `${label}: ${failure}`));
    counts.push(`${label}: ${results.filter(result => result.length === 0).length}/${expected} ${status} as expected`);
  }

  const sources = Object.entries({'output of Playwright': output, 'JSON report': JSON.stringify(report)});
  // A failure names a secret by its position, as it is printed
  failures.push(...secrets.flatMap((secret, index) => sources.filter(([, text]) => text.includes(secret)).map(([source]) => `the ${source} holds secret ${index + 1}`)));
  return {failures, counts};
}
