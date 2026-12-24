import {
  storeActionsDroppedMetric,
  storeActionsSequenceMetric,
} from '@test-metrics/core';

/**
 * Version of the compact run records in the history, records of other versions are not read
 */
export const runRecordVersion = 2;

/**
 * Metrics where a higher value is an improvement, unlike durations, sizes and counts
 */
export const higherIsBetterMetrics = new Set(['performanceScore']);

/**
 * Absolute timestamps, which are not comparable across runs, and
 * metadata of written artifacts, e.g. of the trace capture
 */
export const ignoredMetrics = new Set([
  'Timestamp',
  'NavigationStart',
  'FirstMeaningfulPaint',
  'DomContentLoaded',
  'traceSizeBytes',
  'traceDataLoss',
  // Constant flag whether the browser supports long animation frames
  'loafSupported',
  // Bound of the output of the user timing observer, not a measurement
  'userTimingDroppedNames',
  // Bound of the output of the store actions observer, not a measurement
  storeActionsDroppedMetric,
]);

/**
 * Label of a signature metric in the reports, by the metric of its sequence
 */
export const signatureLabels: ReadonlyMap<string, string> = new Map([
  [storeActionsSequenceMetric, 'Store actions'],
]);
