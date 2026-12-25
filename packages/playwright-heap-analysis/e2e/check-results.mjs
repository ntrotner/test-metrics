/**
 * Judges a run of `heap.spec.ts` by the JSON report of Playwright and the files the check left behind: a test that has
 * to fail counts only if it fails for the stated reason, and every test has to run as often as asked for.
 */
import fs from 'node:fs';
import path from 'node:path';

/**
 * Permissions of the snapshots and the manifest: only the owner may read them
 */
const privateMode = '600';

/**
 * Fields of the manifest, so nothing of the page gets added to it unnoticed
 */
const manifestFields = 'name, repetitions, browserVersion';

/**
 * @typedef {object} HeapCase a test of `heap.spec.ts` and how it has to end
 * @property {string} title title of the test
 * @property {string[]} projects projects the test runs in
 * @property {string[]} files sorted files the check leaves in the output folder of the test
 * @property {RegExp[]} [reasons] what the message of the failed test has to match; without it, the test has to pass
 * @property {string[]} [secrets] data of the page that only its snapshots may hold
 */

/**
 * @typedef {{message?: string}} ReportError
 * @typedef {{status: string, errors: ReportError[]}} ReportResult
 * @typedef {{projectName: string, annotations: Array<{type: string, description?: string}>, results: ReportResult[]}} ReportTest
 * @typedef {{title: string, specs?: Array<{title: string, tests: ReportTest[]}>, suites?: ReportSuite[]}} ReportSuite
 * @typedef {{errors: ReportError[], suites: ReportSuite[]}} Report the part of Playwright's JSON report that is judged
 * @typedef {{title: string, projectName: string, outputDir: string, status: string, message: string}} Run one result of a test
 */

/**
 * Every result in a suite and the suites in it
 *
 * @param {ReportSuite} suite suite of the report
 * @returns {Run[]} results in the order of the report
 */
function runsOf({specs = [], suites = []}) {
  const runs = specs.flatMap(({title, tests}) => tests.flatMap(({projectName, annotations, results}) => results.map(({status, errors}) => ({
    title,
    projectName,
    outputDir: annotations.find(({type}) => type === 'outputDir')?.description ?? '',
    status,
    message: errors.map(error => error.message ?? '').join('\n'),
  }))));
  return [...runs, ...suites.flatMap(suite => runsOf(suite))];
}

/**
 * What is wrong with the way a test ended
 *
 * @param {Run} run result of the test
 * @param {HeapCase} heapCase how it has to end
 * @returns {string[]} failures
 */
function outcomeFailures({status, message}, {reasons}) {
  const expected = reasons === undefined ? 'passed' : 'failed';
  if (status !== expected) {
    return [`${status}, but has to end as ${expected}${message === '' ? '' : `: ${message}`}`];
  }

  return (reasons ?? []).filter(reason => !reason.test(message)).map(reason => `the message does not match ${reason}: ${message}`);
}

/**
 * Whether the secrets of a page stay in its snapshots; a failure names a secret by its position
 *
 * @param {Map<string, string>} contents content of each file of the check
 * @param {string[]} secrets data of the page
 * @returns {string[]} failures
 */
function secretFailures(contents, secrets) {
  const [snapshots, others] = [true, false].map(isSnapshot => [...contents].filter(([file]) => file.endsWith('.heapsnapshot') === isSnapshot));
  return secrets.flatMap((secret, index) => [
    ...(snapshots.some(([, content]) => content.includes(secret)) ? [] : [`no snapshot holds secret ${index + 1}, so its absence elsewhere proves nothing`]),
    ...others.filter(([, content]) => content.includes(secret)).map(([file]) => `${file} holds secret ${index + 1}`),
  ]);
}

/**
 * What is wrong with the files a check left in the output folder of its test
 *
 * @param {string} outputDir output folder of the test
 * @param {HeapCase} heapCase files and secrets to expect
 * @returns {string[]} failures
 */
function fileFailures(outputDir, {files, secrets = []}) {
  // Playwright adds files of its own, e.g. the trace
  const written = fs.existsSync(outputDir) ? fs.readdirSync(outputDir).filter(file => /\.heapsnapshot$|-manifest\.json$/.test(file)).toSorted() : [];
  if (written.join(', ') !== files.join(', ')) {
    return [`wrote ${written.join(', ') || 'no files'} instead of ${files.join(', ')}`];
  }

  const failures = written.flatMap(file => {
    const mode = (fs.statSync(path.join(outputDir, file)).mode % 0o1000).toString(8);
    return mode === privateMode ? [] : [`${file} has the mode ${mode} instead of ${privateMode}`];
  });
  for (const file of written.filter(name => name.endsWith('.json'))) {
    const fields = Object.keys(JSON.parse(fs.readFileSync(path.join(outputDir, file), 'utf8'))).join(', ');
    if (fields !== manifestFields) {
      failures.push(`${file} holds ${fields} instead of ${manifestFields}`);
    }
  }

  if (secrets.length > 0) {
    const contents = new Map(written.map(file => [file, fs.readFileSync(path.join(outputDir, file), 'utf8')]));
    failures.push(...secretFailures(contents, secrets));
  }

  return failures;
}

/**
 * Judge the runs of all cases
 *
 * @param {Report} report JSON report of Playwright
 * @param {{cases: HeapCase[], repeatEach: number, output: string}} expectation cases, how often each runs per project, and what Playwright printed
 * @returns {{failures: string[], counts: string[]}} what is wrong, and how many runs of each case ended as expected
 */
export function checkResults(report, {cases, repeatEach, output}) {
  const runs = report.suites.flatMap(suite => runsOf(suite));
  const failures = report.errors.map(({message}) => `Playwright reported an error outside of the tests: ${message}`);
  const counts = [];

  for (const heapCase of cases) {
    for (const project of heapCase.projects) {
      const label = `${heapCase.title} [${project}]`;
      const results = runs.filter(({title, projectName}) => title === heapCase.title && projectName === project);
      if (results.length !== repeatEach) {
        failures.push(`${label}: ${results.length} result(s) instead of ${repeatEach}`);
      }

      const failuresPerRun = results.map(run => [...outcomeFailures(run, heapCase), ...fileFailures(run.outputDir, heapCase)]);
      failures.push(...failuresPerRun.flat().map(failure => `${label}: ${failure}`));
      const asExpected = failuresPerRun.filter(runFailures => runFailures.length === 0).length;
      counts.push(`${label}: ${asExpected}/${repeatEach} ${heapCase.reasons === undefined ? 'passed' : 'failed for the stated reason'}`);
    }

    const reportText = JSON.stringify(report);
    for (const [index, secret] of (heapCase.secrets ?? []).entries()) {
      failures.push(...Object.entries({'output of Playwright': output, 'JSON report': reportText})
        .filter(([, text]) => text.includes(secret))
        .map(([source]) => `${heapCase.title}: the ${source} holds secret ${index + 1}`));
    }
  }

  const unknownRuns = runs.filter(({title, projectName}) => !cases.some(heapCase => heapCase.title === title && heapCase.projects.includes(projectName)));
  failures.push(...unknownRuns.map(({title, projectName}) => `${title} [${projectName}]: not expected by any case`));
  return {failures, counts};
}
