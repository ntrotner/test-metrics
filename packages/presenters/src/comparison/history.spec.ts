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
  isRunRecord,
  loadHistory,
  mergeRepeats,
  missingMetricsOf,
  readStagedRun,
  summarizeEntities,
  summarizeRun,
  toRunRecord,
} from './history';
import {
  type EntitySummary,
  type MetricSummary,
  type RunSummary,
} from './comparison.interfaces';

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
 * Entity of a run with only the fields that matter for merging repeats
 */
function entity(key: string, testName: string, fields: Partial<EntitySummary>): EntitySummary {
  return {
    key, kind: 'test', testId: key, testName, order: 0, duration: 0, metrics: {}, ...fields,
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

describe('Comparison history', () => {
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

  describe('summarizeRun', () => {
    it('should condense the chunks of a run into its tests and steps', () => {
      // Heap timeline: 100 at 1000, 200 at 1500, 250 at 2500, 300 at 3000.
      // Test: area 437500 over 2000 ms = 218.75, weights 0/250/750/750/250/0 of 100/100/200/250/300/300.
      // Step: area 225000 over 1000 ms = 225, weights 0/500/500/0 of 200/200/250/250.
      expect(summarizeRun(checkoutRun, 'run-1.json', 0.05, 0)).toEqual({
        id: 'run-1',
        file: 'run-1.json',
        startedAt: 1000,
        conditions: 'cpu 4x',
        metadata: {commit: 'abc'},
        entities: {
          case: {
            key: 'case',
            kind: 'test',
            testId: 'case',
            testName: 'checkout',
            order: 0,
            duration: 2000,
            metrics: {
              entityDuration: flat('cumulative', 2000, 1),
              JSHeapUsedSize: {
                kind: 'gauge', value: 218.75, lower: 100, median: 200, upper: 300, observations: 4,
              },
            },
            finalMetrics: {JSHeapUsedSize: [300]},
          },
          'case|open|0': {
            key: 'case|open|0',
            kind: 'step',
            testId: 'case',
            testName: 'checkout',
            stepName: 'open',
            order: 1,
            duration: 1000,
            metrics: {
              entityDuration: flat('cumulative', 1000, 1),
              JSHeapUsedSize: {
                kind: 'gauge', value: 225, lower: 200, median: 200, upper: 250, observations: 2,
              },
            },
            finalMetrics: {JSHeapUsedSize: [250]},
          },
        },
      });
    });

    it('should date a run without chunks by the fallback and assume no throttling', () => {
      const run = summarizeRun([], 'empty.json', 0.05, 42);

      expect(run).toEqual({
        id: 'empty', file: 'empty.json', startedAt: 42, conditions: 'unthrottled', entities: {},
      });
      expect(run).not.toHaveProperty('metadata');
    });

    it('should condense counters by their growth and totals by their latest value', () => {
      const {entities} = summarizeRun([{
        case: {
          [testCaseParent]: performance('checkout', {
            startMeasurement: 0,
            endMeasurement: 2000,
            startMetrics: page({TaskDuration: 10, cpuProfileActiveTime: 70, Timestamp: 5}),
            stopMetrics: page({TaskDuration: 50, cpuProfileActiveTime: 120, Timestamp: 7}),
          }),
        },
      }], 'run.json', 0.05, 0);

      // 40 of growth within 2 seconds
      expect(entities.case.metrics).toEqual({
        entityDuration: flat('cumulative', 2000, 1),
        TaskDuration: {...flat('cumulative', 40, 2), rate: 20},
        cpuProfileActiveTime: flat('total', 120, 1),
      });
    });
  });

  describe('toRunRecord', () => {
    it('should write the record with the version first and keep the order of every field', () => {
      const json = JSON.stringify(toRunRecord(summarizeRun(checkoutRun, 'run-1.json', 0.05, 0)));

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

  describe('isRunRecord', () => {
    it('should accept a record of the supported version', () => {
      expect(isRunRecord(record('run', 1))).toBe(true);
      expect(isRunRecord(toRunRecord(summarizeRun(checkoutRun, 'run.json', 0.05, 0)))).toBe(true);
    });

    const valid = record('run', 1);
    it.each([
      ['null', null],
      ['a list', [valid]],
      ['another version', {...valid, version: 2}],
      ['an id that is no string', {...valid, id: 1}],
      ['a file that is no string', {...valid, file: undefined}],
      ['a start that is no number', {...valid, startedAt: '1'}],
      ['conditions that are no string', {...valid, conditions: 4}],
      ['entities that are a list', {...valid, entities: []}],
      ['an entity without test name', {...valid, entities: {case: {key: 'case', metrics: {}}}}],
      ['an entity without metrics', {...valid, entities: {case: {key: 'case', testName: 'checkout'}}}],
      ['final values that are no list', {
        ...valid, entities: {
          case: {
            key: 'case', testName: 'checkout', metrics: {}, finalMetrics: {lcp: 1},
          },
        },
      }],
      ['final values that are null', {
        ...valid, entities: {
          case: {
            key: 'case', testName: 'checkout', metrics: {}, finalMetrics: null,
          },
        },
      }],
    ])('should reject %s', (_, value) => {
      expect(isRunRecord(value)).toBe(false);
    });

    it('should accept a record without conditions', () => {
      expect(isRunRecord({...valid, conditions: undefined})).toBe(true);
    });
  });

  describe('missingMetricsOf', () => {
    it('should report the required metrics that neither the metrics nor the final values contain', () => {
      const run: RunSummary = {
        id: 'run', file: 'run.json', startedAt: 0, entities: {
          case: entity('case', 'checkout', {metrics: {entityDuration: flat('cumulative', 1, 1)}}),
          step: entity('step', 'checkout', {finalMetrics: {lcp: [1]}}),
        },
      };

      expect(missingMetricsOf(run, ['entityDuration', 'lcp', 'Nodes', 'JSHeapUsedSize'])).toEqual(['Nodes', 'JSHeapUsedSize']);
      expect(missingMetricsOf(run, [])).toEqual([]);
    });
  });

  describe('mergeRepeats', () => {
    it('should merge the repeats into the first repeat by the median and band across the repeats', () => {
      const entities = {
        a: entity('a', 'login', {duration: 100, metrics: {TaskDuration: {...flat('cumulative', 100, 2), rate: 1}}, finalMetrics: {lcp: [1]}}),
        b: entity('b', 'login', {duration: 300, metrics: {TaskDuration: {...flat('cumulative', 300, 3), rate: 3}}, finalMetrics: {lcp: [2, 3]}}),
        c: entity('c', 'login', {duration: 200, metrics: {TaskDuration: {...flat('cumulative', 200, 4), rate: 2}}}),
        single: entity('single', 'logout', {duration: 7}),
        other: entity('other', 'login', {duration: 9}),
      };

      const merged = mergeRepeats(entities, new Map([['a', 1], ['b', 0], ['c', 2], ['single', 0]]), 0.05);

      // Sorted 100/200/300: p5 at index 0.1 = 110, p95 at index 1.9 = 290
      expect(merged).toEqual({
        b: {
          ...entities.b,
          duration: 200,
          metrics: {
            TaskDuration: {
              kind: 'cumulative', value: 200, rate: 2, lower: 110, upper: 290, median: 200, observations: 9,
            },
          },
          finalMetrics: {lcp: [1, 2, 3]},
        },
        single: entities.single,
        other: entities.other,
      });
      expect(entities).toHaveProperty('a');
    });

    it('should leave out the rate and final values the repeats do not have', () => {
      const merged = mergeRepeats({
        a: entity('a', 'login', {metrics: {JSHeapUsedSize: flat('gauge', 10, 1)}}),
        b: entity('b', 'login', {metrics: {JSHeapUsedSize: flat('gauge', 20, 1)}}),
      }, new Map([['a', 0], ['b', 1]]), 0.05);

      expect(merged.a.metrics.JSHeapUsedSize).toEqual({
        kind: 'gauge', value: 15, lower: 10.5, upper: 19.5, median: 15, observations: 2,
      });
      expect(merged.a.metrics.JSHeapUsedSize.rate).toBeUndefined();
      expect(merged.a).not.toHaveProperty('finalMetrics');
    });
  });

  describe('summarizeEntities', () => {
    const attributed = (startMetric: Metric, stopMetric: Metric): ResultAccumulator[] => [{
      case: {
        [testCaseParent]: performance('checkout', {
          startMeasurement: 0, endMeasurement: 1000, startMetrics: page(startMetric), stopMetrics: page(stopMetric),
        }),
      },
    }];
    const script = {
      sourceURL: 'https://shop.com/app.js', sourceFunctionName: 'render', invoker: 'click', invokerType: 'event-listener', duration: 120, forcedStyleAndLayoutDuration: 30, count: 2,
    };

    it('should take each Web Vitals attribution from its latest observation', () => {
      const {case: summary} = summarizeEntities(attributed(
        {lcpElement: 'img#old', lcpUrl: 'https://shop.com/old.png', clsLargestShiftSource: 'div.banner'},
        {lcpElement: 'img#hero', inpTarget: 'button#buy', inpEventType: 'click'},
      ), 0.05);

      expect(summary.attribution).toEqual({
        lcp: {element: 'img#hero', url: ''},
        cls: {source: 'div.banner'},
        inp: {target: 'button#buy', eventType: 'click'},
      });
    });

    it('should leave out the attribution and scripts without any', () => {
      const {case: summary} = summarizeEntities(attributed({lcp: 1}, {lcp: 2}), 0.05);

      expect(summary).not.toHaveProperty('attribution');
      expect(summary).not.toHaveProperty('longAnimationFrameScripts');
    });

    it('should keep the scripts of the latest long animation frames measurement', () => {
      const {case: summary} = summarizeEntities(attributed(
        {loafTopScripts: JSON.stringify([{...script, duration: 999}])},
        {loafTopScripts: JSON.stringify([script])},
      ), 0.05);

      expect(summary.longAnimationFrameScripts).toEqual([script]);
    });

    it.each([
      ['unreadable json', '[{"sourceURL":'],
      ['an empty list', '[]'],
      ['no list', JSON.stringify(script)],
      ['a script without duration', JSON.stringify([{sourceURL: 'https://shop.com/app.js'}])],
      ['a script without source', JSON.stringify([{duration: 1}])],
    ])('should leave out the scripts of %s in the latest measurement', (_, loafTopScripts) => {
      const {case: summary} = summarizeEntities(attributed({loafTopScripts: JSON.stringify([script])}, {loafTopScripts}), 0.05);

      expect(summary).not.toHaveProperty('longAnimationFrameScripts');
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

      expect(runs.map(run => [run.id, run.startedAt])).toEqual([['b', 2000], ['a', 3000]]);
      expect(runs[0]).toEqual({
        id: 'b', file: 'b.json', startedAt: 2000, conditions: 'unthrottled', entities: record('b', 2000).entities,
      });
      expect(excluded.map(run => run.file)).toEqual(['broken.json', 'legacy.json', 'shape.json', 'v2.json']);
      expect(excluded[0].reason).toMatch(/^Unreadable json: SyntaxError/);
      expect(excluded.slice(1).map(run => run.reason)).toEqual([
        'Not a compact run record, e.g. raw history of an earlier version',
        'Not a compact run record, e.g. raw history of an earlier version',
        'Unsupported run record version 2',
      ]);
    });
  });

  describe('readStagedRun', () => {
    it('should summarize a list of json chunks', async () => {
      write('staged.json', JSON.stringify(checkoutRun));

      expect(await readStagedRun(path.join(historyDir, 'staged.json'), 'run-1.json', 0.05)).toEqual({run: summarizeRun(checkoutRun, 'run-1.json', 0.05, 0)});
    });

    it('should exclude a missing file as unreadable', async () => {
      const loaded = await readStagedRun(path.join(historyDir, 'missing.json'), 'run.json', 0.05);

      expect(loaded).toMatchObject({excluded: {file: 'run.json'}});
      expect('excluded' in loaded ? loaded.excluded.reason : '').toMatch(/^Unreadable json: Error: ENOENT/);
    });

    it.each([
      ['an object', '{"case":{}}'],
      ['a list with null', '[{"case":{}},null]'],
      ['a list with a list', '[[]]'],
    ])('should exclude %s', async (_, content) => {
      write('staged.json', content);

      expect(await readStagedRun(path.join(historyDir, 'staged.json'), 'run.json', 0.05)).toEqual({excluded: {file: 'run.json', reason: 'Not a list of json chunks'}});
    });
  });
});
