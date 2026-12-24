import {
  isRequestDuration,
  navigationTimingMetrics,
  totalMetricPrefix,
  userTimingMetricPrefix,
  webVitalsMetrics,
} from '@test-metrics/core';
import {
  type MetricKind,
} from '../../../comparison/comparison.interfaces';
import {
  cumulativeCountMetricPrefixes,
  cumulativeCountMetrics,
  memoryGrowthMetrics,
  webVitalsAttributionMetrics,
} from './classify-metric.consts';

/**
 * Decide on how to condense a metric
 *
 * @param metricName as reported by an observer, e.g. `totalNetworkRequests`
 */
export function classifyMetric(metricName: string): MetricKind {
  if (metricName.startsWith(totalMetricPrefix) || metricName.startsWith(userTimingMetricPrefix) || memoryGrowthMetrics.has(metricName) || isRequestDuration(metricName) || metricName === 'performanceScore' || webVitalsMetrics.has(metricName) || webVitalsAttributionMetrics.has(metricName) || navigationTimingMetrics.has(metricName)) {
    return 'total';
  }

  if (metricName.startsWith('totalNetwork') || cumulativeCountMetrics.has(metricName) || /(?:Duration|Count|Time)$/.test(metricName)) {
    return 'cumulative';
  }

  if (cumulativeCountMetricPrefixes.some(prefix => metricName.startsWith(prefix))) {
    return 'cumulative';
  }

  return 'gauge';
}
