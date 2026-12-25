import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type Metric,
  type ResultAccumulator,
  type TargetMetric,
  type TestPerformance,
} from '@test-metrics/core';
import {
  budgetExecutionsOf,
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

describe('budgetExecutionsOf', () => {
  const chunk = (stepId: string, measured: Partial<TestPerformance>): ResultAccumulator => ({
    case: {
      [stepId]: {
        name: 'step', startMeasurement: 0, endMeasurement: 0, startMetrics: [], stopMetrics: [], samplingMetrics: [], ...measured,
      },
    },
  });
  const executionsOf = (chunks: ResultAccumulator[]) => budgetExecutionsOf(chunks, ['lcp', 'cls'], new Map([['case', 'test']]));

  const started: Partial<TestPerformance> = {startMeasurementOffset: 1};
  const emptySample: Partial<TestPerformance> = {endMeasurementOffset: 1};

  it('should make one execution of all observers of a step, with the budget metrics only', () => {
    expect(executionsOf([
      chunk('a', {stopMetrics: [{metric: {lcp: 1, heapDump: 'large'}}, {metric: {cls: 2}}]}),
      chunk('b', {stopMetrics: [{metric: {other: 4}}]}),
    ])).toStrictEqual([
      {name: 'step', testName: 'test', metrics: [{lcp: 1}, {cls: 2}]},
      {name: 'step', testName: 'test', metrics: [{}]},
    ]);
  });

  it.each<[string, Partial<TestPerformance>, Metric[]]>([
    ['without the metric', {stopMetrics: [{metric: {other: 2}}]}, [{}]],
    ['without any metrics', {endMeasurementOffset: 0}, []],
  ])('should count a repeat that shares the step id and stopped %s', (_, stopped, metrics) => {
    expect(executionsOf([
      chunk('a', started), chunk('a', {stopMetrics: [{metric: {lcp: 1}}]}), chunk('a', started), chunk('a', stopped),
    ])).toStrictEqual([
      {name: 'step', testName: 'test', metrics: [{lcp: 1}]},
      {name: 'step', testName: 'test', metrics},
    ]);
  });

  it('should not count samples that measured nothing as repeats', () => {
    expect(executionsOf([
      chunk('a', started), chunk('a', emptySample), chunk('a', emptySample), chunk('a', {stopMetrics: [{metric: {lcp: 1}}]}),
    ])).toStrictEqual([
      {name: 'step', testName: 'test', metrics: [{lcp: 1}]},
    ]);
  });

  it('should keep a stopped step without metrics as an execution', () => {
    expect(executionsOf([chunk('a', {startMetrics: [{metric: {lcp: 1}}]}), chunk('a', {endMeasurementOffset: 0})])).toStrictEqual([
      {name: 'step', testName: 'test', metrics: []},
    ]);
  });

  it.each<[string, Partial<TestPerformance>]>([
    ['only started', {startMetrics: [{metric: {lcp: 1}}], startMeasurementOffset: 1}],
    ['only sampled, which also sets the offset of the stop', {samplingMetrics: [{metric: {lcp: 1}}], endMeasurementOffset: 1}],
  ])('should make no execution of a step that was %s', (_, measured) => {
    expect(executionsOf([chunk('a', measured)])).toStrictEqual([]);
  });

  it('should count a sampled step with final metrics', () => {
    expect(executionsOf([chunk('a', {samplingMetrics: [{metric: {lcp: 1}}], stopMetrics: [{metric: {lcp: 2}}]})])).toStrictEqual([
      {name: 'step', testName: 'test', metrics: [{lcp: 2}]},
    ]);
  });
});
