import {
  type ResultAccumulator,
  type TargetMetric,
} from '@test-metrics/core';
import {
  mergeChunk,
} from '../helpers/performance/result-rows';
import {
  type OtlpRow,
} from './otlp.interfaces';

/**
 * Keep the latest finite stop value of every numeric metric
 *
 * @param row merged test or step
 * @param stopMetrics stop measurements of a chunk
 */
const collectValues = (row: OtlpRow, stopMetrics: TargetMetric[]): void => {
  for (const targetMetric of stopMetrics) {
    for (const [metric, value] of Object.entries(targetMetric?.metric ?? {})) {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        continue;
      }

      // Pages describe the test better than workers or frames
      if (targetMetric.type === 'page') {
        row.pageMetrics.add(metric);
        row.values[metric] = value;
      } else if (!row.pageMetrics.has(metric)) {
        row.values[metric] = value;
      }
    }
  }
};

/**
 * Merge a chunk of results into one row per test and step, keyed by case and step id
 *
 * @param rows rows collected so far, updated in place
 * @param chunk results written to the presenter
 */
export const addChunk = (rows: Map<string, OtlpRow>, chunk: ResultAccumulator): void => {
  mergeChunk(rows, chunk, row => ({...row, pageMetrics: new Set<string>()}), collectValues);
};
