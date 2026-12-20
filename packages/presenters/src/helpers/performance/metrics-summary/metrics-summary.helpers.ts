import {
  type TimelineDataPoint,
} from '../../../timeline-data';
import {
  type MetricSummary,
} from './metrics-summary.interfaces';

/**
 * Extract metric value from a datapoint by metric name
 *
 * @param datapoint The chart datapoint to extract from
 * @param metricName The name of the metric to extract
 * @returns The metric value or undefined if not found
 */
function extractMetricValue(datapoint: TimelineDataPoint, metricName: string): number | undefined {
  const index = datapoint.labels.indexOf(metricName);
  if (index === -1) {
    return undefined;
  }

  return datapoint.values[index];
}

/**
 * Get available metrics for a specific test name
 *
 * @param timelineData data points of every test
 * @param testName The test name to filter metrics for
 * @returns Array of metric names available for the test
 */
export function availableMetricsOf(timelineData: TimelineDataPoint[], testName: string): string[] {
  const availableMetrics = new Set<string>();

  for (const datapoint of timelineData) {
    if (datapoint.name === testName) {
      for (const metric of datapoint.labels) {
        availableMetrics.add(metric);
      }
    }
  }

  return [...availableMetrics].toSorted();
}

/**
 * Compute summary statistics for a specific test
 *
 * @param timelineData data points of every test
 * @param testName The test name to compute summary for
 * @returns Map of metric names to their summary statistics
 */
export function computeMetricsSummary(timelineData: TimelineDataPoint[], testName: string): Map<string, MetricSummary> {
  const testDatapoints = timelineData
    .filter(d => d.name === testName)
    .toSorted((a, b) => a.timestamp - b.timestamp);

  if (testDatapoints.length === 0) {
    return new Map();
  }

  const summary = new Map<string, MetricSummary>();
  const availableMetrics = availableMetricsOf(timelineData, testName);

  for (const metric of availableMetrics) {
    const values: number[] = [];

    for (const datapoint of testDatapoints) {
      const value = extractMetricValue(datapoint, metric);
      if (value !== undefined) {
        values.push(value);
      }
    }

    if (values.length === 0) {
      continue;
    }

    const min = Math.min(...values);
    const max = Math.max(...values);
    const avg = values.reduce((sum, value) => sum + value, 0) / values.length;

    summary.set(metric, {
      min,
      max,
      avg,
      count: values.length,
    });
  }

  return summary;
}
