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
  loadHistory,
  readStagedRun,
  toRunRecord,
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
    version: 1, id, file: `${id}.json`, startedAt, conditions: 'unthrottled', entities: {
      case: {
        key: 'case', kind: 'test', testId: 'case', testName: 'checkout', order: 0, duration: 10, metrics: {entityDuration: flat('cumulative', 10, 1)},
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

  describe('toRunRecord', () => {
    it('should write the record with the version first and keep the order of every field', () => {
      const json = JSON.stringify(toRunRecord(summarizeRun(checkoutRun, {file: 'run-1.json', bandPercentile: 0.05, fallbackStartedAt: 0})));

      expect(json).toBe('{"version":1,"id":"run-1","file":"run-1.json","startedAt":1000,"conditions":"cpu 4x","metadata":{"commit":"abc"},"entities":{'
        + '"case":{"key":"case","kind":"test","testId":"case","testName":"checkout","order":0,"duration":2000,"metrics":{'
        + '"entityDuration":{"kind":"cumulative","value":2000,"lower":2000,"upper":2000,"median":2000,"observations":1},'
        + '"JSHeapUsedSize":{"kind":"gauge","value":218.75,"lower":100,"median":200,"upper":300,"observations":4}},'
        + '"finalMetrics":{"JSHeapUsedSize":[300]}},'
        + '"case|open|0":{"key":"case|open|0","kind":"step","testId":"case","testName":"checkout","stepName":"open","order":1,"duration":1000,"metrics":{'
        + '"entityDuration":{"kind":"cumulative","value":1000,"lower":1000,"upper":1000,"median":1000,"observations":1},'
        + '"JSHeapUsedSize":{"kind":"gauge","value":225,"lower":200,"median":200,"upper":250,"observations":2}},'
        + '"finalMetrics":{"JSHeapUsedSize":[250]}}}}');
    });
  });

  describe('loadHistory', () => {
    it('should read the compact records oldest first and exclude everything else by name', async () => {
      write('b.json', JSON.stringify(record('b', 2000)));
      write('a.json', `  \n${JSON.stringify(record('a', 3000))}`);
      write('legacy.json', JSON.stringify(checkoutRun));
      write('v2.json', JSON.stringify({...record('v2', 1), version: 2}));
      write('broken.json', '{"version":');
      write('shape.json', JSON.stringify({version: 1}));
      write('ignored.json', JSON.stringify(record('ignored', 1)));
      write('notes.txt', 'not a record');

      const {runs, excluded} = await loadHistory(historyDir, [path.join(historyDir, 'ignored.json')]);

      expect(runs.map(run => [run.id, run.startedAt])).toStrictEqual([['b', 2000], ['a', 3000]]);
      expect(runs[0]).toStrictEqual({
        id: 'b', file: 'b.json', startedAt: 2000, conditions: 'unthrottled', entities: record('b', 2000)['entities'],
      });
      expect(excluded.map(run => run.file)).toStrictEqual(['broken.json', 'legacy.json', 'shape.json', 'v2.json']);
      expect(excluded[0]?.reason).toMatch(/^Unreadable json: SyntaxError/);
      expect(excluded.slice(1).map(run => run.reason)).toStrictEqual([
        'Not a compact run record, e.g. raw history of an earlier version',
        'Not a compact run record, e.g. raw history of an earlier version',
        'Unsupported run record version 2',
      ]);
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
