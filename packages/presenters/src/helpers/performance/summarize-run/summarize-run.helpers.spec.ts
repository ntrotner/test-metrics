/* eslint-disable @typescript-eslint/naming-convention -- the test data uses the CDP metric names */
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  testCaseParent,
  type Metric,
  type ResultAccumulator,
  type SnapshotMap,
  type TargetMetric,
  type TestPerformance,
} from '@test-metrics/core';
import {
  type EntitySummary,
  type MetricSummary,
  type RunSummary,
} from '../../../comparison/comparison.interfaces';
import {
  missingMetricsOf,
  summarizeEntities,
  summarizeRun,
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
 * Entity of a run with only the fields that matter for merging repeats
 */
function entity(key: string, testName: string, fields: Partial<EntitySummary>): EntitySummary {
  return {
    key, kind: 'test', testId: key, testName, order: 0, duration: 0, metrics: {}, ...fields,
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

describe('Summarize run', () => {
  describe('summarizeRun', () => {
    it('should condense the chunks of a run into its tests and steps', () => {
      // Heap timeline: 100 at 1000, 200 at 1500, 250 at 2500, 300 at 3000.
      // Test: area 437500 over 2000 ms = 218.75, weights 0/250/750/750/250/0 of 100/100/200/250/300/300.
      // Step: area 225000 over 1000 ms = 225, weights 0/500/500/0 of 200/200/250/250.
      expect(summarizeRun(checkoutRun, {file: 'run-1.json', bandPercentile: 0.05, fallbackStartedAt: 0})).toStrictEqual({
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
            stepName: undefined,
            occurrence: undefined,
            order: 0,
            duration: 2000,
            metrics: {
              entityDuration: flat('cumulative', 2000, 1),
              JSHeapUsedSize: {
                kind: 'gauge', value: 218.75, rate: undefined, lower: 100, median: 200, upper: 300, observations: 4,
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
            occurrence: undefined,
            order: 1,
            duration: 1000,
            metrics: {
              entityDuration: flat('cumulative', 1000, 1),
              JSHeapUsedSize: {
                kind: 'gauge', value: 225, rate: undefined, lower: 200, median: 200, upper: 250, observations: 2,
              },
            },
            finalMetrics: {JSHeapUsedSize: [250]},
          },
        },
      });
    });

    it('should date a run without chunks by the fallback and assume no throttling', () => {
      const run = summarizeRun([], {file: 'empty.json', bandPercentile: 0.05, fallbackStartedAt: 42});

      expect(run).toStrictEqual({
        id: 'empty', file: 'empty.json', startedAt: 42, conditions: 'unthrottled', entities: {},
      });
      expect(run).not.toHaveProperty('metadata');
    });

    const runWithMetadata = (metadata: Record<string, string>) => summarizeRun([{
      case: {
        [testCaseParent]: performance('checkout', {startMeasurement: 1000, endMeasurement: 2000, metadata}),
      },
    }], {file: 'run.json', bandPercentile: 0.05, fallbackStartedAt: 0});

    it('should lift the shard of the metadata into the run', () => {
      const run = runWithMetadata({commit: 'abc', shardCurrent: '2', shardTotal: '3'});

      expect({shard: run.shard, metadata: run.metadata}).toStrictEqual({shard: {current: 2, total: 3}, metadata: {commit: 'abc'}});
    });

    it.each([
      ['only the current shard', {shardCurrent: '2'}],
      ['only the total', {shardTotal: '3'}],
      ['a shard beyond the total', {shardCurrent: '4', shardTotal: '3'}],
      ['a shard that is no number', {shardCurrent: 'two', shardTotal: '3'}],
      ['a shard that starts at 0', {shardCurrent: '0', shardTotal: '3'}],
    ])('should give no shard for %s and drop its keys', (_, shard) => {
      const run = runWithMetadata({commit: 'abc', ...shard});

      expect({shard: run.shard, metadata: run.metadata}).toStrictEqual({shard: undefined, metadata: {commit: 'abc'}});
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
      }], {file: 'run.json', bandPercentile: 0.05, fallbackStartedAt: 0});

      // 40 of growth within 2 seconds
      expect(entities['case']?.metrics).toStrictEqual({
        entityDuration: flat('cumulative', 2000, 1),
        TaskDuration: {...flat('cumulative', 40, 2), rate: 20},
        cpuProfileActiveTime: flat('total', 120, 1),
      });
    });

    it('should carry the latest value of every signature metric, without other string metrics', () => {
      const {entities} = summarizeRun([{
        case: {
          [testCaseParent]: performance('checkout', {
            startMeasurement: 0,
            endMeasurement: 2000,
            startMetrics: page({'storeActions:count': 0, 'storeActions:sequence': '', 'storeActions:payloadDigest': 'empty'}),
            samplingMetrics: page({'storeActions:sequence': 'user/load', 'storeActions:payloadDigest': 'first'}),
            stopMetrics: page({
              'storeActions:count': 2, 'storeActions:sequence': 'user/load,user/loaded', 'storeActions:payloadDigest': 'last', lcpElement: 'img',
            }),
          }),
        },
      }], {file: 'run.json', bandPercentile: 0.05, fallbackStartedAt: 0});

      expect(entities['case']?.signatures).toStrictEqual({'storeActions:sequence': 'user/load,user/loaded', 'storeActions:payloadDigest': 'last'});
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

      expect(missingMetricsOf(run, ['entityDuration', 'lcp', 'Nodes', 'JSHeapUsedSize'])).toStrictEqual(['Nodes', 'JSHeapUsedSize']);
      expect(missingMetricsOf(run, [])).toStrictEqual([]);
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

    it('should skip the string values of the app state', () => {
      const {case: summary} = summarizeEntities(attributed(
        {JSHeapUsedSize: 100, 'appState:flags.beta': 'false'},
        {JSHeapUsedSize: 300, 'appState:flags.beta': 'true', 'appState:items.0.id': '7'},
      ), 0.05);

      expect(Object.keys(summary!.metrics)).toStrictEqual(['entityDuration', 'JSHeapUsedSize']);
    });

    it('should take each Web Vitals attribution from its latest observation', () => {
      const {case: summary} = summarizeEntities(attributed(
        {lcpElement: 'img#old', lcpUrl: 'https://shop.com/old.png', clsLargestShiftSource: 'div.banner'},
        {lcpElement: 'img#hero', inpTarget: 'button#buy', inpEventType: 'click'},
      ), 0.05);

      expect(summary?.attribution).toStrictEqual({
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

      expect(summary?.longAnimationFrameScripts).toStrictEqual([script]);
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

  describe('snapshots', () => {
    const snapshotted = (id: string, snapshots: SnapshotMap): TargetMetric[] => [{id, metric: {JSHeapUsedSize: 1}, snapshots}];
    const bare = (id: string): TargetMetric[] => [{id, metric: {JSHeapUsedSize: 1}}];
    // A test from 0 to 1000 whose cart is recorded at start, sampling and stop; sampling and stop share the end time
    const timedRun = (measured: typeof snapshotted): ResultAccumulator[] => [
      {
        case: {
          [testCaseParent]: performance('checkout', {
            startMeasurement: 0, endMeasurement: 1000, stopMetrics: measured('page', {cart: 'stop', JSHeapUsedSize: 'stop'}),
          }),
        },
      },
      {
        case: {
          [testCaseParent]: performance('checkout', {
            startMeasurement: 0,
            endMeasurement: 1000,
            startMetrics: measured('page', {cart: 'start', user: {name: 'ada'}}),
            samplingMetrics: measured('page', {cart: 'sampling'}),
          }),
        },
      },
      {
        case: {
          [testCaseParent]: performance('checkout', {
            startMeasurement: 0, endMeasurement: 500, samplingMetrics: measured('page', {cart: 'early'}),
          }),
        },
      },
    ];
    const timedChunks = timedRun(snapshotted);
    const expected = {page: {cart: 'stop', JSHeapUsedSize: 'stop', user: {name: 'ada'}}};

    it('should keep the latest snapshot per target and name by measurement time', () => {
      expect(summarizeEntities(timedChunks, 0.05)['case']?.snapshots).toStrictEqual(expected);
    });

    it('should keep the latest snapshot regardless of chunk order', () => {
      expect(summarizeEntities(timedChunks.toReversed(), 0.05)['case']?.snapshots).toStrictEqual(expected);
    });

    it('should keep the snapshots of each target apart', () => {
      const {case: summary} = summarizeEntities([{
        case: {
          [testCaseParent]: performance('checkout', {
            startMeasurement: 0,
            endMeasurement: 1000,
            stopMetrics: [...snapshotted('page', {cart: 1}), {metric: {}, snapshots: {cart: 2}}],
          }),
        },
      }], 0.05);

      expect(summary?.snapshots).toStrictEqual({page: {cart: 1}, default: {cart: 2}});
    });

    it('should keep snapshots and targets named like members of Object.prototype', () => {
      const {case: summary} = summarizeEntities([{
        case: {
          [testCaseParent]: performance('checkout', {
            startMeasurement: 0,
            endMeasurement: 1000,
            startMetrics: snapshotted('toString', {toString: 'start', valueOf: 1}),
            stopMetrics: snapshotted('toString', {toString: 'stop', hasOwnProperty: true}),
          }),
        },
      }], 0.05);

      expect(summary?.snapshots).toStrictEqual({toString: {toString: 'stop', valueOf: 1, hasOwnProperty: true}});
    });

    it('should leave out the snapshots without any', () => {
      expect(summarizeEntities(checkoutRun, 0.05)['case']).not.toHaveProperty('snapshots');
    });

    it('should keep snapshots out of the metrics and final values', () => {
      const {case: withSnapshots} = summarizeEntities(timedChunks, 0.05);
      const {case: withoutSnapshots} = summarizeEntities(timedRun(bare), 0.05);
      const {snapshots, ...rest} = withSnapshots!;

      expect({rest, snapshots, finalMetrics: rest.finalMetrics}).toStrictEqual({
        rest: withoutSnapshots, snapshots: expected, finalMetrics: {JSHeapUsedSize: [1]},
      });
    });
  });
});
