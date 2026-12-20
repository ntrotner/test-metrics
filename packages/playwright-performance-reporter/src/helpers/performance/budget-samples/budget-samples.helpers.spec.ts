import {
  describe,
  expect,
  it,
} from 'vitest';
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
});
