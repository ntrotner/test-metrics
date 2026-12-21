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
  checkExpectedFailure,
  checkNoSnapshots,
  checkSnapshots,
  expectedFailures,
  expectedReports,
  expectedSnapshots,
  latestVersion,
  parseArguments,
} from './e2e.mjs';

const exampleDir = fileURLToPath(new URL('../example/', import.meta.url));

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
});
