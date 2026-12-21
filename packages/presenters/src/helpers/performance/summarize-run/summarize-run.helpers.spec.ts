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
  type TestPerformance,
} from '@test-metrics/core';
import {
  type EntitySummary,
  type MetricSummary,
  type RunSummary,
} from '../../../comparison/comparison.interfaces';
import {
  isRunRecord,
} from '../../../comparison/comparison.guards';
import {
  toRunRecord,
} from '../run-record';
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

  describe('event log', () => {
    // One step whose eventLog observer ran twice, the second stop being the latest
    const eventLogRun = (secondStop: Metric): ResultAccumulator[] => [{
      case: {
        step: performance('open', {
          startMeasurement: 1000,
          endMeasurement: 2000,
          startMetrics: page({totalEventLogEvents: 0}),
          stopMetrics: page({
            totalEventLogEvents: 3, eventLogSignature: 'older', eventLogFile: 'event-logs/step-1.json',
          }),
        }),
      },
    }, {
      case: {
        step: performance('open', {startMeasurement: 2000, endMeasurement: 3000, stopMetrics: page(secondStop)}),
      },
    }];

    it('should carry the latest signature, file and amount of events of a step', () => {
      const {'case|open|0': summary} = summarizeEntities(eventLogRun({
        totalEventLogEvents: 4, eventLogSignature: 'latest', eventLogFile: 'event-logs/step-2.json',
      }), 0.05);

      expect(summary?.eventLog).toStrictEqual({signature: 'latest', file: 'event-logs/step-2.json', totalEvents: 4});
    });

    it('should carry a signature without a file', () => {
      const {'case|open|0': summary} = summarizeEntities(eventLogRun({eventLogSignature: 'latest'}), 0.05);

      expect(summary?.eventLog).toStrictEqual({signature: 'latest'});
    });

    it('should leave out the event log without a signature', () => {
      const {'case|open|0': summary} = summarizeEntities(checkoutRun, 0.05);

      expect(summary).not.toHaveProperty('eventLog');
    });

    it('should keep the numeric summaries next to the event log', () => {
      const withSignature = summarizeEntities(eventLogRun({totalEventLogEvents: 4, eventLogSignature: 'latest'}), 0.05);
      const withoutSignature = summarizeEntities(eventLogRun({totalEventLogEvents: 4}), 0.05);

      expect(withSignature['case|open|0']?.metrics).toStrictEqual(withoutSignature['case|open|0']?.metrics);
    });

    it('should keep the event log through a compact record', () => {
      const run = summarizeRun(eventLogRun({eventLogSignature: 'latest', eventLogFile: 'step-2.json'}), {file: 'run.json', bandPercentile: 0.05, fallbackStartedAt: 0});
      const written = JSON.stringify(toRunRecord(run));
      const parsed: unknown = JSON.parse(written);

      expect(isRunRecord(parsed)).toBe(true);
      expect(parsed).toMatchObject({entities: {'case|open|0': {eventLog: {signature: 'latest', file: 'step-2.json'}}}});
    });
  });
});
