import {
  type ResultAccumulator,
  type TargetMetric,
  testCaseParent,
} from '@test-metrics/core';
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
  for (const [caseId, steps] of Object.entries(chunk)) {
    for (const [stepId, performance] of Object.entries(steps ?? {})) {
      const key = `${caseId}|${stepId}`;
      const row = rows.get(key) ?? {
        caseId, stepId, name: performance.name, isTest: stepId === testCaseParent, start: performance.startMeasurement, end: performance.endMeasurement, values: {}, pageMetrics: new Set<string>(),
      };
      row.start = Math.min(row.start, performance.startMeasurement);
      row.end = Math.max(row.end, performance.endMeasurement);
      row.metadata ??= performance.metadata;
      row.repeatEachIndex ??= performance.execution?.repeatEachIndex;

      collectValues(row, performance.stopMetrics ?? []);
      rows.set(key, row);
    }
  }
};
