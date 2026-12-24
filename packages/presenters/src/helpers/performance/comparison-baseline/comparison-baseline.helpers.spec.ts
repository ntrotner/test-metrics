/* eslint-disable @typescript-eslint/naming-convention -- the test data uses the CDP metric names and the result keys of the reporter */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  type BudgetResolutionInput,
  type ResultAccumulator,
} from '@test-metrics/core';
import {
  nativePresenters,
} from '../../..';
import {
  type EntitySummary,
  type RunSummary,
} from '../../../comparison/comparison.interfaces';
import {
  isRunRecord,
} from '../../../comparison/comparison.guards';

/**
 * Test or step of a compact record with the final values of a metric
 */
function entity(testName: string, stepName: string | undefined, finalMetrics: Record<string, number[]>): EntitySummary {
  const key = stepName === undefined ? testName : `${testName}|${stepName}|0`;
  return {
    key,
    kind: stepName === undefined ? 'test' : 'step',
    testId: testName,
    testName,
    stepName,
    order: stepName === undefined ? 0 : 1,
    duration: 1,
    metrics: {},
    finalMetrics,
  };
}

/**
 * Chunks of a run with one test and one step, as written by the reporter
 */
function chunksOf(lcp: number, conditions?: string): ResultAccumulator[] {
  const performance = (name: string, start: number, stopMetric: Record<string, number | string>) => ({
    name,
    startMetrics: [{metric: {JSHeapUsedSize: 1}}],
    stopMetrics: [{id: 'page', metric: stopMetric}],
    samplingMetrics: [],
    startMeasurement: start,
    endMeasurement: start + 100,
    ...(conditions ? {conditions: {cpuSlowdown: 4, disableCache: false, description: conditions}} : {}),
  });
  return [
    {case: {step: performance('open', 1000, {largestContentfulPaint: lcp, heapSnapshot: 'raw payload'})}},
    {case: {TEST_CASE_PARENT: performance('suite > test', 900, {largestContentfulPaint: lcp})}},
  ];
}

/**
 * Test chunk of `chunksOf` with the metadata of a shard, as written by the reporter under `--shard`
 */
function shardChunk(chunk: ResultAccumulator, metadata: Record<string, string>): ResultAccumulator {
  return {case: {TEST_CASE_PARENT: {...chunk['case']!['TEST_CASE_PARENT']!, metadata}}};
}

describe('Comparison presenter baselines', () => {
  let root: string;
  let historyDir: string;
  let outputDir: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'comparison-baseline-'));
    historyDir = path.join(root, 'history');
    outputDir = path.join(root, 'report');
    fs.mkdirSync(historyDir);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(root, {recursive: true, force: true});
  });

  const writeRecord = (index: number, entities: EntitySummary[], fields: Partial<RunSummary & {version: number}> = {}) => {
    const file = `performance-run-2026-01-01T00-00-${String(index).padStart(2, '0')}.000Z.json`;
    const run = {
      version: 2,
      id: file.replace(/\.json$/, ''),
      file,
      startedAt: index * 1000,
      conditions: 'unthrottled',
      entities: Object.fromEntries(entities.map(summary => [summary.key, summary])),
      ...fields,
    };
    fs.writeFileSync(path.join(historyDir, file), JSON.stringify(run));
    return file;
  };

  type PresenterOptions = ConstructorParameters<typeof nativePresenters.comparisonPresenter>[0];
  const createPresenter = (options: Partial<PresenterOptions> = {}) => new nativePresenters.comparisonPresenter({historyDir, outputDir, ...options});

  const input = (rules: BudgetResolutionInput['rules'], condition = 'unthrottled'): BudgetResolutionInput => ({
    rules,
    condition,
    samples: [
      {name: 'suite > test', testName: 'suite > test', metric: {lcp: 1}},
      {name: 'open', testName: 'suite > test', metric: {lcp: 1}},
      {name: 'close', testName: 'suite > test', metric: {lcp: 1}},
    ],
  });

  const closeRun = async (presenter: ReturnType<typeof createPresenter>, chunks: ResultAccumulator[]) => {
    for (const chunk of chunks) {
      // eslint-disable-next-line no-await-in-loop -- presenters expect the chunks in order of measurement
      await presenter.write(chunk);
    }

    expect(await presenter.close()).toBe(true);
  };

  const readRecords = () => fs.readdirSync(historyDir).toSorted().map(file => {
    const content: unknown = JSON.parse(fs.readFileSync(path.join(historyDir, file), 'utf8'));
    return {file, content};
  });

  describe('resolveBudgetRules', () => {
    it('should resolve the median of the latest usable runs per test or step', async () => {
      for (const [index, value] of [100, 900, 200, 300, 400].entries()) {
        writeRecord(index, [entity('suite > test', 'open', {lcp: [value, value + 10]})]);
      }

      // The step without values doesn't count as usable run
      writeRecord(5, [entity('suite > test', 'open', {cls: [1]})]);

      const resolutions = await createPresenter({baselineWindow: 3}).resolveBudgetRules(input([{metric: 'lcp', relative: {max: 0.1}}, {metric: 'lcp', max: 1}]));

      expect(resolutions).toStrictEqual([
        {
          condition: 'unthrottled',
          minBaselineRuns: 3,
          baselines: [
            {identity: {name: 'suite > test', testName: 'suite > test'}, value: undefined, runs: 0},
            // Median per run 205, 305, 405 of the latest three usable runs
            {identity: {name: 'open', testName: 'suite > test'}, value: 305, runs: 3},
            {identity: {name: 'close', testName: 'suite > test'}, value: undefined, runs: 0},
          ],
        },
        undefined,
      ]);
    });

    it('should require the minimum of usable runs', async () => {
      writeRecord(0, [entity('suite > test', 'open', {lcp: [100]})]);
      writeRecord(1, [entity('suite > test', 'open', {lcp: [200]})]);

      const [resolution] = await createPresenter().resolveBudgetRules(input([{metric: 'lcp', relative: {max: 0.1}, namePattern: 'open'}]));
      const [lenient] = await createPresenter({minBaselineRuns: 2}).resolveBudgetRules(input([{metric: 'lcp', relative: {max: 0.1}, namePattern: 'open'}]));

      expect(resolution?.baselines).toStrictEqual([{identity: {name: 'open', testName: 'suite > test'}, value: undefined, runs: 2}]);
      expect(lenient?.baselines).toStrictEqual([{identity: {name: 'open', testName: 'suite > test'}, value: 150, runs: 2}]);
    });

    it('should only use runs measured under the condition of the current run', async () => {
      writeRecord(0, [entity('suite > test', 'open', {lcp: [100]})]);
      writeRecord(1, [entity('suite > test', 'open', {lcp: [100]})], {conditions: undefined});
      writeRecord(2, [entity('suite > test', 'open', {lcp: [100]})]);
      writeRecord(3, [entity('suite > test', 'open', {lcp: [900]})], {conditions: 'CPU 4x slowdown'});

      const rules = [{metric: 'lcp', relative: {max: 0.1}, namePattern: 'open'}];
      const [unthrottled] = await createPresenter().resolveBudgetRules(input(rules));
      const [throttled] = await createPresenter({minBaselineRuns: 1}).resolveBudgetRules(input(rules, 'CPU 4x slowdown'));

      // A run without conditions counts as unthrottled
      expect(unthrottled?.baselines[0]).toStrictEqual(expect.objectContaining({value: 100, runs: 3}));
      expect(throttled).toStrictEqual({condition: 'CPU 4x slowdown', minBaselineRuns: 1, baselines: [expect.objectContaining({value: 900, runs: 1})]});
    });

    it('should apply the aggregate of the rule to the matching values of each run', async () => {
      writeRecord(0, [entity('suite > test', 'open', {lcp: [100, 300]}), entity('suite > test', 'close', {lcp: [1000]})]);
      writeRecord(1, [entity('suite > test', 'open', {lcp: [200]}), entity('other', 'close', {lcp: [600]})]);
      writeRecord(2, [entity('suite > test', 'open', {lcp: [50]})]);

      const resolve = async (aggregate: 'max' | 'mean' | 'p50') => {
        const [resolution] = await createPresenter().resolveBudgetRules(input([{metric: 'lcp', relative: {max: 0.1}, aggregate}]));
        return resolution?.baselines;
      };

      // Max per run 1000, 600 and 50, the median of them across runs
      expect(await resolve('max')).toStrictEqual([{value: 600, runs: 3}]);
      // Mean per run 466.67, 400 and 50
      expect(await resolve('mean')).toStrictEqual([{value: 400, runs: 3}]);
      expect(await resolve('p50')).toStrictEqual([{value: 300, runs: 3}]);
    });

    it('should ignore the required metrics of the comparison', async () => {
      for (const index of [0, 1, 2]) {
        writeRecord(index, [entity('suite > test', 'open', {lcp: [100]})]);
      }

      const [resolution] = await createPresenter({requiredMetrics: ['cpuProfileActiveTime']}).resolveBudgetRules(input([{metric: 'lcp', relative: {max: 0.1}, aggregate: 'max'}]));

      expect(resolution?.baselines).toStrictEqual([{value: 100, runs: 3}]);
    });

    it('should use every previous run, but never the current run', async () => {
      const rules = [{metric: 'largestContentfulPaint', relative: {max: 0.1}, aggregate: 'max' as const}];
      const current = createPresenter();
      await current.write(chunksOf(5000)[0]!);
      const [before] = await current.resolveBudgetRules(input(rules));
      // The run fails its budget and is still a later baseline
      await closeRun(current, chunksOf(5000).slice(1));
      const [after] = await current.resolveBudgetRules(input(rules));
      const [next] = await createPresenter({minBaselineRuns: 1}).resolveBudgetRules(input(rules));

      expect(before?.baselines).toStrictEqual([{value: undefined, runs: 0}]);
      expect(after?.baselines).toStrictEqual([{value: undefined, runs: 0}]);
      expect(next?.baselines).toStrictEqual([{value: 5000, runs: 1}]);
    });

    it('should not use legacy raw history or unsupported records', async () => {
      fs.writeFileSync(path.join(historyDir, 'performance-run-legacy.json'), JSON.stringify(chunksOf(100)));
      writeRecord(1, [entity('suite > test', 'open', {lcp: [100]})], {version: 1});
      // @ts-expect-error -- a record without entities is invalid
      writeRecord(2, [entity('suite > test', 'open', {lcp: [100]})], {entities: undefined});

      const [resolution] = await createPresenter({minBaselineRuns: 1}).resolveBudgetRules(input([{metric: 'lcp', relative: {max: 0.1}, aggregate: 'max'}]));

      expect(resolution?.baselines).toStrictEqual([{value: undefined, runs: 0}]);
    });

    it('should not use partial runs as baseline', async () => {
      writeRecord(0, [entity('suite > test', 'open', {lcp: [100]})]);
      writeRecord(1, [entity('suite > test', 'open', {lcp: [900]})], {partial: true});

      const [resolution] = await createPresenter({minBaselineRuns: 1}).resolveBudgetRules(input([{metric: 'lcp', relative: {max: 0.1}, aggregate: 'max'}]));

      expect(resolution?.baselines).toStrictEqual([{value: 100, runs: 1}]);
    });

    it('should not use the shard group of the current run as its baseline', async () => {
      const ciRunId = {ciRunId: 'ci-1'};
      writeRecord(0, [entity('suite > first', 'open', {largestContentfulPaint: [900]})], {shard: {current: 1, total: 2}, metadata: ciRunId});
      writeRecord(1, [entity('suite > second', 'open', {largestContentfulPaint: [900]})], {shard: {current: 2, total: 2}, metadata: ciRunId});
      const unsharded = writeRecord(2, [entity('suite > test', 'open', {largestContentfulPaint: [100]})]);
      const rules = [{metric: 'largestContentfulPaint', relative: {max: 0.1}, aggregate: 'max' as const}];
      const presenter = createPresenter({minBaselineRuns: 1, requiredMetrics: []});
      const [step, test] = chunksOf(1500);
      await presenter.write(step!);
      await presenter.write(shardChunk(test!, {...ciRunId, shardCurrent: '1', shardTotal: '2'}));

      const [resolution] = await presenter.resolveBudgetRules(input(rules));
      await closeRun(presenter, []);
      const report = await presenter.getReport();

      expect(resolution?.baselines).toStrictEqual([{value: 100, runs: 1}]);
      expect({
        baseline: report?.baselineRuns.map(run => run.file),
        excluded: report?.excludedRuns,
      }).toStrictEqual({
        baseline: [unsharded],
        excluded: [{file: 'performance-run-ci-1-a5adfec8-shards-2.json', reason: 'Shard group of the current run'}],
      });
    });

    it('should report partial runs as excluded from the comparison', async () => {
      const partial = writeRecord(0, [entity('suite > test', 'open', {largestContentfulPaint: [100]})], {partial: true});
      const presenter = createPresenter({requiredMetrics: []});
      await closeRun(presenter, chunksOf(1500));
      const report = await presenter.getReport();

      expect({status: report?.status, excluded: report?.excludedRuns}).toStrictEqual({
        status: 'no-baseline',
        excluded: [{file: partial, reason: 'Partial run with missing shards'}],
      });
    });
  });

  describe('compact history', () => {
    it('should write the current run as compact record without raw payloads', async () => {
      const legacy = JSON.stringify(chunksOf(100));
      fs.writeFileSync(path.join(historyDir, 'performance-run-legacy.json'), legacy);

      const presenter = createPresenter();
      await closeRun(presenter, chunksOf(1500, 'CPU 4x slowdown'));
      const records = readRecords();
      const record = records.find(({file}) => file !== 'performance-run-legacy.json')!;

      expect({
        records: records.length,
        legacy: fs.readFileSync(path.join(historyDir, 'performance-run-legacy.json'), 'utf8'),
        isRunRecord: isRunRecord(record.content),
      }).toStrictEqual({
        records: 2,
        legacy,
        isRunRecord: true,
      });
      expect(record.file).toMatch(/^performance-run-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z\.json$/);
      expect(record.content).toMatchObject({
        version: 2,
        id: record.file.replace(/\.json$/, ''),
        file: record.file,
        startedAt: 900,
        conditions: 'CPU 4x slowdown',
        entities: {
          case: {kind: 'test', testName: 'suite > test', finalMetrics: {largestContentfulPaint: [1500]}},
          'case|open|0': {kind: 'step', stepName: 'open', finalMetrics: {largestContentfulPaint: [1500]}},
        },
      });
      const serialized = JSON.stringify(record.content);
      expect(['raw payload', 'stopMetrics', 'samplingMetrics'].filter(part => serialized.includes(part))).toStrictEqual([]);
      const report = await presenter.getReport();
      expect(report?.excludedRuns).toStrictEqual([{file: 'performance-run-legacy.json', reason: 'Not a compact run record, e.g. raw history of an earlier version'}]);
    });

    it('should write the current run even without the required metrics of the comparison', async () => {
      const presenter = createPresenter({requiredMetrics: ['cpuProfileActiveTime']});
      await closeRun(presenter, chunksOf(1500));

      const report = await presenter.getReport();
      expect(report?.status).toBe('invalid-current-run');
      expect(readRecords()).toHaveLength(1);
    });

    it('should keep the latest compact records of its prefix including the current run', async () => {
      for (const index of [0, 1, 2]) {
        writeRecord(index, [entity('suite > test', 'open', {lcp: [100]})]);
      }

      fs.writeFileSync(path.join(historyDir, 'performance-run-legacy.json'), JSON.stringify(chunksOf(100)));
      const foreign = 'other-run-2026-01-01T00-00-00.000Z.json';
      fs.writeFileSync(path.join(historyDir, foreign), JSON.stringify({
        version: 2, id: 'other', file: foreign, startedAt: 0, entities: {},
      }));

      await closeRun(createPresenter({maxHistoryRuns: 2}), chunksOf(1500));
      const files = readRecords().map(({file}) => file);

      expect(files).toHaveLength(4);
      expect(files).toContain('performance-run-legacy.json');
      expect(files).toContain(foreign);
      expect(files).toContain('performance-run-2026-01-01T00-00-02.000Z.json');
      expect(files).not.toContain('performance-run-2026-01-01T00-00-01.000Z.json');
    });

    it('should count and delete a shard group as one run, but never an incomplete group', async () => {
      const shardRecord = (index: number, ciRunId: string, current: number) => writeRecord(
        index,
        [entity(`suite > test ${current}`, 'open', {lcp: [100]})],
        {shard: {current, total: 2}, metadata: {ciRunId}},
      );
      const incomplete = shardRecord(0, 'ci-0', 1);
      const oldest = new Set([shardRecord(1, 'ci-a', 1), shardRecord(2, 'ci-a', 2)]);
      const kept = [shardRecord(3, 'ci-b', 1), shardRecord(4, 'ci-b', 2)];
      const sibling = shardRecord(5, 'ci-c', 1);
      const [step, test] = chunksOf(1500);

      await closeRun(createPresenter({maxHistoryRuns: 2}), [step!, shardChunk(test!, {ciRunId: 'ci-c', shardCurrent: '2', shardTotal: '2'})]);
      const files = readRecords().map(({file}) => file);

      expect(files.filter(file => !/T00-00-\d\d\.000Z/.test(file))).toHaveLength(1);
      expect(files.filter(file => /T00-00-\d\d\.000Z/.test(file))).toStrictEqual([incomplete, ...kept, sibling]);
      expect(files.filter(file => oldest.has(file))).toStrictEqual([]);
    });

    it('should ignore failures to prune the history', async () => {
      for (const index of [0, 1]) {
        writeRecord(index, [entity('suite > test', 'open', {lcp: [100]})]);
      }

      vi.spyOn(fs.promises, 'rm').mockRejectedValue(new Error('busy'));
      const presenter = createPresenter({maxHistoryRuns: 1, requiredMetrics: []});
      await closeRun(presenter, chunksOf(1500));

      expect(readRecords()).toHaveLength(3);
      const report = await presenter.getReport();
      expect(report?.status).toBe('low-confidence');
    });

    it.each([0, 1.5, -1, Number.NaN])('should throw on maxHistoryRuns %s', maxHistoryRuns => {
      expect(() => createPresenter({maxHistoryRuns})).toThrow('"maxHistoryRuns" must be a positive integer');
    });

    it('should stage the current run outside of the history and remove it', async () => {
      const presenter = createPresenter();
      await presenter.write(chunksOf(1500)[0]!);
      const staging = presenter['stagingDir'];

      expect(staging).toBeTypeOf('string');
      expect(fs.readdirSync(historyDir)).toStrictEqual([]);
      await closeRun(presenter, chunksOf(1500).slice(1));
      expect(fs.existsSync(String(staging))).toBe(false);
      await presenter.delete();
      expect(fs.readdirSync(historyDir)).toStrictEqual([]);
    });
  });
});
