import {
  type ResultAccumulator,
  type TargetMetric,
  type TestPerformance,
} from '../../../types';

/**
 * Whether a value is an object of named entries, but no array, the first step of every guard of untrusted input
 *
 * @param value parsed json or a protocol value
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Whether parsed json is a measurement of a target, an object with an object of metrics
 *
 * @param value parsed json
 */
function isTargetMetric(value: unknown): value is TargetMetric {
  return isRecord(value) && isRecord(value['metric']);
}

/**
 * Whether parsed json is a measured test or step, with its lists of measurements
 *
 * @param value parsed json
 */
function isTestPerformance(value: unknown): value is TestPerformance {
  return isRecord(value)
    && [value['startMetrics'], value['stopMetrics'], value['samplingMetrics']].every(metrics => Array.isArray(metrics) && metrics.every(metric => isTargetMetric(metric)));
}

/**
 * Whether parsed json has the shape of a chunk: an object of tests, each an object of measured steps.
 * The metric values themselves are read as they come.
 *
 * @param value parsed json
 */
export function isResultAccumulator(value: unknown): value is ResultAccumulator {
  return isRecord(value) && Object.values(value).every(steps => isRecord(steps) && Object.values(steps).every(performance => isTestPerformance(performance)));
}
