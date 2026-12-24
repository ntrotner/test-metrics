import {
  storeActionsCountMetric,
  storeActionsTypeCountPrefix,
} from '@test-metrics/core';

/**
 * Numeric attribution of the Web Vitals, which like the Web Vitals describe the whole page
 */
export const webVitalsAttributionMetrics = new Set([
  'lcpRenderDelay',
  'lcpSize',
  'clsLargestShiftValue',
  'inpInputDelay',
  'inpProcessingDuration',
  'inpPresentationDelay',
]);

/**
 * Memory kept alive by a test or step, measured once between its start and stop
 */
export const memoryGrowthMetrics = new Set([
  'heapGrowthBytes',
  'nodeGrowth',
  'listenerGrowth',
  'documentGrowth',
  'heapGrowthPerSecond',
  'heapDiffAddedObjects',
  'heapDiffAddedBytes',
  'heapDiffDetachedNodes',
]);

/**
 * Counters an observer resets to zero on start, so their growth within a test or step is the count
 */
export const cumulativeCountMetrics = new Set([
  storeActionsCountMetric,
]);

/**
 * Prefixes of counters per type that, like their total in `cumulativeCountMetrics`, restart at zero on start
 */
export const cumulativeCountMetricPrefixes = [
  storeActionsTypeCountPrefix,
];
