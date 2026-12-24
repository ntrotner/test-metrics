import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type TargetMetric,
} from '@test-metrics/core';
import {
  budgetSamplesOf,
} from '.';

describe('budgetSamplesOf', () => {
  it('should keep only the budgeted metrics of every stop measurement, named after the test', () => {
    const results = {
      case: {
        step: {
          name: 'step',
          startMeasurement: 0,
          endMeasurement: 0,
          startMetrics: [{metric: {usedJsHeapSize: 1}}],
          stopMetrics: [{metric: {usedJsHeapSize: 2, heapDump: 'large'}}],
          samplingMetrics: [],
        },
      },
    };

    expect(budgetSamplesOf(results, ['usedJsHeapSize'], new Map([['case', 'test']]))).toStrictEqual([
      {name: 'step', testName: 'test', metric: {usedJsHeapSize: 2}},
    ]);
  });

  it('should give the same samples whether the measurements carry snapshots or not', () => {
    const results = (snapshots: Pick<TargetMetric, 'snapshots'>) => ({
      case: {
        step: {
          name: 'step',
          startMeasurement: 0,
          endMeasurement: 0,
          startMetrics: [],
          stopMetrics: [{id: 'page', metric: {usedJsHeapSize: 2}, ...snapshots}],
          samplingMetrics: [],
        },
      },
    });
    const samples = (snapshots: Pick<TargetMetric, 'snapshots'>) => budgetSamplesOf(results(snapshots), ['usedJsHeapSize', 'cart'], new Map([['case', 'test']]));

    expect(samples({snapshots: {cart: {items: 3}, usedJsHeapSize: 'large'}})).toStrictEqual(samples({}));
  });
});
