/**
 * Metrics that summarize a whole test or step, e.g. of the CPU profile
 */
export const totalMetricPrefix = 'cpuProfile';

/**
 * Google's "good" and "poor" thresholds per Web Vital.
 * Values between `good` and `poor` are "needs improvement".
 */
export const webVitalThresholds: Record<string, {good: number; poor: number}> = {
  largestContentfulPaint: {good: 2500, poor: 4000},
  firstContentfulPaint: {good: 1800, poor: 3000},
  interactionToNextPaint: {good: 200, poor: 500},
  cumulativeLayoutShift: {good: 0.1, poor: 0.25},
};

/**
 * Web Vitals measured once for the whole page, so only their latest value matters
 */
export const webVitalsMetrics = new Set(Object.keys(webVitalThresholds));

/**
 * Durations of the Navigation Timing, which describe the latest document, so only their latest value matters
 */
export const navigationTimingMetrics = new Set([
  'timeToFirstByte',
  'redirectTime',
  'dnsLookupTime',
  'tcpConnectTime',
  'tlsTime',
  'requestTime',
  'responseTime',
  'domContentLoadedTime',
  'domCompleteTime',
  'loadEventTime',
]);

/**
 * Synthetic metric for the wall time of a test or step
 */
export const entityDurationMetric = 'entityDuration';

/**
 * Prefix of the marks, measures and element timings of the user timing observer, e.g. `userTiming:measure:editor-ready`
 */
export const userTimingMetricPrefix = 'userTiming:';
