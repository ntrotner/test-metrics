import {
  type ResultAccumulator,
  type TargetMetric,
  HookOrderToMeasurementOffsetOrder,
  HookOrderToMeasurementOrder,
} from '@test-metrics/core';
import {
  buildTestPerformance,
} from '../../platform/test-case';

/**
 * Copy of the results with a sample added to a test or step, created if the results don't have it yet
 *
 * @param results result accumulator of the sampling
 * @param target test or step the sample belongs to
 * @param sample sampled metrics, when the measurement ended and how long it took
 */
export function sampledChunkOf(
  results: ResultAccumulator,
  target: {caseId: string; stepId: string; name: string},
  sample: {metrics: TargetMetric[]; end: number; duration: number},
): ResultAccumulator {
  const chunk = structuredClone(results);
  const testCase = chunk[target.caseId] ?? {};
  chunk[target.caseId] = testCase;
  const performance = testCase[target.stepId] ?? buildTestPerformance(target.name);
  testCase[target.stepId] = performance;
  performance[HookOrderToMeasurementOrder.onStop] = sample.end;
  performance[HookOrderToMeasurementOffsetOrder.onStop] = sample.duration;
  performance.samplingMetrics.push(...sample.metrics);
  return chunk;
}
