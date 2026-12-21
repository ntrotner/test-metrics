import assert from 'node:assert/strict';
import fs from 'node:fs';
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
  declaredReports,
  expectedFailures,
  expectedReports,
  latestVersion,
  parseArguments,
  schemaForReport,
  validateReport,
} from './e2e.mjs';

const exampleDir = fileURLToPath(new URL('../example/', import.meta.url));
const schemasDir = fileURLToPath(new URL('../packages/playwright-performance-reporter/schemas/', import.meta.url));
const readSchema = file => JSON.parse(fs.readFileSync(path.join(schemasDir, file), 'utf8'));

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

  describe('declaredReports', () => {
    it('names the presenter and the option that declare each report of the main config', () => {
      assert.deepEqual(declaredReports(path.join(exampleDir, 'playwright.config.ts')), [
        {file: 'example-chart-presenter.html', declarer: 'chartPresenter', option: 'outputFile'},
        {file: 'example-comparison.html', declarer: 'comparisonPresenter', option: 'visualReportOutputFile'},
        {file: 'example-comparison.json', declarer: 'comparisonPresenter', option: 'jsonReportOutputFile'},
        {file: 'example-json-aggregate.json', declarer: 'jsonAggregatePresenter', option: 'outputFile'},
        {file: 'example-json-writer.json', declarer: 'jsonChunkPresenter', option: 'outputFile'},
        {file: 'example-summary.md', declarer: 'markdownSummaryPresenter', option: 'outputFile'},
        {file: 'example-waterfall.html', declarer: 'waterfallPresenter', option: 'outputFile'},
        {file: 'performance-history', declarer: 'comparisonPresenter', option: 'historyDir'},
      ]);
    });

    it('names Playwright\'s JSON reporter and the history folder of the budget failure config', () => {
      assert.deepEqual(declaredReports(path.join(exampleDir, 'playwright.budget-failure.config.ts')), [
        {file: 'example-budget-failure-comparison.html', declarer: 'comparisonPresenter', option: 'visualReportOutputFile'},
        {file: 'example-budget-failure-comparison.json', declarer: 'comparisonPresenter', option: 'jsonReportOutputFile'},
        {file: 'example-budget-failure-results.json', declarer: 'json', option: 'outputFile'},
        {file: 'example-budget-failure.json', declarer: 'jsonAggregatePresenter', option: 'outputFile'},
        {file: 'performance-history-budget-failure', declarer: 'comparisonPresenter', option: 'historyDir'},
      ]);
    });
  });

  describe('schemaForReport', () => {
    it('maps the JSON reports of the presenters to their schemas', () => {
      assert.deepEqual([
        schemaForReport({declarer: 'jsonChunkPresenter', option: 'outputFile'}),
        schemaForReport({declarer: 'jsonAggregatePresenter', option: 'outputFile'}),
        schemaForReport({declarer: 'timelineDataPresenter', option: 'outputFile'}),
        schemaForReport({declarer: 'statisticsPresenter', option: 'outputFile'}),
        schemaForReport({declarer: 'comparisonPresenter', option: 'jsonReportOutputFile'}),
        schemaForReport({declarer: 'comparisonPresenter', option: 'historyDir'}),
      ], [
        'chunk.schema.json',
        'aggregate.schema.json',
        'timeline-data.schema.json',
        'statistics-report.schema.json',
        'comparison-report.schema.json',
        'run-record.schema.json',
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
