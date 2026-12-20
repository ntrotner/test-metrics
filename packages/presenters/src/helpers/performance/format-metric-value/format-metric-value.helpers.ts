import {
  type MetricUnit,
  metricUnit,
  bytesPerKibibyte,
  bytesPerMebibyte,
  millisecondsPerSecond,
} from '@test-metrics/core';
import {
  scoreFractionDigits,
} from './format-metric-value.consts';

/**
 * Formatters of a finite value, by the unit of its metric
 */
const formatters: Record<MetricUnit, (value: number) => string> = {
  bytes: value => Math.abs(value) >= bytesPerMebibyte ? `${(value / bytesPerMebibyte).toFixed(1)} MB` : `${(value / bytesPerKibibyte).toFixed(1)} kB`,
  ms: value => Math.abs(value) >= millisecondsPerSecond ? `${(value / millisecondsPerSecond).toFixed(2)} s` : `${Math.round(value)} ms`,
  s: value => `${value.toFixed(2)} s`,
  score: value => value.toFixed(scoreFractionDigits),
  count: value => Number.isInteger(value) ? String(value) : value.toFixed(2),
};

/**
 * Format a value in the unit of its metric
 *
 * @param metric metric name
 * @param value value in the native unit of the metric
 */
export function formatMetricValue(metric: string, value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) {
    return '–';
  }

  return formatters[metricUnit(metric)](value);
}
