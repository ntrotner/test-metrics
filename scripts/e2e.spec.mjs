import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  fileURLToPath,
} from 'node:url';
import {
  describe,
  it,
} from 'node:test';
import {
  checkConfigMetrics,
  checkEventLogs,
  checkExpectedChanges,
  checkExpectedFailure,
  checkExpectedMetrics,
  checkExpectedOutput,
  checkHistoryStoreRun,
  checkMarkReported,
  checkMergedShards,
  checkMetricNames,
  checkNoSnapshots,
  checkPublicDeclarations,
  checkSnapshots,
  declaredReports,
  expectedChanges,
  expectedFailures,
  expectedMarks,
  expectedMetricNames,
  expectedMetrics,
  expectedOutputs,
  expectedReports,
  expectedSnapshots,
  isAggregateReport,
  isPlaywrightResults,
  isStateComparisonReport,
  latestVersion,
  parseArguments,
  runEnvironment,
  schemaForReport,
  validateReport,
} from './e2e.mjs';

const exampleDir = fileURLToPath(new URL('../example/', import.meta.url));
const schemasDir = fileURLToPath(new URL('../packages/playwright-performance-reporter/schemas/', import.meta.url));
const readSchema = file => JSON.parse(fs.readFileSync(path.join(schemasDir, file), 'utf8'));
const results = titles => ({suites: [{title: 'shard.spec.ts', specs: titles.map(title => ({title})), suites: []}]});
const aggregateOf = titles => Object.fromEntries(titles.map((title, index) => [
  `case-${index}`,
  {TEST_CASE_PARENT: {name: `  > chromium > shard.spec.ts > ${title}`}},
]));
const shardRecord = (current, total = 2) => ({version: 2, shard: {current, total}});

/**
 * The shape of `example-json-aggregate.json` with one step whose stop metrics hold the given coverage keys
 *
 * @param {Record<string, unknown>} metric coverage keys of the step
 * @returns {Record<string, unknown>} parsed aggregate JSON
 */
const coverageAggregate = metric => ({
  'case-id': {
    'Load page with unused code': {
      name: 'Load page with unused code',
      startMetrics: [],
      stopMetrics: [{metricName: 'coverage', metric}],
    },
  },
});

/**
 * JSON aggregate of one test case with a test and a step entry
 *
 * @param {string} name name of the step entry
 */
function aggregateReport(name) {
  return JSON.stringify({case: {test: {name: 'Open the stars tab'}, step: {name}}});
}

/**
 * JSON aggregate report of the main config whose step "Open profile" carries the given snapshots on a stop metric
 *
 * @param {Record<string, unknown>} snapshots snapshots of the page target
 */
const aggregate = snapshots => JSON.stringify({
  'test-id': {
    TEST_CASE_PARENT: {
      name: ' > chromium > example.spec.ts > Navigate GitHub profile tabs', startMetrics: [], stopMetrics: [{metric: {}}], samplingMetrics: [],
    },
    'step-id': {
      name: 'Open profile', startMetrics: [{metric: {}}], stopMetrics: [{metric: {}}, {id: 'page', metric: {}, snapshots}], samplingMetrics: [],
    },
  },
});

/**
 * Temporary folder with the given event files
 *
 * @param {Record<string, string>} files content by file name
 */
function createEventLogs(files) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-event-logs-'));
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(directory, name), content);
  }

  return directory;
}

describe('e2e', () => {
  describe('parseArguments', () => {
    it('reads the Playwright version', () => {
      assert.deepEqual(parseArguments(['--playwright-version=1.50.0']), {playwrightVersion: '1.50.0', withDeps: false});
    });

    it('leaves the version open without the flag', () => {
      assert.deepEqual(parseArguments([]), {playwrightVersion: undefined, withDeps: false});
    });

    it('installs the system dependencies of the browser only with the flag', () => {
      assert.deepEqual(parseArguments(['--with-deps', '--playwright-version=latest']), {playwrightVersion: 'latest', withDeps: true});
    });

    it('rejects unknown arguments and an empty version', () => {
      assert.throws(() => parseArguments(['--version=1.50.0']), /Unknown argument --version=1.50.0/);
      assert.throws(() => parseArguments(['--playwright-version=']), /--playwright-version needs a value/);
    });
  });

  describe('latestVersion', () => {
    it('takes the newest of the versions npm lists for a range', () => {
      assert.equal(latestVersion('["1.9.0","1.50.0","1.58.2"]'), '1.58.2');
    });

    it('takes the version if npm lists a single one', () => {
      assert.equal(latestVersion('"1.58.2"'), '1.58.2');
    });
  });

  describe('expectedReports', () => {
    it('reads the report files of the presenters of the main config', () => {
      assert.deepEqual(expectedReports(path.join(exampleDir, 'playwright.config.ts')), [
        'example-chart-presenter.html',
        'example-comparison.html',
        'example-comparison.json',
        'example-csv.csv',
        'example-json-aggregate.json',
        'example-json-writer.json',
        'example-junit.xml',
        'example-otlp.json',
        'example-summary.md',
        'example-waterfall.html',
      ]);
    });

    it('reads the report files of the multi worker config', () => {
      assert.deepEqual(expectedReports(path.join(exampleDir, 'playwright.multi-worker.config.ts')), ['example-multi-worker.json']);
    });

    it('follows the local import of the options of the fixture mode config', () => {
      assert.deepEqual(expectedReports(path.join(exampleDir, 'playwright.fixture-mode.config.ts')), ['example-fixture-mode.json']);
    });

    it('follows the local import of the options of the budget failure config and reads its JSON results', () => {
      assert.deepEqual(expectedReports(path.join(exampleDir, 'playwright.budget-failure.config.ts')), [
        'example-budget-failure-comparison.html',
        'example-budget-failure-comparison.json',
        'example-budget-failure-junit.xml',
        'example-budget-failure-results.json',
        'example-budget-failure.json',
      ]);
    });

    it('follows the local import of the options of the unchecked budget config and reads its JSON results', () => {
      assert.deepEqual(expectedReports(path.join(exampleDir, 'playwright.budget-unchecked.config.ts')), [
        'example-budget-unchecked-results.json',
        'example-budget-unchecked-summary.md',
      ]);
    });

    it('follows the local import of the options of the passing budget configs and reads their JSON results', () => {
      assert.deepEqual(expectedReports(path.join(exampleDir, 'playwright.budget-partial.config.ts')), [
        'example-budget-partial-results.json',
        'example-budget-partial-summary.md',
      ]);
      assert.deepEqual(expectedReports(path.join(exampleDir, 'playwright.budget-clean.config.ts')), [
        'example-budget-clean-results.json',
        'example-budget-clean.json',
      ]);
    });

    it('follows the local import of the options of the app state config, without its committed baseline', () => {
      assert.deepEqual(expectedReports(path.join(exampleDir, 'playwright.app-state.config.ts')), ['example-state-comparison.json']);
    });
  });

  describe('checkExpectedChanges', () => {
    const config = 'playwright.app-state.config.ts';
    const expectation = expectedChanges[config];
    const changed = {'features.newCheckout': {before: 'false', after: 'true'}};

    it('passes a report that holds the seeded change', () => {
      const report = {entries: {'chromium > Check out :: Enable the new checkout': {added: {}, removed: {}, changed}}};
      assert.deepEqual(checkExpectedChanges(config, expectation, report), []);
    });

    it('fails a report without the seeded change or without a report', () => {
      const report = {entries: {'chromium > Check out': {added: {}, removed: {}, changed: {}}}};
      assert.deepEqual(checkExpectedChanges(config, expectation, report), [
        `${config}: ${expectation.report} has no changed path features.newCheckout`,
      ]);
      assert.deepEqual(checkExpectedChanges(config, expectation, undefined), [
        `${config}: ${expectation.report} has no changed path features.newCheckout`,
      ]);
    });
  });

  describe('isPlaywrightResults', () => {
    it('accepts results with or without counts', () => {
      assert.deepEqual([{stats: {expected: 1, unexpected: 0}}, {stats: {}}, {}].map(value => isPlaywrightResults(value)), [true, true, true]);
    });

    it('rejects anything whose counts cannot be read', () => {
      const values = [undefined, null, 'results', [], {stats: []}, {stats: 'none'}, {stats: {expected: '1'}}];
      assert.deepEqual(values.map(value => isPlaywrightResults(value)), [false, false, false, false, false, false, false]);
    });
  });

  describe('isStateComparisonReport', () => {
    it('accepts reports with or without entries and changes', () => {
      assert.deepEqual([{entries: {key: {changed: {}}}}, {entries: {key: {}}}, {}].map(value => isStateComparisonReport(value)), [true, true, true]);
    });

    it('rejects anything whose changed paths cannot be read', () => {
      const values = [undefined, null, [], {entries: []}, {entries: 'none'}, {entries: {key: null}}, {entries: {key: {changed: []}}}, {entries: {key: {changed: 'none'}}}];
      assert.deepEqual(values.map(value => isStateComparisonReport(value)), [false, false, false, false, false, false, false, false]);
    });
  });

  describe('checkExpectedFailure', () => {
    const config = 'playwright.budget-failure.config.ts';
    const expectation = expectedFailures[config];
    const logPrefix = '[PerformanceLogger] [2026-12-21T09:00:00.000Z] [error]';
    const staticViolation = `${logPrefix} Budget violation: metric "JSHeapUsedSize" = 9437184 > 1 (bytes) (test: "Render the page")`;
    const relativeViolation = `${logPrefix} Budget violation: metric "JSHeapUsedSize" = 9437184 > 2007432 (bytes) `
      + '(baseline 1338288 + 50% allowed, change +605.2%, median of 3 run(s) under "unthrottled") (test: "Render the page")';
    const staticAnnotation = '::error title=Budget violation::Budget violation: metric "JSHeapUsedSize" = 9437184 > 1 (bytes) (test: "Render the page")';
    const relativeAnnotation = '::error title=Budget violation::Budget violation: metric "JSHeapUsedSize" = 9437184 > 2007432 (bytes) '
      + '(baseline 1338288 + 50%25 allowed, change +605.2%25, median of 3 run(s) under "unthrottled") (test: "Render the page")';
    const logLines = `${staticViolation}\n${relativeViolation}`;
    const violation = `${logLines}\n${staticAnnotation}\n${relativeAnnotation}`;
    const [staticReason, relativeReason, staticAnnotationReason, relativeAnnotationReason] = expectation.reasons;
    const [[junitReport, junitPattern]] = Object.entries(expectation.reportContents);
    const junit = '<testcase classname="Render the page" name="Render the page" time="0.500">\n'
      + '  <failure message="Budget violation: metric &quot;JSHeapUsedSize&quot;" type="BudgetViolation">x</failure>\n</testcase>';
    const reports = {[junitReport]: junit};

    it('passes a run that the budget fails while every test passes', () => {
      assert.deepEqual(checkExpectedFailure(config, expectation, {
        status: 1, output: violation, results: {stats: {expected: 1, unexpected: 0}}, reports,
      }), []);
    });

    it('fails a run that passes', () => {
      assert.deepEqual(checkExpectedFailure(config, expectation, {
        status: 0, output: violation, results: {stats: {expected: 1, unexpected: 0}}, reports,
      }), [
        `${config}: Playwright exited with 0, but the run has to fail`,
      ]);
    });

    it('fails a run that fails without a budget violation', () => {
      assert.deepEqual(checkExpectedFailure(config, expectation, {
        status: 1, output: 'Error: no tests found', results: {stats: {expected: 1, unexpected: 0}}, reports,
      }), [
        `${config}: the output does not match ${staticReason}`,
        `${config}: the output does not match ${relativeReason}`,
        `${config}: the output does not match ${staticAnnotationReason}`,
        `${config}: the output does not match ${relativeAnnotationReason}`,
      ]);
    });

    it('fails a run that logs the violations without their GitHub Actions annotations', () => {
      assert.deepEqual(checkExpectedFailure(config, expectation, {
        status: 1, output: logLines, results: {stats: {expected: 1, unexpected: 0}}, reports,
      }), [
        `${config}: the output does not match ${staticAnnotationReason}`,
        `${config}: the output does not match ${relativeAnnotationReason}`,
      ]);
    });

    it('fails a run that annotates the violations without logging them', () => {
      assert.deepEqual(checkExpectedFailure(config, expectation, {
        status: 1, output: `${staticAnnotation}\n${relativeAnnotation}`, results: {stats: {expected: 1, unexpected: 0}}, reports,
      }), [
        `${config}: the output does not match ${staticReason}`,
        `${config}: the output does not match ${relativeReason}`,
      ]);
    });

    it('fails a run whose relative budget is skipped for lack of baseline runs', () => {
      const skipped = '[PerformanceLogger] Budget rule skipped: metric "JSHeapUsedSize" relative to the baseline has 0 of 3 required baseline run(s) under "unthrottled"';
      assert.deepEqual(checkExpectedFailure(config, expectation, {
        status: 1, output: `${staticViolation}\n${skipped}\n${staticAnnotation}`, results: {stats: {expected: 1, unexpected: 0}}, reports,
      }), [
        `${config}: the output does not match ${relativeReason}`,
        `${config}: the output does not match ${relativeAnnotationReason}`,
      ]);
    });

    it('fails a run with a failing test or without results', () => {
      assert.deepEqual(checkExpectedFailure(config, expectation, {
        status: 1, output: violation, results: {stats: {expected: 0, unexpected: 1}}, reports,
      }), [
        `${config}: 1 of 1 test(s) failed, but every test has to pass`,
      ]);
      assert.deepEqual(checkExpectedFailure(config, expectation, {
        status: 1, output: violation, results: undefined, reports,
      }), [
        `${config}: the JSON results of Playwright are missing`,
      ]);
    });

    it('fails a run whose JUnit report has no budget violation failure', () => {
      const passed = '<testcase classname="Render the page" name="Render the page" time="0.500"/>';
      assert.deepEqual(checkExpectedFailure(config, expectation, {
        status: 1, output: violation, results: {stats: {expected: 1, unexpected: 0}}, reports: {[junitReport]: passed},
      }), [
        `${config}: report ${junitReport} does not match ${junitPattern}`,
      ]);
    });

    it('fails a run without its JUnit report', () => {
      assert.deepEqual(checkExpectedFailure(config, expectation, {
        status: 1, output: violation, results: {stats: {expected: 1, unexpected: 0}}, reports: {},
      }), [
        `${config}: report ${junitReport} does not match ${junitPattern}`,
      ]);
    });
  });

  describe('checkExpectedFailure of a budget that checked nothing', () => {
    const config = 'playwright.budget-unchecked.config.ts';
    const summary = 'example-budget-unchecked-summary.md';
    const message = 'Budget rule unchecked: metric "largestContentfulPaint" of tests matching "*": the matching tests and steps never measured it';
    const logLine = `[PerformanceLogger] [2026-12-25T09:00:00.000Z] [error] ${message}`;
    const annotation = `::error title=Budget not checked::${message}`;
    const reports = {[summary]: '- unchecked: metric &quot;largestContentfulPaint&quot; of tests matching &quot;*&quot;: the matching tests and steps never measured it'};
    const failed = {
      status: 1, output: `${logLine}\n${annotation}`, results: {stats: {expected: 1, unexpected: 0}}, reports,
    };
    const check = overrides => checkExpectedFailure(config, expectedFailures[config], {...failed, ...overrides});

    it('passes a run that the unchecked rule fails while every test passes', () => {
      assert.deepEqual(check({}), []);
    });

    it('fails a run whose log lacks the message', () => {
      const failures = check({output: annotation});
      assert.equal(failures.length, 1);
      assert.match(failures[0], /the output does not match .*\[error].*never measured/);
    });

    it('fails a run that only warns about the unchecked rule', () => {
      const warned = `${logLine.replace('[error]', '[warning]')}\n${annotation.replace('::error', '::notice')}`;
      assert.equal(check({output: warned}).length, 2);
    });

    it('fails a run without the annotation', () => {
      const failures = check({output: logLine});
      assert.equal(failures.length, 1);
      assert.match(failures[0], /the output does not match .*::error title=Budget not checked::/);
    });

    it('fails a run that passes, has a failing test or a summary without the rule', () => {
      assert.deepEqual(check({status: 0}), [`${config}: Playwright exited with 0, but the run has to fail`]);
      assert.deepEqual(check({results: {stats: {expected: 0, unexpected: 1}}}), [`${config}: 1 of 1 test(s) failed, but every test has to pass`]);
      assert.deepEqual(check({reports: {[summary]: '# Performance summary'}}), [
        `${config}: report ${summary} does not match /largestContentfulPaint.*never measured/`,
      ]);
    });

    it('runs as on GitHub Actions', () => {
      assert.deepEqual(runEnvironment(expectedFailures[config], {PATH: '/bin'}), {PATH: '/bin', GITHUB_ACTIONS: 'true'});
    });
  });

  describe('checkExpectedOutput of a budget that checked only part of the executions', () => {
    const config = 'playwright.budget-partial.config.ts';
    const summary = 'example-budget-partial-summary.md';
    const message = 'metric "exampleSeededMetric" of tests matching "*": 1 of 2 execution(s) without a value (tests: "Render a card twice > Render the card")';
    const logLine = `[PerformanceLogger] [2026-12-25T09:00:00.000Z] [warning] Budget rule partly unchecked: ${message}`;
    const annotation = `::notice title=Budget not checked::Budget rule partly unchecked: ${message}`;
    const passed = {
      status: 0,
      output: `${logLine}\n${annotation}`,
      results: {stats: {expected: 1, unexpected: 0}},
      reports: {[summary]: `- partly unchecked: ${message.replaceAll('"', '&quot;')}`},
    };
    const check = overrides => checkExpectedOutput(config, expectedOutputs[config], {...passed, ...overrides});

    it('passes a run that reports the partly unchecked rule and exits with 0', () => {
      assert.deepEqual(check({}), []);
    });

    it('fails a run that exits non-zero', () => {
      assert.deepEqual(check({status: 1}), [`${config}: Playwright exited with 1`]);
    });

    it('fails a run without the notice, or with another count', () => {
      for (const output of [logLine, passed.output.replaceAll('1 of 2', '1 of 3')]) {
        const failures = check({output});
        assert.equal(failures.length, 1);
        assert.match(failures[0], /the output does not match .*::notice title=Budget not checked::/);
      }
    });

    it('fails a run that calls the rule unchecked or annotates an error', () => {
      for (const line of ['Budget rule unchecked: metric "exampleSeededMetric"', '::error title=Budget not checked::x']) {
        const failures = check({output: `${passed.output}\n${line}`});
        assert.equal(failures.length, 1);
        assert.match(failures[0], /the output must not match /);
      }
    });

    it('fails a run with a failing test, without results or with a summary that lacks the rule', () => {
      assert.deepEqual(check({results: {stats: {expected: 0, unexpected: 1}}}), [`${config}: 1 of 1 test(s) failed, but every test has to pass`]);
      assert.deepEqual(check({results: undefined}), [`${config}: the JSON results of Playwright are missing`]);
      const failures = check({reports: {}});
      assert.equal(failures.length, 1);
      assert.match(failures[0], /report example-budget-partial-summary\.md does not match /);
    });

    it('runs as on GitHub Actions', () => {
      assert.deepEqual(runEnvironment(expectedOutputs[config], {PATH: '/bin'}), {PATH: '/bin', GITHUB_ACTIONS: 'true'});
    });
  });

  describe('checkExpectedOutput of budgets that checked everything', () => {
    const config = 'playwright.budget-clean.config.ts';
    const skipped = 'Budget rule skipped: metric "JSHeapUsedSize" relative to the baseline has no baseline under "unthrottled": '
      + 'No presenter resolves baselines, configure the comparisonPresenter (test: "Render the page")';
    const annotation = `::notice title=Budget skipped::${skipped}`;
    const check = output => checkExpectedOutput(config, expectedOutputs[config], {
      status: 0, output, results: {stats: {expected: 1, unexpected: 0}}, reports: {},
    });

    it('passes a run that only skips the relative rule', () => {
      assert.deepEqual(check(annotation), []);
    });

    it('fails a run that does not say that the relative rule is skipped', () => {
      const failures = check('1 passed');
      assert.equal(failures.length, 1);
      assert.match(failures[0], /the output does not match .*Budget skipped/);
    });

    it('fails a run with any message about an unchecked rule', () => {
      const lines = [
        'Budget rule unchecked: metric "JSHeapUsedSize"',
        'Budget rule partly unchecked: metric "JSHeapUsedSize"',
        '::notice title=Budget not checked::x',
      ];
      for (const line of lines) {
        const failures = check(`${annotation}\n${line}`);
        assert.equal(failures.length, 1);
        assert.match(failures[0], /the output must not match /);
      }
    });
  });

  describe('checkHistoryStoreRun', () => {
    const config = 'playwright.history-store.config.ts';
    const run = {id: 'run-1', file: 'run-1.json', startedAt: '2026-12-21T09:00:00.000Z'};

    it('passes a second run that compares against the record the store pulled', () => {
      const report = JSON.stringify({status: 'ok', baselineRuns: [run]});
      assert.deepEqual(checkHistoryStoreRun(config, report), []);
    });

    it('passes a second run with low confidence that has a baseline', () => {
      const report = JSON.stringify({status: 'low-confidence', baselineRuns: [run]});
      assert.deepEqual(checkHistoryStoreRun(config, report), []);
    });

    it('fails a report without a baselineRuns array', () => {
      const report = JSON.stringify({status: 'ok'});
      assert.deepEqual(checkHistoryStoreRun(config, report), [
        `${config}: the second run reports status ok with 0 baseline run(s), but the store has to restore the first run`,
      ]);
    });

    it('fails a second run that still has no baseline', () => {
      const report = JSON.stringify({status: 'no-baseline', baselineRuns: []});
      assert.deepEqual(checkHistoryStoreRun(config, report), [
        `${config}: the second run reports status no-baseline with 0 baseline run(s), but the store has to restore the first run`,
      ]);
    });

    it('fails a missing or invalid comparison report without throwing', () => {
      assert.deepEqual(checkHistoryStoreRun(config, undefined), [`${config}: the comparison report of the second run is missing`]);
      assert.deepEqual(checkHistoryStoreRun(config, '{not json'), [`${config}: the comparison report of the second run is not valid JSON`]);
    });
  });

  describe('checkPublicDeclarations', () => {
    const file = 'lib/index.d.ts';

    it('passes declarations that export every public name, declared or listed', () => {
      const declarations = [
        'type HistoryStore = {pull(directory: string): Promise<void>};',
        'export declare function gitBranchHistoryStore(options: GitBranchHistoryStoreOptions): HistoryStore;',
        'export { type HistoryStore, PerformanceReporter as default };',
      ].join('\n');
      assert.deepEqual(checkPublicDeclarations(file, declarations, ['gitBranchHistoryStore', 'HistoryStore', 'default']), []);
    });

    it('fails a name that is declared but not exported', () => {
      const declarations = [
        'type HistoryStore = {pull(directory: string): Promise<void>};',
        'export declare function gitBranchHistoryStore(options: GitBranchHistoryStoreOptions): HistoryStore;',
        'export { type HistoryStoreChange };',
      ].join('\n');
      assert.deepEqual(checkPublicDeclarations(file, declarations, ['gitBranchHistoryStore', 'HistoryStore']), [
        `${file}: does not export HistoryStore`,
      ]);
    });

    it('fails missing declarations without throwing', () => {
      assert.deepEqual(checkPublicDeclarations(file, undefined, ['HistoryStore']), [`${file}: the declarations are missing`]);
    });
  });

  describe('runEnvironment', () => {
    it('runs the budget failure config as on GitHub Actions', () => {
      assert.deepEqual(runEnvironment(expectedFailures['playwright.budget-failure.config.ts'], {PATH: '/bin'}), {PATH: '/bin', GITHUB_ACTIONS: 'true'});
    });

    it('leaves the environment of a config without an expected failure as it is', () => {
      assert.deepEqual(runEnvironment(undefined, {PATH: '/bin'}), {PATH: '/bin'});
    });
  });

  describe('checkExpectedMetrics', () => {
    const config = 'playwright.config.ts';
    const expectation = expectedMetrics[config];

    it('expects unused JS and CSS bytes in the aggregate of the main config', () => {
      assert.deepEqual(expectation, {file: 'example-json-aggregate.json', metrics: ['jsUnusedBytes', 'cssUnusedBytes']});
    });

    it('passes a report whose nested steps hold every metric above 0', () => {
      assert.deepEqual(checkExpectedMetrics(config, expectation, coverageAggregate({jsUnusedBytes: 120, cssUnusedBytes: 30})), []);
    });

    it('fails a metric that is 0', () => {
      assert.deepEqual(checkExpectedMetrics(config, expectation, coverageAggregate({jsUnusedBytes: 120, cssUnusedBytes: 0})), [
        `${config}: example-json-aggregate.json has no cssUnusedBytes above 0`,
      ]);
    });

    it('fails a missing metric', () => {
      assert.deepEqual(checkExpectedMetrics(config, expectation, coverageAggregate({cssUnusedBytes: 30})), [
        `${config}: example-json-aggregate.json has no jsUnusedBytes above 0`,
      ]);
    });

    it('fails a metric that is not a number', () => {
      assert.deepEqual(checkExpectedMetrics(config, expectation, coverageAggregate({jsUnusedBytes: '120', cssUnusedBytes: null})), [
        `${config}: example-json-aggregate.json has no jsUnusedBytes above 0`,
        `${config}: example-json-aggregate.json has no cssUnusedBytes above 0`,
      ]);
    });
  });

  describe('checkConfigMetrics', () => {
    it('skips the metrics of a missing report, whose file the report check already names', () => {
      assert.deepEqual(checkConfigMetrics('playwright.config.ts', undefined), []);
    });

    it('skips a config without expected metrics', () => {
      assert.deepEqual(checkConfigMetrics('playwright.multi-worker.config.ts', coverageAggregate({})), []);
    });

    it('checks the report of a config with expected metrics', () => {
      assert.deepEqual(checkConfigMetrics('playwright.config.ts', coverageAggregate({jsUnusedBytes: 120})), [
        'playwright.config.ts: example-json-aggregate.json has no cssUnusedBytes above 0',
      ]);
    });
  });
  describe('checkMergedShards', () => {
    const incomplete = {excludedRuns: [{file: 'performance-run-1.json', reason: 'Shard group 1/2 incomplete (ciRunId e2e, 1 of 2 shards)'}]};
    const merge = (overrides = {}) => ({
      results: [results(['Shard A']), results(['Shard B'])],
      shardRecords: [shardRecord(1), shardRecord(2)],
      mergedRecord: {version: 2},
      aggregate: aggregateOf(['Shard A', 'Shard B']),
      comparison: incomplete,
      ...overrides,
    });

    it('passes a merge that has every test of both shards', () => {
      assert.deepEqual(checkMergedShards(merge()), []);
    });

    it('names a test of a shard that is missing in the merged aggregate', () => {
      assert.deepEqual(checkMergedShards(merge({aggregate: aggregateOf(['Shard A'])})), [
        'shards: the merged aggregate misses the test "Shard B"',
      ]);
    });

    it('fails shard records whose total differs from the amount of shards', () => {
      assert.deepEqual(checkMergedShards(merge({shardRecords: [shardRecord(1, 3), shardRecord(2)]})), [
        'shards: the record of shard 1 has the shard {"current":1,"total":3}, expected 1/2',
      ]);
    });

    it('fails loudly if the shard did not reach the record', () => {
      assert.deepEqual(checkMergedShards(merge({shardRecords: [{version: 2}, shardRecord(2)]})), [
        'shards: the record of shard 1 has no shard, so FullConfig.shard did not reach the reporter',
      ]);
    });

    it('fails a merged record of another version or marked partial', () => {
      assert.deepEqual(checkMergedShards(merge({mergedRecord: {version: 1, partial: true}})), [
        'shards: the merged record has version 1, expected 2',
        'shards: the merged record is marked partial',
      ]);
    });

    it('fails a history with only shard 1 that is not reported as an incomplete group', () => {
      assert.deepEqual(checkMergedShards(merge({comparison: {excludedRuns: []}})), [
        'shards: the comparison does not exclude the incomplete shard group of the history',
      ]);
    });
  });

  describe('checkMarkReported', () => {
    const config = 'playwright.fixture-mode.config.ts';
    const expectation = expectedMarks[config];

    it('expects the mark of the fixture mode example in its aggregate', () => {
      assert.deepEqual(expectation, {report: 'example-fixture-mode.json', name: 'after-profile'});
    });

    it('passes a report with an entry named after the mark', () => {
      assert.deepEqual(checkMarkReported(config, expectation, aggregateReport('after-profile')), []);
    });

    it('fails a report without an entry named after the mark', () => {
      assert.deepEqual(checkMarkReported(config, expectation, aggregateReport('Open profile')), [
        `${config}: example-fixture-mode.json has no entry named "after-profile"`,
      ]);
    });

    it('fails a report that is not valid JSON', () => {
      assert.deepEqual(checkMarkReported(config, expectation, '{'), [
        `${config}: example-fixture-mode.json is not valid JSON`,
      ]);
    });
  });

  describe('checkSnapshots', () => {
    const config = 'playwright.config.ts';
    const expectation = expectedSnapshots[config];
    const pageSummary = {title: 'ntrotner (Nikita Trotner) · GitHub', headings: ['Overview']};

    it('expects pageSummary under the first step of the aggregate report of the main config', () => {
      assert.deepEqual(expectation, {report: 'example-json-aggregate.json', step: 'Open profile', snapshot: 'pageSummary'});
    });

    it('passes a report that holds the snapshot as an object under the step', () => {
      assert.deepEqual(checkSnapshots(config, expectation, aggregate({pageSummary})), []);
    });

    it('fails a report without the snapshot under the step', () => {
      const failure = `${config}: example-json-aggregate.json holds no object snapshot "pageSummary" under the step "Open profile"`;
      assert.deepEqual(checkSnapshots(config, expectation, aggregate({other: pageSummary})), [failure]);
      assert.deepEqual(checkSnapshots(config, expectation, aggregate({pageSummary: 'text'})), [failure]);
    });

    it('fails a missing report or one that is no JSON', () => {
      assert.deepEqual(checkSnapshots(config, expectation, undefined), [`${config}: example-json-aggregate.json was not written`]);
      assert.deepEqual(checkSnapshots(config, expectation, '{"test-id":'), [`${config}: example-json-aggregate.json is no valid JSON`]);
    });
  });

  describe('checkNoSnapshots', () => {
    const config = 'playwright.multi-worker.config.ts';
    const report = 'example-multi-worker.json';

    it('passes a report without a snapshots key and one that was not written', () => {
      assert.deepEqual(checkNoSnapshots(config, report, aggregate(undefined)), []);
      assert.deepEqual(checkNoSnapshots(config, report, undefined), []);
    });

    it('fails a report with a snapshots key at any depth', () => {
      const failure = `${config}: ${report} holds a snapshots key, but the config records no snapshots`;
      assert.deepEqual(checkNoSnapshots(config, report, aggregate({pageSummary: {title: 'a'}})), [failure]);
      assert.deepEqual(checkNoSnapshots(config, report, JSON.stringify([{entities: {test: {snapshots: {}}}}])), [failure]);
    });

    it('fails a report that is no JSON', () => {
      assert.deepEqual(checkNoSnapshots(config, report, '[{'), [`${config}: ${report} is no valid JSON`]);
    });
  });

  describe('checkMetricNames', () => {
    const config = 'playwright.config.ts';
    const expectation = expectedMetricNames[config];
    const storeReport = {
      test: {
        test: {
          name: 'Dispatch store actions',
          startMetrics: [],
          stopMetrics: [],
          samplingMetrics: [],
        },
        step: {
          name: 'Dispatch an action',
          startMetrics: [{metric: {'storeActions:count': 0}}],
          stopMetrics: [{metric: {'storeActions:count': 1, 'storeActions:sequence': 'example/increment', 'storeActions:payloadDigest': 'abc'}}],
          samplingMetrics: [],
        },
      },
    };

    it('passes an aggregate that holds every expected metric', () => {
      assert.deepEqual(checkMetricNames(config, expectation, storeReport), []);
    });

    it('reports the config and every metric the aggregate misses', () => {
      const {step} = storeReport.test;
      const withoutDigest = {
        test: {step: {...step, startMetrics: [], stopMetrics: [{metric: {'storeActions:count': 1}}]}},
      };
      assert.deepEqual(checkMetricNames(config, expectation, withoutDigest), [
        `${config}: metric storeActions:sequence is missing in the aggregate report`,
        `${config}: metric storeActions:payloadDigest is missing in the aggregate report`,
      ]);
    });

    it('reports every metric if the aggregate report is missing', () => {
      assert.equal(checkMetricNames(config, expectation, undefined).length, 3);
    });

    it('reports every metric if the aggregate report has another shape', () => {
      assert.equal(checkMetricNames(config, expectation, {test: {step: {stopMetrics: [{metric: {'storeActions:count': 1}}]}}}).length, 3);
    });
  });

  describe('isAggregateReport', () => {
    const step = {startMetrics: [], stopMetrics: [{metric: {'storeActions:count': 1}}], samplingMetrics: []};

    it('accepts an object of tests with measurements of metric objects', () => {
      assert.equal(isAggregateReport({test: {step}}), true);
    });

    it('rejects arrays, missing measurement lists and measurements without a metric object', () => {
      assert.deepEqual([
        isAggregateReport([{step}]),
        isAggregateReport({test: [step]}),
        isAggregateReport({test: {step: {...step, samplingMetrics: undefined}}}),
        isAggregateReport({test: {step: {...step, stopMetrics: [{metric: [1]}]}}}),
        isAggregateReport(null),
      ], [false, false, false, false, false]);
    });
  });

  describe('checkEventLogs', () => {
    it('passes step files that hold entries of a kind and a text', () => {
      const directory = createEventLogs({
        'step-2026-12-22T10-00-00.000Z-1.json': JSON.stringify([{kind: 'navigation', text: 'https://example.com/'}, {kind: 'console', text: 'error:boom'}]),
        'step-2026-12-22T10-00-01.000Z-2.json': JSON.stringify([{kind: 'error', text: 'Error: boom'}, {kind: 'request', text: 'GET https://example.com/'}]),
      });
      assert.deepEqual(checkEventLogs(directory), []);
    });

    it('fails without a folder or without a step file', () => {
      const directory = createEventLogs({'other.json': '[]'});
      assert.deepEqual(checkEventLogs(path.join(directory, 'missing')), [
        `event log: no step*.json in ${path.join(directory, 'missing')}`,
      ]);
      assert.deepEqual(checkEventLogs(directory), [`event log: no step*.json in ${directory}`]);
    });

    it('fails a step file that is invalid JSON or not a list of entries', () => {
      const directory = createEventLogs({
        'step-a.json': '[{',
        'step-b.json': JSON.stringify([{kind: 'dialog', text: 'x'}]),
        'step-c.json': JSON.stringify({kind: 'console', text: 'log:x'}),
      });
      assert.deepEqual(checkEventLogs(directory), [
        'event log: step-a.json is not a JSON list of {kind, text} entries',
        'event log: step-b.json is not a JSON list of {kind, text} entries',
        'event log: step-c.json is not a JSON list of {kind, text} entries',
        'event log: no entry of the kind(s) console, error, navigation, request in any step file',
      ]);
    });

    it('fails when a kind is missing from every step file', () => {
      const directory = createEventLogs({
        'step-a.json': JSON.stringify([{kind: 'request', text: 'GET https://example.com/'}, {kind: 'console', text: 'error:boom'}]),
        'step-b.json': JSON.stringify([{kind: 'request', text: 'GET https://example.com/data'}]),
      });
      assert.deepEqual(checkEventLogs(directory), [
        'event log: no entry of the kind(s) error, navigation in any step file',
      ]);
    });
  });

  describe('declaredReports', () => {
    it('names the presenter and the option that declare each report of the main config', () => {
      assert.deepEqual(declaredReports(path.join(exampleDir, 'playwright.config.ts')), [
        {file: 'example-chart-presenter.html', declarer: 'chartPresenter', option: 'outputFile'},
        {file: 'example-comparison.html', declarer: 'comparisonPresenter', option: 'visualReportOutputFile'},
        {file: 'example-comparison.json', declarer: 'comparisonPresenter', option: 'jsonReportOutputFile'},
        {file: 'example-csv.csv', declarer: 'csvPresenter', option: 'outputFile'},
        {file: 'example-json-aggregate.json', declarer: 'jsonAggregatePresenter', option: 'outputFile'},
        {file: 'example-json-writer.json', declarer: 'jsonChunkPresenter', option: 'outputFile'},
        {file: 'example-junit.xml', declarer: 'junitPresenter', option: 'outputFile'},
        {file: 'example-otlp.json', declarer: 'otlpPresenter', option: 'file'},
        {file: 'example-summary.md', declarer: 'markdownSummaryPresenter', option: 'outputFile'},
        {file: 'example-waterfall.html', declarer: 'waterfallPresenter', option: 'outputFile'},
        {file: 'performance-history', declarer: 'comparisonPresenter', option: 'historyDir'},
      ]);
    });

    it('names Playwright\'s JSON reporter and the history folder of the budget failure config', () => {
      assert.deepEqual(declaredReports(path.join(exampleDir, 'playwright.budget-failure.config.ts')), [
        {file: 'example-budget-failure-comparison.html', declarer: 'comparisonPresenter', option: 'visualReportOutputFile'},
        {file: 'example-budget-failure-comparison.json', declarer: 'comparisonPresenter', option: 'jsonReportOutputFile'},
        {file: 'example-budget-failure-junit.xml', declarer: 'junitPresenter', option: 'outputFile'},
        {file: 'example-budget-failure-results.json', declarer: 'json', option: 'outputFile'},
        {file: 'example-budget-failure.json', declarer: 'jsonAggregatePresenter', option: 'outputFile'},
        {file: 'performance-history-budget-failure', declarer: 'comparisonPresenter', option: 'historyDir'},
      ]);
    });
  });

  describe('schemaForReport', () => {
    it('knows every report the example configs declare', () => {
      const configs = fs.readdirSync(exampleDir).filter(file => /^playwright\..*config\.ts$/.test(file));
      const unknown = configs.flatMap(config => declaredReports(path.join(exampleDir, config))).filter(report => schemaForReport(report) === undefined);
      assert.deepEqual(unknown, []);
    });

    it('maps the JSON reports of the presenters to their schemas', () => {
      assert.deepEqual([
        schemaForReport({declarer: 'jsonChunkPresenter', option: 'outputFile'}),
        schemaForReport({declarer: 'jsonAggregatePresenter', option: 'outputFile'}),
        schemaForReport({declarer: 'timelineDataPresenter', option: 'outputFile'}),
        schemaForReport({declarer: 'statisticsPresenter', option: 'outputFile'}),
        schemaForReport({declarer: 'comparisonPresenter', option: 'jsonReportOutputFile'}),
        schemaForReport({declarer: 'comparisonPresenter', option: 'historyDir'}),
        schemaForReport({declarer: 'stateComparisonPresenter', option: 'outputFile'}),
      ], [
        'chunk.schema.json',
        'aggregate.schema.json',
        'timeline-data.schema.json',
        'statistics-report.schema.json',
        'comparison-report.schema.json',
        'run-record.schema.json',
        'state-comparison-report.schema.json',
      ]);
    });

    it('knows the reports without a schema', () => {
      assert.deepEqual([
        schemaForReport({declarer: 'comparisonPresenter', option: 'visualReportOutputFile'}),
        schemaForReport({declarer: 'chartPresenter', option: 'outputFile'}),
        schemaForReport({declarer: 'json', option: 'outputFile'}),
      ], [false, false, false]);
    });

    it('leaves a report of an unknown declarer undecided, whatever its file name', () => {
      assert.equal(schemaForReport({declarer: 'customPresenter', option: 'outputFile'}), undefined);
      assert.equal(schemaForReport({declarer: 'jsonChunkPresenter', option: 'jsonReportOutputFile'}), undefined);
    });
  });

  describe('validateReport', () => {
    const schema = readSchema('run-record.schema.json');
    const baselineDir = path.join(exampleDir, 'tests-budget-failure', 'performance-baseline');
    const record = JSON.parse(fs.readFileSync(path.join(baselineDir, fs.readdirSync(baselineDir)[0]), 'utf8'));

    it('passes a document that matches its schema', () => {
      assert.deepEqual(validateReport({report: 'run.json', schema, document: record}), []);
    });

    it('fails a document without a required key with one failure that names report and schema', () => {
      const {version, ...withoutVersion} = record;
      assert.deepEqual(validateReport({report: 'run.json', schema, document: withoutVersion}), [
        `run.json does not match ${schema.$id}: must have required property 'version'`,
      ]);
    });

    it('validates against several schemas in one process', () => {
      assert.deepEqual(validateReport({report: 'chunk.json', schema: readSchema('chunk.schema.json'), document: [{case: 'broken'}]}), [
        `chunk.json does not match ${readSchema('chunk.schema.json').$id}: /0/case must be object`,
      ]);
    });
  });
});
