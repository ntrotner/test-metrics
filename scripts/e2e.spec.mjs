import assert from 'node:assert/strict';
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
  checkExpectedFailure,
  checkExpectedMetrics,
  expectedFailures,
  expectedMetrics,
  expectedReports,
  latestVersion,
  parseArguments,
} from './e2e.mjs';

const exampleDir = fileURLToPath(new URL('../example/', import.meta.url));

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
        'example-json-aggregate.json',
        'example-json-writer.json',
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
        'example-budget-failure-results.json',
        'example-budget-failure.json',
      ]);
    });
  });

  describe('checkExpectedFailure', () => {
    const config = 'playwright.budget-failure.config.ts';
    const expectation = expectedFailures[config];
    const staticViolation = '[PerformanceLogger] Budget violation: metric "JSHeapUsedSize" = 9437184 > 1 (bytes) (test: "Render the page")';
    const relativeViolation = '[PerformanceLogger] Budget violation: metric "JSHeapUsedSize" = 9437184 > 2007432 (bytes) '
      + '(baseline 1338288 + 50% allowed, change +605.2%, median of 3 run(s) under "unthrottled") (test: "Render the page")';
    const violation = `${staticViolation}\n${relativeViolation}`;
    const [staticReason, relativeReason] = expectation.reasons;

    it('passes a run that the budget fails while every test passes', () => {
      assert.deepEqual(checkExpectedFailure(config, expectation, {status: 1, output: violation, results: {stats: {expected: 1, unexpected: 0}}}), []);
    });

    it('fails a run that passes', () => {
      assert.deepEqual(checkExpectedFailure(config, expectation, {status: 0, output: violation, results: {stats: {expected: 1, unexpected: 0}}}), [
        `${config}: Playwright exited with 0, but the run has to fail`,
      ]);
    });

    it('fails a run that fails without a budget violation', () => {
      assert.deepEqual(checkExpectedFailure(config, expectation, {status: 1, output: 'Error: no tests found', results: {stats: {expected: 1, unexpected: 0}}}), [
        `${config}: the output does not match ${staticReason}`,
        `${config}: the output does not match ${relativeReason}`,
      ]);
    });

    it('fails a run whose relative budget is skipped for lack of baseline runs', () => {
      const skipped = '[PerformanceLogger] Budget rule skipped: metric "JSHeapUsedSize" relative to the baseline has 0 of 3 required baseline run(s) under "unthrottled"';
      assert.deepEqual(checkExpectedFailure(config, expectation, {status: 1, output: `${staticViolation}\n${skipped}`, results: {stats: {expected: 1, unexpected: 0}}}), [
        `${config}: the output does not match ${relativeReason}`,
      ]);
    });

    it('fails a run with a failing test or without results', () => {
      assert.deepEqual(checkExpectedFailure(config, expectation, {status: 1, output: violation, results: {stats: {expected: 0, unexpected: 1}}}), [
        `${config}: 1 of 1 test(s) failed, but every test has to pass`,
      ]);
      assert.deepEqual(checkExpectedFailure(config, expectation, {status: 1, output: violation, results: undefined}), [
        `${config}: the JSON results of Playwright are missing`,
      ]);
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
});
