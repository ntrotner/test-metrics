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
} from '../summarize-run';
import {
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

describe('Run record', () => {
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

  it('should keep the snapshots of every entity in a record of version 1', () => {
    const cart = {items: [{sku: 'a-1', quantity: 2}], total: 19.5, coupon: null};
    const [run] = checkoutRun;
    const withSnapshots: ResultAccumulator[] = [{
      case: {
        ...run!['case'],
        step: {...run!['case']!['step']!, stopMetrics: [{id: 'page', metric: {JSHeapUsedSize: 250}, snapshots: {cart}}]},
      },
    }];

    const record = toRunRecord(summarizeRun(withSnapshots, {file: 'run-1.json', bandPercentile: 0.05, fallbackStartedAt: 0}));

    expect({
      version: record.version,
      step: record.entities['case|open|0']?.snapshots,
      test: record.entities['case']?.snapshots,
    }).toStrictEqual({version: 1, step: {page: {cart}}, test: undefined});
  });
});
