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
  summarizeRun,
} from '../helpers/performance/summarize-run';
import {
  toRunRecord,
} from '../helpers/performance/run-record';
import {
  type MetricSummary,
} from './comparison.interfaces';
import {
  isRunRecord,
} from './comparison.guards';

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

describe('Comparison guards', () => {
  describe('isRunRecord', () => {
    it('should accept a record of the supported version', () => {
      expect(isRunRecord(record('run', 1))).toBe(true);
      expect(isRunRecord(toRunRecord(summarizeRun(checkoutRun, {file: 'run.json', bandPercentile: 0.05, fallbackStartedAt: 0})))).toBe(true);
    });

    const valid = record('run', 1);
    it.each([
      ['null', null],
      ['a list', [valid]],
      ['another version', {...valid, version: 1}],
      ['a shard that starts at 0', {...valid, shard: {current: 0, total: 2}}],
      ['a shard beyond the total', {...valid, shard: {current: 3, total: 2}}],
      ['a shard that is no integer', {...valid, shard: {current: 1.5, total: 2}}],
      ['a shard without total', {...valid, shard: {current: 1}}],
      ['a partial flag that is false', {...valid, partial: false}],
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
      ['signatures that are no strings', {
        ...valid, entities: {
          case: {
            key: 'case', testName: 'checkout', metrics: {}, signatures: {'storeActions:sequence': ['a']},
          },
        },
      }],
      ['signatures that are null', {
        ...valid, entities: {
          case: {
            key: 'case', testName: 'checkout', metrics: {}, signatures: null,
          },
        },
      }],
      ['snapshots that are no object', {
        ...valid, entities: {
          case: {
            key: 'case', testName: 'checkout', metrics: {}, snapshots: 'x',
          },
        },
      }],
      ['snapshots of a target that are no object', {
        ...valid, entities: {
          case: {
            key: 'case', testName: 'checkout', metrics: {}, snapshots: {target: 1},
          },
        },
      }],
    ])('should reject %s', (_, value) => {
      expect(isRunRecord(value)).toBe(false);
    });

    const withSnapshots = (snapshots: unknown) => ({
      ...valid, entities: {
        case: {
          key: 'case', testName: 'checkout', metrics: {}, snapshots,
        },
      },
    });
    it.each([
      ['a snapshot that is no JSON value', {page: {cart: {total: Number.NaN}}}],
      ['a snapshot holding a function', {page: {onClick() {}}}],
      ['a snapshot with a reserved key inside', JSON.parse('{"page": {"user": {"__proto__": {"admin": true}}}}')],
      ['a snapshot with a reserved name', JSON.parse('{"page": {"constructor": 1}}')],
      ['snapshots of a reserved target', JSON.parse('{"__proto__": {"cart": 1}}')],
      ['a snapshot with an empty name', {page: {'': 1}}],
    ])('should reject a record with %s', (_, snapshots) => {
      expect(isRunRecord(withSnapshots(snapshots))).toBe(false);
    });

    it('should accept an entity with snapshots per target', () => {
      expect(isRunRecord({
        ...valid, entities: {
          case: {
            key: 'case', testName: 'checkout', metrics: {}, snapshots: {page: {cart: {items: [1, 2]}, user: null}},
          },
        },
      })).toBe(true);
    });

    it('should accept a record without conditions', () => {
      expect(isRunRecord({...valid, conditions: undefined})).toBe(true);
    });

    it('should accept an entity with signatures', () => {
      expect(isRunRecord({
        ...valid, entities: {
          case: {
            key: 'case', testName: 'checkout', metrics: {}, signatures: {'storeActions:sequence': 'a,b', 'storeActions:payloadDigest': 'digest'},
          },
        },
      })).toBe(true);
    });

    it('should accept a record of a shard and a partial merge', () => {
      expect([
        isRunRecord({...valid, shard: {current: 2, total: 3}}),
        isRunRecord({...valid, shard: {current: 1, total: 1}}),
        isRunRecord({...valid, partial: true}),
      ]).toStrictEqual([true, true, true]);
    });
  });
});
