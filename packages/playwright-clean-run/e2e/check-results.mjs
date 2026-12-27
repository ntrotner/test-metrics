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
 * @property {string[]} [observed] lines of the entries the test has to report as observed; without it, it may report none
 * @property {string[]} [message] lines the message of the test has to start with; without it, the test may have no error
 */

/**
 * First line of the report of a test that observes its new entries
 *
 * @param {string[]} observed lines of the entries
 */
const observedHeader = observed => `New entries observed (${observed.length}), not failing the test:`;

/**
 * What is wrong with the annotations of one type
 *
 * @param {import('../../../scripts/packed-e2e.mjs').Run} run result of the test
 * @param {string} kind which entries they report, also the end of their type
 * @param {string[]} expected descriptions the test has to have
 * @returns {string[]} failures
 */
function annotationFailures(run, kind, expected) {
  const reports = run.annotations.filter(({type}) => type === `clean-run-${kind}`).map(({description = ''}) => description);
  return JSON.stringify(reports) === JSON.stringify(expected) ? [] : [`the ${kind} entries are not ${JSON.stringify(expected)}, but ${JSON.stringify(reports)}`];
}

/**
 * What is wrong with one result of a test
 *
 * @param {import('../../../scripts/packed-e2e.mjs').Run} run result of the test
 * @param {CleanRunCase} cleanRunCase how it has to end
 * @returns {string[]} failures
 */
function runFailures(run, {status = 'passed', message = [], ignored = 0, observed = []}) {
  const failures = run.status === status ? [] : [`${run.status}, but has to end as ${status}`];
  const expected = message.join('\n');
  // Without lines to expect, any message is one too many
  if (expected === '' ? run.message !== '' : !`${run.message}\n`.startsWith(`${expected}\n`)) {
    failures.push(`the message is not ${JSON.stringify(expected)}, but ${JSON.stringify(run.message)}`);
  }

  return [
    ...failures,
    ...annotationFailures(run, 'ignored', ignored === 0 ? [] : [`${ignored} entries ignored`]),
    ...annotationFailures(run, 'observed', observed.length === 0 ? [] : [[observedHeader(observed), ...observed.map(entry => `  ${entry}`)].join('\n')]),
  ];
}

/**
 * What is wrong with the lines of one report, which every run of a test that has it prints once
 *
 * @param {string} output what Playwright printed
 * @param {RegExp} pattern finds the lines, with the text after the log level as its group
 * @param {{lineOf: (cleanRunCase: CleanRunCase) => string | undefined, cases: CleanRunCase[], repeatEach: number}} expectation line a case prints, if any, the cases and how often each runs
 * @returns {string[]} failures
 */
function printedFailures(output, pattern, {lineOf, cases, repeatEach}) {
  const expected = cases.flatMap(cleanRunCase => {
    const line = lineOf(cleanRunCase);
    return line === undefined ? [] : Array.from({length: repeatEach * (cleanRunCase.specFiles ?? 1)}, () => line);
  });
  const printed = [...output.matchAll(pattern)].map(([, line]) => line);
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
  failures.push(
    ...printedFailures(output, /] (\d+ entries ignored)\s*$/gm, {
      lineOf: ({ignored = 0}) => ignored === 0 ? undefined : `${ignored} entries ignored`, cases, repeatEach,
    }),
    ...printedFailures(output, /] (New entries observed \(\d+\), not failing the test:)\s*$/gm, {
      lineOf: ({observed = []}) => observed.length === 0 ? undefined : observedHeader(observed), cases, repeatEach,
    }),
  );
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
