import {
  type TestPerformance,
} from '@test-metrics/core';
import {
  type Options,
} from '@test-metrics/metrics-engine';
import {
  scorePages,
} from '../page-score';
import {
  type HookMeasurement,
} from './hook-measurement.interfaces';

/**
 * The performance of a test or step with the metrics of its start or stop, the stop also with the scores of its pages
 *
 * @param performance performance of the test or step so far
 * @param measurement metrics and timing of the start or stop
 * @param scoring scoring of the options
 */
export function withHookMeasurement(performance: TestPerformance, measurement: HookMeasurement, scoring: Options['scoring']): TestPerformance {
  const {hookOrder, metrics, end, duration} = measurement;
  if (hookOrder === 'onStart') {
    return {
      ...performance, startMeasurement: end, startMeasurementOffset: duration, startMetrics: [...performance.startMetrics, ...metrics],
    };
  }

  const stopMetrics = [...performance.stopMetrics, ...metrics];
  return {
    ...performance, endMeasurement: end, endMeasurementOffset: duration, stopMetrics: [...stopMetrics, ...scorePages(stopMetrics, scoring)],
  };
}
