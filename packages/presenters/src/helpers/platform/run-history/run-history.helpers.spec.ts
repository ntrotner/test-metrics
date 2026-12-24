/* eslint-disable @typescript-eslint/naming-convention -- the test data uses the CDP metric names */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import {
  testCaseParent,
  type Metric,
  type ResultAccumulator,
  type TestPerformance,
} from '@test-metrics/core';
import {
  type MetricSummary,
} from '../../../comparison/comparison.interfaces';
import {
  summarizeRun,
} from '../../performance/summarize-run';
import {
  toRunRecord,
} from '../../performance/run-record';
import {
  loadHistory,
  readStagedRun,
} from '.';

/**
 * Chunk of a test or step with fixed measurement times
 */
function performance(name: string, fields: Partial<TestPerformance>): TestPerformance {
  return {
    name, startMeasurement: 0, endMeasurement: 0, startMetrics: [], stopMetrics: [], samplingMetrics: [], ...fields,
  };
}

const page = (metric: Metric) => [{id: 'page', metric}];

/**
 * Metric summary of a total or of the duration, where every band equals the value
 */
function flat(kind: MetricSummary['kind'], value: number, observations: number): MetricSummary {
  return {
    kind, value, lower: value, upper: value, median: value, observations,
  };
}

/**
 * Valid compact record of a run in the history
 */
function record(id: string, startedAt: number): Record<string, unknown> {
  return {
    version: 2, id, file: `${id}.json`, startedAt, conditions: 'unthrottled', entities: {
      case: {
        key: 'case', kind: 'test', testId: 'case', testName: 'checkout', order: 0, duration: 10, metrics: {entityDuration: flat('cumulative', 10, 1)},
      },
    },
  };
}

/**
 * Valid compact record of one shard of a CI run, whose only test is named after the record
 */
function shardRecord(id: string, shard: {current: number; total: number}, metadata: Record<string, string>): Record<string, unknown> {
  const base = record(id, shard.current * 1000);
  return {
    ...base, shard, metadata, entities: {
      [id]: {
        key: id, kind: 'test', testId: id, testName: id, order: 0, duration: 10, metrics: {entityDuration: flat('cumulative', 10, 1)},
      },
    },
  };
}

// One test from 1000 to 3000 with one step from 1500 to 2500, the heap measured at every start and stop
const checkoutRun: ResultAccumulator[] = [{
  case: {
    [testCaseParent]: performance('checkout', {
      startMeasurement: 1000,
      endMeasurement: 3000,
      startMetrics: page({JSHeapUsedSize: 100}),
      stopMetrics: page({JSHeapUsedSize: 300}),
      metadata: {commit: 'abc'},
      conditions: {cpuSlowdown: 4, disableCache: false, description: 'cpu 4x'},
    }),
    step: performance('open', {
      startMeasurement: 1500,
      endMeasurement: 2500,
      startMetrics: page({JSHeapUsedSize: 200}),
      stopMetrics: page({JSHeapUsedSize: 250}),
    }),
  },
}];

/**
 * Why a staged run was excluded, empty if it was read
 *
 * @param loaded what `readStagedRun` returned
 */
function exclusionReason(loaded: Awaited<ReturnType<typeof readStagedRun>>): string {
  return 'excluded' in loaded ? loaded.excluded.reason : '';
}

describe('Run history', () => {
  let historyDir: string;

  beforeEach(() => {
    historyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'history-spec-'));
  });

  afterEach(() => {
    fs.rmSync(historyDir, {recursive: true, force: true});
  });

  const write = (file: string, content: string) => {
    fs.writeFileSync(path.join(historyDir, file), content);
  };

  describe('loadHistory', () => {
    it('should read the compact records oldest first and exclude everything else by name', async () => {
      write('b.json', JSON.stringify(record('b', 2000)));
      write('a.json', `  \n${JSON.stringify(record('a', 3000))}`);
      write('legacy.json', JSON.stringify(checkoutRun));
      write('v1.json', JSON.stringify({...record('v1', 1), version: 1}));
      write('broken.json', '{"version":');
      write('shape.json', JSON.stringify({version: 2}));
      write('ignored.json', JSON.stringify(record('ignored', 1)));
      write('notes.txt', 'not a record');

      const {runs, excluded} = await loadHistory(historyDir, [path.join(historyDir, 'ignored.json')]);

      expect(runs.map(run => [run.id, run.startedAt])).toStrictEqual([['b', 2000], ['a', 3000]]);
      expect(runs[0]).toStrictEqual({
        id: 'b', file: 'b.json', startedAt: 2000, conditions: 'unthrottled', entities: record('b', 2000)['entities'],
      });
      expect(excluded.map(run => run.file)).toStrictEqual(['broken.json', 'legacy.json', 'shape.json', 'v1.json']);
      expect(excluded[0]?.reason).toMatch(/^Unreadable json: SyntaxError/);
      expect(excluded.slice(1).map(run => run.reason)).toStrictEqual([
        'Not a compact run record, e.g. raw history of an earlier version',
        'Not a compact run record, e.g. raw history of an earlier version',
        'Unsupported run record version 1',
      ]);
    });
    it('should read the snapshots of a record back as they were written', async () => {
      const [checkout] = checkoutRun;
      const withSnapshots: ResultAccumulator[] = [{
        case: {
          ...checkout!['case'],
          [testCaseParent]: {...checkout!['case']![testCaseParent]!, stopMetrics: [{id: 'page', metric: {JSHeapUsedSize: 300}, snapshots: {store: {user: {id: 7}, flags: ['beta']}}}]},
        },
      }];
      const summary = summarizeRun(withSnapshots, {file: 'run-1.json', bandPercentile: 0.05, fallbackStartedAt: 0});
      const json = JSON.stringify(toRunRecord(summary));
      write('run-1.json', json);
      const written: unknown = JSON.parse(json);

      const {runs, excluded} = await loadHistory(historyDir, []);

      expect({runs: runs.map(run => ({version: 2, ...run})), excluded}).toStrictEqual({runs: [written], excluded: []});
      expect(runs[0]?.entities['case']?.snapshots).toStrictEqual({page: {store: {user: {id: 7}, flags: ['beta']}}});
    });

    it('should merge a complete shard group into one run and leave unsharded records untouched', async () => {
      write('shard-2.json', JSON.stringify(shardRecord('shard-2', {current: 2, total: 2}, {ciRunId: '42'})));
      write('shard-1.json', JSON.stringify(shardRecord('shard-1', {current: 1, total: 2}, {ciRunId: '42'})));
      write('plain.json', JSON.stringify(record('plain', 1500)));

      const {runs, excluded, members} = await loadHistory(historyDir, []);

      expect({
        runs: runs.map(run => [run.id, run.file, run.startedAt, Object.keys(run.entities), run.shard]),
        excluded,
        members: [...members],
      }).toStrictEqual({
        runs: [
          ['performance-run-42-a1d0c6e8-shards-2', 'performance-run-42-a1d0c6e8-shards-2.json', 1000, ['shard-1', 'shard-2'], undefined],
          ['plain', 'plain.json', 1500, ['case'], undefined],
        ],
        excluded: [],
        members: [['performance-run-42-a1d0c6e8-shards-2.json', ['shard-1.json', 'shard-2.json']]],
      });
    });

    it('should exclude every record of an incomplete or duplicate shard group by name', async () => {
      write('incomplete-1.json', JSON.stringify(shardRecord('incomplete-1', {current: 1, total: 3}, {ciRunId: '123'})));
      write('incomplete-3.json', JSON.stringify(shardRecord('incomplete-3', {current: 3, total: 3}, {ciRunId: '123'})));
      write('duplicate-a.json', JSON.stringify(shardRecord('duplicate-a', {current: 2, total: 3}, {ciRunId: '42'})));
      write('duplicate-b.json', JSON.stringify(shardRecord('duplicate-b', {current: 2, total: 3}, {ciRunId: '42'})));

      const {runs, excluded, members} = await loadHistory(historyDir, []);

      expect({runs, excluded, members: [...members]}).toStrictEqual({
        runs: [],
        excluded: [
          {file: 'duplicate-a.json', reason: 'Duplicate shard 2/3 of ciRunId 42'},
          {file: 'duplicate-b.json', reason: 'Duplicate shard 2/3 of ciRunId 42'},
          {file: 'incomplete-1.json', reason: 'Shard group 1/3 incomplete (ciRunId 123, 2 of 3 shards)'},
          {file: 'incomplete-3.json', reason: 'Shard group 3/3 incomplete (ciRunId 123, 2 of 3 shards)'},
        ],
        members: [],
      });
    });

    it('should exclude shard records without ciRunId or with different conditions', async () => {
      write('no-ci-run.json', JSON.stringify(shardRecord('no-ci-run', {current: 1, total: 1}, {})));
      write('empty-ci-run.json', JSON.stringify(shardRecord('empty-ci-run', {current: 1, total: 1}, {ciRunId: ''})));
      write('fast.json', JSON.stringify(shardRecord('fast', {current: 1, total: 2}, {ciRunId: '7'})));
      write('slow.json', JSON.stringify({...shardRecord('slow', {current: 2, total: 2}, {ciRunId: '7'}), conditions: 'cpu 4x'}));

      const {runs, excluded} = await loadHistory(historyDir, []);

      expect({runs, excluded}).toStrictEqual({
        runs: [],
        excluded: [
          {file: 'empty-ci-run.json', reason: 'Shard record without ciRunId cannot be grouped'},
          {file: 'fast.json', reason: 'Shards of ciRunId 7 were measured under different conditions (unthrottled, cpu 4x)'},
          {file: 'no-ci-run.json', reason: 'Shard record without ciRunId cannot be grouped'},
          {file: 'slow.json', reason: 'Shards of ciRunId 7 were measured under different conditions (unthrottled, cpu 4x)'},
        ],
      });
    });

    it('should keep shard records of a different ciRunId or amount of shards apart', async () => {
      write('run-7.json', JSON.stringify(shardRecord('run-7', {current: 1, total: 1}, {ciRunId: '7'})));
      write('run-8.json', JSON.stringify(shardRecord('run-8', {current: 1, total: 1}, {ciRunId: '8'})));
      write('run-7-of-2.json', JSON.stringify(shardRecord('run-7-of-2', {current: 1, total: 2}, {ciRunId: '7'})));

      const {runs, excluded, members} = await loadHistory(historyDir, []);

      expect({runs: runs.map(run => run.id), excluded, members: [...members]}).toStrictEqual({
        runs: ['performance-run-7-8f14e45f-shards-1', 'performance-run-8-c9f0f895-shards-1'],
        excluded: [{file: 'run-7-of-2.json', reason: 'Shard group 1/2 incomplete (ciRunId 7, 1 of 2 shards)'}],
        members: [
          ['performance-run-7-8f14e45f-shards-1.json', ['run-7.json']],
          ['performance-run-8-c9f0f895-shards-1.json', ['run-8.json']],
        ],
      });
    });
  });

  describe('readStagedRun', () => {
    it('should summarize a list of json chunks', async () => {
      write('staged.json', JSON.stringify(checkoutRun));

      const run = summarizeRun(checkoutRun, {file: 'run-1.json', bandPercentile: 0.05, fallbackStartedAt: 0});
      expect(await readStagedRun(path.join(historyDir, 'staged.json'), 'run-1.json', 0.05)).toStrictEqual({run});
    });

    it('should exclude a missing file as unreadable', async () => {
      const loaded = await readStagedRun(path.join(historyDir, 'missing.json'), 'run.json', 0.05);

      expect(loaded).toMatchObject({excluded: {file: 'run.json'}});
      expect(exclusionReason(loaded)).toMatch(/^Unreadable json: Error: ENOENT/);
    });

    it.each([
      ['an object', '{"case":{}}'],
      ['a list with null', '[{"case":{}},null]'],
      ['a list with a list', '[[]]'],
    ])('should exclude %s', async (_, content) => {
      write('staged.json', content);

      expect(await readStagedRun(path.join(historyDir, 'staged.json'), 'run.json', 0.05)).toStrictEqual({excluded: {file: 'run.json', reason: 'Not a list of json chunks'}});
    });
  });
});
