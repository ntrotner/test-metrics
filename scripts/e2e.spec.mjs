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
  checkMergedShards,
  expectedFailures,
  expectedReports,
  latestVersion,
  parseArguments,
} from './e2e.mjs';

const exampleDir = fileURLToPath(new URL('../example/', import.meta.url));
const results = titles => ({suites: [{title: 'shard.spec.ts', specs: titles.map(title => ({title})), suites: []}]});
const aggregateOf = titles => Object.fromEntries(titles.map((title, index) => [
  `case-${index}`,
  {TEST_CASE_PARENT: {name: `  > chromium > shard.spec.ts > ${title}`}},
]));
const shardRecord = (current, total = 2) => ({version: 2, shard: {current, total}});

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
});
